'use strict';
/**
 * Catalog Probe 0.1.4: read-only diagnostic, hello-shaped.
 * 0.1.0-0.1.3 black screened in car. 0.1.4 removes every difference
 * from the daniel_hello starter that is not needed: single module
 * (logic inlined, no second linked module), no process.on handlers,
 * empty config/base.json, working-app limits, ID7 and ID8 screens,
 * fresh UUIDs, new loggingId. Flow follows hello.js exactly:
 * initialized -> setup -> register entry -> initialized() -> render
 * -> open last entry. Catalog read starts after the page opens.
 * Node 8 only.
 */
const OnlineApp = require('oap-sdk/src/core/OnlineApp.js');
const logging = require('oap-sdk/src/logging/logging');
const fs = require('fs');

const logger = logging.getSDKLogger();
const VERSION = '0.1.4';
const CATALOG_PATH = '/etc/oap/someip/someip-interfaces.json';
const MAIN = 'ST_Catalogprobe_Main';
const C = { status: 'catalogprobeStatus', prev: 'catalogprobePrev', next: 'catalogprobeNext' };
const ID8_MARKER = 'catalogprobeHmiID8';
const BUTTON_CELL = { ID7: 'Text', ID8: 'PrimaryText' };
const FOREGROUND_REASONS = ['ENTRY_POINT', 'LUM', 'BOOKMARK', 'START_WIDGET', 'TRIGGER_HMI', 'SPEECH_COMMAND'];
const PRESS_DEDUPE_MS = 400;
const PAGE = 3;

function isTrue(raw) { return raw === true || raw === 'true' || raw === 1 || raw === '1'; }
function pad2(n) { return (n < 10 ? '0' : '') + n; }
function nowText() {
    var d = new Date();
    return pad2(d.getHours()) + ':' + pad2(d.getMinutes()) + ':' + pad2(d.getSeconds());
}
function errInfo(err) {
    if (!err) return { code: '-', message: 'unknown error', stack: '' };
    return { code: err.code || err.name || '-',
        message: trunc(err.message || String(err), 160),
        stack: trunc(err.stack || '', 220) };
}

var KEYWORDS = ['message','sms','telephony','phone','notification','carplay','bluetooth','communication','office'];
function matches(name) {
    var n = String(name).toLowerCase();
    for (var i = 0; i < KEYWORDS.length; i++) {
        if (n.indexOf(KEYWORDS[i]) >= 0) return true;
    }
    // MAP as a word segment only, avoid matching "map" inside other words badly:
    // interface names are dotted/camelCase; check .map / Map segment
    if (/(^|[._])map([._]|$)/i.test(name) || /MessageAccess/.test(name)) return true;
    return false;
}
function namesOf(x) {
    if (!x) return [];
    if (Array.isArray(x)) return x.map(function(e){ return e && typeof e==='object' ? e.name : e; }).filter(Boolean);
    return Object.keys(x);
}
function probeCatalog(db) {
    var ifs = (db && db.interfaces) || {};
    var ids = (db && db.instanceIDs) || {};
    var all = Object.keys(ifs).sort();
    var hits = all.filter(matches);
    var lines = [];
    hits.forEach(function(name){
        var t = ifs[name] || {};
        var inst = Object.keys(ids[name] || {}).join(',');
        lines.push(name);
        var detail = [];
        var attrs = namesOf(t.attributes || t.fields || t.properties);
        var methods = namesOf(t.methods);
        var events = namesOf(t.events || t.broadcasts);
        if (attrs.length) detail.push('attr: ' + attrs.join(' '));
        if (methods.length) detail.push('meth: ' + methods.join(' '));
        if (events.length) detail.push('evt: ' + events.join(' '));
        if (inst) detail.push('inst: ' + inst);
        if (detail.length) lines.push('  ' + detail.join(' | '));
    });
    return { total: all.length, hits: hits, lines: lines };
}

/* ---- on-screen debug formatting (ASCII only, each line <= 90 chars) ---- */
function ascii(s) {
    return String(s === undefined || s === null ? '' : s).replace(/[\r\n\t]/g, ' ').replace(/[^\x20-\x7E]/g, '?');
}
function trunc(s, n) {
    s = ascii(s).replace(/\s+/g, ' ');
    return s.length > n ? s.slice(0, n - 3) + '...' : s;
}
/* Split text into at most maxLines lines of at most width chars. */
function wrap(s, width, maxLines) {
    var text = ascii(s).replace(/\s+/g, ' ').replace(/^ | $/g, '');
    var out = [];
    while (text.length && out.length < maxLines) {
        if (text.length <= width) { out.push(text); break; }
        if (out.length === maxLines - 1) { out.push(trunc(text, width)); break; }
        out.push(text.slice(0, width));
        text = text.slice(width);
    }
    return out;
}
function num(v) { return (v === undefined || v === null || v === '') ? '-' : String(v); }
/*
 * state: {version, step, reached[], path, size, chars, total, matchCount,
 *         time, error} where error is null or {code, message, stack}.
 * Returns exactly 8 lines: one full debug page. Results follow on later
 * pages, so page 1 is always the photograph-this debug page.
 */
