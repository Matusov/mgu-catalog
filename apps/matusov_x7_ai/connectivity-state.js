'use strict';
/* X7 AI connectivity failure taxonomy: pure, bounded, Node 8 CommonJS.
 *
 * Classifies relay poll/report failures into a small allowlisted set of
 * categories and keeps a bounded structured event ring plus per-category
 * counters. Privacy contract: stored/logged state contains ONLY
 * allowlisted category/code/phase/endpoint-kind enums, integer HTTP
 * status, booleans/counts for Wi-Fi/DHCP observability, a signal bucket,
 * the vehicle-condition enum, backoff level/interval and spool depth.
 * Never stored: hostnames, IPs, SSIDs, URLs, tokens, message text, error
 * messages or stacks (Node error objects embed host/port in message,
 * hostname, address and stack fields, so none of those are read here).
 * No I/O, no timers, no telemetry: callers attach a snapshot only to
 * explicit reports / on-screen diagnostics, never to the lean poll.
 */

var RING_MAX = 64;
var CATEGORIES = [
    'ok', 'dns', 'tcp_connect', 'tls', 'http_status', 'timeout',
    'wifi_no_ip', 'wifi_no_dhcp_lease', 'vehicle_asleep',
    'oversize', 'pair_needed', 'disabled', 'unknown'
];
var PHASES = ['lookup', 'connect', 'tls', 'request', 'response', 'unknown'];
var ENDPOINT_KINDS = ['lan', 'public', 'unknown'];

var DNS_CODES = {
    ENOTFOUND: true, EAI_AGAIN: true, ENODATA: true, EFORMERR: true,
    ESERVFAIL: true, EREFUSED: true, EBADNAME: true, EBADQUERY: true,
    ELOOP: true, ECANCELLED: true
};
var TCP_CODES = {
    ECONNREFUSED: true, ECONNRESET: true, ECONNABORTED: true,
    EHOSTUNREACH: true, ENETUNREACH: true, ENETDOWN: true, EPIPE: true,
    EADDRNOTAVAIL: true, ENOTCONN: true, ESHUTDOWN: true
};
var TLS_CODES = {
    CERT_HAS_EXPIRED: true, CERT_NOT_YET_VALID: true,
    DEPTH_ZERO_SELF_SIGNED_CERT: true, SELF_SIGNED_CERT_IN_CHAIN: true,
    UNABLE_TO_VERIFY_LEAF_SIGNATURE: true, UNABLE_TO_GET_ISSUER_CERT: true,
    UNABLE_TO_GET_ISSUER_CERT_LOCALLY: true, INVALID_CA: true,
    ERR_TLS_CERT_ALTNAME_INVALID: true, ERR_TLS_HANDSHAKE_TIMEOUT: true,
    EPROTO: true
};

function num(v) { return (typeof v === 'number' && isFinite(v)) ? v : null; }
function intOr(v, dflt) { var n = num(v); return n === null ? dflt : Math.floor(n); }
function allowEnum(v, list, dflt) {
    var s = typeof v === 'string' ? v : '';
    return list.indexOf(s) >= 0 ? s : dflt;
}
/* Allowlisted error code only: short uppercase token, nothing else. */
function cleanCode(v) {
    if (typeof v !== 'string') return null;
    return /^[A-Z][A-Z0-9_]{1,39}$/.test(v) ? v : null;
}
function signalBucket(dbm) {
    var v = num(dbm);
    if (v === null) return 'unknown';
    if (v >= -55) return 'strong';
    if (v >= -67) return 'good';
    if (v >= -75) return 'weak';
    return 'very_weak';
}

/* Classify one failure. err may carry {code, status, bytes, maxBytes,
 * phase} (phase tagged by httpJson socket events). ctx may carry
 * observability booleans/enums only:
 *   endpointKind 'lan'|'public', wifiIpPresent bool|null,
 *   dhcpLeasePresent bool|null, dnsServerCount int|null,
 *   wifiSignalDbm number|null, vehicleAsleep bool,
 *   vehicleCondition string enum|null.
 * Precedence (a real HTTP response outranks local-condition guesses):
 * disabled/pair_needed/oversize/http_status, then vehicle_asleep,
 * wifi_no_ip, wifi_no_dhcp_lease, tls, dns, tcp_connect, timeout,
 * unknown. Local-condition categories only apply when the transport
 * error is a connect/timeout-class failure, so a DNS failure at home
 * still reads as dns rather than being masked by a missing lease. */
