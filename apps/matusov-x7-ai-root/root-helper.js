'use strict';
/* root-helper.js - X7 AI read-only root helper v0.1.7 (Node 8 compatible).
 *
 * Activated per connection by systemd socket activation:
 *   ListenStream=/run/matusov-x7-ai-root/ctl.sock
 *   ExecStart=/usr/bin/node /var/opt/matusov-x7-ai-root/current/root-helper.js %i
 *
 * Protocol: one strict JSON request line (<= 8192 bytes), one JSON response line, exit.
 * Security: exact caller UID 12274 parsed from %i last dash segment; strict op allowlist;
 * read-only only; path denylist + realpath check; secret/VIN redaction; bounded caps.
 */

var fs = require('fs');
var pathMod = require('path');
var os = require('os');
var childProcess = require('child_process');
var crypto = require('crypto');
var zlib = require('zlib');

var HELPER_VERSION = '0.1.7';
var ALLOWED_CALLER_UID = 12274;
var SOCKET_PATH = '/run/matusov-x7-ai-root/ctl.sock';
var MAX_REQUEST_BYTES = 8192;
var MAX_RESPONSE_BYTES = 220 * 1024;
var MAX_PATH_LEN = 512;
var LIST_CAP = 300;
var READ_CAP = 32768;
var SEARCH_VISITED_CAP = 8000;
var SEARCH_MATCH_CAP = 100;
var SEARCH_FILE_CAP = 65536;
var SEARCH_SNIPPET_CAP = 200;
var LOG_TAIL_CAP = 32768;
var SCAN_LOG_TAIL_CAP = 8192;
var PROC_TOP_LIMIT = 120;
var CPU_SAMPLE_MS = 250;
var EXEC_TIMEOUT_MS = 3000;
var EXEC_MAX_BUFFER = 65536;
var CLK_TCK = 100;
var SAVED_LOG_DIR = '/var/opt/mgu-updater/logs';
var SAVED_LOG_COMPRESSED_CAP = 2 * 1024 * 1024;
var SAVED_LOG_DECOMPRESSED_CAP = 8 * 1024 * 1024;
var SAVED_LOG_MATCH_CAP = 80;
var SAVED_LOG_LINE_CAP = 500;
var SAVED_LOG_DOWNLOAD_CHUNK_CAP = 32768;
var FILE_DOWNLOAD_MAX_BYTES = 8 * 1024 * 1024;
var FILE_DOWNLOAD_CHUNK_CAP = 32768;
var FILE_DOWNLOAD_RATE_MAX_PER_MIN = 30;
var FILE_DOWNLOAD_LOCK_STALE_MS = 120000;
var BINARY_STATE_DIR = '/run/matusov-x7-ai-root';

