'use strict';
/**
 * Runs src/probe.js on the desktop against a stand-in for the oap-sdk,
 * the ID7 HMI (built from this app's uiDescription.json), and a fake
 * /etc/oap/someip/someip-interfaces.json. Checks the DEBUG page, status
 * line, and Prev/Next paging. It is NOT BMW's SDK: it checks logic and
 * screen names, not how the real HMI behaves.
 *
 *   node tools/sim.js                 catalog read succeeds
 *   PROBE_SIM_FAIL=1 node tools/sim.js  catalog file missing (ENOENT page)
 */
const fs = require('fs');
const path = require('path');
const EventEmitter = require('events');
const Module = require('module');

const APP = path.join(__dirname, '..');
const FAIL = process.env.PROBE_SIM_FAIL === '1';
const manifest = JSON.parse(fs.readFileSync(path.join(APP, 'mgu-app.json'), 'utf8'));
const pkgDir = path.join(APP, manifest.tree);
const appDescription = JSON.parse(fs.readFileSync(path.join(pkgDir, 'rhmiData', 'application.json'), 'utf8'));
const ui = JSON.parse(fs.readFileSync(path.join(pkgDir, 'rhmiData', 'uiDescriptions', 'ID7', 'uiDescription.json'), 'utf8'));
const texts = JSON.parse(fs.readFileSync(path.join(pkgDir, 'rhmiData', 'variantGroups', 'Common', 'texts', 'en_GB.json'), 'utf8'));

const problems = [];
const log = [];
const logger = {
    info: (m) => log.push('info  ' + m),
    warn: (m) => log.push('warn  ' + m),
    error: (m) => { log.push('error ' + m); problems.push(m); },
    debug: () => {}
};

/* ---- HMI stand-in ---- */
const byName = {};
const shown = {};
Object.keys(ui.containers).forEach((cid) => {
    const c = ui.containers[cid];
    const state = new EventEmitter();
    state.getId = () => Number(cid);
    state.name = c.name;
    byName[c.name] = state;
    Object.keys(c.components).forEach((id) => {
        const desc = c.components[id];
        const comp = new EventEmitter();
        const row = desc.rows[0] || {};
        comp.getId = () => Number(id);
        shown[desc.name] = {};
        Object.keys(row).forEach((cell) => {
            const v = row[cell];
            if (v.type === 'StringId') shown[desc.name][cell] = texts[v.value];
            else if (v.type === 'Text') shown[desc.name][cell] = v.value;
        });
        comp.setValue = (r, cell, value) => {
            if (r !== 0) return Promise.reject(new Error('row ' + r + ': one row only'));
            if (!Object.prototype.hasOwnProperty.call(row, cell)) {
                return Promise.reject(new Error(desc.name + ' has no cell ' + cell));
            }
            shown[desc.name][cell] = value;
            return Promise.resolve();
        };
        byName[desc.name] = comp;
    });
});
const rhmi = new EventEmitter();
const entryStates = {};
rhmi.getByName = (name) => byName[name] || null;
rhmi.mapEntryState = (uuid, state) => { entryStates[uuid] = state; return Promise.resolve(); };
rhmi.openEntryState = (uuid) => {
    const state = entryStates[uuid];
    if (!state) return Promise.reject(new Error('no state mapped to ' + uuid));
    state.emit('visible', { visible: true });
    return Promise.resolve();
};