function classifyRelayError(err, ctx) {
    var e = err && typeof err === 'object' ? err : {};
    var c = ctx && typeof ctx === 'object' ? ctx : {};
    var code = cleanCode(e.code);
    var status = intOr(e.status, 0);
    var phase = allowEnum(e.phase, PHASES, 'unknown');
    var endpointKind = allowEnum(c.endpointKind, ENDPOINT_KINDS, 'unknown');
    var category;
    if (code === 'OVERSIZE') category = 'oversize';
    else if (status === 503) category = 'disabled';
    else if (status === 401 || status === 403) category = 'pair_needed';
    else if (status >= 100 && status <= 599) category = 'http_status';
    else if (code && TLS_CODES[code]) category = 'tls';
    else if (phase === 'tls' && code !== 'TIMEOUT' && code !== 'ETIMEDOUT') category = 'tls';
    else if (code && DNS_CODES[code]) category = 'dns';
    else if (phase === 'lookup' && code !== 'TIMEOUT' && code !== 'ETIMEDOUT') category = 'dns';
    else {
        var transport = (code && TCP_CODES[code]) || code === 'TIMEOUT' ||
            code === 'ETIMEDOUT' || phase === 'connect';
        if (transport && c.vehicleAsleep === true) category = 'vehicle_asleep';
        else if (transport && c.wifiIpPresent === false) category = 'wifi_no_ip';
        else if (transport && endpointKind === 'lan' && c.dhcpLeasePresent === false) {
            category = 'wifi_no_dhcp_lease';
        } else if (code === 'TIMEOUT' || code === 'ETIMEDOUT') category = 'timeout';
        else if (code && TCP_CODES[code]) category = 'tcp_connect';
        else if (phase === 'connect') category = 'tcp_connect';
        else category = 'unknown';
    }
    return {
        category: category,
        code: code,
        httpStatus: status > 0 ? status : null,
        phase: phase,
        endpointKind: endpointKind
    };
}

/* Short human label per category for Terminal/status text. */
function categoryLabel(category) {
    switch (category) {
        case 'ok': return 'connected';
        case 'dns': return 'relay DNS failed';
        case 'tcp_connect': return 'relay unreachable';
        case 'tls': return 'relay TLS failed';
        case 'http_status': return 'relay HTTP error';
        case 'timeout': return 'relay timeout';
        case 'wifi_no_ip': return 'no Wi-Fi IP';
        case 'wifi_no_dhcp_lease': return 'no DHCP lease';
        case 'vehicle_asleep': return 'vehicle asleep';
        case 'oversize': return 'relay data too large';
        case 'pair_needed': return 'pairing code needed';
        case 'disabled': return 'disabled';
        default: return 'offline';
    }
}

function cleanContext(ctx) {
    var c = ctx && typeof ctx === 'object' ? ctx : {};
    var vc = typeof c.vehicleCondition === 'string' &&
        /^[A-Za-z][A-Za-z0-9_]{0,31}$/.test(c.vehicleCondition)
        ? c.vehicleCondition : null;
    return {
        wifiIpPresent: typeof c.wifiIpPresent === 'boolean' ? c.wifiIpPresent : null,
        dhcpLeasePresent: typeof c.dhcpLeasePresent === 'boolean' ? c.dhcpLeasePresent : null,
        dnsServerCount: num(c.dnsServerCount) === null ? null
            : Math.max(0, Math.min(16, Math.floor(c.dnsServerCount))),
        wifiSignal: signalBucket(c.wifiSignalDbm),
        vehicleCondition: vc,
        vehicleAsleep: c.vehicleAsleep === true,
        pageVisible: typeof c.pageVisible === 'boolean' ? c.pageVisible : null
    };
}

