'use strict';
/* root-client.js - On-demand Unix socket client for matusov-x7-ai-root helper (Node 8).
 *
 * Strictly explicit: never connects on startup, timers, stats ticks, or signal events.
 * Sends one JSON request line, reads one JSON response line (cap 256KB), closes.
 */

var net = require('net');
var fs = require('fs');
var pathMod = require('path');
var crypto = require('crypto');

var TOKEN_FILE_NAME = 'root-helper-token';

/** Random per-install token in the app's private data dir (mode 0600).
 * The root helper reads the same file as root and checks owner/mode, so
 * presenting the token proves the caller is this app on head units whose
 * systemd instance name carries no peer uid. Never logged. */
function ensureRootToken(dataDir, fsApi, cryptoApi) {
    var f = fsApi || fs;
    var c = cryptoApi || crypto;
    var dir = typeof dataDir === 'string' && dataDir ? dataDir : '';
    if (!dir) {
        try {
            var cwd = process.cwd();
            if (pathMod.basename(cwd) === 'data') dir = cwd;
        } catch (e) {}
    }
    if (!dir) return null;
    var tokenPath = pathMod.join(dir, TOKEN_FILE_NAME);
    try {
        var existing = f.readFileSync(tokenPath, 'utf8').replace(/\s+$/, '');
        if (/^[0-9a-f]{64}$/.test(existing)) {
            try { f.chmodSync(tokenPath, 0o600); } catch (e) {}
            return existing;
        }
    } catch (e) {}
    try {
        var token = c.randomBytes(32).toString('hex');
        f.writeFileSync(tokenPath, token + '\n', { mode: 0o600 });
        try { f.chmodSync(tokenPath, 0o600); } catch (e) {}
        return token;
    } catch (e) {
        return null;
    }
}

var ROOT_SOCKET_PATH = '/run/matusov-x7-ai-root/ctl.sock';
var ROOT_PROBE_TIMEOUT_MS = 5000;
var ROOT_SCAN_TIMEOUT_MS = 15000;
var ROOT_MAX_RESPONSE_BYTES = 262144;
var ROOT_MAX_REQUEST_BYTES = 8192;
var ROOT_ALLOWED_OPS = [
    'root_probe',
    'root_scan',
    'fs_list',
    'fs_read',
    'fs_search',
    'log_tail'
];

function formatRootError(err, socketPath) {
    var sock = socketPath || ROOT_SOCKET_PATH;
    var code = err && err.code ? String(err.code) : '';
    var msg = err && err.message ? String(err.message) : String(err || 'unknown error');
    if (code === 'ENOENT') {
        return 'root helper not installed or socket missing (' + sock + ')';
    }
    if (code === 'EACCES' || code === 'EPERM') {
        return 'root helper permission denied (' + sock + ')';
    }
    if (code === 'ECONNREFUSED') {
        return 'root helper socket refused (' + sock + ')';
    }
    return msg.slice(0, 160);
}

function summarizeRootStatus(probeResult, nowMs) {
    var ts = typeof nowMs === 'number' ? nowMs : Date.now();
    if (!probeResult || typeof probeResult !== 'object') {
        return { state: 'unknown', label: 'on-demand', uid: null, error: null, ts: null };
    }
    if (!probeResult.ok) {
        var errStr = String(probeResult.error || 'error').slice(0, 80);
        return { state: 'error', label: 'err: ' + errStr, uid: null, error: errStr, ts: ts };
    }
    var d = probeResult.data || {};
    var uid = (typeof d.uid === 'number') ? d.uid : null;
    if (uid === 0) {
        return { state: 'ok', label: 'OK uid0', uid: 0, error: null, ts: ts };
    }
    return {
        state: 'ok',
        label: uid !== null ? ('OK uid' + uid) : 'OK',
        uid: uid,
        error: null,
        ts: ts
    };
}

