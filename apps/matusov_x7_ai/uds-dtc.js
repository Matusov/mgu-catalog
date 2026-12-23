'use strict';
/* uds-dtc.js - Read-only functional UDS DTC scanner (19 02 0C) for X7 AI 0.4.10.
 *
 * Adapted from cauliflowermossgrape/idrive7-apps (kit/runtime/diag.js, ecus.js):
 *   Copyright (c) cauliflowermossgrape
 *   MIT License - Permission is hereby granted, free of charge, to any person
 *   obtaining a copy of this software to use, copy, modify, merge, publish,
 *   distribute, sublicense, and/or sell copies, subject to the above copyright
 *   notice and this permission notice being included in all copies or
 *   substantial portions of the Software. THE SOFTWARE IS PROVIDED "AS IS",
 *   WITHOUT WARRANTY OF ANY KIND.
 *
 * Strict safety invariants:
 *   - ONLY functional 0xDF UDS 0x19 0x02 0x0C (readDTCInformation,
 *     reportDTCByStatusMask, mask 0x0C) is allowed.
 *   - Rejects 0x14 (clear DTC), 0x10, 0x27, 0x2E, 0x22, physical targets,
 *     non-functional calls, other subfunctions, and other masks BEFORE transport.
 *   - Sleep guard mandatory: callback or sleepGuard blocks sending when car is
 *     locked/asleep so standby current is never impacted.
 *   - In-flight guard: only one DTC scan may run at a time.
 *   - Zero idle cost: no timers, no polling, lazy proxy init on explicit tap only.
 *   - Strict Node 8 syntax only.
 */

var udsV12 = require('./uds-v12');

var TASU_IFACE = udsV12.TASU_IFACE;
var TASU_INSTANCE = udsV12.TASU_INSTANCE;
var TESTER_ADDR = udsV12.TESTER_ADDR;
var FUNC_ALL = 0xDF;
var DTC_SID = 0x19;
var DTC_SUB = 0x02;
var DTC_MASK = 0x0C;
var DTC_PARAMS = [DTC_SUB, DTC_MASK];
var DEFAULT_IDLE_MS = 4000;
var DEFAULT_FIRST_REPLY_GRACE_MS = 2000;
var DEFAULT_MAX_MS = 25000;
var DEFAULT_PENDING_MS = 10000;
var DEFAULT_BUSY_MS = 1000;
var DEFAULT_MAX_RETRIES = 4;
var DEFAULT_CALL_TIMEOUT_MS = 8000;

var NRC_TEXT = {
    0x10: 'general reject',
    0x11: 'service not supported',
    0x12: 'sub-function not supported',
    0x13: 'bad length',
    0x21: 'busy',
    0x22: 'conditions not correct',
    0x31: 'out of range',
    0x33: 'security access denied',
    0x72: 'programming failure',
    0x78: 'pending',
    0x7E: 'not supported in session',
    0x7F: 'not supported in session'
};

// Small ECU name map adapted from cauliflowermossgrape/idrive7-apps kit/runtime/ecus.js
var ECU_NAMES = {
    0x01: 'ACSM airbag',
    0x06: 'ICAM cameras',
    0x07: 'SME HV battery',
    0x08: 'SRR corner radar',
    0x0D: 'HKFM tailgate',
    0x10: 'BDC gateway',
    0x12: 'DME engine',
    0x13: 'DME 2',
    0x14: 'OBC charger',
    0x18: 'EGS gearbox',
    0x1D: 'TFM fuel tank',
    0x20: 'SRR corner radar',
    0x21: 'FRR front radar',
    0x23: 'SAS assist sensors',
    0x28: 'SRR corner radar',
    0x29: 'DSC brakes',
    0x2A: 'SRR corner radar',
    0x2C: 'USS park sensors',
    0x30: 'EPS steering',
    0x37: 'RAM audio',
    0x38: 'VTG xDrive',
    0x39: 'DSC brake booster',
    0x3A: 'EME e-motor',
    0x40: 'BDC body',
    0x43: 'FLM headlight',
    0x44: 'FLM headlight',
    0x45: 'DCS driver camera',
    0x56: 'FZD roof',
    0x5D: 'KAFAS camera',
    0x5E: 'GWS gear selector',
    0x60: 'KOMBI cluster',
    0x61: 'ATM telematics',
    0x63: 'Head unit',
    0x64: 'PDC parking',
    0x67: 'ZBE controller',
    0x6D: 'SM seat module',
    0x76: 'VDP dampers',
    0x78: 'IHKA climate'
};