var ALLOWED_OPS = [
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

var EXEC_ALLOWLIST = {
    df: '/bin/df',
    systemctl: '/usr/bin/systemctl'
};

var DENY_EXACT_SEGMENTS = [
    'shadow',
    'gshadow',
    'passwd',
    'htpasswd',
    '.netrc',
    '.gnupg',
    '.aws',
    '.azure',
    'keyrings',
    'connman',
    'wpa_supplicant.conf',
    '.ssh',
    'id_rsa',
    'id_ed25519',
    'id_ecdsa',
    'authorized_keys',
    'known_hosts',
    'keystore'
];

var DENY_SUBSTRINGS = [
    'token',
    'secret',
    'password',
    'credential',
    'keystore',
    'codinghmac',
    'codinghwpkey',
    'pair_code',
    'x7_token',
    'authorized_keys',
    'id_rsa',
    'id_ed25519',
    'id_ecdsa',
    'shadow',
    'passwd',
    'htpasswd',
    'netrc',
    'keyring',
    'gnupg',
    'wpa_supplicant',
    'private_key',
    'privatekey',
    'api_key',
    'apikey',
    'api-key',
    'authinfo',
    'login.keychain'
];

var DENY_EXTENSIONS = ['.pem', '.key', '.p12', '.pfx', '.jks', '.keytab', '.kdbx', '.ovpn'];
/* Whole subtrees no op may read/list/search/tail/download, even though
 * root_scan reads /proc internally for its fixed process/port sections. */
var DENY_PREFIXES = [
    '/proc', '/sys', '/dev', '/root', '/var/sys/sf',
    '/etc/ssl/private', '/run/secrets', '/var/run/secrets',
    '/var/lib/connman', '/etc/connman', '/etc/wpa_supplicant'
];

var LOG_ROOTS = ['/var/log', '/run', '/var/opt', '/tmp'];
var SERVICE_ROOTS = ['/etc/systemd/system', '/usr/lib/systemd/system', '/lib/systemd/system'];
var FS_SUMMARY_ROOTS = ['/', '/var/opt', '/run', '/etc/oap'];
var STORE_ROOTS = ['/var/opt/mgu-store', '/var/opt/mgu-deploy', '/var/opt/public/oap'];
var DISCOVERY_KEYWORDS = ['comfort', 'seat', 'coding', 'fault', 'dtc', 'massage', 'sitz', 'tasu', 'diag', 'doip', 'hsfz', 'smfa', 'smbf', 'smfah', 'smbfh', 'seatcommandproxy'];
var REQUIRED_OAP_UIDS = [12242, 12243];
var SCAN_DEFAULT_SECTIONS = [
    'identity',
    'processes',
    'oapMapping',
    'storeInstalled',
    'services',
    'ports',
    'fsRoots',
    'logs',
    'vsomeip',
    'discoveryMeta',
    'diagnosticMeta'
];
var SCAN_LOG_TAIL_CANDIDATES = [
    '/run/mgu-uplink/uplink.log',
    '/run/mgu-uplink/mgu-uplink.log',
    '/var/opt/public/oap/store.log',
    '/var/opt/mgu-store/store.log',
    '/var/opt/mgu-deploy/deploy.log'
];

var PROC_NET_STATES = {
    '01': 'ESTABLISHED',
    '02': 'SYN_SENT',
    '03': 'SYN_RECV',
    '04': 'FIN_WAIT1',
    '05': 'FIN_WAIT2',
    '06': 'TIME_WAIT',
    '07': 'CLOSE',
    '08': 'CLOSE_WAIT',
    '09': 'LAST_ACK',
    '0A': 'LISTEN',
    '0B': 'CLOSING'
};

var HELPER_CAPABILITIES = [
    'root_probe',
    'root_scan',
    'fs_list',
    'fs_read',
    'fs_search',
    'log_tail',
    'saved_log_search',
    'saved_log_download',
    'file_download',
    'read_only',
    'no_network',
    'no_vehicle_writes',
    'audit_journal',
    'binary_lock_tmpfs',
    'no_arbitrary_shell'
];

function clampInt(val, minVal, maxVal, fallback) {
    var n = Number(val);
    if (typeof val === 'boolean' || val === null || val === undefined || !isFinite(n)) {
        return fallback;
    }
    n = Math.floor(n);
    if (n < minVal) return minVal;
    if (n > maxVal) return maxVal;
    return n;
}

function isPlainObject(v) {
    return !!v && typeof v === 'object' && !Array.isArray(v);
}

/** Open read-only without following a final symlink and without blocking
 * on a FIFO/device (caller fstats and requires a regular file). Falls back
 * to plain 'r' only where the platform/fs stub lacks the constants. */
function openReadOnly(f, filePath) {
    var c = (f && f.constants) || fs.constants || {};
    if (typeof c.O_RDONLY === 'number' && typeof c.O_NOFOLLOW === 'number') {
        var flags = c.O_RDONLY | c.O_NOFOLLOW;
        if (typeof c.O_NONBLOCK === 'number') flags |= c.O_NONBLOCK;
        return f.openSync(filePath, flags);
    }
    return f.openSync(filePath, 'r');
}


/** Redacted shape of the instance argument for diagnostics: lengths and
 * character classes only, never the raw value. */
function instanceShape(instanceArg) {
    var inst = typeof instanceArg === 'string' ? instanceArg : '';
    var dashes = 0, digits = 0, alpha = 0, other = 0, i, c;
    for (i = 0; i < inst.length; i++) {
        c = inst.charAt(i);
        if (c === '-') dashes++;
        else if (c >= '0' && c <= '9') digits++;
        else if ((c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z')) alpha++;
        else other++;
    }
    return 'shape len=' + inst.length + ' dashes=' + dashes + ' digits=' + digits +
        ' alpha=' + alpha + ' other=' + other;
}

/** Parse caller UID strictly from systemd Accept=yes instance arg %i (last dash segment).
 * systemd may pass the instance escaped (dashes as \x2d); unescape before parsing.
 * allowedUid defaults to the known X7 AI uid; main() passes the MainApp registry uid when readable. */
function parseCallerUid(instanceArg, allowedUid) {
    var allowed = (typeof allowedUid === 'number' && allowedUid > 0) ? allowedUid : ALLOWED_CALLER_UID;
    if (typeof instanceArg !== 'string') {
        return { ok: false, uid: null, error: 'missing instance argument' };
    }
    var inst = instanceArg.replace(/\\x2d/g, '-');
    if (!inst || inst.length > 256 || /\s/.test(inst)) {
        return { ok: false, uid: null, error: 'invalid instance argument' };
    }
    var dashIdx = inst.lastIndexOf('-');
    if (dashIdx < 0 || dashIdx === inst.length - 1) {
        return { ok: false, uid: null, error: 'instance argument missing caller uid segment (' + instanceShape(instanceArg) + ')' };
    }
    var seg = inst.slice(dashIdx + 1);
    if (!/^\d+$/.test(seg)) {
        return { ok: false, uid: null, error: 'caller uid segment is not numeric (' + instanceShape(instanceArg) + ')' };
    }
    var uid = Number(seg);
    if (!isFinite(uid) || uid !== allowed) {
        return { ok: false, uid: uid, error: 'caller uid ' + seg + ' rejected (expected ' + allowed + ')' };
    }
    return { ok: true, uid: uid, error: null };
}

/** X7 AI's uid from MainApp's registry, or null. Trusted only when every path
 * component from oap_12201 down is no symlink, owned by MainApp (12201) or root,
 * and not world-writable, so another app cannot plant a registry entry. */
function resolveAppUid(fsApi, rootPrefix) {
    var f = fsApi || fs;
    var prefix = rootPrefix || '';
    var mgrDir = prefix + '/var/opt/public/oap/oap_12201';
    var rel = ['data', 'apps', 'matusov_x7_ai.json'];
    var cur = mgrDir;
    try {
        for (var i = 0; i <= rel.length; i++) {
            if (i > 0) cur = cur + '/' + rel[i - 1];
            var st = f.lstatSync(cur);
            if (st.isSymbolicLink()) return null;
            if (st.uid !== 12201 && st.uid !== 0) return null;
            if (st.mode & 0o002) return null;
        }
        var entry = JSON.parse(f.readFileSync(cur, 'utf8'));
        var v = entry && entry.userId;
        var uid = (typeof v === 'number' || (typeof v === 'string' && /^\d+$/.test(v))) ? Number(v) : NaN;
        if (!isFinite(uid) || uid !== Math.floor(uid) || uid <= 12201 || uid > 60000) return null;
        return uid;
    } catch (e) {
        return null;
    }
}


/** Token fallback auth for head units whose systemd does not put the peer
 * uid in the Accept=yes instance name (car evidence Dec 23 2026: instance
 * had no dash segment at all, unlike stock systemd <n>-<pid>-<uid>).
 * The app creates a random 32-byte hex token in its own data dir
 * (/var/opt/public/oap/oap_<uid>/data/root-helper-token, mode 0600, owned
 * by the app uid; app/data dirs may be MainApp uid 12201 mode 0750).
 * Helper trusts dirs owned by 12201/root/app uid, never world-writable,
 * and requires token uid=app, mode exactly 0600, non-symlink, constant-time. */

function octMode(m){return '0'+(m&0o7777).toString(8);}
function tokenDiag(allowedUid,fsApi,rootPrefix){
 var f=fsApi||fs,prefix=rootPrefix||'';
 var appDir=prefix+'/var/opt/public/oap/oap_'+allowedUid,dataDir=appDir+'/data',tokenPath=dataDir+'/root-helper-token';
 function st(p){try{var x=f.lstatSync(p);return 'uid'+x.uid+'/'+octMode(x.mode)+(x.isSymbolicLink()?'/link':'');}catch(e){return 'missing-'+(e.code||'ERR');}}
 return 'tok uid'+allowedUid+' app='+st(appDir)+' data='+st(dataDir)+' file='+st(tokenPath);
}
function verifyTokenAuth(authToken, allowedUid, fsApi, rootPrefix) {
    var f = fsApi || fs;
    var prefix = rootPrefix || '';
    if (typeof authToken !== 'string' || !/^[0-9a-f]{64}$/.test(authToken)) return false;
    if (typeof allowedUid !== 'number' || allowedUid <= 0) return false;
    var appDir = prefix + '/var/opt/public/oap/oap_' + allowedUid;
    var dataDir = appDir + '/data';
    var tokenPath = dataDir + '/root-helper-token';
    try {
        var dirs = [appDir, dataDir];
        for (var i = 0; i < dirs.length; i++) {
            var dst = f.lstatSync(dirs[i]);
            if (dst.isSymbolicLink() || !dst.isDirectory()) return false;
            if (dst.uid !== allowedUid && dst.uid !== 12201 && dst.uid !== 0) return false;
            if (dst.mode & 0o002) return false;
        }
        var st = f.lstatSync(tokenPath);
        if (st.isSymbolicLink() || !st.isFile()) return false;
        if (st.uid !== allowedUid) return false;
        if ((st.mode & 0o777) !== 0o600) return false;
        if (st.size < 64 || st.size > 65) return false;
        var stored;
        if (typeof f.openSync === 'function' && typeof f.fstatSync === 'function' &&
                typeof f.readSync === 'function') {
            // Re-verify owner/mode/type on the opened inode (no symlink race).
            var tfd = openReadOnly(f, tokenPath);
            try {
                var fst = f.fstatSync(tfd);
                if (!fst.isFile() || fst.uid !== allowedUid ||
                        (fst.mode & 0o777) !== 0o600 || fst.size < 64 || fst.size > 65) return false;
                var tbuf = Buffer.alloc(65);
                var tgot = f.readSync(tfd, tbuf, 0, 65, 0);
                stored = tbuf.slice(0, tgot).toString('utf8').replace(/\s+$/, '');
            } finally {
                try { f.closeSync(tfd); } catch (ce) {}
            }
        } else {
            stored = f.readFileSync(tokenPath, 'utf8').replace(/\s+$/, '');
        }
        if (!/^[0-9a-f]{64}$/.test(stored)) return false;
        var a = Buffer.from(stored, 'utf8');
        var b = Buffer.from(authToken, 'utf8');
        if (a.length !== b.length) return false;
        if (crypto.timingSafeEqual) return crypto.timingSafeEqual(a, b);
        var diff = 0;
        for (var j = 0; j < a.length; j++) diff |= a[j] ^ b[j];
        return diff === 0;
    } catch (e) {
        return false;
    }
}

function redactText(input) {
    if (input === null || input === undefined) return '';
    var s = String(input);
    if (!s) return s;
    // Bearer / Authorization headers
    s = s.replace(/(authorization\s*[:=]\s*bearer\s+)[A-Za-z0-9\-._~+\/=]+/gi, '$1[REDACTED]');
    s = s.replace(/(bearer\s+)[A-Za-z0-9\-._~+\/=]{12,}/gi, '$1[REDACTED]');
    // Key-value secrets (token, secret, password, credential, api_key, pair_code, pairCode, x7_token)
    s = s.replace(/((?:x7_token|pair_code|paircode|api[_-]?key|access[_-]?token|refresh[_-]?token|auth[_-]?token|token|secret|password|passwd|credential|codinghmac|codinghwpkey)\s*["']?\s*[:=]\s*["']?)([^\s"',;}{&]{3,})/gi, '$1[REDACTED]');
    // Long hex blobs (>= 32 hex chars)
    s = s.replace(/\b[0-9a-fA-F]{32,}\b/g, '[REDACTED_HEX]');
    // BMW / ISO 3779 VIN (17 chars, excluding I, O, Q, must contain both letters and digits)
    s = s.replace(/\b(?=[A-HJ-NPR-Z0-9]*[A-HJ-NPR-Z])(?=[A-HJ-NPR-Z0-9]*\d)[A-HJ-NPR-Z0-9]{17}\b/g, function (m) {
        // Avoid redacting common hex/all-digit or timestamp strings
        if (/^[0-9a-f]{17}$/.test(m)) return m;
        return '[REDACTED_VIN]';
    });
    // Long base64-like tokens (>= 36 chars + optional padding, containing +/= or mixed case + digits)
    s = s.replace(/[A-Za-z0-9+\/_-]{36,}={0,2}/g, function (m) {
        if (m.indexOf('/') === 0 && m.indexOf('=') < 0 && m.indexOf('+') < 0 && /^\/[A-Za-z0-9._\/-]+$/.test(m)) {
            return m;
        }
        var hasUpper = /[A-Z]/.test(m);
        var hasLower = /[a-z]/.test(m);
        var hasDigit = /\d/.test(m);
        var hasSym = /[+=]/.test(m);
        if ((hasUpper && hasLower && hasDigit) || hasSym) {
            return '[REDACTED_B64]';
        }
        return m;
    });
    return s;
}

function isDeniedSegment(seg) {
    if (!seg) return false;
    var low = String(seg).toLowerCase();
    var i;
    for (i = 0; i < DENY_EXACT_SEGMENTS.length; i++) {
        if (low === DENY_EXACT_SEGMENTS[i]) return true;
    }
    for (i = 0; i < DENY_SUBSTRINGS.length; i++) {
        if (low.indexOf(DENY_SUBSTRINGS[i]) >= 0) return true;
    }
    if (/(^|[._-])psk([._-]|$)/.test(low)) return true;
    for (i = 0; i < DENY_EXTENSIONS.length; i++) {
        var ext = DENY_EXTENSIONS[i];
        if (low.length > ext.length && low.slice(low.length - ext.length) === ext) {
            return true;
        }
    }
    return false;
}

function isDeniedPrefix(normPath) {
    var p = String(normPath || '');
    for (var i = 0; i < DENY_PREFIXES.length; i++) {
        if (p === DENY_PREFIXES[i] || p.indexOf(DENY_PREFIXES[i] + '/') === 0) return true;
    }
    return false;
}

function hasDeniedPathSegment(normPath) {
    var parts = String(normPath).split('/');
    for (var i = 0; i < parts.length; i++) {
        if (isDeniedSegment(parts[i])) return true;
    }
    return false;
}

function validatePath(rawPath, fsApi, opts) {
    var o = opts || {};
    if (typeof rawPath !== 'string' || !rawPath) {
        return { ok: false, path: null, realPath: null, error: 'path required' };
    }
    if (rawPath.length > MAX_PATH_LEN) {
        return { ok: false, path: null, realPath: null, error: 'path too long' };
    }
    if (rawPath.indexOf('\0') >= 0) {
        return { ok: false, path: null, realPath: null, error: 'NUL byte rejected' };
    }
    if (rawPath.charAt(0) !== '/') {
        return { ok: false, path: null, realPath: null, error: 'absolute path required' };
    }
    // Reject explicit parent traversal before normalizing
    var rawParts = rawPath.split('/');
    for (var i = 0; i < rawParts.length; i++) {
        if (rawParts[i] === '..') {
            return { ok: false, path: null, realPath: null, error: 'path traversal rejected' };
        }
    }
    var norm = pathMod.posix.normalize(rawPath);
    if (!norm || norm.charAt(0) !== '/') {
        return { ok: false, path: null, realPath: null, error: 'invalid path' };
    }
    if (hasDeniedPathSegment(norm) || isDeniedPrefix(norm)) {
        return { ok: false, path: null, realPath: null, error: 'path denied' };
    }
    var real = norm;
    var f = fsApi || fs;
    if (f && typeof f.realpathSync === 'function') {
        try {
            real = f.realpathSync(norm);
        } catch (e) {
            if (o.mustExist) {
                return { ok: false, path: null, realPath: null, error: 'path unavailable: ' + (e && e.code || 'ENOENT') };
            }
            real = norm;
        }
    }
    if (hasDeniedPathSegment(real) || isDeniedPrefix(real)) {
        return { ok: false, path: null, realPath: null, error: 'resolved path denied' };
    }
    return { ok: true, path: norm, realPath: real, error: null };
}

function isLogPathAllowed(normPath) {
    var low = String(normPath).toLowerCase();
    var base = pathMod.posix.basename(low);
    if (/\.log(\.\d+)?$|\.txt$|journal|messages|syslog/.test(base)) return true;
    for (var i = 0; i < LOG_ROOTS.length; i++) {
        var root = LOG_ROOTS[i];
        if (normPath === root || normPath.indexOf(root + '/') === 0) return true;
    }
    return false;
}

function isLogLikeName(name) {
    var low = String(name || '').toLowerCase();
    return /\.log(\.\d+)?$|\.err$|\.out$|syslog|messages|journal/.test(low);
}

function isBinaryBuffer(buf) {
    if (!buf || !buf.length) return false;
    var limit = Math.min(buf.length, 4096);
    for (var i = 0; i < limit; i++) {
        if (buf[i] === 0) return true;
    }
    return false;
}

function validateKeywords(raw) {
    var arr = [];
    if (Array.isArray(raw)) arr = raw;
    else if (typeof raw === 'string' && raw.trim()) arr = [raw.trim()];
    if (!arr.length) return { ok: false, keywords: [], error: 'keywords required' };
    if (arr.length > 8) return { ok: false, keywords: [], error: 'too many keywords (max 8)' };
    var out = [];
    for (var i = 0; i < arr.length; i++) {
        if (typeof arr[i] !== 'string') return { ok: false, keywords: [], error: 'keyword must be string' };
        var kw = arr[i].trim().toLowerCase();
        if (!kw || kw.length > 48 || kw.indexOf('\0') >= 0) {
            return { ok: false, keywords: [], error: 'invalid keyword' };
        }
        out.push(kw);
    }
    return { ok: true, keywords: out, error: null };
}

/** Strict request parser: single plain object with allowlisted op and optional params object. */
function parseRequestLine(lineBufOrStr) {
    var str;
    var byteLen;
    if (Buffer.isBuffer(lineBufOrStr)) {
        byteLen = lineBufOrStr.length;
        str = lineBufOrStr.toString('utf8');
    } else if (typeof lineBufOrStr === 'string') {
        byteLen = Buffer.byteLength(lineBufOrStr, 'utf8');
        str = lineBufOrStr;
    } else {
        return { ok: false, op: null, params: {}, error: 'request must be string or buffer' };
    }
    if (byteLen === 0) {
        return { ok: false, op: null, params: {}, error: 'empty request' };
    }
    if (byteLen > MAX_REQUEST_BYTES) {
        return { ok: false, op: null, params: {}, error: 'request exceeds ' + MAX_REQUEST_BYTES + ' bytes' };
    }
    var trimmed = str.replace(/\r?\n$/, '');
    if (!trimmed || trimmed.indexOf('\n') >= 0 || trimmed.indexOf('\r') >= 0) {
        return { ok: false, op: null, params: {}, error: 'request must be a single JSON line' };
    }
    var parsed;
    try {
        parsed = JSON.parse(trimmed);
    } catch (e) {
        return { ok: false, op: null, params: {}, error: 'invalid JSON request' };
    }
    if (!isPlainObject(parsed)) {
        return { ok: false, op: null, params: {}, error: 'request must be a JSON object' };
    }
    var keys = Object.keys(parsed);
    for (var i = 0; i < keys.length; i++) {
        if (keys[i] !== 'op' && keys[i] !== 'params' && keys[i] !== 'auth' && keys[i] !== 'authDiag') {
            return { ok: false, op: null, params: {}, error: 'unexpected field: ' + keys[i] };
        }
    }
    if (typeof parsed.op !== 'string' || ALLOWED_OPS.indexOf(parsed.op) < 0) {
        return { ok: false, op: typeof parsed.op === 'string' ? parsed.op : null, params: {}, error: 'op not allowed' };
    }
    var params = {};
    if (parsed.params !== undefined) {
        if (!isPlainObject(parsed.params)) {
            return { ok: false, op: parsed.op, params: {}, error: 'params must be an object' };
        }
        params = parsed.params;
    }
    return { ok: true, op: parsed.op, params: params, auth: typeof parsed.auth === 'string' ? parsed.auth : null, authDiag: typeof parsed.authDiag==='string'?parsed.authDiag.replace(/[^A-Za-z0-9_:\/.,-]/g,'').slice(0,240):null, error: null };
}

function safeReadUtf8(fsApi, filePath, maxBytes) {
    var fd = -1;
    try {
        var st = fsApi.statSync(filePath);
        if (!st || !st.isFile()) return { ok: false, error: 'not a file' };
        var cap = maxBytes || READ_CAP;
        var buf = Buffer.alloc(cap);
        fd = fsApi.openSync(filePath, 'r');
        var got = 0;
        while (got < cap) {
            var n = fsApi.readSync(fd, buf, got, cap - got, got);
            if (!n) break;
            got += n;
        }
        var slice = buf.slice(0, got);
        return {
            ok: true,
            text: slice.toString('utf8'),
            bytes: got,
            size: st.size,
            truncated: got >= cap && (st.size > got || st.size === 0)
        };
    } catch (e) {
        return { ok: false, error: String(e && e.code || e && e.message || e) };
    } finally {
        if (fd >= 0) {
            try { fsApi.closeSync(fd); } catch (ce) {}
        }
    }
}

function safeReadJson(fsApi, filePath, maxBytes) {
    var r = safeReadUtf8(fsApi, filePath, maxBytes || 32768);
    if (!r.ok) return r;
    try {
        return { ok: true, value: JSON.parse(r.text), size: r.size };
    } catch (e) {
        return { ok: false, error: 'invalid json' };
    }
}

function runAllowlistedExec(key, args, execFileFn) {
    var bin = EXEC_ALLOWLIST[key];
    if (!bin) return Promise.resolve({ ok: false, error: 'exec not allowlisted' });
    var fn = execFileFn || (childProcess && childProcess.execFile);
    if (typeof fn !== 'function') {
        return Promise.resolve({ ok: false, error: 'execFile unavailable' });
    }
    return new Promise(function (resolve) {
        try {
            fn(bin, args, {
                shell: false,
                timeout: EXEC_TIMEOUT_MS,
                maxBuffer: EXEC_MAX_BUFFER,
                windowsHide: true
            }, function (err, stdout, stderr) {
                if (err) {
                    resolve({
                        ok: false,
                        error: redactText(String(err.code || err.message || err)).slice(0, 120),
                        stdout: stdout ? String(stdout).slice(0, EXEC_MAX_BUFFER) : '',
                        stderr: stderr ? redactText(String(stderr)).slice(0, 512) : ''
                    });
                    return;
                }
                resolve({
                    ok: true,
                    stdout: stdout ? String(stdout).slice(0, EXEC_MAX_BUFFER) : '',
                    stderr: stderr ? redactText(String(stderr)).slice(0, 512) : ''
                });
            });
        } catch (e) {
            resolve({ ok: false, error: redactText(String(e && e.message || e)).slice(0, 120) });
        }
    });
}

function parseMeminfoText(text) {
    var out = { totalBytes: null, availableBytes: null, freeBytes: null, usedBytes: null, usedPct: null };
    if (!text) return out;
    var lines = String(text).split('\n');
    for (var i = 0; i < lines.length; i++) {
        var m = /^(MemTotal|MemFree|MemAvailable):\s*(\d+)\s*kB/i.exec(lines[i]);
        if (!m) continue;
        var val = Number(m[2]) * 1024;
        if (m[1].toLowerCase() === 'memtotal') out.totalBytes = val;
        else if (m[1].toLowerCase() === 'memfree') out.freeBytes = val;
        else if (m[1].toLowerCase() === 'memavailable') out.availableBytes = val;
    }
    if (out.totalBytes && out.availableBytes !== null) {
        out.usedBytes = Math.max(0, out.totalBytes - out.availableBytes);
        out.usedPct = Math.round((out.usedBytes / out.totalBytes) * 1000) / 10;
    } else if (out.totalBytes && out.freeBytes !== null) {
        out.usedBytes = Math.max(0, out.totalBytes - out.freeBytes);
        out.usedPct = Math.round((out.usedBytes / out.totalBytes) * 1000) / 10;
    }
    return out;
}

function parseDfKp(stdout) {
    var entries = [];
    if (!stdout) return entries;
    var lines = String(stdout).trim().split('\n');
    for (var i = 1; i < lines.length; i++) {
        var parts = lines[i].trim().split(/\s+/);
        if (parts.length < 6) continue;
        var totalKb = Number(parts[1]);
        var usedKb = Number(parts[2]);
        var availKb = Number(parts[3]);
        var pctStr = parts[4].replace('%', '');
        entries.push({
            fs: parts[0],
            totalBytes: isFinite(totalKb) ? totalKb * 1024 : null,
            usedBytes: isFinite(usedKb) ? usedKb * 1024 : null,
            availBytes: isFinite(availKb) ? availKb * 1024 : null,
            usePct: isFinite(Number(pctStr)) ? Number(pctStr) : null,
            mount: parts.slice(5).join(' ')
        });
    }
    return entries;
}

function collectIdentityAndHealth(deps, callerUid) {
    var f = deps.fs || fs;
    var o = deps.os || os;
    var p = deps.process || process;
    var procRoot = deps.procRoot || '/proc';
    var uid = (p && typeof p.getuid === 'function') ? p.getuid() : null;
    var gid = (p && typeof p.getgid === 'function') ? p.getgid() : null;
    var euid = (p && typeof p.geteuid === 'function') ? p.geteuid() : uid;
    var egid = (p && typeof p.getegid === 'function') ? p.getegid() : gid;
    var mem = null;
    var memRes = safeReadUtf8(f, pathMod.posix.join(procRoot, 'meminfo'), 4096);
    if (memRes.ok) {
        mem = parseMeminfoText(memRes.text);
    } else if (o && typeof o.totalmem === 'function' && typeof o.freemem === 'function') {
        var tot = o.totalmem();
        var fr = o.freemem();
        mem = {
            totalBytes: tot,
            freeBytes: fr,
            availableBytes: fr,
            usedBytes: Math.max(0, tot - fr),
            usedPct: tot > 0 ? Math.round(((tot - fr) / tot) * 1000) / 10 : null
        };
    }
    var kernel = null;
    if (o && typeof o.release === 'function') kernel = o.release();
    var verRes = safeReadUtf8(f, pathMod.posix.join(procRoot, 'version'), 512);
    if (verRes.ok && verRes.text.trim()) kernel = verRes.text.trim().slice(0, 160);
    var loadAvg = (o && typeof o.loadavg === 'function') ? o.loadavg() : null;
    var uptimeSec = (o && typeof o.uptime === 'function') ? Math.floor(o.uptime()) : null;
    var hostname = (o && typeof o.hostname === 'function') ? o.hostname() : null;

    return runAllowlistedExec('df', ['-kP', '/', '/var/opt'], deps.execFile).then(function (dfRes) {
        var disk = dfRes.ok ? parseDfKp(dfRes.stdout) : [];
        return {
            ok: true,
            truncated: false,
            data: {
                helperVersion: HELPER_VERSION,
                nodeVersion: p && p.version ? p.version : null,
                uid: uid,
                gid: gid,
                euid: euid,
                egid: egid,
                uid0: uid === 0,
                pid: p && p.pid ? p.pid : null,
                callerUid: callerUid !== undefined ? callerUid : null,
                socketPath: SOCKET_PATH,
                hostname: hostname,
                kernel: kernel,
                uptimeSec: uptimeSec,
                loadAvg: loadAvg,
                memory: mem,
                disk: disk,
                diskError: dfRes.ok ? null : dfRes.error,
                capabilities: HELPER_CAPABILITIES.slice()
            }
        };
    });
}

function parseProcStatTicks(statText) {
    if (!statText) return null;
    var closeIdx = statText.lastIndexOf(')');
    if (closeIdx < 0) return null;
    var rest = statText.slice(closeIdx + 2).trim().split(/\s+/);
    // rest[0]=state, rest[1]=ppid, rest[11]=utime, rest[12]=stime
    if (rest.length < 13) return null;
    var ppid = Number(rest[1]);
    var utime = Number(rest[11]);
    var stime = Number(rest[12]);
    if (!isFinite(utime) || !isFinite(stime)) return null;
    return {
        state: rest[0],
        ppid: isFinite(ppid) ? ppid : null,
        ticks: utime + stime
    };
}

function parseProcStatus(statusText) {
    var out = { name: '', uid: null, rssBytes: 0 };
    if (!statusText) return out;
    var lines = statusText.split('\n');
    for (var i = 0; i < lines.length; i++) {
        var ln = lines[i];
        if (ln.indexOf('Name:') === 0) out.name = ln.slice(5).trim();
        else if (ln.indexOf('Uid:') === 0) {
            var u = ln.slice(4).trim().split(/\s+/)[0];
            var un = Number(u);
            if (isFinite(un)) out.uid = un;
        } else if (ln.indexOf('VmRSS:') === 0) {
            var rm = /(\d+)\s*kB/i.exec(ln);
            if (rm) out.rssBytes = Number(rm[1]) * 1024;
        }
    }
    return out;
}

function readProcessSnapshot(f, procRoot) {
    var names;
    try {
        names = f.readdirSync(procRoot);
    } catch (e) {
        return { ok: false, error: String(e && e.code || e && e.message || e), entries: [] };
    }
    var procs = [];
    for (var i = 0; i < names.length; i++) {
        if (!/^\d+$/.test(names[i])) continue;
        var pid = Number(names[i]);
        var pdir = pathMod.posix.join(procRoot, names[i]);
        var stRes = safeReadUtf8(f, pathMod.posix.join(pdir, 'status'), 4096);
        if (!stRes.ok) continue;
        var meta = parseProcStatus(stRes.text);
        var statRes = safeReadUtf8(f, pathMod.posix.join(pdir, 'stat'), 1024);
        var stat = statRes.ok ? parseProcStatTicks(statRes.text) : null;
        var cmdRes = safeReadUtf8(f, pathMod.posix.join(pdir, 'cmdline'), 1024);
        var cmdline = '';
        if (cmdRes.ok && cmdRes.text) {
            cmdline = redactText(cmdRes.text.replace(/\0+/g, ' ').trim()).slice(0, 200);
        }
        var cgRes = safeReadUtf8(f, pathMod.posix.join(pdir, 'cgroup'), 512);
        var cgroup = cgRes.ok ? cgRes.text.trim().split('\n')[0].slice(0, 120) : '';
        procs.push({
            pid: pid,
            ppid: stat ? stat.ppid : null,
            uid: meta.uid,
            rssBytes: meta.rssBytes,
            name: meta.name || '',
            cmdline: cmdline,
            cgroup: cgroup,
            _ticks: stat ? stat.ticks : null
        });
    }
    return { ok: true, entries: procs };
}

function collectProcesses(deps, sampleMs) {
    var f = deps.fs || fs;
    var procRoot = deps.procRoot || '/proc';
    var waitMs = clampInt(sampleMs, 0, 500, CPU_SAMPLE_MS);
    var first = readProcessSnapshot(f, procRoot);
    if (!first.ok) return Promise.resolve({ ok: false, error: first.error, truncated: false });
    var t0 = Date.now();
    function finalize(elapsedMs, secondTicks) {
        var elapsedSec = elapsedMs > 0 ? elapsedMs / 1000 : 0;
        var all = first.entries.map(function (p) {
            var cpuPct = null;
            if (elapsedSec > 0 && p._ticks !== null && secondTicks && secondTicks[p.pid] !== undefined) {
                var dt = secondTicks[p.pid] - p._ticks;
                if (dt >= 0) cpuPct = Math.round(((dt / (CLK_TCK * elapsedSec)) * 100) * 10) / 10;
            }
            return { pid:p.pid, ppid:p.ppid, uid:p.uid, rssBytes:p.rssBytes, cpuPctOneCore:cpuPct, name:p.name, cmdline:p.cmdline, cgroup:p.cgroup };
        });
        var byCpu = all.slice().sort(function(a,b){ return ((b.cpuPctOneCore||0)-(a.cpuPctOneCore||0)) || ((b.rssBytes||0)-(a.rssBytes||0)); });
        var byRss = all.slice().sort(function(a,b){ return (b.rssBytes||0)-(a.rssBytes||0); });
        var chosen = [], seen = {};
        function take(list, n) { for (var i=0;i<list.length && chosen.length<n;i++) { if (!seen[list[i].pid]) { seen[list[i].pid]=1; chosen.push(list[i]); } } }
        take(byCpu, Math.ceil(PROC_TOP_LIMIT/2));
        take(byRss, PROC_TOP_LIMIT);
        take(byCpu, PROC_TOP_LIMIT);
        chosen.sort(function(a,b){ return ((b.cpuPctOneCore||0)-(a.cpuPctOneCore||0)) || ((b.rssBytes||0)-(a.rssBytes||0)); });
        return { ok:true, truncated: all.length > chosen.length, data:{ totalScanned:all.length, returned:chosen.length, sampleMs:Math.round(elapsedMs), entries:chosen } };
    }
    if (waitMs <= 0 || first.entries.length === 0) return Promise.resolve(finalize(0, null));
    return new Promise(function (resolve) {
        var timer = setTimeout(function () {
            var ticks2 = {};
            for (var i=0;i<first.entries.length;i++) {
                var s2 = safeReadUtf8(f, pathMod.posix.join(procRoot, String(first.entries[i].pid), 'stat'), 1024);
                var parsed = s2.ok ? parseProcStatTicks(s2.text) : null;
                if (parsed) ticks2[first.entries[i].pid] = parsed.ticks;
            }
            resolve(finalize(Date.now()-t0, ticks2));
        }, waitMs);
        if (timer && typeof timer.unref === 'function') timer.unref();
    });
}

function readSafeAppMeta(f, dirPath) {
    var candidates = [
        'package.json',
        'source/package.json',
        'component.json',
        'app.json',
        'manifest.json'
    ];
    var info = { id: null, title: null, version: null, kind: null, requires: null, metaFile: null };
    for (var i = 0; i < candidates.length; i++) {
        var full = pathMod.posix.join(dirPath, candidates[i]);
        if (hasDeniedPathSegment(full)) continue;
        var res = safeReadJson(f, full, 16384);
        if (!res.ok || !isPlainObject(res.value)) continue;
        var v = res.value;
        if (!info.id && (typeof v.id === 'string' || typeof v.name === 'string')) {
            info.id = String(v.id || v.name).slice(0, 80);
        }
        if (!info.title && typeof v.title === 'string') {
            info.title = redactText(v.title).slice(0, 80);
        }
        if (!info.version && typeof v.version === 'string') {
            info.version = String(v.version).slice(0, 40);
        }
        if (!info.kind && typeof v.kind === 'string') {
            info.kind = String(v.kind).slice(0, 20);
        }
        if (!info.requires && isPlainObject(v.requires)) {
            info.requires = v.requires;
        }
        if (!info.metaFile) info.metaFile = candidates[i];
    }
    return info;
}

function collectOapMapping(deps, procEntries) {
    var f = deps.fs || fs;
    var oapRoot = deps.oapRoot || '/var/opt/public/oap';
    var byUid = {};
    var i;
    if (Array.isArray(procEntries)) {
        for (i = 0; i < procEntries.length; i++) {
            var pe = procEntries[i];
            if (pe && typeof pe.uid === 'number') {
                if (!byUid[pe.uid]) byUid[pe.uid] = [];
                if (byUid[pe.uid].length < 5) {
                    byUid[pe.uid].push({ pid: pe.pid, name: pe.name });
                }
            }
        }
    }
    var map = {};
    var dirError = null;
    var truncated = false;
    try {
        var names = f.readdirSync(oapRoot);
        var count = 0;
        for (i = 0; i < names.length; i++) {
            var m = /^oap_(\d+)$/.exec(names[i]);
            if (!m) continue;
            if (count >= 120) { truncated = true; break; }
            count++;
            var uid = Number(m[1]);
            var full = pathMod.posix.join(oapRoot, names[i]);
            var meta = readSafeAppMeta(f, full);
            map[uid] = {
                uid: uid,
                present: true,
                path: full,
                id: meta.id,
                title: meta.title,
                version: meta.version,
                metaFile: meta.metaFile,
                procs: byUid[uid] || [],
                error: null
            };
        }
    } catch (e) {
        dirError = String(e && e.code || e && e.message || e);
    }
    for (i = 0; i < REQUIRED_OAP_UIDS.length; i++) {
        var reqUid = REQUIRED_OAP_UIDS[i];
        if (!map[reqUid]) {
            var reqPath = pathMod.posix.join(oapRoot, 'oap_' + reqUid);
            map[reqUid] = {
                uid: reqUid,
                present: false,
                path: reqPath,
                id: null,
                title: null,
                version: null,
                metaFile: null,
                procs: byUid[reqUid] || [],
                error: dirError || 'directory missing'
            };
        }
    }
    var entries = Object.keys(map).map(function (k) { return Number(k); }).sort(function (a, b) {
        return a - b;
    }).map(function (uid) { return map[uid]; });
    return {
        ok: true,
        truncated: truncated,
        data: {
            oapRoot: oapRoot,
            dirError: dirError,
            entries: entries
        }
    };
}

function collectStoreInstalled(deps) {
    var f = deps.fs || fs;
    var varOptRoot = deps.varOptRoot || '/var/opt';
    var roots = deps.storeRoots || STORE_ROOTS;
    var rootSummaries = [];
    var components = [];
    var truncated = false;
    var i;
    for (i = 0; i < roots.length; i++) {
        var r = roots[i];
        try {
            var names = f.readdirSync(r);
            var safeNames = [];
            for (var ni = 0; ni < names.length && safeNames.length < 60; ni++) {
                if (isDeniedSegment(names[ni])) continue;
                safeNames.push(names[ni]);
            }
            if (names.length > 60) truncated = true;
            rootSummaries.push({ path: r, ok: true, count: names.length, sample: safeNames });
        } catch (e) {
            rootSummaries.push({ path: r, ok: false, error: String(e && e.code || e && e.message || e) });
        }
    }
    try {
        var topDirs = f.readdirSync(varOptRoot);
        for (i = 0; i < topDirs.length; i++) {
            if (components.length >= 150) { truncated = true; break; }
            if (isDeniedSegment(topDirs[i])) continue;
            var compPath = pathMod.posix.join(varOptRoot, topDirs[i], 'current', 'component.json');
            if (hasDeniedPathSegment(compPath)) continue;
            var cj = safeReadJson(f, compPath, 16384);
            if (!cj.ok || !isPlainObject(cj.value)) continue;
            var cv = cj.value;
            components.push({
                id: typeof cv.id === 'string' ? cv.id : topDirs[i],
                version: typeof cv.version === 'string' ? cv.version : null,
                kind: typeof cv.kind === 'string' ? cv.kind : null,
                title: typeof cv.title === 'string' ? redactText(cv.title).slice(0, 80) : null,
                requires: isPlainObject(cv.requires) ? cv.requires : null,
                path: compPath
            });
        }
    } catch (e) {
        // Non-fatal
    }
    return {
        ok: true,
        truncated: truncated,
        data: {
            roots: rootSummaries,
            components: components
        }
    };
}

function collectServices(deps) {
    var f = deps.fs || fs;
    var sRoots = deps.serviceRoots || SERVICE_ROOTS;
    var varOptRoot = deps.varOptRoot || '/var/opt';
    var units = [];
    var seen = {};
    var truncated = false;
    var cap = 200;

    function addUnit(name, fullPath) {
        if (units.length >= cap) { truncated = true; return; }
        var key = name + '|' + fullPath;
        if (seen[key]) return;
        seen[key] = true;
        units.push({ name: name, path: fullPath });
    }

    var i;
    for (i = 0; i < sRoots.length; i++) {
        try {
            var names = f.readdirSync(sRoots[i]);
            for (var j = 0; j < names.length; j++) {
                if (/\.(service|socket|timer|target)$/.test(names[j])) {
                    addUnit(names[j], pathMod.posix.join(sRoots[i], names[j]));
                }
            }
        } catch (e) {}
    }
    try {
        var optDirs = f.readdirSync(varOptRoot);
        for (i = 0; i < optDirs.length; i++) {
            var cur = pathMod.posix.join(varOptRoot, optDirs[i], 'current');
            try {
                var cnames = f.readdirSync(cur);
                for (var cj = 0; cj < cnames.length; cj++) {
                    if (/\.(service|socket)$/.test(cnames[cj])) {
                        addUnit(cnames[cj], pathMod.posix.join(cur, cnames[cj]));
                    }
                }
            } catch (ce) {}
        }
    } catch (e) {}

    return runAllowlistedExec('systemctl', ['list-units', '--no-pager', '--plain', '--no-legend'], deps.execFile).then(function (sysRes) {
        var activeUnits = [];
        if (sysRes.ok && sysRes.stdout) {
            var lines = sysRes.stdout.split('\n');
            for (var li = 0; li < lines.length; li++) {
                var ln = lines[li].trim();
                if (!ln) continue;
                if (activeUnits.length >= 150) { truncated = true; break; }
                var cols = ln.split(/\s+/);
                activeUnits.push({
                    unit: cols[0] || '',
                    load: cols[1] || '',
                    active: cols[2] || '',
                    sub: cols[3] || ''
                });
            }
        }
        return {
            ok: true,
            truncated: truncated,
            data: {
                unitFiles: units,
                activeUnits: activeUnits,
                systemctlError: sysRes.ok ? null : sysRes.error
            }
        };
    });
}

function decodeHexIpPort(token) {
    var parts = String(token || '').split(':');
    if (parts.length !== 2) return null;
    var ipHex = parts[0];
    var port = parseInt(parts[1], 16);
    if (!isFinite(port)) return null;
    var ip = ipHex;
    if (ipHex.length === 8) {
        var b0 = parseInt(ipHex.slice(6, 8), 16);
        var b1 = parseInt(ipHex.slice(4, 6), 16);
        var b2 = parseInt(ipHex.slice(2, 4), 16);
        var b3 = parseInt(ipHex.slice(0, 2), 16);
        ip = b0 + '.' + b1 + '.' + b2 + '.' + b3;
    }
    return { ip: ip, port: port };
}

function parseProcNetFile(text, proto, listeningOnly) {
    var entries = [];
    if (!text) return entries;
    var lines = String(text).split('\n');
    for (var i = 1; i < lines.length; i++) {
        var parts = lines[i].trim().split(/\s+/);
        if (parts.length < 10) continue;
        var stCode = parts[3].toUpperCase();
        var stName = PROC_NET_STATES[stCode] || stCode;
        var isUdp = proto.indexOf('udp') === 0;
        if (listeningOnly) {
            if (!isUdp && stCode !== '0A') continue;
            if (isUdp && stCode !== '07') continue;
        }
        var local = decodeHexIpPort(parts[1]);
        if (!local) continue;
        entries.push({
            proto: proto,
            ip: local.ip,
            port: local.port,
            state: stName,
            inode: parts[9]
        });
    }
    return entries;
}

function buildSocketInodeToPid(f, procRoot, maxPids) {
    var map = {};
    var cap = maxPids || 400;
    try {
        var names = f.readdirSync(procRoot);
        var seen = 0;
        for (var i = 0; i < names.length && seen < cap; i++) {
            if (!/^\d+$/.test(names[i])) continue;
            seen++;
            var fdDir = pathMod.posix.join(procRoot, names[i], 'fd');
            var fds;
            try { fds = f.readdirSync(fdDir); } catch (e) { continue; }
            for (var fi = 0; fi < fds.length && fi < 256; fi++) {
                var target;
                try { target = f.readlinkSync(pathMod.posix.join(fdDir, fds[fi])); } catch (le) { continue; }
                var m = /^socket:\[(\d+)\]$/.exec(target);
                if (m) map[m[1]] = Number(names[i]);
            }
        }
    } catch (e) {}
    return map;
}

function collectPorts(deps) {
    var f = deps.fs || fs;
    var procRoot = deps.procRoot || '/proc';
    var protos = ['tcp', 'tcp6', 'udp', 'udp6'];
    var raw = [];
    var errors = {};
    for (var i = 0; i < protos.length; i++) {
        var pr = protos[i];
        var res = safeReadUtf8(f, pathMod.posix.join(procRoot, 'net', pr), 65536);
        if (!res.ok) {
            errors[pr] = res.error;
            continue;
        }
        var parsed = parseProcNetFile(res.text, pr, true);
        for (var j = 0; j < parsed.length; j++) raw.push(parsed[j]);
    }
    var truncated = raw.length > 200;
    if (truncated) raw = raw.slice(0, 200);
    var inodeMap = buildSocketInodeToPid(f, procRoot, 400);
    var out = raw.map(function (entry) {
        return {
            proto: entry.proto,
            ip: entry.ip,
            port: entry.port,
            localPort: entry.port,
            state: entry.state,
            inode: entry.inode,
            pid: inodeMap[entry.inode] || null
        };
    });
    return {
        ok: true,
        truncated: truncated,
        data: {
            entries: out,
            errors: Object.keys(errors).length ? errors : null
        }
    };
}

function collectFsRoots(deps) {
    var f = deps.fs || fs;
    var roots = deps.fsSummaryRoots || FS_SUMMARY_ROOTS;
    var out = [];
    var truncated = false;
    for (var i = 0; i < roots.length; i++) {
        var r = roots[i];
        var items = [];
        var err = null;
        try {
            var names = f.readdirSync(r);
            for (var j = 0; j < names.length; j++) {
                if (items.length >= 80) { truncated = true; break; }
                var name = names[j];
                if (isDeniedSegment(name)) {
                    items.push({ name: name, type: 'denied' });
                    continue;
                }
                var full = pathMod.posix.join(r, name);
                try {
                    var st = f.lstatSync(full);
                    items.push({
                        name: name,
                        type: st.isDirectory() ? 'dir' : (st.isSymbolicLink() ? 'symlink' : (st.isFile() ? 'file' : 'other')),
                        size: st.isFile() ? st.size : null
                    });
                } catch (se) {
                    items.push({ name: name, type: 'unknown' });
                }
            }
        } catch (e) {
            err = String(e && e.code || e && e.message || e);
        }
        out.push({ root: r, ok: !err, error: err, entries: items });
    }
    return { ok: true, truncated: truncated, data: { roots: out } };
}

function collectLogs(deps) {
    var f = deps.fs || fs;
    var roots = deps.logRoots || ['/var/log', '/run', '/var/opt'];
    var files = [];
    var visited = 0;
    var truncated = false;

    function walk(dir, depth) {
        if (depth > 3 || visited >= 1500 || files.length >= 120) {
            if (visited >= 1500 || files.length >= 120) truncated = true;
            return;
        }
        var names;
        try { names = f.readdirSync(dir); } catch (e) { return; }
        for (var i = 0; i < names.length; i++) {
            if (visited >= 1500 || files.length >= 120) { truncated = true; return; }
            visited++;
            var name = names[i];
            if (isDeniedSegment(name)) continue;
            var full = pathMod.posix.join(dir, name);
            if (isDeniedPrefix(full)) continue;
            var st;
            try { st = f.lstatSync(full); } catch (se) { continue; }
            if (st.isSymbolicLink()) continue;
            if (st.isDirectory()) {
                if (full === '/var/opt/public/oap' || depth < 2) walk(full, depth + 1);
            } else if (st.isFile() && isLogLikeName(name)) {
                files.push({
                    path: full,
                    size: st.size,
                    mtimeMs: Math.round(st.mtimeMs || 0)
                });
            }
        }
    }
    for (var ri = 0; ri < roots.length; ri++) walk(roots[ri], 0);
    files.sort(function (a, b) { return (b.mtimeMs || 0) - (a.mtimeMs || 0); });
    if (files.length > 80) {
        files = files.slice(0, 80);
        truncated = true;
    }

    var tails = [];
    var tailCandidates = deps.scanLogTailCandidates || SCAN_LOG_TAIL_CANDIDATES;
    for (var ti = 0; ti < tailCandidates.length; ti++) {
        var tp = tailCandidates[ti];
        if (hasDeniedPathSegment(tp)) continue;
        var res = runLogTail(f, { path: tp, maxBytes: SCAN_LOG_TAIL_CAP, lines: 80 });
        if (res.ok) {
            tails.push({
                path: tp,
                bytesReturned: res.data.bytesReturned,
                truncated: res.data.truncated,
                text: res.data.text
            });
        }
    }
    return {
        ok: true,
        truncated: truncated,
        data: {
            files: files,
            tails: tails
        }
    };
}

function collectVsomeip(deps) {
    var f = deps.fs || fs;
    var someipPath = deps.someipInterfacesPath || '/etc/oap/someip/someip-interfaces.json';
    var etcDir = deps.etcDir || '/etc';
    var vsomeipEntries = [];
    try {
        var names = f.readdirSync(etcDir);
        for (var i = 0; i < names.length && vsomeipEntries.length < 40; i++) {
            if (names[i].toLowerCase().indexOf('vsomeip') === 0) {
                vsomeipEntries.push(pathMod.posix.join(etcDir, names[i]));
            }
        }
    } catch (e) {}

    var meta = { path: someipPath, exists: false, size: null, interfaceCount: 0, interfaces: [], error: null };
    var truncated = false;
    try {
        var st = f.statSync(someipPath);
        meta.exists = true;
        meta.size = st.size;
        var res = safeReadJson(f, someipPath, 8 * 1024 * 1024);
        if (res.ok && res.value) {
            var ifaces = [];
            if (Array.isArray(res.value)) {
                for (var ai = 0; ai < res.value.length; ai++) {
                    var it = res.value[ai];
                    if (typeof it === 'string') ifaces.push(it);
                    else if (isPlainObject(it) && typeof it.name === 'string') ifaces.push(it.name);
                }
            } else if (isPlainObject(res.value)) {
                if (isPlainObject(res.value.interfaces)) ifaces = Object.keys(res.value.interfaces);
                else if (Array.isArray(res.value.interfaces)) {
                    for (var bi = 0; bi < res.value.interfaces.length; bi++) {
                        var biItem = res.value.interfaces[bi];
                        if (typeof biItem === 'string') ifaces.push(biItem);
                        else if (isPlainObject(biItem) && typeof biItem.name === 'string') ifaces.push(biItem.name);
                    }
                } else {
                    ifaces = Object.keys(res.value);
                }
            }
            meta.interfaceCount = ifaces.length;
            if (ifaces.length > 200) {
                truncated = true;
                meta.interfaces = ifaces.slice(0, 200);
            } else {
                meta.interfaces = ifaces;
            }
        } else if (res && res.ok === false && st.size > 8 * 1024 * 1024) {
            var rawRes = safeReadUtf8(f, someipPath, 8 * 1024 * 1024);
            var found = {}, list = [];
            if (rawRes.ok) {
                var re = /"name"\s*:\s*"([^"]{3,160})"/g, mm;
                while ((mm = re.exec(rawRes.text)) !== null && list.length < 5000) {
                    if (!found[mm[1]]) { found[mm[1]] = 1; list.push(mm[1]); }
                }
            }
            meta.interfaceCount = list.length;
            meta.interfaces = list.slice(0, 200);
            meta.parsedVia = 'name-regex-truncated';
            truncated = true;
            meta.error = list.length ? null : (res.error || 'parse error');
        } else {
            meta.error = res.error || 'parse error';
        }
    } catch (e) {
        meta.error = String(e && e.code || e && e.message || e);
    }

    return {
        ok: true,
        truncated: truncated,
        data: {
            someipInterfaces: meta,
            vsomeipPaths: vsomeipEntries
        }
    };
}

function collectDiscoveryMeta(procRes, servicesRes, logsRes, storeRes) {
    var matches = [];
    var cap = 100;
    var truncated = false;

    function matchesKw(str) {
        var low = String(str || '').toLowerCase();
        for (var i = 0; i < DISCOVERY_KEYWORDS.length; i++) {
            if (low.indexOf(DISCOVERY_KEYWORDS[i]) >= 0) return DISCOVERY_KEYWORDS[i];
        }
        return null;
    }
    function pushMatch(kind, name, pathVal, kw) {
        if (matches.length >= cap) { truncated = true; return; }
        matches.push({ kind: kind, name: name, path: pathVal || null, keyword: kw });
    }

    var i;
    if (procRes && procRes.ok && procRes.data && Array.isArray(procRes.data.entries)) {
        for (i = 0; i < procRes.data.entries.length; i++) {
            var p = procRes.data.entries[i];
            var pk = matchesKw((p.name || '') + ' ' + (p.cmdline || ''));
            if (pk) pushMatch('proc', String(p.name) + ' (pid ' + p.pid + ')', null, pk);
        }
    }
    if (servicesRes && servicesRes.ok && servicesRes.data && Array.isArray(servicesRes.data.unitFiles)) {
        for (i = 0; i < servicesRes.data.unitFiles.length; i++) {
            var u = servicesRes.data.unitFiles[i];
            var uk = matchesKw(u.name || '');
            if (uk) pushMatch('service', u.name, u.path, uk);
        }
    }
    if (storeRes && storeRes.ok && storeRes.data && Array.isArray(storeRes.data.components)) {
        for (i = 0; i < storeRes.data.components.length; i++) {
            var c = storeRes.data.components[i];
            var ck = matchesKw((c.id || '') + ' ' + (c.title || ''));
            if (ck) pushMatch('component', c.id, c.path, ck);
        }
    }
    if (logsRes && logsRes.ok && logsRes.data && Array.isArray(logsRes.data.files)) {
        for (i = 0; i < logsRes.data.files.length; i++) {
            var lf = logsRes.data.files[i];
            var lk = matchesKw(lf.path || '');
            if (lk) pushMatch('log', pathMod.posix.basename(lf.path), lf.path, lk);
        }
    }
    return { ok: true, truncated: truncated, data: { matches: matches } };
}


function collectDiagnosticMeta(deps, procRes, servicesRes, logsRes, storeRes, vsomeipRes, portsRes) {
    var f = deps.fs || fs;
    var procRoot = deps.procRoot || '/proc';
    var interfaces = [];
    var routes = [];
    var truncated = false;
    try {
        var dev = String(f.readFileSync(pathMod.posix.join(procRoot, 'net/dev'), 'utf8') || '');
        dev.split('\n').slice(2).forEach(function (line) {
            var m = /^\s*([^:]+):\s*(\d+)\s+\d+\s+\d+\s+\d+\s+\d+\s+\d+\s+\d+\s+\d+\s+(\d+)/.exec(line);
            if (m && interfaces.length < 40) interfaces.push({ name: m[1], rxBytes: Number(m[2]), txBytes: Number(m[3]) });
        });
    } catch (e) {}
    try {
        var routeText = String(f.readFileSync(pathMod.posix.join(procRoot, 'net/route'), 'utf8') || '');
        routeText.split('\n').slice(1).forEach(function (line) {
            var parts = line.trim().split(/\s+/);
            if (parts.length >= 8 && routes.length < 40) {
                routes.push({ iface: parts[0], destinationHex: parts[1], gatewayHex: parts[2], flagsHex: parts[3], maskHex: parts[7] });
            }
        });
    } catch (e) {}
    var ifaces = [];
    if (vsomeipRes && vsomeipRes.ok && vsomeipRes.data && vsomeipRes.data.someipInterfaces) {
        ifaces = vsomeipRes.data.someipInterfaces.interfaces || [];
    }
    var tasuName = 'com.harman.infotainment.systemfunctions.tasu.tasu.InternalTasu';
    var diagPorts = [];
    if (portsRes && portsRes.ok && portsRes.data && Array.isArray(portsRes.data.entries)) {
        portsRes.data.entries.forEach(function (e) {
            if (e.localPort === 6801 || e.localPort === 13400) diagPorts.push(e);
        });
    }
    var discovery = collectDiscoveryMeta(procRes, servicesRes, logsRes, storeRes);
    return {
        ok: true,
        truncated: truncated || !!(discovery && discovery.truncated),
        data: {
            transport: {
                internalTasuInterface: tasuName,
                internalTasuInSomeipList: ifaces.indexOf(tasuName) >= 0,
                note: 'Existing app UDS route is InternalTasu; helper sends no UDS requests and does not probe DoIP/HSFZ gateway IP.'
            },
            seatEcus: ['SMFA', 'SMBF', 'SMFAH', 'SMBFH'].map(function (name) {
                return { name: name, status: 'known-name-only', diagnosticAddress: null, routineId: null, payload: null };
            }),
            networkInterfaces: interfaces,
            routes: routes,
            diagnosticListeningPorts: diagPorts,
            keywordMatches: discovery && discovery.data ? discovery.data.matches : [],
            safety: {
                udsRequestsSent: false,
                udsWriteServicesSent: false,
                routine31Sent: false,
                ioControl2FSent: false,
                seatMovement: false,
                networkProbesSent: false
            }
        }
    };
}

function enforceResponseCap(resp, maxBytes) {
    var cap = maxBytes || MAX_RESPONSE_BYTES;
    var json = JSON.stringify(resp);
    if (Buffer.byteLength(json, 'utf8') <= cap) {
        return resp;
    }
    resp.truncated = true;
    if (!resp.trimmedSections) resp.trimmedSections = [];
    // Shrink largest array fields progressively inside root_scan sections.
    var shrinkTargets = [
        ['logs', 'tails'],
        ['logs', 'files'],
        ['discoveryMeta', 'matches'],
        ['diagnosticMeta', 'keywordMatches'],
        ['services', 'activeUnits'],
        ['services', 'unitFiles'],
        ['processes', 'entries'],
        ['ports', 'entries'],
        ['fsRoots', 'roots'],
        ['vsomeip', 'someipInterfaces', 'interfaces'],
        ['storeInstalled', 'components']
    ];
    for (var pass = 0; pass < 6; pass++) {
        for (var ti = 0; ti < shrinkTargets.length; ti++) {
            if (Buffer.byteLength(JSON.stringify(resp), 'utf8') <= cap) return resp;
            var pathKeys = shrinkTargets[ti];
            var secName = pathKeys[0];
            if (!resp.data || !resp.data.sections || !resp.data.sections[secName]) continue;
            var sec = resp.data.sections[secName];
            if (!sec.ok || !sec.data) continue;
            var parent = sec.data;
            for (var pi = 1; pi < pathKeys.length - 1; pi++) {
                if (!parent) break;
                parent = parent[pathKeys[pi]];
            }
            var leafKey = pathKeys[pathKeys.length - 1];
            if (parent && Array.isArray(parent[leafKey]) && parent[leafKey].length > 0) {
                var newLen = Math.floor(parent[leafKey].length / 2);
                parent[leafKey] = parent[leafKey].slice(0, newLen);
                sec.truncated = true;
                if (resp.trimmedSections.indexOf(secName) < 0) resp.trimmedSections.push(secName);
            }
        }
    }
    // Generic fallback for fs_list / fs_read / fs_search / log_tail
    if (Buffer.byteLength(JSON.stringify(resp), 'utf8') > cap && resp.data) {
        if (typeof resp.data.text === 'string' && resp.data.text.length > 1024) {
            resp.data.text = resp.data.text.slice(0, Math.floor(resp.data.text.length / 2));
            resp.data.truncated = true;
        }
        if (Array.isArray(resp.data.entries)) {
            resp.data.entries = resp.data.entries.slice(0, Math.min(50, resp.data.entries.length));
            resp.data.truncated = true;
        }
        if (Array.isArray(resp.data.matches)) {
            resp.data.matches = resp.data.matches.slice(0, Math.min(20, resp.data.matches.length));
            resp.data.truncated = true;
        }
    }
    return resp;
}

function runFsList(f, params) {
    var vp = validatePath(params.path !== undefined ? params.path : '/', f, { mustExist: true });
    if (!vp.ok) return { ok: false, error: vp.error, truncated: false };
    var maxDepth = clampInt(params.depth, 0, 4, 1);
    var limit = clampInt(params.limit, 1, LIST_CAP, LIST_CAP);
    var entries = [];
    var truncated = false;

    function walk(dir, depth) {
        if (entries.length >= limit) { truncated = true; return; }
        var names;
        try { names = f.readdirSync(dir); } catch (e) { return; }
        for (var i = 0; i < names.length; i++) {
            if (entries.length >= limit) { truncated = true; return; }
            var name = names[i];
            if (isDeniedSegment(name)) continue;
            var full = pathMod.posix.join(dir, name);
            if (isDeniedPrefix(full)) continue;
            var st;
            try { st = f.lstatSync(full); } catch (se) { continue; }
            var type = st.isDirectory() ? 'dir' : (st.isSymbolicLink() ? 'symlink' : (st.isFile() ? 'file' : 'other'));
            entries.push({
                path: full,
                name: name,
                type: type,
                size: st.isFile() ? st.size : null,
                mode: st.mode !== undefined ? ('0' + (st.mode & 0o777).toString(8)) : null,
                mtimeMs: Math.round(st.mtimeMs || 0)
            });
            if (type === 'dir' && depth < maxDepth) {
                walk(full, depth + 1);
            }
        }
    }
    walk(vp.realPath, 0);
    return { ok: true, truncated: truncated, data: { path: vp.path, entries: entries, returned: entries.length, truncated: truncated } };
}

function runFsRead(f, params) {
    var vp = validatePath(params.path, f, { mustExist: true });
    if (!vp.ok) return { ok: false, error: vp.error, truncated: false };
    var offset = clampInt(params.offset, 0, 100000000, 0);
    var maxBytes = clampInt(params.maxBytes, 1, READ_CAP, READ_CAP);
    var fd = -1;
    try {
        var st = f.statSync(vp.realPath);
        if (!st.isFile()) return { ok: false, error: 'not a regular file', truncated: false };
        var probeLen = Math.min(st.size, 4096);
        fd = openReadOnly(f, vp.realPath);
        var fst = f.fstatSync(fd);
        if (!fst.isFile()) return { ok: false, error: 'not a regular file', truncated: false };
        st = fst;
        if (probeLen > 0) {
            var pbuf = Buffer.alloc(probeLen);
            var pgot = f.readSync(fd, pbuf, 0, probeLen, 0);
            if (isBinaryBuffer(pbuf.slice(0, pgot))) {
                return {
                    ok: true,
                    truncated: false,
                    data: {
                        path: vp.path,
                        binary: true,
                        size: st.size,
                        mode: st.mode !== undefined ? ('0' + (st.mode & 0o777).toString(8)) : null,
                        mtimeMs: Math.round(st.mtimeMs || 0),
                        text: null
                    }
                };
            }
        }
        var start = Math.min(offset, st.size);
        var toRead = Math.min(st.size - start, maxBytes);
        var buf = Buffer.alloc(toRead);
        var got = toRead > 0 ? f.readSync(fd, buf, 0, toRead, start) : 0;
        var text = redactText(buf.slice(0, got).toString('utf8'));
        var truncated = (start + got) < st.size;
        return {
            ok: true,
            truncated: truncated,
            data: {
                path: vp.path,
                binary: false,
                size: st.size,
                offset: start,
                bytesReturned: got,
                truncated: truncated,
                text: text
            }
        };
    } catch (e) {
        return { ok: false, error: redactText(String(e && e.code || e && e.message || e)).slice(0, 120), truncated: false };
    } finally {
        if (fd >= 0) {
            try { f.closeSync(fd); } catch (ce) {}
        }
    }
}

function runFsSearch(f, params) {
    var vp = validatePath(params.path !== undefined ? params.path : '/var/opt', f, { mustExist: true });
    if (!vp.ok) return { ok: false, error: vp.error, truncated: false };
    var kwv = validateKeywords(params.keywords || params.keyword);
    if (!kwv.ok) return { ok: false, error: kwv.error, truncated: false };
    var maxDepth = clampInt(params.depth, 1, 6, 4);
    var visitedCap = clampInt(params.visitedCap, 1, SEARCH_VISITED_CAP, SEARCH_VISITED_CAP);
    var matchCap = clampInt(params.limit, 1, SEARCH_MATCH_CAP, SEARCH_MATCH_CAP);
    var fileCap = clampInt(params.maxFileBytes, 1, SEARCH_FILE_CAP, SEARCH_FILE_CAP);
    var mode = params.mode === 'content' ? 'content' : 'name';
    var matches = [];
    var visited = 0;
    var truncated = false;

    function walk(dir, depth) {
        if (visited >= visitedCap || matches.length >= matchCap) {
            truncated = true;
            return;
        }
        var names;
        try { names = f.readdirSync(dir); } catch (e) { return; }
        for (var i = 0; i < names.length; i++) {
            if (visited >= visitedCap || matches.length >= matchCap) {
                truncated = true;
                return;
            }
            visited++;
            var name = names[i];
            if (isDeniedSegment(name)) continue;
            var full = pathMod.posix.join(dir, name);
            var st;
            try { st = f.lstatSync(full); } catch (se) { continue; }
            if (st.isSymbolicLink()) continue;
            if (mode === 'name') {
                var lowName = name.toLowerCase();
                for (var ki = 0; ki < kwv.keywords.length; ki++) {
                    if (lowName.indexOf(kwv.keywords[ki]) >= 0) {
                        matches.push({ path: full, keyword: kwv.keywords[ki], type: st.isDirectory() ? 'dir' : 'file' });
                        break;
                    }
                }
            } else if (st.isFile() && st.size <= fileCap) {
                var rr = safeReadUtf8(f, full, fileCap);
                if (rr.ok && !isBinaryBuffer(Buffer.from(rr.text.slice(0, 4096), 'utf8'))) {
                    var lowText = rr.text.toLowerCase();
                    for (var cki = 0; cki < kwv.keywords.length; cki++) {
                        var idx = lowText.indexOf(kwv.keywords[cki]);
                        if (idx >= 0) {
                            var s0 = Math.max(0, idx - 40);
                            var snippet = redactText(rr.text.slice(s0, s0 + SEARCH_SNIPPET_CAP).replace(/\s+/g, ' '));
                            matches.push({ path: full, keyword: kwv.keywords[cki], snippet: snippet });
                            break;
                        }
                    }
                }
            }
            if (st.isDirectory() && depth < maxDepth) {
                walk(full, depth + 1);
            }
        }
    }
    walk(vp.realPath, 0);
    return {
        ok: true,
        truncated: truncated,
        data: {
            path: vp.path,
            mode: mode,
            visited: visited,
            matches: matches,
            truncated: truncated
        }
    };
}

function runLogTail(f, params) {
    var vp = validatePath(params.path, f, { mustExist: true });
    if (!vp.ok) return { ok: false, error: vp.error, truncated: false };
    if (!isLogPathAllowed(vp.realPath)) {
        return { ok: false, error: 'log_tail path not allowed', truncated: false };
    }
    var maxBytes = clampInt(params.maxBytes, 1, LOG_TAIL_CAP, LOG_TAIL_CAP);
    var maxLines = clampInt(params.lines, 1, 500, 200);
    var fd = -1;
    try {
        var st = f.statSync(vp.realPath);
        if (!st.isFile()) return { ok: false, error: 'not a file', truncated: false };
        var start = Math.max(0, st.size - maxBytes);
        var toRead = st.size - start;
        var buf = Buffer.alloc(toRead);
        fd = openReadOnly(f, vp.realPath);
        var fst2 = f.fstatSync(fd);
        if (!fst2.isFile()) return { ok: false, error: 'not a file', truncated: false };
        var got = toRead > 0 ? f.readSync(fd, buf, 0, toRead, start) : 0;
        var slice = buf.slice(0, got);
        if (isBinaryBuffer(slice)) {
            return { ok: true, truncated: false, data: { path: vp.path, binary: true, size: st.size, text: null, linesReturned: 0 } };
        }
        var rawLines = slice.toString('utf8').split('\n');
        var kept = rawLines.length > maxLines ? rawLines.slice(rawLines.length - maxLines) : rawLines;
        var text = redactText(kept.join('\n'));
        var truncated = start > 0 || rawLines.length > maxLines;
        return {
            ok: true,
            truncated: truncated,
            data: {
                path: vp.path,
                binary: false,
                size: st.size,
                bytesReturned: got,
                linesReturned: kept.length,
                truncated: truncated,
                text: text
            }
        };
    } catch (e) {
        return { ok: false, error: redactText(String(e && e.code || e && e.message || e)).slice(0, 120), truncated: false };
    } finally {
        if (fd >= 0) {
            try { f.closeSync(fd); } catch (ce) {}
        }
    }
}

function isSavedLogPath(p) {
    return typeof p === 'string' && /^\/var\/opt\/mgu-updater\/logs\/[A-Za-z0-9._-]+\.txt\.gz$/.test(p);
}
function cleanSavedLogLine(line) {
    var s = String(line || ""); if (s.charCodeAt(s.length-1)===13) s=s.slice(0,-1);
    var controls = 0;
    for (var i=0;i<s.length;i++) { var c=s.charCodeAt(i); if ((c<32 && c!==9) || c===127) controls++; }
    if (s.indexOf('\0') >= 0 || (s.length && controls / s.length > 0.05)) return null;
    s = s.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g, ' ');
    return redactText(s).slice(0, SAVED_LOG_LINE_CAP);
}
function runSavedLogSearch(f, params, deps) {
    var d = deps || {};
    if (!isSavedLogPath(params.path)) return Promise.resolve({ ok:false, error:'saved_log_search path must match /var/opt/mgu-updater/logs/*.txt.gz', truncated:false });
    var mode = params.mode === undefined ? 'search' : params.mode;
    if (mode !== 'search' && mode !== 'lines') return Promise.resolve({ ok:false, error:'mode must be search or lines', truncated:false });
    var kwv = { ok:true, keywords:[] };
    if (mode === 'search') { kwv = validateKeywords(params.keywords || params.keyword); if (!kwv.ok) return Promise.resolve({ ok:false, error:kwv.error, truncated:false }); }
    var contextLines = clampInt(params.contextLines, 0, 3, 1);
    var limit = clampInt(params.limit, 1, SAVED_LOG_MATCH_CAP, 60);
    var offsetLines = clampInt(params.offsetLines, 0, 1000000, 0);
    var maxBytes = clampInt(params.maxBytes, 1024, SAVED_LOG_DECOMPRESSED_CAP, SAVED_LOG_DECOMPRESSED_CAP);
    var st;
    try {
        st = f.lstatSync(params.path);
        if (st.isSymbolicLink() || !st.isFile()) return Promise.resolve({ ok:false, error:'saved log is not a regular file', truncated:false });
        if (st.size > SAVED_LOG_COMPRESSED_CAP) return Promise.resolve({ ok:false, error:'saved log compressed size exceeds cap', truncated:false });
        var real = f.realpathSync(params.path);
        if (!isSavedLogPath(real)) return Promise.resolve({ ok:false, error:'saved log resolved path denied', truncated:false });
        var fd = openReadOnly(f, real); var magic = Buffer.alloc(2); var got = f.readSync(fd, magic, 0, 2, 0); f.closeSync(fd);
        if (got !== 2 || magic[0] !== 0x1f || magic[1] !== 0x8b) return Promise.resolve({ ok:false, error:'saved log is not gzip', truncated:false });
    } catch (e) { return Promise.resolve({ ok:false, error:redactText(String(e && e.code || e && e.message || e)).slice(0,120), truncated:false }); }
    return new Promise(function(resolve) {
        var input, gunzip;
        try { input = (d.createReadStream || f.createReadStream).call(f, params.path); gunzip = (d.createGunzip || zlib.createGunzip)(); }
        catch(e) { resolve({ ok:false, error:'gzip unavailable', truncated:false }); return; }
        var done=false, pending="", lineNo=0, decompressed=0, truncated=false, binary=false;
        var prev=[], matches=[], lines=[], counts={}, pendingContext=[];
        kwv.keywords.forEach(function(k){ counts[k]=0; });
        function finish(ok,error) {
            if(done)return; done=true;
            try{input.destroy();}catch(e){} try{gunzip.destroy();}catch(e){}
            if(!ok){resolve({ok:false,error:error,truncated:truncated});return;}
            resolve({ok:true,truncated:truncated,data:{path:params.path,mode:mode,compressedBytes:st.size,decompressedBytesScanned:decompressed,linesScanned:lineNo,keywords:kwv.keywords,keywordCounts:counts,matches:matches,lines:lines,returned:mode==='search'?matches.length:lines.length,truncated:truncated}});
        }
        function processLine(raw) {
            lineNo++;
            if(raw.length>8192){raw=raw.slice(0,8192);truncated=true;}
            var clean=cleanSavedLogLine(raw);
            if(clean===null){binary=true;finish(false,'saved log decompressed content is binary');return;}
            if(mode==='lines') {
                if(lineNo>offsetLines && lines.length<limit) lines.push({line:lineNo,text:clean});
                if(lines.length>=limit && lineNo>offsetLines+limit) truncated=true;
                return;
            }
            var low=clean.toLowerCase(), hits=[];
            kwv.keywords.forEach(function(k){ if(low.indexOf(k)>=0){counts[k]++;hits.push(k);} });
            // attach after-context to previous matches
            pendingContext=pendingContext.filter(function(m){ if(m.after.length<contextLines)m.after.push({line:lineNo,text:clean}); return m.after.length<contextLines; });
            if(hits.length && matches.length<limit) {
                var m={line:lineNo,keywords:hits,text:clean,before:prev.slice(-contextLines),after:[]};
                matches.push(m); if(contextLines)pendingContext.push(m);
            } else if(hits.length) truncated=true;
            prev.push({line:lineNo,text:clean}); if(prev.length>3)prev.shift();
        }
        gunzip.on('data',function(chunk){
            if(done)return;
            decompressed+=chunk.length;
            if(decompressed>maxBytes){truncated=true;finish(true);return;}
            pending+=chunk.toString('utf8');
            var idx;
            while((idx=pending.indexOf('\n'))>=0 && !done){var line=pending.slice(0,idx);pending=pending.slice(idx+1);processLine(line);}
            if(pending.length>16384){processLine(pending.slice(0,8192));pending='';truncated=true;}
        });
        gunzip.on('end',function(){ if(pending && !done)processLine(pending); finish(true); });
        gunzip.on('error',function(e){ finish(false,'gzip decompress failed: '+String(e&&e.code||e&&e.message||e).slice(0,80)); });
        input.on('error',function(e){ finish(false,String(e&&e.code||e&&e.message||e).slice(0,80)); });
        input.pipe(gunzip);
    });
}

