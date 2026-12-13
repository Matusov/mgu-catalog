'use strict';
/**
 * Catalog Probe: read-only diagnostic. Reads the head unit SOME/IP
 * catalog /etc/oap/someip/someip-interfaces.json and lists interface
 * names matching message/sms/telephony/phone/notification/carplay/
 * bluetooth/communication/office/map. No internet, no writes, no
 * vehicle signals declared. Based on DanielZagaynov daniel_hello
 * starter (MIT) and Alvis1337/mgu-ethanol catalogRows pattern.
 * Node 8 only.
 */
const fs = require('fs');
const OnlineApp = require('oap-sdk/src/core/OnlineApp.js');
const logging = require('oap-sdk/src/logging/logging');
const logic = require('./probe_logic.js');

const logger = logging.getSDKLogger();
const MAIN = 'ST_Probe_Main';
const PAGE = 8;
const C = { status: 'probeStatus', prev: 'probePrev', next: 'probeNext' };
for (let i = 0; i < PAGE; i++) C['line' + i] = 'probeLine' + i;
const FOREGROUND_REASONS = ['ENTRY_POINT', 'LUM', 'BOOKMARK', 'START_WIDGET', 'TRIGGER_HMI', 'SPEECH_COMMAND'];
const PRESS_DEDUPE_MS = 400;

function isTrue(raw) { return raw === true || raw === 'true' || raw === 1 || raw === '1'; }
function trunc(s, n) { s = String(s).replace(/[^\x20-\x7E]/g, '?'); return s.length > n ? s.slice(0, n - 3) + '...' : s; }

class Probe extends OnlineApp {
    constructor() {
        super();
        this._page = 0;
        this._lines = ['Reading catalog...'];
        this._summary = 'Catalog Probe';
        this._main = null;
        this._components = {};
        this._actionById = {};
        this._lastPress = {};
        this._stopping = null;
        this.on('initialized', () => {
            this._setup().catch((err) => logger.error(`probe init failed: ${err && err.message}`));
        });
        this.on('shutdown', (reason) => this._stop(reason));
        this.on('error', (err) => logger.warn(`OnlineApp error: ${err && err.message}`));
        this.on('entryPointExecute', (uuid) => this._open(uuid));
    }

    _readCatalog() {
        var self = this;
        var file = '/etc/oap/someip/someip-interfaces.json';
        this._summary = 'Catalog Probe 0.1.1';
        this._lines = ['Reading catalog file...', file];
        this._page = 0;
        this._render();
        fs.stat(file, function (statErr, st) {
            if (statErr) { self._readFailed(statErr, file); return; }
            self._lines = ['Reading ' + Math.round(st.size / 1024) + ' KB catalog...', file];
            self._render();
            fs.readFile(file, 'utf8', function (err, txt) {
                if (err) { self._readFailed(err, file); return; }
                self._lines = ['Parsing catalog...', txt.length + ' characters'];
                self._render();
                setTimeout(function () {
                    try {
                        var db = JSON.parse(txt);
                        txt = null;
                        var r = logic.probeCatalog(db);
                        self._summary = r.total + ' interfaces, ' + r.hits.length + ' matches';
                        self._lines = r.lines.length ? r.lines : ['No matching interfaces found.'];
                        logger.info('probe: ' + self._summary);
                    } catch (e) {
                        self._readFailed(e, file);
                        return;
                    }
                    self._page = 0;
                    self._render();
                }, 50);
            });
        });
    }

    _readFailed(err, file) {
        this._summary = 'Cannot read catalog';
        this._lines = [String((err && err.message) || err), file,
            'Probe 0.1.1 reached the screen.', 'Photograph this page.'];
        this._page = 0;
        logger.warn('probe read failed: ' + (err && err.message));
        this._render();
    }

    _setup() {
        logger.info(`probe ${this.getAppId()} starting`);
        this._summary = 'Catalog Probe 0.1.1';
        this._lines = ['Loading...', 'UI is up. Reading catalog next.'];
        if (!this.rhmiApplication) return this.initialized();
        const rhmi = this.rhmiApplication;
        this._main = rhmi.getByName(MAIN);
        if (!this._main) return Promise.reject(new Error(`uiDescription has no ${MAIN}`));
        Object.keys(C).forEach((key) => {
            const name = C[key];
            this._components[name] = rhmi.getByName(name);
            if (!this._components[name]) logger.warn(`${name} not found in uiDescription`);
        });
        this._bind(C.prev, () => { if (this._page > 0) this._page--; this._render(); });
        this._bind(C.next, () => {
            if ((this._page + 1) * PAGE < this._lines.length) this._page++;
            this._render();
        });
        rhmi.on('userEvent', (ev) => {
            const entry = ev && ev.eventType === 'ACTION' && this._actionById[Number(ev.sourceId)];
            if (entry) this._press(entry.name, entry.handler);
        });
        rhmi.on('restoreHmi', () => this._render());
        this._main.on('visible', (ev) => { if (isTrue(ev && ev.visible)) this._render(); });
        const foreground = this._startedForeground();
        return this._registerEntryPoint()
            .then(() => { if (foreground) this.registerActive(); return this.initialized(); })
            .then(() => {
                this._render();
                const last = this.getLastExecutedEntryPointUuid && this.getLastExecutedEntryPointUuid();
                const opened = last ? this._open(last) : Promise.resolve();
                return opened.then(() => { this._readCatalog(); });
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
            .then(() => logger.info(`entry point ${description.name} ENABLED`));
    }

    _open(uuid) {
        if (this._stopping || !this.rhmiApplication || !uuid) return Promise.resolve();
        this._render();
        return Promise.resolve(this.rhmiApplication.openEntryState(uuid))
            .catch((err) => logger.warn(`openEntryState failed: ${err && err.message}`));
    }

    _bind(name, handler) {
        const comp = this._components[name];
        if (!comp) return;
        try { this._actionById[Number(comp.getId())] = { name, handler }; } catch (e) {}
        comp.on('action', () => this._press(name, handler));
    }

    _press(name, handler) {
        const now = Date.now();
        if (now - (this._lastPress[name] || 0) < PRESS_DEDUPE_MS) return;
        this._lastPress[name] = now;
        try { handler(); } catch (err) { logger.warn(`${name} failed: ${err && err.message}`); }
    }

    _render() {
        const pages = Math.max(1, Math.ceil(this._lines.length / PAGE));
        this._write(C.status, trunc(this._summary + '  page ' + (this._page + 1) + '/' + pages, 90));
        for (let i = 0; i < PAGE; i++) {
            const line = this._lines[this._page * PAGE + i] || '';
            this._write(C['line' + i], trunc(line, 90));
        }
        this._write(C.prev, 'Prev');
        this._write(C.next, 'Next');
    }

    _write(name, text) {
        const comp = this._components[name];
        if (!comp) return;
        Promise.resolve(comp.setValue(0, 'Text', text, 'Text'))
            .catch((err) => logger.warn(`write ${name} failed: ${err && err.message}`));
    }

    _stop(reason) {
        if (this._stopping) return this._stopping;
        logger.info(`probe shutting down (${reason})`);
        this._stopping = Promise.resolve()
            .then(() => this.destroyBundles().catch((err) => logger.info(`destroyBundles: ${err && err.message}`)))
            .then(() => process.exit(0));
        return this._stopping;
    }
}

const app = new Probe();
app.start().catch((err) => {
    logger.error(`probe failed to start: ${err && err.message}`);
});
