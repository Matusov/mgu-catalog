'use strict';
/* uds-v12.js - Read-only UDS 12V battery voltage reader for X7 AI 0.4.10.
 *
 * Strictly adapted from vendor readonly-diag.js / diag.js / condition.js /
 * dids.js and id7_cockpit_plus/app.json config.dids.dme.v12:
 *   - DME 0x12: 0x22 F442 (2 bytes * 0.001 V, range 5..18 V)
 *   - SME 0x07: 0x22 F442 (fallback)
 *   - DME 0x12: OBD 0x01 0x42 (fallback)
 *
 * Safety invariants:
 *   - ONLY 0x22 F442 (physical) and 0x01 0x42 (physical) allowed.
 *   - NEVER 0x14, 0x2E, 0x27, 0x10, 0x11, 0x28, 0x2C, 0x2F, 0x31, 0x34-37, 0x3E, 0x85.
 *   - Sleep-guarded via VehicleCondition (pauses when state 1..3 locked/asleep).
 *   - Minimum poll interval: 30 seconds (V12_MIN_POLL_MS = 30000).
 *   - Contention note: AlexCluster+ also polls DME 0x12 via TASU; keep interval >= 30s
 *     and poll only when Signals/Faults open, capture battery preset active, or probe requested.
 *   - Strict Node 8 syntax only (no optional chaining, no object spread, no optional catch binding).
 */

var TASU_IFACE = 'com.harman.infotainment.systemfunctions.tasu.tasu.InternalTasu';
var TASU_INSTANCE = 'SystemFunctionsInternalTasuInst1';
var TESTER_ADDR = 0xF2;
var DME_ECU = 0x12; // 18
var SME_ECU = 0x07; // 7
var V12_MIN_POLL_MS = 30000;
var V12_MIN_VALID = 5;
var V12_MAX_VALID = 18;
var PARKED_GRACE_MS = 60000;

var ALLOWED_READ_SIDS = { 0x22: 'ReadDataByIdentifier', 0x01: 'OBD current data' };

var NRC_TEXT = {
    0x10: 'general reject',
    0x11: 'service not supported',
    0x12: 'sub-function not supported',
    0x13: 'bad length',
    0x21: 'busy',
    0x22: 'conditions not correct',
    0x31: 'out of range',
    0x33: 'security access denied',
    0x78: 'pending'
};

var CONTENTION_NOTE = 'Shares InternalTasu with AlexCluster+ (DME 0x12); throttled >=30s, sleep-guarded';

function isByte(b) {
    return typeof b === 'number' && Math.floor(b) === b && b >= 0 && b <= 0xFF;
}

function hex2(n) {
    var s = (n & 0xFF).toString(16).toUpperCase();
    return s.length < 2 ? '0' + s : s;
}

function toBytes(b) {
    if (!b) return [];
    if (Buffer.isBuffer(b) || b instanceof Uint8Array) return Array.prototype.slice.call(b);
    if (Array.isArray(b)) return b.slice();
    if (b.data) return toBytes(b.data);
    if (typeof b === 'object' && typeof b.length === 'number') return Array.prototype.slice.call(b);
    return [];
}

/** Strict allowlist gate matching readonly-diag.js + X7 AI 0.4.1 F442-only rule. */
function checkReadOnlyRequest(target, sid, data, functional) {
    if (functional) throw new Error('read-only: functional requests blocked');
    if (!Array.isArray(data) || !data.every(isByte)) throw new Error('read-only: bad request bytes');
    if (!isByte(sid) || !ALLOWED_READ_SIDS[sid]) {
        throw new Error('read-only: service 0x' + hex2(sid || 0) + ' is not allowed');
    }
    if (!isByte(target) || target === 0xDF) {
        throw new Error('read-only: bad target address 0x' + hex2(target || 0));
    }
    if (sid === 0x22) {
        if (data.length !== 2 || data[0] !== 0xF4 || data[1] !== 0x42) {
            throw new Error('read-only: only DID F442 is allowed');
        }
    } else if (sid === 0x01) {
        if (data.length !== 1 || data[0] !== 0x42) {
            throw new Error('read-only: only OBD PID 42 is allowed');
        }
    }
}

