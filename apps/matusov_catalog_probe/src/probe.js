'use strict';
/**
 * Catalog Probe 0.1.3: read-only diagnostic with on-screen debugging.
 * Reads the head unit SOME/IP catalog
 * /etc/oap/someip/someip-interfaces.json and lists interface names
 * matching message/sms/telephony/phone/notification/carplay/bluetooth/
 * communication/office/map. No internet, no writes, no vehicle signals
 * declared beyond the proven starter manifest. Based on DanielZagaynov
 * daniel_hello starter (MIT) and Alvis1337/mgu-ethanol catalog pattern.
 * Node 8 only.
 *
 * Debug design (0.1.0 was a black screen, 0.1.1 unconfirmed in car):
 * page 1 is always a DEBUG page (version, step reached, path, size,
 * total, matches, timestamp, error code/message/stack, ASCII, truncated);
 * the status line on every page shows version + step (+ error code).
 * Results follow the debug page; Prev/Next page through both. Every
 * callback is wrapped and uncaughtException/unhandledRejection render
 * the debug page instead of dying to a black screen. The static screen
 * text also carries the version, so even a failure before JS renders
 * leaves something photographable.
 */
const fs = require('fs');
const OnlineApp = require('oap-sdk/src/core/OnlineApp.js');
const logging = require('oap-sdk/src/logging/logging');
const logic = require('./probe_logic.js');

const logger = logging.getSDKLogger();
const VERSION = '0.1.3';
const CATALOG_PATH = '/etc/oap/someip/someip-interfaces.json';
const MAIN = 'ST_Catalogprobe_Main';
const PAGE = 3;
const C = { status: 'catalogprobeStatus', prev: 'catalogprobePrev', next: 'catalogprobeNext' };
const FOREGROUND_REASONS = ['ENTRY_POINT', 'LUM', 'BOOKMARK', 'START_WIDGET', 'TRIGGER_HMI', 'SPEECH_COMMAND'];
const PRESS_DEDUPE_MS = 400;
const OPEN_TIMEOUT_MS = 3000;

function isTrue(raw) { return raw === true || raw === 'true' || raw === 1 || raw === '1'; }
function pad2(n) { return (n < 10 ? '0' : '') + n; }
function nowText() {
    try {
        const d = new Date();
        return pad2(d.getHours()) + ':' + pad2(d.getMinutes()) + ':' + pad2(d.getSeconds());
    } catch (e) { return '-'; }
}
function errInfo(err) {
    if (!err) return { code: '-', message: 'unknown error', stack: '' };
    return {
        code: err.code || err.name || '-',
        message: logic.trunc(err.message || String(err), 200),
        stack: logic.trunc(err.stack || '', 270)
    };
}

let app = null;
function fatal(err, where) {
    try { logger.error('probe fatal (' + where + '): ' + (err && err.message)); } catch (e) {}
    try { if (app) app._fail(err, where); } catch (e) {}
}
process.on('uncaughtException', (err) => fatal(err, 'uncaught'));
process.on('unhandledRejection', (err) => fatal(err, 'unhandledRejection'));

class Probe extends OnlineApp {
    constructor() {
        super();
        this._page = 0;
        this._resultLines = [];
        this._main = null;
        this._components = {};
        this._actionById = {};
        this._lastPress = {};
        this._stopping = null;
        this._reading = false;
        this._ready = false;
        this._pendingUuid = null;
        this._dbg = {
            version: VERSION, step: 'entry', reached: ['entry'],
            path: CATALOG_PATH, size: null, chars: null,
            total: null, matchCount: null, time: nowText(), error: null
        };
        this.on('initialized', () => {
            this._step('initialized');
            Promise.resolve()
                .then(() => this._setup())
                .catch((err) => this._fail(err, 'setup'));
        });
        this.on('shutdown', (reason) => this._stop(reason));
        this.on('error', (err) => {
            try { logger.warn('OnlineApp error: ' + (err && err.message)); } catch (e) {}
            // Do not blank a working screen for a non-fatal SDK error;
            // record it on the debug page only if nothing else failed.
            if (!this._dbg.error && this._dbg.step !== 'matches') this._fail(err, 'sdk-error');
        });
        this.on('entryPointExecute', (uuid) => {
            this._step('entry-exec');
            if (!this._ready) { this._pendingUuid = uuid; return; }
            this._open(uuid)
                .then(() => this._readCatalog())
                .catch((err) => this._fail(err, 'entry-exec'));
        });
    }