function runSavedLogDownload(f, params) {
    if (!isSavedLogPath(params.path)) return { ok:false, error:'saved_log_download path must match /var/opt/mgu-updater/logs/*.txt.gz', truncated:false };
    var offset = clampInt(params.offset, 0, SAVED_LOG_COMPRESSED_CAP, 0);
    var maxBytes = clampInt(params.maxBytes, 1, SAVED_LOG_DOWNLOAD_CHUNK_CAP, SAVED_LOG_DOWNLOAD_CHUNK_CAP);
    var fd = -1;
    try {
        var lst = f.lstatSync(params.path);
        if (lst.isSymbolicLink() || !lst.isFile()) return { ok:false, error:'saved log is not a regular file', truncated:false };
        if (lst.size > SAVED_LOG_COMPRESSED_CAP) return { ok:false, error:'saved log compressed size exceeds cap', truncated:false };
        var real = f.realpathSync(params.path);
        if (!isSavedLogPath(real)) return { ok:false, error:'saved log resolved path denied', truncated:false };
        fd = openReadOnly(f, real);
        var st = f.fstatSync(fd);
        if (!st.isFile() || st.size !== lst.size) return { ok:false, error:'saved log changed during download', truncated:false };
        if (offset > st.size) return { ok:false, error:'saved log download offset exceeds size', truncated:false };
        var chunks = [], total = 0;
        while (total <= SAVED_LOG_COMPRESSED_CAP) {
            var want = Math.min(65536, SAVED_LOG_COMPRESSED_CAP + 1 - total);
            var buf = Buffer.alloc(want);
            var got = f.readSync(fd, buf, 0, want, total);
            if (!got) break;
            chunks.push(buf.slice(0, got)); total += got;
        }
        if (total > SAVED_LOG_COMPRESSED_CAP) return { ok:false, error:'saved log compressed size exceeds cap', truncated:false };
        if (total !== st.size) return { ok:false, error:'saved log changed during download', truncated:false };
        var whole = Buffer.concat(chunks, total);
        if (whole.length < 2 || whole[0] !== 0x1f || whole[1] !== 0x8b) return { ok:false, error:'saved log is not gzip', truncated:false };
        var end = Math.min(st.size, offset + maxBytes);
        var chunk = whole.slice(offset, end);
        return { ok:true, truncated:false, data:{
            path: params.path, basename: pathMod.basename(params.path), size: st.size,
            offset: offset, bytesReturned: chunk.length, nextOffset: end, eof: end >= st.size,
            encoding: 'base64',
            sha256: crypto.createHash('sha256').update(whole).digest('hex'),
            chunkSha256: crypto.createHash('sha256').update(chunk).digest('hex'),
            base64: chunk.toString('base64')
        } };
    } catch (e) {
        return { ok:false, error:redactText(String(e && e.code || e && e.message || e)).slice(0,120), truncated:false };
    } finally { if (fd >= 0) { try { f.closeSync(fd); } catch (ce) {} } }
}