function buildV12Candidates() {
    return [
        { label: 'DME F442', ecu: DME_ECU, sid: 0x22, data: [0xF4, 0x42], timeoutMs: 1200 },
        { label: 'SME F442', ecu: SME_ECU, sid: 0x22, data: [0xF4, 0x42], timeoutMs: 1200 },
        { label: 'DME OBD 01 42', ecu: DME_ECU, sid: 0x01, data: [0x42], timeoutMs: 1200 }
    ];
}

function buildTasuRequest(target, sid, data) {
    checkReadOnlyRequest(target, sid, data, false);
    return {
        sourceAddress: TESTER_ADDR,
        targetAddress: target,
        serviceID: sid,
        subroutineID: 0,
        udsDataLength: data.length,
        udsData: Buffer.from(data),
        deadlockTime: 0
    };
}

/** Parse InternalTasu sendTasuResponse frame (9-byte header: [2]=0x7F reject, [6]=ecu, [9..]=UDS). */
function parseTasuFrame(v) {
    var err = v && v.errorCode;
    if (err !== undefined && err !== 'NO_ERROR' && err !== 0) {
        return { ok: false, error: 'tasu:' + String(err) };
    }
    var b = toBytes(v && (v.udsResponse !== undefined ? v.udsResponse : v));
    if (b.length >= 5 && b[2] === 0x7F) {
        return { ok: false, error: 'transport_reject:0x' + hex2(b[4]) };
    }
    if (b.length < 10) {
        return { ok: false, error: 'short_frame' };
    }
    return { ok: true, ecu: b[6], uds: b.slice(9) };
}

/** Parse a UDS reply for candidate (62 F4 42 <hi> <lo> or 41 42 <hi> <lo>). */
function parseV12Reply(uds, candidate) {
    var bytes = toBytes(uds);
    if (!bytes.length) return { ok: false, voltage: null, reason: 'no_reply' };
    if (bytes[0] === 0x7F) {
        var nrc = bytes[2];
        var label = NRC_TEXT[nrc] ? (' ' + NRC_TEXT[nrc]) : '';
        return { ok: false, voltage: null, reason: 'NRC 0x' + hex2(nrc || 0) + label, nrc: nrc };
    }
    var isObd = candidate && candidate.sid === 0x01;
    var at = isObd ? 2 : 3;
    if (isObd) {
        if (bytes[0] !== 0x41 || bytes[1] !== 0x42) return { ok: false, voltage: null, reason: 'unexpected_pid' };
    } else {
        if (bytes[0] !== 0x62 || bytes[1] !== 0xF4 || bytes[2] !== 0x42) {
            return { ok: false, voltage: null, reason: 'unexpected_did' };
        }
    }
    if (bytes.length < at + 2) return { ok: false, voltage: null, reason: 'reply_too_short' };
    var raw = bytes[at] * 256 + bytes[at + 1];
    var volts = Math.round((raw * 0.001) * 100) / 100;
    if (!isFinite(volts) || volts < V12_MIN_VALID || volts > V12_MAX_VALID) {
        return { ok: false, voltage: null, reason: 'out_of_range' };
    }
    return { ok: true, voltage: volts, raw: raw, reason: null };
}

var CONDITION_MAP = {
    PARKEN_BN_NIO: 1,
    PARKEN_BN_IO: 2,
    STANDFUNKTIONEN_KUNDE_NICHT_IM_FZG: 3,
    WOHNEN: 5,
    PRUEFEN_ANALYSE_DIAGNOSE: 7,
    FAHRBEREITSCHAFT_HERSTELLEN: 8,
    FAHREN: 10,
    FAHRBEREITSCHAFT_BEENDEN: 12
};