function isByte(b) {
    return typeof b === 'number' && Math.floor(b) === b && b >= 0 && b <= 0xFF;
}

function hex2(n) {
    var s = ((n || 0) & 0xFF).toString(16).toUpperCase();
    return s.length < 2 ? '0' + s : s;
}

function hex6(n) {
    var s = ((n >>> 0) & 0xFFFFFF).toString(16).toUpperCase();
    while (s.length < 6) s = '0' + s;
    return s;
}

function ecuName(addr) {
    if (!isByte(addr)) return 'ECU 0x--';
    return ECU_NAMES[addr] || ('ECU 0x' + hex2(addr));
}

function toBytes(b) {
    if (!b) return [];
    if (Buffer.isBuffer(b) || b instanceof Uint8Array) return Array.prototype.slice.call(b);
    if (Array.isArray(b)) return b.slice();
    if (b.data) return toBytes(b.data);
    if (typeof b === 'object' && typeof b.length === 'number') return Array.prototype.slice.call(b);
    return [];
}

/**
 * Strict DTC allowlist: ONLY functional 0xDF, service 0x19, data [0x02, 0x0C].
 * Throws before touching transport on anything else (including 14, 10, 27, 2E,
 * physical addresses, other sub-functions, or other masks).
 */
function checkDtcRequest(target, sid, data, functional) {
    if (functional !== true) {
        throw new Error('dtc-only: non-functional request blocked');
    }
    if (target !== FUNC_ALL) {
        throw new Error('dtc-only: target 0x' + hex2(target) + ' blocked (only 0xDF allowed)');
    }
    if (!isByte(sid) || sid !== DTC_SID) {
        throw new Error('dtc-only: service 0x' + hex2(sid) + ' blocked (only 0x19 allowed)');
    }
    if (!Array.isArray(data) || !data.every(isByte)) {
        throw new Error('dtc-only: bad request bytes');
    }
    if (data.length !== 2 || data[0] !== DTC_SUB || data[1] !== DTC_MASK) {
        throw new Error('dtc-only: only 19 02 0C allowed');
    }
}

function buildDtcTasuRequest(target, sid, data, functional) {
    checkDtcRequest(target, sid, data, functional);
    return {
        sourceAddress: TESTER_ADDR,
        targetAddress: FUNC_ALL,
        serviceID: DTC_SID,
        subroutineID: 0,
        udsDataLength: 2,
        udsData: Buffer.from([DTC_SUB, DTC_MASK]),
        deadlockTime: 0
    };
}

/**
 * Parse a 0x19 reply. params = bytes after 0x19 (default [0x02, 0x0C]).
 * Format: 59 <subfn> <availabilityMask> [<dtcHi> <dtcMid> <dtcLo> <status>]*
 */
function parseDtcReply(uds, params) {
    var bytes = toBytes(uds);
    var p = Array.isArray(params) ? params : DTC_PARAMS;
    if (!bytes.length) return { ok: false, nrc: null, dtcs: [], mask: null };
    if (bytes[0] === 0x7F) {
        return {
            ok: false,
            nrc: bytes.length >= 3 ? bytes[2] : null,
            nrcText: bytes.length >= 3 && NRC_TEXT[bytes[2]] ? NRC_TEXT[bytes[2]] : '',
            dtcs: [],
            mask: null
        };
    }
    if (bytes[0] !== 0x59 || bytes[1] !== p[0]) {
        return { ok: false, nrc: null, dtcs: [], mask: null };
    }
    var mask = bytes.length >= 3 ? bytes[2] : null;
    var out = [];
    for (var i = 1 + p.length; i + 4 <= bytes.length; i += 4) {
        var raw = ((bytes[i] << 16) | (bytes[i + 1] << 8) | bytes[i + 2]) >>> 0;
        var st = bytes[i + 3];
        var info = statusInfo(st);
        out.push({
            code: hex6(raw),
            status: st,
            statusHex: '0x' + hex2(st),
            label: info.label,
            sev: info.sev
        });
    }
    return { ok: true, nrc: null, dtcs: out, mask: mask };
}

/** ISO 14229 DTC status byte -> label + severity. */
function statusInfo(b) {
    if (b & 0x01) return { label: 'ACTIVE', sev: 'crit' };
    if (b & 0x80) return { label: 'WARNING LAMP', sev: 'crit' };
    if (b & 0x04) return { label: 'PENDING', sev: 'warn' };
    if (b & 0x08) return { label: 'STORED', sev: 'warn' };
    return { label: 'HISTORY', sev: 'dim' };
}