/* ---- file_download: constrained binary read (0.1.7) ----
 * Relay op root_file_download maps to this helper op. Allowed roots only:
 * Cockpit diagnostic logs, mgu-updater logs, and the caller's own X7 AI
 * data dir (credential-denied names inside it, e.g. root-helper-token,
 * stay denied). One chunk per request; identity (dev/ino/size/mtimeMs)
 * plus whole-file SHA-256 pin the transfer across chunks: offset>0 must
 * present expectedIdentity + expectedSha256 from chunk 0, and the final
 * chunk re-hashes the whole file before any bytes are returned. */
function binaryDownloadRoots(callerUid) {
    var roots = ['/var/opt/cockpit-fullview/logs', '/var/opt/mgu-updater/logs'];
    if (typeof callerUid === 'number' && callerUid > 12201 && callerUid <= 60000) {
        roots.push('/var/opt/public/oap/oap_' + callerUid + '/data');
    }
    return roots;
}
function isUnderRoot(p, root) {
    return p === root || p.indexOf(root + '/') === 0;
}
function fileIdentity(st) {
    return {
        dev: st.dev, ino: st.ino, size: st.size,
        mtimeMs: Math.round(st.mtimeMs || (st.mtime ? st.mtime.getTime() : 0))
    };
}
function validExpectedIdentity(v) {
    if (!isPlainObject(v)) return null;
    var keys = Object.keys(v);
    if (keys.length !== 4) return null;
    var out = {};
    var fields = ['dev', 'ino', 'size', 'mtimeMs'];
    for (var i = 0; i < fields.length; i++) {
        var n = v[fields[i]];
        if (typeof n !== 'number' || !isFinite(n) || Math.floor(n) !== n || n < 0) return null;
        out[fields[i]] = n;
    }
    if (out.size > FILE_DOWNLOAD_MAX_BYTES) return null;
    return out;
}
function identityMatches(a, b) {
    return a.dev === b.dev && a.ino === b.ino && a.size === b.size && a.mtimeMs === b.mtimeMs;
}
/* Bounded tmpfs state (socket dir): one active binary transfer + chunk
 * rate. This is the only helper write besides the journal audit line; it
 * never touches vehicle storage. Same-path chunks refresh the lock, a
 * different path is busy until EOF or the stale window passes. */