function parseConditionCode(v) {
    var raw = (v && typeof v === 'object') ? v.statusConditionVehicle : v;
    var n = typeof raw === 'number' ? raw : CONDITION_MAP[raw];
    return (typeof n === 'number' && isFinite(n) && n >= 1 && n <= 12) ? n : undefined;
}

function createSleepGuard() {
    var state = {
        code: undefined,
        parkedSince: 0
    };
    return {
        update: function (v, nowMs) {
            var n = parseConditionCode(v);
            if (n === undefined) return state.code;
            var now = (typeof nowMs === 'number' && isFinite(nowMs)) ? nowMs : Date.now();
            state.code = n;
            if (n <= 3) {
                if (!state.parkedSince) state.parkedSince = now;
            } else {
                state.parkedSince = 0;
            }
            return n;
        },
        isLockedOrAsleep: function () {
            return state.code !== undefined && state.code <= 3;
        },
        isParkedPastGrace: function (nowMs) {
            var now = (typeof nowMs === 'number' && isFinite(nowMs)) ? nowMs : Date.now();
            return !!(state.parkedSince && (now - state.parkedSince >= PARKED_GRACE_MS));
        },
        getCode: function () { return state.code; }
    };
}

function V12Reader(opts) {
    var o = opts && typeof opts === 'object' ? opts : {};
    this.signalsApi = o.signalsApi || null;
    this.log = o.log || { info: function () {}, warn: function () {}, error: function () {} };
    this.sleepGuard = o.sleepGuard || createSleepGuard();
    this.pollMs = Math.max(V12_MIN_POLL_MS, Number(o.pollMs) || V12_MIN_POLL_MS);
    this.proxy = null;
    this.available = false;
    this.initDone = false;
    this.inFlight = false;
    this.lastPollTs = 0;
    this.lastResult = { voltage: null, source: null, ts: null, reason: 'not_polled' };
    this._waiters = [];
    this.candidates = buildV12Candidates();
    this.pickIdx = 0;
    this.stats = { sent: 0, replies: 0, missed: 0, blocked: 0, sleepSkipped: 0 };
}

V12Reader.prototype.init = async function () {
    if (this.initDone) return this.available;
    this.initDone = true;
    var api = this.signalsApi;
    if (!api || typeof api.proxy !== 'function' || typeof api.call !== 'function' || typeof api.on !== 'function') {
        this.available = false;
        this.lastResult = { voltage: null, source: null, ts: null, reason: 'tasu_api_unavailable' };
        return false;
    }
    var self = this;
    try {
        this.proxy = await api.proxy(TASU_IFACE, TASU_INSTANCE);
        await api.on(this.proxy, 'sendTasuResponse', function (v) { self._onFrame(v); }, this.log);
        if (typeof api.onAvailable === 'function') {
            await api.onAvailable(this.proxy, function (a) { self.available = !!a; });
        } else {
            this.available = !!this.proxy;
        }
        return this.available;
    } catch (e) {
        this.available = false;
        this.lastResult = {
            voltage: null,
            source: null,
            ts: null,
            reason: 'tasu_init_failed: ' + String(e && e.message || e).slice(0, 60)
        };
        return false;
    }
};

V12Reader.prototype._onFrame = function (v) {
    var frame = parseTasuFrame(v);
    if (!frame.ok) return;
    var kept = [];
    for (var i = 0; i < this._waiters.length; i++) {
        var w = this._waiters[i];
        if (frame.ecu === w.ecu && !w.done) {
            var isPending = frame.uds[0] === 0x7F && frame.uds[2] === 0x78 && frame.uds[1] === w.sid;
            if (isPending) {
                kept.push(w);
                continue;
            }
            var parsed = parseV12Reply(frame.uds, w.candidate);
            if (parsed.ok || (frame.uds[0] === 0x7F && frame.uds[1] === w.sid)) {
                w.done = true;
                clearTimeout(w.timer);
                w.resolve(frame.uds);
                continue;
            }
        }
        kept.push(w);
    }
    this._waiters = kept;
};