function sevRank(sev) {
    if (sev === 'crit') return 0;
    if (sev === 'warn') return 1;
    return 2;
}

/**
 * Filter foreign broadcast frames on shared InternalTasu bus.
 * Accepts ONLY 59 02 ... or 7F 19 ... responses.
 */
function isMatchingDtcFrame(uds) {
    if (!Array.isArray(uds) || uds.length < 2) return false;
    if (uds[0] === 0x59 && uds[1] === DTC_SUB) return true;
    if (uds[0] === 0x7F && uds[1] === DTC_SID) return true;
    return false;
}

function extractVerdict(r) {
    var v = r;
    if (r && typeof r === 'object') {
        if (r.TasuErrorEnum !== undefined) {
            v = r.TasuErrorEnum;
        } else {
            var keys = Object.keys(r);
            v = undefined;
            for (var i = 0; i < keys.length; i++) {
                if (typeof r[keys[i]] === 'string') {
                    v = r[keys[i]];
                    break;
                }
            }
        }
    }
    return v === undefined ? 'NO_ERROR' : String(v);
}

function isVerdictOk(verdict) {
    return verdict === 'NO_ERROR' || verdict === 'REQUEST_PENDING' || verdict === '0' || verdict === '1';
}

function isVerdictBusy(verdict) {
    return /TEMPORARILY_NOT_ACCEPTED|BUSY/i.test(String(verdict || ''));
}

function delayMs(ms) {
    return new Promise(function (resolve) {
        setTimeout(resolve, ms);
    });
}

function DtcScanner(opts) {
    var o = opts && typeof opts === 'object' ? opts : {};
    this.signalsApi = o.signalsApi || null;
    this.log = o.log || { info: function () {}, warn: function () {}, error: function () {} };
    this.sleepGuard = o.sleepGuard || null;
    this.canSend = typeof o.canSend === 'function' ? o.canSend : null;
    this.idleMs = (typeof o.idleMs === 'number' && o.idleMs > 0) ? o.idleMs : DEFAULT_IDLE_MS;
    this.firstReplyGraceMs = (typeof o.firstReplyGraceMs === 'number' && o.firstReplyGraceMs >= 0) ? o.firstReplyGraceMs : DEFAULT_FIRST_REPLY_GRACE_MS;
    this.maxMs = (typeof o.maxMs === 'number' && o.maxMs > 0) ? o.maxMs : DEFAULT_MAX_MS;
    this.pendingMs = (typeof o.pendingMs === 'number' && o.pendingMs > 0) ? o.pendingMs : DEFAULT_PENDING_MS;
    this.busyMs = (typeof o.busyMs === 'number' && o.busyMs > 0) ? o.busyMs : DEFAULT_BUSY_MS;
    this.maxRetries = (typeof o.maxRetries === 'number' && o.maxRetries >= 0) ? o.maxRetries : DEFAULT_MAX_RETRIES;
    this.callTimeoutMs = (typeof o.callTimeoutMs === 'number' && o.callTimeoutMs > 0) ? o.callTimeoutMs : DEFAULT_CALL_TIMEOUT_MS;
    this.proxy = null;
    this.available = false;
    this.initDone = false;
    this.initError = null;
    this.inFlight = false;
    this.busyCount = 0;
    this.sleepBlockedCount = 0;
    this.activeListener = null;
    this.lastScan = null;
    this.stats = { scans: 0, blocked: 0, inFlightRejected: 0, busyRetries: 0, errors: 0 };
}

DtcScanner.prototype.checkSleepGuard = function () {
    if (this.canSend) {
        try {
            var res = this.canSend();
            if (res === false) {
                return { allowed: false, reason: 'sleep guard blocked (car asleep/locked)' };
            }
            if (res && typeof res === 'object' && res.allowed === false) {
                return { allowed: false, reason: String(res.reason || 'sleep guard blocked') };
            }
        } catch (e) {
            return { allowed: false, reason: 'sleep guard check error: ' + String(e && e.message || e).slice(0, 60) };
        }
    }
    if (this.sleepGuard && typeof this.sleepGuard.isLockedOrAsleep === 'function') {
        try {
            if (this.sleepGuard.isLockedOrAsleep()) {
                var code = typeof this.sleepGuard.getCode === 'function' ? this.sleepGuard.getCode() : undefined;
                return {
                    allowed: false,
                    reason: 'sleep guard: car locked/asleep' + (code !== undefined ? (' (state ' + code + ')') : '')
                };
            }
        } catch (e2) {
            return { allowed: false, reason: 'sleep guard error' };
        }
    }
    return { allowed: true, reason: null };
};