function binaryStateAcquire(f, stateDir, realPath, nowMs) {
    var lockPath = stateDir + '/file-download.lock.json';
    var ratePath = stateDir + '/file-download.rate.json';
    try { f.mkdirSync(stateDir); } catch (e) { if (!e || e.code !== 'EEXIST') throw e; }
    var prior = null;
    try { prior = JSON.parse(f.readFileSync(lockPath, 'utf8')); } catch (e) { prior = null; }
    if (prior && typeof prior.path === 'string' && typeof prior.ts === 'number' &&
            prior.path !== realPath && nowMs - prior.ts < FILE_DOWNLOAD_LOCK_STALE_MS) {
        return { ok: false, error: 'binary transfer already in progress' };
    }
    var stamps = [];
    try {
        var parsed = JSON.parse(f.readFileSync(ratePath, 'utf8'));
        if (Array.isArray(parsed)) stamps = parsed.filter(function (t) {
            return typeof t === 'number' && nowMs - t < 60000;
        });
    } catch (e) { stamps = []; }
    if (stamps.length >= FILE_DOWNLOAD_RATE_MAX_PER_MIN) {
        return { ok: false, error: 'binary download rate limited' };
    }
    stamps.push(nowMs);
    writeStateFile(f, ratePath, JSON.stringify(stamps));
    writeStateFile(f, lockPath, JSON.stringify({ path: realPath, ts: nowMs, pid: process.pid }));
    return { ok: true, lockPath: lockPath };
}
function writeStateFile(f, filePath, content) {
    var tmp = filePath + '.tmp' + process.pid;
    var fd = f.openSync(tmp, 'w', 0o600);
    try { f.writeSync(fd, content); } finally { f.closeSync(fd); }
    f.renameSync(tmp, filePath);
}
function binaryStateRelease(f, lockPath) {
    if (!lockPath) return;
    try { f.unlinkSync(lockPath); } catch (e) {}
}
function runFileDownload(f, params, deps) {
    var d = deps || {};
    var audit = typeof d.audit === 'function' ? d.audit : function () {};
    var allowedKeys = ['path', 'offset', 'maxBytes', 'expectedIdentity', 'expectedSha256'];
    var keys = Object.keys(params || {});
    for (var ki = 0; ki < keys.length; ki++) {
        if (allowedKeys.indexOf(keys[ki]) < 0) {
            return { ok: false, error: 'unknown param for file_download: ' + keys[ki].slice(0, 64), truncated: false };
        }
    }
    var offset = params.offset === undefined ? 0 : params.offset;
    if (typeof offset !== 'number' || !isFinite(offset) || Math.floor(offset) !== offset ||
            offset < 0 || offset > FILE_DOWNLOAD_MAX_BYTES) {
        return { ok: false, error: 'file_download offset invalid', truncated: false };
    }
    var maxBytes = clampInt(params.maxBytes, 1, FILE_DOWNLOAD_CHUNK_CAP, FILE_DOWNLOAD_CHUNK_CAP);
    var expectedIdentity = null;
    if (params.expectedIdentity !== undefined) {
        expectedIdentity = validExpectedIdentity(params.expectedIdentity);
        if (!expectedIdentity) return { ok: false, error: 'file_download expectedIdentity invalid', truncated: false };
    }
    var expectedSha = null;
    if (params.expectedSha256 !== undefined) {
        if (typeof params.expectedSha256 !== 'string' || !/^[0-9a-f]{64}$/.test(params.expectedSha256)) {
            return { ok: false, error: 'file_download expectedSha256 invalid', truncated: false };
        }
        expectedSha = params.expectedSha256;
    }
    if (offset > 0 && (!expectedIdentity || !expectedSha)) {
        return { ok: false, error: 'file_download offset>0 requires expectedIdentity and expectedSha256', truncated: false };
    }
    var vp = validatePath(params.path, f, { mustExist: true });
    if (!vp.ok) {
        audit({ op: 'file_download', result: 'denied', error: vp.error });
        return { ok: false, error: vp.error, truncated: false };
    }
    var roots = binaryDownloadRoots(d.callerUid);
    var inRoot = false;
    for (var ri = 0; ri < roots.length; ri++) {
        if (vp.realPath !== roots[ri] && isUnderRoot(vp.realPath, roots[ri])) inRoot = true;
    }
    if (!inRoot) {
        audit({ op: 'file_download', result: 'denied', path: vp.realPath, error: 'outside allowed roots' });
        return { ok: false, error: 'file_download path outside allowed roots', truncated: false };
    }
    var lockPath = null;
    var fd = -1;
    try {
        if (d.enforceBinaryState !== false) {
            var acq = binaryStateAcquire(f, d.binaryStateDir || BINARY_STATE_DIR, vp.realPath, Date.now());
            if (!acq.ok) {
                audit({ op: 'file_download', result: 'busy', path: vp.realPath, error: acq.error });
                return { ok: false, error: acq.error, truncated: false };
            }
            lockPath = acq.lockPath;
        }
        fd = openReadOnly(f, vp.realPath);
        var st = f.fstatSync(fd);
        if (!st.isFile()) throw new Error('not a regular file');
        if (st.size > FILE_DOWNLOAD_MAX_BYTES) throw new Error('file exceeds download cap');
        var identity = fileIdentity(st);
        if (expectedIdentity && !identityMatches(identity, expectedIdentity)) {
            throw new Error('file identity changed during download');
        }
        if (offset > st.size) throw new Error('file_download offset exceeds size');
        var end = Math.min(st.size, offset + maxBytes);
        var eof = end >= st.size;
        var sha256 = expectedSha;
        var shaVerified = false;
        if (offset === 0 || eof) {
            var hash = crypto.createHash('sha256');
            var pos = 0;
            while (pos < st.size) {
                var want = Math.min(65536, st.size - pos);
                var hbuf = Buffer.alloc(want);
                var hgot = f.readSync(fd, hbuf, 0, want, pos);
                if (!hgot) break;
                hash.update(hbuf.slice(0, hgot));
                pos += hgot;
            }
            if (pos !== st.size) throw new Error('file changed during download');
            var after = fileIdentity(f.fstatSync(fd));
            if (!identityMatches(identity, after)) throw new Error('file identity changed during download');
            sha256 = hash.digest('hex');
            if (expectedSha && sha256 !== expectedSha) throw new Error('file sha256 changed during download');
            shaVerified = true;
        }
        var chunkLen = end - offset;
        var chunk = Buffer.alloc(chunkLen);
        var got = 0;
        while (got < chunkLen) {
            var n = f.readSync(fd, chunk, got, chunkLen - got, offset + got);
            if (!n) break;
            got += n;
        }
        if (got !== chunkLen) throw new Error('file changed during download');
        if (eof) binaryStateRelease(f, lockPath);
        audit({ op: 'file_download', result: 'ok', path: vp.realPath, offset: offset,
                bytes: got, size: st.size, eof: eof, sha256: sha256 ? sha256.slice(0, 16) : null });
        return { ok: true, truncated: false, data: {
            path: vp.path, basename: pathMod.posix.basename(vp.realPath), size: st.size,
            offset: offset, bytesReturned: got, nextOffset: end, eof: eof,
            encoding: 'base64', identity: identity,
            sha256: sha256, sha256Verified: shaVerified,
            chunkSha256: crypto.createHash('sha256').update(chunk).digest('hex'),
            base64: chunk.toString('base64')
        } };
    } catch (e) {
        binaryStateRelease(f, lockPath);
        var msg = redactText(String(e && e.code || e && e.message || e)).slice(0, 120);
        audit({ op: 'file_download', result: 'error', path: vp.realPath, offset: offset, error: msg });
        return { ok: false, error: msg, truncated: false };
    } finally {
        if (fd >= 0) { try { f.closeSync(fd); } catch (ce) {} }
    }
}

