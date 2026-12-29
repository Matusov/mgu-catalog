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
function tokenCandidates(dataDir, opts) {
    var o = opts || {}; var out = []; var seen = {};
    function add(src, dir) { if (dir && !seen[dir]) { seen[dir]=1; out.push({source:src,dir:dir}); } }
    add('ctx', typeof dataDir==='string'?dataDir:'');
    var cwd=o.cwd; if(cwd===undefined){try{cwd=process.cwd();}catch(e){cwd='';}}
    if(cwd){ if(pathMod.basename(cwd)==='data')add('cwd',cwd); add('cwd-data',pathMod.join(cwd,'data')); }
    var appDir=o.appDir||__dirname;
    if(appDir){ if(pathMod.basename(appDir)==='source')add('dirname',pathMod.join(pathMod.dirname(appDir),'data')); add('dirname-data',pathMod.join(appDir,'data')); }
    var uid=o.uid; if(uid===undefined){try{uid=process.getuid();}catch(e){}}
    if(typeof uid==='number'&&uid>0)add('uidpath','/var/opt/public/oap/oap_'+uid+'/data');
    return out;
}
function ensureRootTokenDetailed(dataDir, fsApi, cryptoApi, opts) {
    var f=fsApi||fs,c=cryptoApi||crypto,diag=[];
    var cands=tokenCandidates(dataDir,opts);
    for(var i=0;i<cands.length;i++){
      var tokenPath=pathMod.join(cands[i].dir,TOKEN_FILE_NAME);
      try{
        if(f.lstatSync && f.lstatSync(tokenPath).isSymbolicLink()){f.unlinkSync(tokenPath);diag.push(cands[i].source+':symlink-removed/'+TOKEN_FILE_NAME);}
        else{
          var existing=f.readFileSync(tokenPath,'utf8').replace(/\s+$/,'');
          if(/^[0-9a-f]{64}$/.test(existing)){try{f.chmodSync(tokenPath,0o600);}catch(e){}
            return {token:existing,diag:cands[i].source+':read-ok/'+TOKEN_FILE_NAME};}
          diag.push(cands[i].source+':bad-format/'+TOKEN_FILE_NAME);
          try{f.unlinkSync(tokenPath);}catch(e3){}
        }
      }catch(e){diag.push(cands[i].source+':read-'+(e.code||'ERR')+'/'+TOKEN_FILE_NAME);}
      try{var token=c.randomBytes(32).toString('hex');
        f.writeFileSync(tokenPath,token+'\n',{mode:0o600,flag:'wx'});
        try{f.chmodSync(tokenPath,0o600);}catch(e){}
        return {token:token,diag:cands[i].source+':created/'+TOKEN_FILE_NAME};
      }catch(e2){diag.push(cands[i].source+':write-'+(e2.code||'ERR')+'/'+TOKEN_FILE_NAME);}
    }
    return {token:null,diag:diag.join(',').slice(0,240)||'no-candidates'};
}
function ensureRootToken(dataDir, fsApi, cryptoApi, opts) {
    return ensureRootTokenDetailed(dataDir,fsApi,cryptoApi,opts).token;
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
    'log_tail',
    'saved_log_search',
    'saved_log_download',
    'file_download'
];
var ROOT_BINARY_OPS = ['saved_log_download', 'file_download'];
var binaryTransferInFlight = false;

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
    var isBinary = ROOT_BINARY_OPS.indexOf(opName) >= 0;
    if (isBinary && binaryTransferInFlight) {
        return Promise.resolve({
            ok: false, op: opName,
            error: 'binary transfer already in progress',
            truncated: false, data: null
        });
    }
    if (isBinary) binaryTransferInFlight = true;
    function releaseBinary() { if (isBinary) binaryTransferInFlight = false; }
    var payload = { op: opName };
    var tokRes = o.authToken ? {token:o.authToken,diag:'provided'} : ensureRootTokenDetailed(o.dataDir, o.fs, o.crypto, o);
    if (tokRes.token) payload.auth = tokRes.token;
    payload.authDiag = tokRes.diag;
    if (params && typeof params === 'object' && !Array.isArray(params)) {
        payload.params = params;
    }
    var line;
    try {
        line = JSON.stringify(payload) + '\n';
    } catch (je) {
        releaseBinary();
        return Promise.resolve({
            ok: false,
            op: opName,
            error: 'invalid root helper request',
            truncated: false,
            data: null
        });
    }
    if (Buffer.byteLength(line, 'utf8') > ROOT_MAX_REQUEST_BYTES) {
        releaseBinary();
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
            releaseBinary();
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
                error: parsed.ok ? null : (parsed.error ? String(parsed.error).slice(0, 420) : 'root helper error'),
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


/* ---- Relay command signing (relay v50) verification contract ----
 * Every queued relay command item carries sig:{v:1,nonce,exp,mac} where
 * mac = HMAC-SHA256 hex, key = the scoped X7 token (UTF-8 bytes), over
 * the canonical UTF-8 string:
 *   x7cmd-v1\n<id>\n<ts>\n<exp>\n<nonce>\n<type>\n<role>\n<text>\n
 *   <profile-or-empty>\n<op-or-empty>\n<canonical-json-params-or-empty>
 * canonical-json = JSON with object keys sorted recursively, no spaces.
 * exp is unix seconds (say: ts+86400, other types: ts+600, matching relay
 * queue expiry). The app MUST verify before acting on any command and
 * reject missing/invalid/expired sig (allow <=300s clock skew), and keep
 * its existing id dedupe as the replay guard. main.js integration: call
 * verifyRelayCommand(item, x7Token) for each polled item; drop on !ok. */
function canonicalJson(value) {
    if (value === null || value === undefined) return 'null';
    if (Array.isArray(value)) {
        return '[' + value.map(canonicalJson).join(',') + ']';
    }
    if (typeof value === 'object') {
        var keys = Object.keys(value).sort();
        var parts = [];
        for (var i = 0; i < keys.length; i++) {
            if (value[keys[i]] === undefined) continue;
            parts.push(JSON.stringify(keys[i]) + ':' + canonicalJson(value[keys[i]]));
        }
        return '{' + parts.join(',') + '}';
    }
    return JSON.stringify(value);
}
function relayCommandCanonical(item) {
    var sig = (item && item.sig) || {};
    return [
        'x7cmd-v1',
        String(item.id), String(item.ts), String(sig.exp), String(sig.nonce),
        String(item.type || ''), String(item.role || ''), String(item.text || ''),
        item.profile ? String(item.profile) : '',
        item.op ? String(item.op) : '',
        item.params ? canonicalJson(item.params) : ''
    ].join('\n');
}
function verifyRelayCommand(item, x7Token, nowSec) {
    if (!item || typeof item !== 'object' || typeof x7Token !== 'string' || !x7Token) {
        return { ok: false, error: 'missing command or token' };
    }
    var sig = item.sig;
    if (!sig || sig.v !== 1 || typeof sig.nonce !== 'string' ||
            !/^[0-9a-f]{32}$/.test(sig.nonce) ||
            typeof sig.exp !== 'number' || !isFinite(sig.exp) ||
            typeof sig.mac !== 'string' || !/^[0-9a-f]{64}$/.test(sig.mac) ||
            typeof item.id !== 'number' || typeof item.ts !== 'number') {
        return { ok: false, error: 'missing or malformed command signature' };
    }
    var now = typeof nowSec === 'number' ? nowSec : Math.floor(Date.now() / 1000);
    if (now > sig.exp + 300) return { ok: false, error: 'command signature expired' };
    var expected = crypto.createHmac('sha256', Buffer.from(x7Token, 'utf8'))
        .update(relayCommandCanonical(item), 'utf8').digest('hex');
    var a = Buffer.from(expected, 'utf8');
    var b = Buffer.from(sig.mac, 'utf8');
    var match = false;
    if (a.length === b.length) {
        if (crypto.timingSafeEqual) match = crypto.timingSafeEqual(a, b);
        else {
            var diff = 0;
            for (var i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
            match = diff === 0;
        }
    }
    return match ? { ok: true, error: null }
                 : { ok: false, error: 'command signature mismatch' };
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
    ensureRootTokenDetailed: ensureRootTokenDetailed,
    tokenCandidates: tokenCandidates,
    TOKEN_FILE_NAME: TOKEN_FILE_NAME,
    requestRootHelper: requestRootHelper,
    probeRootHelper: probeRootHelper,
    ROOT_BINARY_OPS: ROOT_BINARY_OPS,
    isBinaryTransferInFlight: function () { return binaryTransferInFlight; },
    canonicalJson: canonicalJson,
    relayCommandCanonical: relayCommandCanonical,
    verifyRelayCommand: verifyRelayCommand,
    scanRootHelper: scanRootHelper
};