function debugLines(state) {
    var s = state || {};
    var err = s.error || null;
    var lines = [];
    lines.push(trunc('DEBUG v' + num(s.version) + ' step=' + num(s.step) +
        ' time=' + num(s.time), 90));
    lines.push(trunc('reached: ' + ((s.reached && s.reached.length) ?
        s.reached.join('>') : '-'), 90));
    lines.push(trunc('path: ' + num(s.path), 90));
    lines.push(trunc('size=' + num(s.size) + ' chars=' + num(s.chars) +
        ' total=' + num(s.total) + ' matches=' + num(s.matchCount), 90));
    if (!err) {
        lines.push('error: none');
        lines.push(s.step === 'matches' ?
            'OK. Press Next for matching interfaces.' :
            'Working... if this page stops changing, photograph it.');
        lines.push('Prev/Next page through debug + results.');
        lines.push('Uninstall Catalog Probe when done.');
    } else {
        lines.push(trunc('error code=' + num(err.code) + ' ' + num(err.message), 90));
        var stack = wrap(err.stack || err.message || '', 90, 3);
        for (var i = 0; i < 3; i++) lines.push(stack[i] || '');
    }
    return lines.slice(0, 8);
}
function statusLine(state, page, pages) {
    var s = state || {};
    var head = 'Probe ' + num(s.version) + ' step=' + num(s.step);
    if (s.error) head += ' ERROR ' + num(s.error.code);
    else if (s.total !== undefined && s.total !== null) {
        head += ' ' + s.total + ' ifaces, ' + num(s.matchCount) + ' matches';
    }
    return trunc(head + '  page ' + page + '/' + pages, 90);
}

class Probe extends OnlineApp {
    constructor() {
        super();
        this._page = 0;
        this._resultLines = [];
        this._hmi = 'ID7';
        this._main = null;
        this._components = {};
        this._actionById = {};
        this._lastPress = {};
        this._stopping = null;
        this._reading = false;
        this._dbg = { version: VERSION, step: 'entry', reached: ['entry'],
            path: CATALOG_PATH, size: null, chars: null, total: null,
            matchCount: null, time: nowText(), error: null };

        this.on('initialized', () => {
            this._step('initialized');
            this._setup().catch((err) => this._fail(err, 'setup'));
        });
        this.on('shutdown', (reason) => this._stop(reason));
        this.on('error', (err) => logger.warn('OnlineApp error: ' + (err && err.message)));
        this.on('entryPointExecute', (uuid) => this._open(uuid));
    }

    _step(step) {
        this._dbg.step = step;
        if (this._dbg.reached.indexOf(step) < 0) this._dbg.reached.push(step);
        this._dbg.time = nowText();
        this._render();
    }

    _fail(err, where) {
        try {
            this._dbg.error = errInfo(err);
            if (where && this._dbg.reached.indexOf(where) < 0) this._dbg.reached.push(where);
            this._dbg.time = nowText();
            this._page = 0;
            logger.warn('probe failed at ' + this._dbg.step + ': ' + this._dbg.error.message);
            this._render();
        } catch (e) { try { logger.error('fail render: ' + e.message); } catch (e2) {} }
    }