function handleRequest(req, deps) {
    var d = deps || {};
    var f = d.fs || fs;
    var callerUid = d.callerUid !== undefined ? d.callerUid : null;
    var startMs = Date.now();
    var op = req && req.op;
    var params = (req && isPlainObject(req.params)) ? req.params : {};

    if (!op || ALLOWED_OPS.indexOf(op) < 0) {
        return Promise.resolve({
            ok: false,
            op: op || null,
            helperVersion: HELPER_VERSION,
            error: 'op not allowed',
            truncated: false,
            durationMs: 0,
            data: null
        });
    }

    function wrap(res) {
        var resp = {
            ok: !!res.ok,
            op: op,
            helperVersion: HELPER_VERSION,
            callerUid: callerUid,
            error: res.ok ? null : (res.error || 'failed'),
            truncated: !!res.truncated,
            durationMs: Math.max(0, Date.now() - startMs),
            data: res.ok ? res.data : null
        };
        return enforceResponseCap(resp, d.maxResponseBytes || MAX_RESPONSE_BYTES);
    }

    if (op === 'root_probe') {
        return collectIdentityAndHealth(d, callerUid).then(wrap);
    }
    if (op === 'fs_list') return Promise.resolve(wrap(runFsList(f, params)));
    if (op === 'fs_read') return Promise.resolve(wrap(runFsRead(f, params)));
    if (op === 'fs_search') return Promise.resolve(wrap(runFsSearch(f, params)));
    if (op === 'log_tail') return Promise.resolve(wrap(runLogTail(f, params)));
    if (op === 'saved_log_search') return runSavedLogSearch(f, params, d).then(wrap);
    if (op === 'saved_log_download') return Promise.resolve(wrap(runSavedLogDownload(f, params)));
    if (op === 'file_download') return Promise.resolve(wrap(runFileDownload(f, params, d)));

    // root_scan: bounded, section errors are never fatal
    var wanted = SCAN_DEFAULT_SECTIONS;
    if (Array.isArray(params.sections) && params.sections.length > 0) {
        wanted = params.sections.filter(function (s) {
            return typeof s === 'string' && SCAN_DEFAULT_SECTIONS.indexOf(s) >= 0;
        });
        if (!wanted.length) wanted = SCAN_DEFAULT_SECTIONS;
    }
    var wantMap = {};
    for (var wi = 0; wi < wanted.length; wi++) wantMap[wanted[wi]] = true;
    var cpuSampleMs = params.cpuSampleMs !== undefined ? clampInt(params.cpuSampleMs, 0, 500, CPU_SAMPLE_MS) : CPU_SAMPLE_MS;
    var sections = {};

    var pIdent = wantMap.identity ? collectIdentityAndHealth(d, callerUid).catch(function (e) {
        return { ok: false, error: redactText(String(e && e.message || e)), truncated: false };
    }) : Promise.resolve(null);

    var pProcs = (wantMap.processes || wantMap.oapMapping || wantMap.discoveryMeta || wantMap.diagnosticMeta)
        ? collectProcesses(d, wantMap.processes ? cpuSampleMs : 0).catch(function (e) {
            return { ok: false, error: redactText(String(e && e.message || e)), truncated: false };
        })
        : Promise.resolve(null);

    var pServices = (wantMap.services || wantMap.discoveryMeta || wantMap.diagnosticMeta)
        ? collectServices(d).catch(function (e) {
            return { ok: false, error: redactText(String(e && e.message || e)), truncated: false };
        })
        : Promise.resolve(null);

    return Promise.all([pIdent, pProcs, pServices]).then(function (results) {
        var identRes = results[0];
        var procsRes = results[1];
        var servicesRes = results[2];
        var anyTrunc = false;

        function setSection(name, r) {
            if (!r) return;
            sections[name] = r;
            if (r.truncated) anyTrunc = true;
        }

        if (wantMap.identity) setSection('identity', identRes);
        if (wantMap.processes) setSection('processes', procsRes);
        if (wantMap.oapMapping) {
            var procEntries = (procsRes && procsRes.ok && procsRes.data) ? procsRes.data.entries : [];
            setSection('oapMapping', collectOapMapping(d, procEntries));
        }
        var storeRes = null;
        if (wantMap.storeInstalled || wantMap.discoveryMeta || wantMap.diagnosticMeta) {
            storeRes = collectStoreInstalled(d);
            if (wantMap.storeInstalled) setSection('storeInstalled', storeRes);
        }
        if (wantMap.services) setSection('services', servicesRes);
        if (wantMap.ports) setSection('ports', collectPorts(d));
        if (wantMap.fsRoots) setSection('fsRoots', collectFsRoots(d));
        var logsRes = null;
        if (wantMap.logs || wantMap.discoveryMeta || wantMap.diagnosticMeta) {
            logsRes = collectLogs(d);
            if (wantMap.logs) setSection('logs', logsRes);
        }
        var vsomeipRes = null;
        if (wantMap.vsomeip || wantMap.diagnosticMeta) {
            vsomeipRes = collectVsomeip(d);
            if (wantMap.vsomeip) setSection('vsomeip', vsomeipRes);
        }
        if (wantMap.discoveryMeta) {
            setSection('discoveryMeta', collectDiscoveryMeta(procsRes, servicesRes, logsRes, storeRes));
        }
        if (wantMap.diagnosticMeta) {
            var portsRes = sections.ports || collectPorts(d);
            setSection('diagnosticMeta', collectDiagnosticMeta(d, procsRes, servicesRes, logsRes, storeRes, vsomeipRes, portsRes));
        }

        return wrap({
            ok: true,
            truncated: anyTrunc,
            data: {
                helperVersion: HELPER_VERSION,
                callerUid: callerUid,
                sections: sections
            }
        });
    });
}