/** Lazy init: called ONLY when user explicitly taps Scan Faults (zero idle cost). */
DtcScanner.prototype.init = async function () {
    if (this.initDone) return this.available;
    this.initDone = true;
    var api = this.signalsApi;
    if (!api || typeof api.proxy !== 'function' || typeof api.call !== 'function' || typeof api.on !== 'function') {
        this.available = false;
        this.initError = 'TASU API unavailable';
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
        this.initError = 'TASU init failed: ' + String(e && e.message || e).slice(0, 60);
        return false;
    }
};

DtcScanner.prototype._onFrame = function (v) {
    if (!this.activeListener) return;
    var frame = udsV12.parseTasuFrame(v);
    if (!frame.ok) return;
    if (!isMatchingDtcFrame(frame.uds)) return;
    try {
        this.activeListener(frame);
    } catch (e) {}
};

DtcScanner.prototype._sendWithRetry = async function (req) {
    for (var attempt = 0; ; attempt++) {
        var r = await this.signalsApi.call(this.proxy, 'sendTasuRequest', req, this.callTimeoutMs);
        var verdict = extractVerdict(r);
        if (!isVerdictBusy(verdict) || attempt >= this.maxRetries) {
            return verdict;
        }
        this.busyCount++;
        this.stats.busyRetries++;
        if (this.log && typeof this.log.info === 'function') {
            this.log.info('dtc scan: transport busy (' + verdict + '), retrying');
        }
        await delayMs(this.busyMs * (attempt + 1));
    }
};

/**
 * Explicit manual functional DTC scan (0xDF 19 02 0C).
 * Zero idle cost: never scheduled automatically.
 */