/* Bounded connectivity state: event ring + counters + last outcome.
 * noteFailure/noteSuccess return {event, categoryChanged, recovered}
 * so the caller can log on transitions only (flap-damped: a category
 * change logs at most once per minLogIntervalMs, default 60s). */
function createConnectivityState(opts) {
    var o = opts && typeof opts === 'object' ? opts : {};
    var ringMax = Math.max(8, Math.min(256, intOr(o.ringMax, RING_MAX)));
    var minLogMs = Math.max(0, intOr(o.minLogIntervalMs, 60000));
    var ring = [];
    var counters = {};
    for (var i = 0; i < CATEGORIES.length; i++) counters[CATEGORIES[i]] = 0;
    var state = {
        lastCategory: null,
        lastOkTs: null,
        lastFailTs: null,
        consecutiveFailures: 0,
        backoffLevel: 0,
        nextIntervalMs: null,
        spoolCount: null,
        spoolBytes: null,
        lastLogTs: 0,
        lastLoggedCategory: null
    };
    function pushEvent(ev) {
        ring.push(ev);
        while (ring.length > ringMax) ring.shift();
    }
    function noteMeta(meta) {
        var m = meta && typeof meta === 'object' ? meta : {};
        if (num(m.backoffLevel) !== null) {
            state.backoffLevel = Math.max(0, Math.min(16, Math.floor(m.backoffLevel)));
        }
        if (num(m.nextIntervalMs) !== null) {
            state.nextIntervalMs = Math.max(0, Math.floor(m.nextIntervalMs));
        }
        if (num(m.spoolCount) !== null) state.spoolCount = Math.max(0, Math.floor(m.spoolCount));
        if (num(m.spoolBytes) !== null) state.spoolBytes = Math.max(0, Math.floor(m.spoolBytes));
    }
    function shouldLog(category, now) {
        if (category === state.lastLoggedCategory) return false;
        if (now - state.lastLogTs < minLogMs && state.lastLoggedCategory !== null) return false;
        state.lastLogTs = now;
        state.lastLoggedCategory = category;
        return true;
    }
    return {
        noteFailure: function (err, ctx, meta, nowMs) {
            var now = num(nowMs) === null ? Date.now() : Math.round(nowMs);
            var classified = classifyRelayError(err, ctx);
            var context = cleanContext(ctx);
            noteMeta(meta);
            state.consecutiveFailures++;
            state.lastFailTs = now;
            var changed = classified.category !== state.lastCategory;
            state.lastCategory = classified.category;
            counters[classified.category]++;
            var ev = {
                ts: now,
                category: classified.category,
                code: classified.code,
                httpStatus: classified.httpStatus,
                phase: classified.phase,
                endpointKind: classified.endpointKind,
                consecutiveFailures: state.consecutiveFailures,
                backoffLevel: state.backoffLevel,
                nextIntervalMs: state.nextIntervalMs,
                spoolCount: state.spoolCount,
                spoolBytes: state.spoolBytes,
                wifiIpPresent: context.wifiIpPresent,
                dhcpLeasePresent: context.dhcpLeasePresent,
                dnsServerCount: context.dnsServerCount,
                wifiSignal: context.wifiSignal,
                vehicleCondition: context.vehicleCondition,
                vehicleAsleep: context.vehicleAsleep,
                pageVisible: context.pageVisible
            };
            pushEvent(ev);
            return {
                event: ev,
                category: classified.category,
                categoryChanged: changed,
                log: shouldLog(classified.category, now)
            };
        },
        noteSuccess: function (ctx, meta, nowMs) {
            var now = num(nowMs) === null ? Date.now() : Math.round(nowMs);
            var c = ctx && typeof ctx === 'object' ? ctx : {};
            noteMeta(meta);
            var recovered = state.consecutiveFailures > 0;
            var prevCategory = state.lastCategory;
            state.consecutiveFailures = 0;
            state.lastOkTs = now;
            state.lastCategory = 'ok';
            counters.ok++;
            var ev = {
                ts: now,
                category: 'ok',
                code: null,
                httpStatus: intOr(c.httpStatus, 0) > 0 ? intOr(c.httpStatus, 0) : null,
                phase: 'response',
                endpointKind: allowEnum(c.endpointKind, ENDPOINT_KINDS, 'unknown'),
                consecutiveFailures: 0,
                backoffLevel: state.backoffLevel,
                nextIntervalMs: state.nextIntervalMs,
                spoolCount: state.spoolCount,
                spoolBytes: state.spoolBytes,
                wifiIpPresent: null,
                dhcpLeasePresent: null,
                dnsServerCount: null,
                wifiSignal: 'unknown',
                vehicleCondition: null,
                vehicleAsleep: false,
                pageVisible: typeof c.pageVisible === 'boolean' ? c.pageVisible : null
            };
            /* Successes enter the ring only on recovery, so a healthy
             * 15s poll does not evict failure history. */
            if (recovered) pushEvent(ev);
            return {
                event: ev,
                recovered: recovered,
                previousCategory: prevCategory,
                log: recovered ? shouldLog('ok', now) : false
            };
        },
        snapshot: function (nowMs) {
            var now = num(nowMs) === null ? Date.now() : nowMs;
            var counts = {};
            for (var k = 0; k < CATEGORIES.length; k++) counts[CATEGORIES[k]] = counters[CATEGORIES[k]];
            return {
                lastCategory: state.lastCategory,
                lastOkTs: state.lastOkTs,
                lastOkAgeMs: state.lastOkTs ? Math.max(0, Math.round(now - state.lastOkTs)) : null,
                lastFailTs: state.lastFailTs,
                consecutiveFailures: state.consecutiveFailures,
                backoffLevel: state.backoffLevel,
                nextIntervalMs: state.nextIntervalMs,
                spoolCount: state.spoolCount,
                spoolBytes: state.spoolBytes,
                counters: counts,
                events: ring.slice()
            };
        }
    };
}