var emitDone = false;
function emitAndExit(obj, code) {
    if (emitDone) return;
    emitDone = true;
    var line = JSON.stringify(obj) + '\n';
    var exited = false;
    function doExit() {
        if (exited) return;
        exited = true;
        process.exit(code);
    }
    try { process.stdout.on('error', function () {}); } catch (e) {}
    var fallback = setTimeout(doExit, 1000);
    try {
        process.stdout.end(line, function () {
            clearTimeout(fallback);
            doExit();
        });
    } catch (e) {
        clearTimeout(fallback);
        doExit();
    }
}

function main() {
    var instanceArg = process.argv.length > 2 ? process.argv[2] : '';
    var allowedUid = resolveAppUid() || ALLOWED_CALLER_UID;
    var auth = parseCallerUid(instanceArg, allowedUid);
    try {
        process.stderr.write('x7-root-helper instance ' + instanceShape(instanceArg) +
            ' auth=' + (auth.ok ? 'ok uid ' + auth.uid : 'reject: ' + auth.error) + '\n');
    } catch (e) {}

    process.on('uncaughtException', function (e) {
        try { process.stderr.write('x7-root-helper uncaught: ' + String(e && e.stack || e).slice(0, 500) + '\n'); } catch (e2) {}
        emitAndExit({
            ok: false,
            op: null,
            helperVersion: HELPER_VERSION,
            callerUid: auth.uid,
            error: 'helper internal error',
            truncated: false,
            data: null
        }, 1);
    });

    // Read the request line BEFORE responding, even on auth rejection: closing
    // the socket with the request unread resets the connection on Linux and
    // the client loses the error JSON (the 0.1.0 ECONNRESET failure).
    var chunks = [];
    var totalBytes = 0;
    var finished = false;

    function finish(errObj, code) {
        if (finished) return;
        finished = true;
        emitAndExit(errObj, code);
    }

    var readTimer = setTimeout(function () {
        finish({
            ok: false,
            op: null,
            helperVersion: HELPER_VERSION,
            callerUid: auth.uid,
            error: auth.ok ? 'request timeout' : auth.error,
            truncated: false,
            data: null
        }, 1);
    }, 5000);

    function processLine(lineBuf) {
        if (finished) return;
        var parsed = parseRequestLine(lineBuf);
        if (!auth.ok && parsed.ok && verifyTokenAuth(parsed.auth, allowedUid)) {
            auth = { ok: true, uid: allowedUid, error: null };
            try { process.stderr.write('x7-root-helper auth=ok token uid ' + allowedUid + '\n'); } catch (e) {}
        }
        if (!auth.ok) {
            finish({
                ok: false,
                op: null,
                helperVersion: HELPER_VERSION,
                callerUid: auth.uid,
                error: auth.error+' | '+tokenDiag(allowedUid)+' cli='+(parsed.authDiag||'-'),
                truncated: false,
                data: null
            }, 1);
            return;
        }
        if (!parsed.ok) {
            finish({
                ok: false,
                op: parsed.op,
                helperVersion: HELPER_VERSION,
                callerUid: auth.uid,
                error: parsed.error,
                truncated: false,
                data: null
            }, 1);
            return;
        }
        finished = true;
        function auditLog(ev) {
            try {
                process.stderr.write('x7-root-helper audit ' + JSON.stringify(ev).slice(0, 400) + '\n');
            } catch (e) {}
        }
        auditLog({ op: parsed.op, result: 'accepted', callerUid: auth.uid });
        handleRequest(parsed, { callerUid: auth.uid, audit: auditLog }).then(function (resp) {
            auditLog({ op: parsed.op, result: resp.ok ? 'ok' : 'error',
                       error: resp.ok ? null : String(resp.error || '').slice(0, 120),
                       durationMs: resp.durationMs });
            emitAndExit(resp, resp.ok ? 0 : 1);
        }).catch(function (e) {
            emitAndExit({
                ok: false,
                op: parsed.op,
                helperVersion: HELPER_VERSION,
                callerUid: auth.uid,
                error: redactText(String(e && e.message || e)).slice(0, 160),
                truncated: false,
                data: null
            }, 1);
        });
    }

    process.stdin.on('data', function (chunk) {
        if (finished) return;
        var buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk, 'utf8');
        totalBytes += buf.length;
        if (totalBytes > MAX_REQUEST_BYTES) {
            clearTimeout(readTimer);
            finish({
                ok: false,
                op: null,
                helperVersion: HELPER_VERSION,
                callerUid: auth.uid,
                error: auth.ok ? ('request exceeds ' + MAX_REQUEST_BYTES + ' bytes') : auth.error,
                truncated: false,
                data: null
            }, 1);
            return;
        }
        chunks.push(buf);
        if (buf.indexOf(10) >= 0) {
            clearTimeout(readTimer);
            var combined = Buffer.concat(chunks);
            processLine(combined.slice(0, combined.indexOf(10)));
        }
    });

    process.stdin.on('end', function () {
        if (finished) return;
        clearTimeout(readTimer);
        processLine(Buffer.concat(chunks));
    });

    process.stdin.on('error', function () {
        clearTimeout(readTimer);
        finish({
            ok: false,
            op: null,
            helperVersion: HELPER_VERSION,
            callerUid: auth.uid,
            error: auth.ok ? 'stdin error' : auth.error,
            truncated: false,
            data: null
        }, 1);
    });
}