/* ---- oap-sdk + fs stand-ins ---- */
let availability = null;
let initializedCalled = false;
class OnlineApp extends EventEmitter {
    constructor() {
        super();
        this.rhmiApplication = rhmi;
        this.appDescription = appDescription;
        this.startReason = 'ENTRY_POINT';
    }
    start() { setImmediate(() => this.emit('initialized')); return Promise.resolve(); }
    initialized() { initializedCalled = true; return Promise.resolve(); }
    getAppId() { return manifest.id; }
    registerActive() {}
    getLastExecutedEntryPointUuid() { return appDescription.application.entryPoints[0].uuid; }
    destroyBundles() { return Promise.resolve(); }
    getEntryPoints() {
        return appDescription.application.entryPoints.map((d) => ({
            getDescription: () => d,
            init: () => Promise.resolve(),
            setAvailability: (s) => { availability = s; return Promise.resolve(); }
        }));
    }
}
const sample = JSON.stringify({
    interfaces: {
        'de.bmw.example.MessageAccess': { methods: ['getMessages'] },
        'de.bmw.example.CarPlayManager': { attributes: ['projectedGuidanceActive'] },
        'de.bmw.body.Light': {}
    },
    instanceIDs: { 'de.bmw.example.MessageAccess': { '1': {} } }
});
const fakeFs = {
    stat: (p, cb) => setImmediate(() => FAIL ?
        cb(Object.assign(new Error("ENOENT: no such file, stat '" + p + "'"), { code: 'ENOENT' })) :
        cb(null, { size: sample.length })),
    readFile: (p, enc, cb) => setImmediate(() => cb(null, sample))
};
const stubs = {
    'oap-sdk/src/core/OnlineApp.js': OnlineApp,
    'oap-sdk/src/logging/logging': { getSDKLogger: () => logger },
    fs: fakeFs
};
const load = Module._load;
Module._load = function (request) {
    if (Object.prototype.hasOwnProperty.call(stubs, request)) return stubs[request];
    if (/^oap-sdk/.test(request)) throw new Error('sim has no stand-in for ' + request);
    return load.apply(this, arguments);
};

/* ---- run ---- */
const settle = () => new Promise((r) => setTimeout(r, 120));
const text = (name) => (shown[name] || {}).Text;
const page = (title) => {
    console.log('  ' + title);
    console.log('    status   ' + JSON.stringify(text('catalogprobeStatus')));
};
const expectContains = (name, needle) => {
    const got = text(name) || '';
    if (got.indexOf(needle) < 0) problems.push(name + ' is ' + JSON.stringify(got) + ', expected to contain ' + JSON.stringify(needle));
};
let pressAt = 0;
const press = (name) => {
    // probe dedupes presses within 400ms of wall time; sim presses are
    // sequential user actions, so wait past the window in real time.
    return new Promise((r) => setTimeout(r, 450)).then(() => {
        byName[name].emit('action', { row: 0 });
        return settle();
    });
};

console.log(manifest.id + '@' + manifest.version + ' sim ID7' + (FAIL ? ' (missing catalog)' : ''));
require(path.join(APP, manifest.modules[0]));
settle()
    .then(() => {
        if (!initializedCalled) problems.push('initialized() never called');
        if (availability !== 'ENABLED') problems.push('tile is ' + availability + ', not ENABLED');
        page('after start (DEBUG page)');
        expectContains('catalogprobeStatus', 'Probe ' + manifest.version);
        expectContains('catalogprobeStatus', 'DEBUG v' + manifest.version);
        expectContains('catalogprobeStatus', 'reached: entry');
        expectContains('catalogprobeStatus', 'someip-interfaces.json');
        if (FAIL) {
            expectContains('catalogprobeStatus', 'ERROR ENOENT');
            return press('catalogprobeNext').then(() => {
                page('after Next (error detail)');
                expectContains('catalogprobeStatus', 'error code=ENOENT');
            });
        }
        expectContains('catalogprobeStatus', 'step=matches');
        expectContains('catalogprobeStatus', '3 ifaces, 2 matches');
        return press('catalogprobeNext').then(() => {
            page('after Next (debug detail)');
            expectContains('catalogprobeStatus', 'page 2/');
            expectContains('catalogprobeStatus', 'total=3 matches=2');
            expectContains('catalogprobeStatus', 'error: none');
            return press('catalogprobeNext');
        }).then(() => {
            page('after Next (results)');
            expectContains('catalogprobeStatus', 'page 3/');
            expectContains('catalogprobeStatus', 'CarPlayManager');
            return press('catalogprobePrev');
        }).then(() => press('catalogprobePrev')).then(() => {
            page('after Prev x2 (DEBUG page again)');
            expectContains('catalogprobeStatus', 'page 1/');
            expectContains('catalogprobeStatus', 'DEBUG');
        });
    })
    .then(() => {
        if (problems.length) {
            console.log(log.map((l) => '    ' + l).join('\n'));
            console.error(problems.map((p) => '  FAIL ' + p).join('\n'));
            process.exitCode = 1;
        } else {
            console.log('  ok');
        }
    })
    .catch((e) => { console.error('  FAIL sim threw: ' + e.stack); process.exitCode = 1; });