/* One structured log line from a ring event. Allowlisted fields only. */
function formatEventLine(ev) {
    var e = ev && typeof ev === 'object' ? ev : {};
    var parts = ['x7ai conn', allowEnum(e.category, CATEGORIES, 'unknown')];
    if (cleanCode(e.code)) parts.push('code=' + cleanCode(e.code));
    if (intOr(e.httpStatus, 0) > 0) parts.push('http=' + intOr(e.httpStatus, 0));
    parts.push('phase=' + allowEnum(e.phase, PHASES, 'unknown'));
    parts.push('endpoint=' + allowEnum(e.endpointKind, ENDPOINT_KINDS, 'unknown'));
    if (intOr(e.consecutiveFailures, 0) > 0) parts.push('fails=' + intOr(e.consecutiveFailures, 0));
    if (intOr(e.backoffLevel, 0) > 0) parts.push('backoff=' + intOr(e.backoffLevel, 0));
    if (intOr(e.nextIntervalMs, 0) > 0) parts.push('nextMs=' + intOr(e.nextIntervalMs, 0));
    if (num(e.spoolCount) !== null) parts.push('spool=' + Math.max(0, Math.floor(e.spoolCount)));
    if (e.wifiIpPresent === false) parts.push('wifiIp=absent');
    if (e.dhcpLeasePresent === false) parts.push('dhcp=absent');
    if (num(e.dnsServerCount) !== null) parts.push('dnsServers=' + Math.max(0, Math.floor(e.dnsServerCount)));
    if (e.wifiSignal && e.wifiSignal !== 'unknown') parts.push('wifiSignal=' + e.wifiSignal);
    if (e.vehicleAsleep) parts.push('vehicle=asleep');
    else if (e.vehicleCondition) parts.push('vehicle=' + e.vehicleCondition);
    return parts.join(' ');
}

module.exports = {
    RING_MAX: RING_MAX,
    CATEGORIES: CATEGORIES,
    classifyRelayError: classifyRelayError,
    categoryLabel: categoryLabel,
    signalBucket: signalBucket,
    createConnectivityState: createConnectivityState,
    formatEventLine: formatEventLine
};