    /* Record a reached step and repaint the debug page (unless the user
     * is paging through results after a successful read). */
    _step(step) {
        try {
            this._dbg.step = step;
            if (this._dbg.reached.indexOf(step) < 0) this._dbg.reached.push(step);
            this._dbg.time = nowText();
            if (step !== 'matches' || !this._resultLines.length) this._page = 0;
            this._render();
        } catch (e) { try { logger.warn('step render: ' + e.message); } catch (e2) {} }
    }

    _fail(err, where) {
        try {
            if (this._stopping) return;
            this._dbg.error = errInfo(err);
            if (where && this._dbg.reached.indexOf(where) < 0) {
                this._dbg.reached.push(where);
            }
            this._dbg.time = nowText();
            this._page = 0;
            try { logger.warn('probe failed at ' + this._dbg.step + ': ' + this._dbg.error.message); } catch (e) {}
            this._render();
        } catch (e) { try { logger.error('fail render: ' + e.message); } catch (e2) {} }
    }

    _readCatalog() {
        if (this._reading || this._stopping) return;
        this._reading = true;
        const self = this;
        try {
            this._dbg.error = null;
            this._step('stat');
            fs.stat(CATALOG_PATH, function (statErr, st) {
                try {
                    if (statErr) { self._reading = false; self._fail(statErr, 'stat-failed'); return; }
                    self._dbg.size = st && st.size;
                    self._step('read');
                    fs.readFile(CATALOG_PATH, 'utf8', function (err, txt) {
                        try {
                            if (err) { self._reading = false; self._fail(err, 'read-failed'); return; }
                            self._dbg.chars = txt ? txt.length : 0;
                            self._step('parse');
                            // Let the debug page paint before the parse.
                            setTimeout(function () {
                                try {
                                    const db = JSON.parse(txt);
                                    txt = null;
                                    const r = logic.probeCatalog(db);
                                    self._dbg.total = r.total;
                                    self._dbg.matchCount = r.hits.length;
                                    self._resultLines = r.lines.length ? r.lines :
                                        ['No matching interfaces found.'];
                                    self._reading = false;
                                    self._page = 0;
                                    self._step('matches');
                                    try { logger.info('probe: ' + r.total + ' interfaces, ' + r.hits.length + ' matches'); } catch (e) {}
                                } catch (e) {
                                    self._reading = false;
                                    self._fail(e, 'parse-failed');
                                }
                            }, 50);
                        } catch (e) { self._reading = false; self._fail(e, 'read-callback'); }
                    });
                } catch (e) { self._reading = false; self._fail(e, 'stat-callback'); }
            });
        } catch (e) { this._reading = false; this._fail(e, 'read-start'); }
    }

    _setup() {
        logger.info('probe ' + this.getAppId() + ' ' + VERSION + ' starting');
        if (!this.rhmiApplication) {
            this._fail(new Error('no rhmiApplication'), 'no-rhmi');
            return this.initialized();
        }
        const rhmi = this.rhmiApplication;
        // Bind components and paint the debug page first, before any
        // entry-point registration that could hang or throw.
        Object.keys(C).forEach((key) => {
            const name = C[key];
            try { this._components[name] = rhmi.getByName(name); } catch (e) { this._components[name] = null; }
            if (!this._components[name]) logger.warn(name + ' not found in uiDescription');
        });
        this._main = rhmi.getByName(MAIN);
        this._bind(C.prev, () => { if (this._page > 0) this._page--; this._render(); });
        this._bind(C.next, () => {
            if ((this._page + 1) * PAGE < this._allLines().length) this._page++;
            this._render();
        });
        rhmi.on('userEvent', (ev) => {
            try {
                const entry = ev && ev.eventType === 'ACTION' && this._actionById[Number(ev.sourceId)];
                if (entry) this._press(entry.name, entry.handler);
            } catch (e) { this._fail(e, 'userEvent'); }
        });
        rhmi.on('restoreHmi', () => this._render());
        if (this._main) {
            this._main.on('visible', (ev) => {
                try { if (isTrue(ev && ev.visible)) this._render(); } catch (e) {}
            });
        }
        this._step('ui');
        if (!this._main) throw new Error('uiDescription has no ' + MAIN);
        const foreground = this._startedForeground();
        return this._registerEntryPoint()
            .then(() => { this._step('entry-reg'); if (foreground) this.registerActive(); return this.initialized(); })
            .then(() => {
                this._ready = true;
                this._render();
                const last = this._pendingUuid ||
                    (this.getLastExecutedEntryPointUuid && this.getLastExecutedEntryPointUuid());
                this._pendingUuid = null;
                const opened = last ? this._open(last) : Promise.resolve();
                return opened.then(() => { this._readCatalog(); });
            });
    }