DtcScanner.prototype.scan = async function (opts) {
    var o = opts && typeof opts === 'object' ? opts : {};
    var now = (typeof o.nowMs === 'number' && isFinite(o.nowMs)) ? o.nowMs : Date.now();
    if (this.inFlight) {
        this.stats.inFlightRejected++;
        return {
            ok: false,
            inFlight: true,
            blocked: false,
            error: 'scan already in progress',
            ts: now,
            ecuCount: 0,
            dtcCount: 0,
            entries: [],
            ecus: []
        };
    }

    var guard = this.checkSleepGuard();
    if (!guard.allowed) {
        this.sleepBlockedCount++;
        this.stats.blocked++;
        var blockedRes = {
            ok: false,
            inFlight: false,
            blocked: true,
            error: guard.reason,
            ts: now,
            ecuCount: 0,
            dtcCount: 0,
            entries: [],
            ecus: []
        };
        this.lastScan = blockedRes;
        return blockedRes;
    }

    var req;
    try {
        req = buildDtcTasuRequest(FUNC_ALL, DTC_SID, [DTC_SUB, DTC_MASK], true);
    } catch (chkErr) {
        this.stats.errors++;
        var rejRes = {
            ok: false,
            inFlight: false,
            blocked: true,
            error: String(chkErr && chkErr.message || chkErr),
            ts: now,
            ecuCount: 0,
            dtcCount: 0,
            entries: [],
            ecus: []
        };
        this.lastScan = rejRes;
        return rejRes;
    }

    this.inFlight = true;
    var self = this;
    var idleTimer = null;
    var hardTimer = null;
    var replies = {};
    var ecuOrder = [];
    var finishFn = null;

    var clearTimers = function () {
        if (idleTimer) { clearTimeout(idleTimer); idleTimer = null; }
        if (hardTimer) { clearTimeout(hardTimer); hardTimer = null; }
    };

    try {
        if (!this.initDone) await this.init();
        if (!this.proxy || !this.available) {
            this.stats.errors++;
            var unavail = {
                ok: false,
                inFlight: false,
                blocked: false,
                error: this.initError || 'TASU unavailable',
                ts: Date.now(),
                ecuCount: 0,
                dtcCount: 0,
                entries: [],
                ecus: []
            };
            this.lastScan = unavail;
            return unavail;
        }

        this.stats.scans++;
        var collected = new Promise(function (resolve) {
            var done = false;
            finishFn = function () {
                if (done) return;
                done = true;
                clearTimers();
                self.activeListener = null;
                resolve();
            };
            var kick = function (ms) {
                if (idleTimer) clearTimeout(idleTimer);
                idleTimer = setTimeout(finishFn, ms);
            };
            self.activeListener = function (frame) {
                if (!isMatchingDtcFrame(frame.uds)) return;
                var pending = frame.uds[0] === 0x7F && frame.uds[2] === 0x78;
                var ecuKey = String(frame.ecu);
                if (!pending || !(ecuKey in replies)) {
                    if (!(ecuKey in replies)) ecuOrder.push(frame.ecu);
                    replies[ecuKey] = frame.uds;
                }
                if (typeof o.onReply === 'function' && !pending) {
                    try { o.onReply(frame.ecu, ecuOrder.length); } catch (e) {}
                }
                kick(pending ? self.pendingMs : self.idleMs);
            };
            // Save kick for post-send start
            self._kickScan = kick;
        });

        var verdict = await this._sendWithRetry(req);
        if (!isVerdictOk(verdict)) {
            if (finishFn) finishFn();
            this.stats.errors++;
            var refused = {
                ok: false,
                inFlight: false,
                blocked: false,
                error: 'transport refused: ' + verdict,
                ts: Date.now(),
                ecuCount: 0,
                dtcCount: 0,
                entries: [],
                ecus: []
            };
            this.lastScan = refused;
            return refused;
        }

        if (this._kickScan && !idleTimer) {
            this._kickScan(this.idleMs + this.firstReplyGraceMs);
        }
        hardTimer = setTimeout(function () { if (finishFn) finishFn(); }, this.maxMs);

        await collected;

        var entries = [];
        var ecus = [];
        for (var i = 0; i < ecuOrder.length; i++) {
            var addr = ecuOrder[i];
            var uds = replies[String(addr)];
            var parsed = parseDtcReply(uds, DTC_PARAMS);
            var name = ecuName(addr);
            ecus.push({
                addr: addr,
                addrHex: '0x' + hex2(addr),
                name: name,
                ok: parsed.ok,
                nrc: parsed.nrc,
                nrcText: parsed.nrcText || '',
                count: parsed.dtcs.length
            });
            if (parsed.ok) {
                for (var di = 0; di < parsed.dtcs.length; di++) {
                    var dtc = parsed.dtcs[di];
                    entries.push({
                        ecu: addr,
                        ecuHex: '0x' + hex2(addr),
                        ecuName: name,
                        code: dtc.code,
                        status: dtc.status,
                        statusHex: dtc.statusHex,
                        label: dtc.label,
                        sev: dtc.sev
                    });
                }
            }
        }
        entries.sort(function (a, b) {
            var sr = sevRank(a.sev) - sevRank(b.sev);
            if (sr !== 0) return sr;
            if (a.ecu !== b.ecu) return a.ecu - b.ecu;
            return a.code < b.code ? -1 : (a.code > b.code ? 1 : 0);
        });

        var result = {
            ok: true,
            inFlight: false,
            blocked: false,
            error: null,
            ts: Date.now(),
            ecuCount: ecus.length,
            dtcCount: entries.length,
            entries: entries,
            ecus: ecus,
            durationMs: Math.max(0, Date.now() - now)
        };
        this.lastScan = result;
        return result;
    } catch (err) {
        if (finishFn) finishFn();
        this.stats.errors++;
        var errRes = {
            ok: false,
            inFlight: false,
            blocked: false,
            error: String(err && err.message || err).slice(0, 80),
            ts: Date.now(),
            ecuCount: 0,
            dtcCount: 0,
            entries: [],
            ecus: []
        };
        this.lastScan = errRes;
        return errRes;
    } finally {
        clearTimers();
        this._kickScan = null;
        this.activeListener = null;
        this.inFlight = false;
    }
};

module.exports = {
    TASU_IFACE,
    TASU_INSTANCE,
    TESTER_ADDR,
    FUNC_ALL,
    DTC_SID,
    DTC_SUB,
    DTC_MASK,
    DTC_PARAMS,
    DEFAULT_IDLE_MS,
    DEFAULT_MAX_MS,
    ECU_NAMES,
    NRC_TEXT,
    hex2,
    hex6,
    ecuName,
    toBytes,
    checkDtcRequest,
    buildDtcTasuRequest,
    parseDtcReply,
    statusInfo,
    isMatchingDtcFrame,
    DtcScanner
};