    _setup() {
        logger.info('probe ' + this.getAppId() + ' ' + VERSION + ' starting');
        if (!this.rhmiApplication) {
            return this.initialized();
        }
        const rhmi = this.rhmiApplication;
        this._main = rhmi.getByName(MAIN);
        if (!this._main) {
            return Promise.reject(new Error('uiDescription has no ' + MAIN));
        }
        this._hmi = rhmi.getByName(ID8_MARKER) ? 'ID8' : 'ID7';
        Object.keys(C).forEach((key) => {
            const name = C[key];
            this._components[name] = rhmi.getByName(name);
            if (!this._components[name]) logger.warn(name + ' not found in uiDescription');
        });
        this._bind(C.prev, () => { if (this._page > 0) this._page--; this._render(); });
        this._bind(C.next, () => {
            if ((this._page + 1) * PAGE < this._allLines().length) this._page++;
            this._render();
        });
        rhmi.on('userEvent', (ev) => {
            const entry = ev && ev.eventType === 'ACTION' && this._actionById[Number(ev.sourceId)];
            if (entry) this._press(entry.name, entry.handler);
        });
        rhmi.on('restoreHmi', () => this._render());
        this._main.on('visible', (ev) => {
            if (isTrue(ev && ev.visible)) this._render();
        });
        this._step('ui');
        const foreground = this._startedForeground();
        return this._registerEntryPoint()
            .then(() => {
                this._step('entry-reg');
                if (foreground) this.registerActive();
                return this.initialized();
            })
            .then(() => {
                this._render();
                const last = this.getLastExecutedEntryPointUuid && this.getLastExecutedEntryPointUuid();
                return last ? this._open(last) : undefined;
            });
    }

    _startedForeground() {
        const data = this.getVisibilityData && this.getVisibilityData();
        const reason = (data && data.reason) || this.startReason;
        return FOREGROUND_REASONS.indexOf(reason) >= 0;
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
        return Promise.resolve(this.rhmiApplication.openEntryState(uuid))
            .then(() => { this._step('ui-open'); this._readCatalog(); })
            .catch((err) => this._fail(err, 'open-failed'));
    }

    _readCatalog() {
        if (this._reading || this._stopping) return;
        this._reading = true;
        const self = this;
        this._dbg.error = null;
        this._step('stat');
        fs.stat(CATALOG_PATH, function (statErr, st) {
            if (statErr) { self._reading = false; self._fail(statErr, 'stat-failed'); return; }
            self._dbg.size = st && st.size;
            self._step('read');
            fs.readFile(CATALOG_PATH, 'utf8', function (err, txt) {
                if (err) { self._reading = false; self._fail(err, 'read-failed'); return; }
                self._dbg.chars = txt ? txt.length : 0;
                self._step('parse');
                setTimeout(function () {
                    try {
                        const db = JSON.parse(txt);
                        txt = null;
                        const r = probeCatalog(db);
                        self._dbg.total = r.total;
                        self._dbg.matchCount = r.hits.length;
                        self._resultLines = r.lines.length ? r.lines : ['No matching interfaces.'];
                        self._reading = false;
                        self._page = 0;
                        self._step('matches');
                    } catch (e) {
                        self._reading = false;
                        self._fail(e, 'parse-failed');
                    }
                }, 50);
            });
        });
    }

    _bind(name, handler) {
        const comp = this._components[name];
        if (!comp) return;
        try { this._actionById[Number(comp.getId())] = { name: name, handler: handler }; } catch (e) {}
        comp.on('action', () => this._press(name, handler));
    }

    _press(name, handler) {
        const now = Date.now();
        if (now - (this._lastPress[name] || 0) < PRESS_DEDUPE_MS) return;
        this._lastPress[name] = now;
        try { handler(); } catch (err) { this._fail(err, 'press-' + name); }
    }

    _allLines() { return debugLines(this._dbg).concat(this._resultLines); }

    _render() {
        try {
            const lines = this._allLines();
            const pages = Math.max(1, Math.ceil(lines.length / PAGE));
            if (this._page >= pages) this._page = pages - 1;
            if (this._page < 0) this._page = 0;
            const body = lines.slice(this._page * PAGE, this._page * PAGE + PAGE)
                .map((l) => trunc(l, 60)).join('\n');
            this._write(C.status, 'Text',
                trunc(statusLine(this._dbg, this._page + 1, pages), 60) + '\n' + body);
            this._write(C.prev, BUTTON_CELL[this._hmi], 'Prev');
            this._write(C.next, BUTTON_CELL[this._hmi], 'Next');
        } catch (e) { try { logger.warn('render: ' + e.message); } catch (e2) {} }
    }

    _write(name, cell, text) {
        const comp = this._components[name];
        if (!comp) return;
        Promise.resolve(comp.setValue(0, cell, text, 'Text'))
            .catch((err) => logger.warn('write ' + name + ' failed: ' + (err && err.message)));
    }

    _stop(reason) {
        if (this._stopping) return this._stopping;
        logger.info('probe shutting down (' + reason + ')');
        this._stopping = Promise.resolve()
            .then(() => this.destroyBundles().catch((err) => logger.info('destroyBundles: ' + (err && err.message))))
            .then(() => process.exit(0));
        return this._stopping;
    }
}

const app = new Probe();
app.start().catch((err) => {
    logger.error('probe failed to start: ' + (err && err.message));
});