    _startedForeground() {
        try {
            const data = this.getVisibilityData && this.getVisibilityData();
            const reason = (data && data.reason) || this.startReason;
            return FOREGROUND_REASONS.indexOf(reason) >= 0;
        } catch (e) { return false; }
    }

    _registerEntryPoint() {
        const described = (this.appDescription && this.appDescription.application.entryPoints) || [];
        const ours = this.getEntryPoints().find(
            (ep) => described.some((d) => d.uuid === ep.getDescription().uuid));
        if (!ours) return Promise.reject(new Error('no entry point handed over by the manager'));
        const description = ours.getDescription();
        return ours.init()
            .then(() => this.rhmiApplication.mapEntryState(description.uuid, this._main))
            .then(() => ours.setAvailability('ENABLED'))
            .then(() => logger.info('entry point ' + description.name + ' ENABLED'));
    }

    _open(uuid) {
        if (this._stopping || !this.rhmiApplication || !uuid) return Promise.resolve();
        this._render();
        let opened;
        try {
            opened = Promise.resolve(this.rhmiApplication.openEntryState(uuid));
        } catch (err) {
            this._fail(err, 'open-threw');
            return Promise.resolve();
        }
        // Never let a hung openEntryState block the read/debug page.
        const timeout = new Promise((resolve) => setTimeout(() => {
            try { logger.warn('openEntryState timed out, continuing'); } catch (e) {}
            resolve();
        }, OPEN_TIMEOUT_MS));
        return Promise.race([opened, timeout])
            .then(() => { this._step('ui-open'); })
            .catch((err) => { this._fail(err, 'open-failed'); });
    }

    _bind(name, handler) {
        const comp = this._components[name];
        if (!comp) return;
        try { this._actionById[Number(comp.getId())] = { name: name, handler: handler }; } catch (e) {}
        comp.on('action', () => this._press(name, handler));
    }

    _press(name, handler) {
        try {
            const now = Date.now();
            if (now - (this._lastPress[name] || 0) < PRESS_DEDUPE_MS) return;
            this._lastPress[name] = now;
            handler();
        } catch (err) { this._fail(err, 'press-' + name); }
    }

    _allLines() {
        return logic.debugLines(this._dbg).concat(this._resultLines);
    }

    _render() {
        try {
            const lines = this._allLines();
            const pages = Math.max(1, Math.ceil(lines.length / PAGE));
            if (this._page >= pages) this._page = pages - 1;
            if (this._page < 0) this._page = 0;
            const body = lines.slice(this._page * PAGE, this._page * PAGE + PAGE)
                .map((l) => logic.trunc(l, 72)).join('\n');
            this._write(C.status,
                logic.statusLine(this._dbg, this._page + 1, pages) + '\n' + body);
            this._write(C.prev, 'Prev');
            this._write(C.next, 'Next');
        } catch (e) { try { logger.warn('render: ' + e.message); } catch (e2) {} }
    }

    _write(name, text) {
        const comp = this._components[name];
        if (!comp) return;
        try {
            Promise.resolve(comp.setValue(0, 'Text', text, 'Text'))
                .catch((err) => { try { logger.warn('write ' + name + ' failed: ' + (err && err.message)); } catch (e) {} });
        } catch (err) {
            try { logger.warn('write ' + name + ' threw: ' + (err && err.message)); } catch (e) {}
        }
    }

    _stop(reason) {
        if (this._stopping) return this._stopping;
        try { logger.info('probe shutting down (' + reason + ')'); } catch (e) {}
        this._stopping = Promise.resolve()
            .then(() => this.destroyBundles().catch((err) => logger.info('destroyBundles: ' + (err && err.message))))
            .then(() => process.exit(0));
        return this._stopping;
    }
}

try {
    app = new Probe();
    app.start().catch((err) => fatal(err, 'start'));
} catch (err) {
    fatal(err, 'construct');
}