function requestRootHelper(op, params, opts) {
    var o = opts && typeof opts === 'object' ? opts : {};
    var opName = typeof op === 'string' ? op.trim() : '';
    if (ROOT_ALLOWED_OPS.indexOf(opName) < 0) {
        return Promise.resolve({
            ok: false,
            op: opName || null,
            error: 'root helper op not allowed',
            truncated: false,
            data: null
        });
    }
    var payload = { op: opName };
    var authToken = o.authToken || ensureRootToken(o.dataDir, o.fs, o.crypto);
    if (authToken) payload.auth = authToken;
    if (params && typeof params === 'object' && !Array.isArray(params)) {
        payload.params = params;
    }
    var line;
    try {
        line = JSON.stringify(payload) + '\n';
    } catch (je) {
        return Promise.resolve({
            ok: false,
            op: opName,
            error: 'invalid root helper request',
            truncated: false,
            data: null
        });
    }
    if (Buffer.byteLength(line, 'utf8') > ROOT_MAX_REQUEST_BYTES) {
        return Promise.resolve({
            ok: false,
            op: opName,
            error: 'root helper request too large',
            truncated: false,
            data: null
        });
    }

    var socketPath = o.socketPath || ROOT_SOCKET_PATH;
    var defaultTimeout = opName === 'root_probe' ? ROOT_PROBE_TIMEOUT_MS : ROOT_SCAN_TIMEOUT_MS;
    var timeoutMs = (typeof o.timeoutMs === 'number' && o.timeoutMs > 0) ? o.timeoutMs : defaultTimeout;
    var maxBytes = (typeof o.maxBytes === 'number' && o.maxBytes > 0) ? o.maxBytes : ROOT_MAX_RESPONSE_BYTES;
    var netApi = o.net || net;

    return new Promise(function (resolve) {
        var settled = false;
        var chunks = [];
        var totalBytes = 0;
        var sock = null;
        var timer = null;

        function done(res) {
            if (settled) return;
            settled = true;
            if (timer) {
                clearTimeout(timer);
                timer = null;
            }
            if (sock) {
                try { sock.destroy(); } catch (de) {}
            }
            resolve(res);
        }

        timer = setTimeout(function () {
            done({
                ok: false,
                op: opName,
                error: 'root helper timeout (' + timeoutMs + 'ms)',
                truncated: false,
                data: null
            });
        }, timeoutMs);
        if (timer && typeof timer.unref === 'function') timer.unref();

        try {
            sock = netApi.connect({ path: socketPath });
        } catch (ce) {
            done({
                ok: false,
                op: opName,
                error: formatRootError(ce, socketPath),
                truncated: false,
                data: null
            });
            return;
        }

        sock.on('connect', function () {
            try {
                sock.write(line);
            } catch (we) {
                done({
                    ok: false,
                    op: opName,
                    error: formatRootError(we, socketPath),
                    truncated: false,
                    data: null
                });
            }
        });

        sock.on('data', function (chunk) {
            var buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk, 'utf8');
            totalBytes += buf.length;
            if (totalBytes > maxBytes) {
                done({
                    ok: false,
                    op: opName,
                    error: 'root helper response exceeds ' + maxBytes + ' bytes',
                    truncated: true,
                    data: null
                });
                return;
            }
            chunks.push(buf);
        });

        function parsedFromChunks() {
            var raw = Buffer.concat(chunks).toString('utf8').trim();
            if (!raw) return null;
            try {
                var parsed = JSON.parse(raw.split('\n')[0]);
                return (parsed && typeof parsed === 'object') ? parsed : null;
            } catch (pe) {
                return null;
            }
        }

        function doneFromParsed(parsed, transportErr) {
            done({
                ok: !!parsed.ok,
                op: parsed.op || opName,
                helperVersion: parsed.helperVersion || null,
                callerUid: parsed.callerUid !== undefined ? parsed.callerUid : null,
                error: parsed.ok ? null : (parsed.error ? String(parsed.error).slice(0, 160) : 'root helper error'),
                truncated: !!parsed.truncated,
                durationMs: typeof parsed.durationMs === 'number' ? parsed.durationMs : null,
                transportError: transportErr || null,
                data: parsed.ok ? (parsed.data || null) : null
            });
        }

        sock.on('end', function () {
            var parsed = parsedFromChunks();
            if (!parsed) {
                done({
                    ok: false,
                    op: opName,
                    error: chunks.length ? 'root helper returned invalid JSON' : 'root helper returned empty response',
                    truncated: false,
                    data: null
                });
                return;
            }
            doneFromParsed(parsed, null);
        });

        sock.on('error', function (err) {
            // A reset can follow a complete response line (helper exited with
            // unread request bytes in 0.1.0): the buffered JSON wins.
            var parsed = parsedFromChunks();
            if (parsed) {
                doneFromParsed(parsed, formatRootError(err, socketPath));
                return;
            }
            done({
                ok: false,
                op: opName,
                error: formatRootError(err, socketPath),
                truncated: false,
                data: null
            });
        });
    });
}

function probeRootHelper(opts) {
    return requestRootHelper('root_probe', {}, opts);
}

function scanRootHelper(params, opts) {
    return requestRootHelper('root_scan', params || {}, opts);
}

module.exports = {
    ROOT_SOCKET_PATH: ROOT_SOCKET_PATH,
    ROOT_PROBE_TIMEOUT_MS: ROOT_PROBE_TIMEOUT_MS,
    ROOT_SCAN_TIMEOUT_MS: ROOT_SCAN_TIMEOUT_MS,
    ROOT_MAX_RESPONSE_BYTES: ROOT_MAX_RESPONSE_BYTES,
    ROOT_MAX_REQUEST_BYTES: ROOT_MAX_REQUEST_BYTES,
    ROOT_ALLOWED_OPS: ROOT_ALLOWED_OPS,
    formatRootError: formatRootError,
    summarizeRootStatus: summarizeRootStatus,
    ensureRootToken: ensureRootToken,
    TOKEN_FILE_NAME: TOKEN_FILE_NAME,
    requestRootHelper: requestRootHelper,
    probeRootHelper: probeRootHelper,
    scanRootHelper: scanRootHelper
};