V12Reader.prototype._sendCandidate = function (cand) {
    var self = this;
    var req;
    try {
        req = buildTasuRequest(cand.ecu, cand.sid, cand.data);
    } catch (e) {
        self.stats.blocked++;
        return Promise.reject(e);
    }
    return new Promise(function (resolve) {
        var waiter = {
            ecu: cand.ecu,
            sid: cand.sid,
            candidate: cand,
            done: false,
            timer: null,
            resolve: resolve
        };
        waiter.timer = setTimeout(function () {
            if (!waiter.done) {
                waiter.done = true;
                self._waiters = self._waiters.filter(function (x) { return x !== waiter; });
                resolve(null);
            }
        }, cand.timeoutMs || 1200);
        if (waiter.timer && typeof waiter.timer.unref === 'function') waiter.timer.unref();
        self._waiters.push(waiter);
        self.stats.sent++;
        Promise.resolve(self.signalsApi.call(self.proxy, 'sendTasuRequest', req, 4000)).catch(function () {
            if (!waiter.done) {
                waiter.done = true;
                clearTimeout(waiter.timer);
                self._waiters = self._waiters.filter(function (x) { return x !== waiter; });
                resolve(null);
            }
        });
    });
};

V12Reader.prototype.readOnce = async function (nowMs) {
    var now = (typeof nowMs === 'number' && isFinite(nowMs)) ? nowMs : Date.now();
    if (this.inFlight) return this.lastResult;
    if (this.sleepGuard.isLockedOrAsleep()) {
        this.stats.sleepSkipped++;
        this.lastResult = {
            voltage: this.lastResult.voltage,
            source: this.lastResult.source,
            ts: this.lastResult.ts,
            reason: 'sleep_guard_parked'
        };
        return this.lastResult;
    }
    if (!this.initDone) await this.init();
    if (!this.proxy || !this.available) {
        this.lastResult = {
            voltage: null,
            source: null,
            ts: now,
            reason: this.lastResult.reason && this.lastResult.reason !== 'not_polled'
                ? this.lastResult.reason
                : 'tasu_unavailable'
        };
        return this.lastResult;
    }
    this.inFlight = true;
    this.lastPollTs = now;
    try {
        var lastReason = 'no_reply';
        for (var k = 0; k < this.candidates.length; k++) {
            var idx = (this.pickIdx + k) % this.candidates.length;
            var cand = this.candidates[idx];
            var uds = await this._sendCandidate(cand);
            if (!uds) {
                this.stats.missed++;
                lastReason = cand.label + ':no_reply';
                continue;
            }
            var parsed = parseV12Reply(uds, cand);
            if (parsed.ok) {
                this.stats.replies++;
                this.pickIdx = idx;
                this.lastResult = { voltage: parsed.voltage, source: cand.label, ts: Date.now(), reason: null };
                return this.lastResult;
            }
            lastReason = cand.label + ':' + parsed.reason;
        }
        this.lastResult = { voltage: null, source: null, ts: Date.now(), reason: lastReason };
        return this.lastResult;
    } finally {
        this.inFlight = false;
    }
};

V12Reader.prototype.pollIfDue = async function (nowMs, shouldPoll) {
    if (!shouldPoll) return this.lastResult;
    var now = (typeof nowMs === 'number' && isFinite(nowMs)) ? nowMs : Date.now();
    if (this.lastPollTs && (now - this.lastPollTs) < this.pollMs) return this.lastResult;
    return this.readOnce(now);
};

module.exports = {
    TASU_IFACE,
    TASU_INSTANCE,
    TESTER_ADDR,
    DME_ECU,
    SME_ECU,
    V12_MIN_POLL_MS,
    ALLOWED_READ_SIDS,
    CONTENTION_NOTE,
    checkReadOnlyRequest,
    buildV12Candidates,
    buildTasuRequest,
    parseTasuFrame,
    parseV12Reply,
    parseConditionCode,
    createSleepGuard,
    V12Reader
};