if (require.main === module) {
    main();
}

module.exports = {
    HELPER_VERSION: HELPER_VERSION,
    ALLOWED_CALLER_UID: ALLOWED_CALLER_UID,
    SOCKET_PATH: SOCKET_PATH,
    MAX_REQUEST_BYTES: MAX_REQUEST_BYTES,
    MAX_RESPONSE_BYTES: MAX_RESPONSE_BYTES,
    LIST_CAP: LIST_CAP,
    READ_CAP: READ_CAP,
    SEARCH_VISITED_CAP: SEARCH_VISITED_CAP,
    SEARCH_MATCH_CAP: SEARCH_MATCH_CAP,
    SEARCH_FILE_CAP: SEARCH_FILE_CAP,
    LOG_TAIL_CAP: LOG_TAIL_CAP,
    PROC_TOP_LIMIT: PROC_TOP_LIMIT,
    CPU_SAMPLE_MS: CPU_SAMPLE_MS,
    ALLOWED_OPS: ALLOWED_OPS,
    EXEC_ALLOWLIST: EXEC_ALLOWLIST,
    parseCallerUid: parseCallerUid,
    instanceShape: instanceShape,
    verifyTokenAuth: verifyTokenAuth,
    tokenDiag: tokenDiag,
    resolveAppUid: resolveAppUid,
    redactText: redactText,
    isDeniedSegment: isDeniedSegment,
    validatePath: validatePath,
    isLogPathAllowed: isLogPathAllowed,
    parseRequestLine: parseRequestLine,
    parseMeminfoText: parseMeminfoText,
    parseDfKp: parseDfKp,
    parseProcStatTicks: parseProcStatTicks,
    parseProcStatus: parseProcStatus,
    parseProcNetFile: parseProcNetFile,
    enforceResponseCap: enforceResponseCap,
    runFsList: runFsList,
    runFsRead: runFsRead,
    runFsSearch: runFsSearch,
    runLogTail: runLogTail,
    runSavedLogSearch: runSavedLogSearch,
    runSavedLogDownload: runSavedLogDownload,
    runFileDownload: runFileDownload,
    binaryDownloadRoots: binaryDownloadRoots,
    isDeniedPrefix: isDeniedPrefix,
    FILE_DOWNLOAD_MAX_BYTES: FILE_DOWNLOAD_MAX_BYTES,
    FILE_DOWNLOAD_CHUNK_CAP: FILE_DOWNLOAD_CHUNK_CAP,
    isSavedLogPath: isSavedLogPath,
    safeReadUtf8: safeReadUtf8,
    collectOapMapping: collectOapMapping,
    collectStoreInstalled: collectStoreInstalled,
    collectPorts: collectPorts,
    collectFsRoots: collectFsRoots,
    collectLogs: collectLogs,
    collectVsomeip: collectVsomeip,
    handleRequest: handleRequest
};
