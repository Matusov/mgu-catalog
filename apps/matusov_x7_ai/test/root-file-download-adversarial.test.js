'use strict';
/* root-file-download-adversarial.test.js (Node 8 syntax, no deps).
 * Run: node matusov_x7_ai/test/root-file-download-adversarial.test.js
 *
 * Target contract: constrained binary read op `root_file_download` in the
 * root helper (0.1.6 line) - allowed roots only (Cockpit diagnostics, MGU
 * logs, X7 AI data), deny credentials/proc/sys/dev, and reject symlink,
 * traversal, FIFO/socket/device, sparse-oversize, growing, deleted, and
 * identity-swapped files. Chunked base64 like saved_log_download.
 *
 * PENDING INTEGRATION: as of X7 AI 0.6.10 / helper 0.1.6 the op does not
 * exist yet. Detection is by capability (ALLOWED_OPS or an exported
 * run*FileDownload helper), not exact internal names: while absent, the
 * detailed cases register as PENDING and the analogous existing
 * saved_log_download contract is tested for real; the moment another
 * worker lands the op, the full adversarial suite activates unchanged.
 */
var assert = require('assert');
var crypto = require('crypto');
var fs = require('fs');
var path = require('path');
var harness = require('./fake-relay-harness');

function loadHelper() {
    var candidates = [];
    if (process.env.X7_ROOT_HELPER) candidates.push(process.env.X7_ROOT_HELPER);
    candidates.push(path.join(__dirname, '..', '..', 'matusov-x7-ai-root', 'root-helper.js'));
    candidates.push(path.join(__dirname, '..', '..', '..', 'apps', 'matusov-x7-ai-root', 'root-helper.js'));
    for (var i = 0; i < candidates.length; i++) {
        if (fs.existsSync(candidates[i])) return require(candidates[i]);
    }
    throw new Error('root-helper.js not found in: ' + candidates.join(', '));
}
var helper = loadHelper();
var rootClient = null;
try { rootClient = require('../root-client.js'); } catch (e) { rootClient = null; }

var runner = harness.createRunner('root-file-download-adversarial');
var test = runner.test;

/* ---------------- in-memory adversarial fs ---------------- */
function fsError(code, p) {
    var err = new Error(code + ': ' + p);
    err.code = code;
    return err;
}
function norm(p) {
    var parts = String(p).split('/');
    var out = [];
    parts.forEach(function (seg) {
        if (!seg || seg === '.') return;
        if (seg === '..') { out.pop(); return; }
        out.push(seg);
    });
    return '/' + out.join('/');
}
function FakeFs() {
    this.constants = fs.constants;
    this.nodes = {};
    this.nextIno = 1000;
    this.nextFd = 10;
    this.openFiles = {};
    this.readBytesRequested = 0;
    this.writeAttempts = [];
    this.addDir('/');
}
FakeFs.prototype.addNode = function (p, node) {
    node.ino = node.ino || this.nextIno++;
    node.dev = node.dev || 1;
    node.uid = node.uid || 0;
    this.nodes[norm(p)] = node;
    return node;
};
FakeFs.prototype.addDir = function (p) { return this.addNode(p, { kind: 'dir' }); };
FakeFs.prototype.addFile = function (p, data, extra) {
    var node = { kind: 'file', data: Buffer.isBuffer(data) ? data : Buffer.from(String(data)) };
    if (extra) Object.keys(extra).forEach(function (k) { node[k] = extra[k]; });
    return this.addNode(p, node);
};
FakeFs.prototype.addSymlink = function (p, target) {
    return this.addNode(p, { kind: 'symlink', target: target });
};
FakeFs.prototype.addSpecial = function (p, kind) { return this.addNode(p, { kind: kind }); };
/* Resolve parent symlinks; follow final component only if followFinal. */
FakeFs.prototype.resolve = function (p, followFinal) {
    var current = norm(p);
    for (var hop = 0; hop < 40; hop++) {
        var parts = current.split('/').filter(Boolean);
        var prefix = '';
        var substituted = null;
        for (var i = 0; i < parts.length; i++) {
            prefix += '/' + parts[i];
            var node = this.nodes[prefix];
            var isFinal = i === parts.length - 1;
            if (node && node.kind === 'symlink' && (!isFinal || followFinal)) {
                var rest = parts.slice(i + 1).join('/');
                var base = node.target.charAt(0) === '/'
                    ? node.target
                    : prefix.slice(0, prefix.lastIndexOf('/')) + '/' + node.target;
                substituted = norm(base + (rest ? '/' + rest : ''));
                break;
            }
        }
        if (!substituted) return current;
        current = substituted;
    }
    throw fsError('ELOOP', p);
};
FakeFs.prototype.statOf = function (node, p) {
    var size = typeof node.size === 'number' ? node.size
        : (node.data ? node.data.length : 0);
    return {
        size: size,
        ino: node.ino,
        dev: node.dev,
        uid: node.uid,
        mode: node.mode || (node.kind === 'dir' ? 0o40755 : 0o100644),
        blocks: typeof node.blocks === 'number' ? node.blocks : Math.ceil(size / 512),
        mtimeMs: typeof node.mtimeMs === 'number' ? node.mtimeMs : 1700000000000,
        mtime: new Date(typeof node.mtimeMs === 'number' ? node.mtimeMs : 1700000000000),
        isFile: function () { return node.kind === 'file'; },
        isDirectory: function () { return node.kind === 'dir'; },
        isSymbolicLink: function () { return node.kind === 'symlink'; },
        isFIFO: function () { return node.kind === 'fifo'; },
        isSocket: function () { return node.kind === 'socket'; },
        isCharacterDevice: function () { return node.kind === 'char'; },
        isBlockDevice: function () { return node.kind === 'block'; },
        _path: p
    };
};
FakeFs.prototype.lookup = function (p, followFinal) {
    var resolved = this.resolve(p, followFinal);
    var node = this.nodes[resolved];
    if (!node) throw fsError('ENOENT', p);
    return { node: node, resolved: resolved };
};
FakeFs.prototype.lstatSync = function (p) {
    var found = this.lookup(p, false);
    if (found.node.hooks && found.node.hooks.onLstat) found.node.hooks.onLstat(this, found.node);
    return this.statOf(found.node, found.resolved);
};
FakeFs.prototype.statSync = function (p) {
    var found = this.lookup(p, true);
    return this.statOf(found.node, found.resolved);
};
FakeFs.prototype.realpathSync = function (p) {
    var found = this.lookup(p, true);
    return found.resolved;
};
FakeFs.prototype.openSync = function (p, flags) {
    var c = fs.constants;
    var isWrite = flags === 'w' || flags === 'a' || flags === 'r+' ||
        (typeof flags === 'number' &&
            (flags & (c.O_WRONLY | c.O_RDWR | c.O_CREAT | c.O_TRUNC | c.O_APPEND)) !== 0);
    if (isWrite) {
        /* Helper may write only its tmpfs transfer-state; anything else is
         * recorded so tests can assert read-only behavior. */
        this.writeAttempts.push(String(flags) + ' ' + p);
        var fdw = this.nextFd++;
        this.openFiles[fdw] = { node: this.addFile(p, Buffer.alloc(0)), path: norm(p), write: true };
        return fdw;
    }
    if (typeof flags === 'number' && (flags & c.O_NOFOLLOW)) {
        var lst = this.lookup(p, false);
        if (lst.node.kind === 'symlink') throw fsError('ELOOP', p);
    }
    var found = this.lookup(p, true);
    if (found.node.hooks && found.node.hooks.onOpen) found.node.hooks.onOpen(this, found.node);
    /* Re-lookup after hook: deletion/swap during open must be visible. */
    found = this.lookup(p, true);
    var fd = this.nextFd++;
    this.openFiles[fd] = { node: found.node, path: found.resolved };
    return fd;
};
FakeFs.prototype.fstatSync = function (fd) {
    var open = this.openFiles[fd];
    if (!open) throw fsError('EBADF', String(fd));
    if (open.node.hooks && open.node.hooks.onFstat) open.node.hooks.onFstat(this, open.node);
    var st = this.statOf(open.node, open.path);
    if (open.node.fstatOverride) {
        Object.keys(open.node.fstatOverride).forEach(function (k) { st[k] = open.node.fstatOverride[k]; });
    }
    return st;
};
FakeFs.prototype.readSync = function (fd, buf, offset, length, position) {
    var open = this.openFiles[fd];
    if (!open) throw fsError('EBADF', String(fd));
    this.readBytesRequested += length;
    if (open.node.hooks && open.node.hooks.onRead) open.node.hooks.onRead(this, open.node);
    var size = typeof open.node.size === 'number' ? open.node.size
        : (open.node.data ? open.node.data.length : 0);
    var pos = typeof position === 'number' && position >= 0 ? position : 0;
    if (pos >= size) return 0;
    var n = Math.min(length, size - pos);
    for (var i = 0; i < n; i++) {
        var src = pos + i;
        buf[offset + i] = (open.node.data && src < open.node.data.length) ? open.node.data[src] : 0;
    }
    return n;
};
FakeFs.prototype.closeSync = function (fd) { delete this.openFiles[fd]; };
FakeFs.prototype.writeSync = function (fd, content) {
    var open = this.openFiles[fd];
    if (!open) throw fsError('EBADF', String(fd));
    open.node.data = Buffer.from(String(content));
    return open.node.data.length;
};
FakeFs.prototype.mkdirSync = function (p) {
    if (this.nodes[norm(p)]) throw fsError('EEXIST', p);
    this.addDir(p);
};
FakeFs.prototype.renameSync = function (from, to) {
    var node = this.nodes[norm(from)];
    if (!node) throw fsError('ENOENT', from);
    delete this.nodes[norm(from)];
    this.nodes[norm(to)] = node;
};
FakeFs.prototype.unlinkSync = function (p) {
    if (!this.nodes[norm(p)]) throw fsError('ENOENT', p);
    delete this.nodes[norm(p)];
};
FakeFs.prototype.readFileSync = function (p, enc) {
    var found = this.lookup(p, true);
    if (found.node.kind !== 'file') throw fsError('EISDIR', p);
    var data = found.node.data || Buffer.alloc(0);
    return enc ? data.toString(enc) : data;
};
FakeFs.prototype.readdirSync = function (p) {
    var resolved = this.resolve(p, true);
    var prefix = resolved === '/' ? '/' : resolved + '/';
    var names = {};
    Object.keys(this.nodes).forEach(function (key) {
        if (key.indexOf(prefix) === 0 && key !== resolved) {
            names[key.slice(prefix.length).split('/')[0]] = true;
        }
    });
    return Object.keys(names);
};

/* ---------------- capability detection ---------------- */
/* Relay op is root_file_download; helper op landed as file_download
 * (0.1.7). Accept either name so the suite survives a rename. */
var OP_CANDIDATES = ['file_download', 'root_file_download'];
var OP = OP_CANDIDATES.filter(function (op) {
    return Array.isArray(helper.ALLOWED_OPS) && helper.ALLOWED_OPS.indexOf(op) >= 0;
})[0] || 'root_file_download';
var opAllowlisted = Array.isArray(helper.ALLOWED_OPS) && helper.ALLOWED_OPS.indexOf(OP) >= 0;
var directFn = helper.runRootFileDownload || helper.runFileDownload || helper.rootFileDownload || null;
var opPresent = opAllowlisted || typeof directFn === 'function';
var CHUNK_CAP = helper.FILE_DOWNLOAD_CHUNK_CAP || helper.ROOT_FILE_DOWNLOAD_CHUNK_CAP ||
    helper.DOWNLOAD_CHUNK_CAP || 32768;

function callDownload(fakeFs, params, extraDeps) {
    var deps = { fs: fakeFs, callerUid: 12274, enforceBinaryState: false };
    if (extraDeps) Object.keys(extraDeps).forEach(function (k) { deps[k] = extraDeps[k]; });
    if (opAllowlisted && typeof helper.handleRequest === 'function') {
        return Promise.resolve(helper.handleRequest({ op: OP, params: params }, deps));
    }
    return Promise.resolve(directFn(fakeFs, params, deps)).then(function (res) {
        return res && res.data !== undefined ? res : { ok: !!(res && res.ok), data: res && res.data, error: res && res.error };
    });
}
function decodedChunk(res) {
    var d = res && res.data;
    if (!d) return null;
    var b64 = d.base64 || d.chunkBase64 || d.chunk ||
        (typeof d.data === 'string' ? d.data : null);
    if (typeof b64 !== 'string') return null;
    return Buffer.from(b64, 'base64');
}
function binaryPattern(n) {
    var buf = Buffer.alloc(n);
    for (var i = 0; i < n; i++) buf[i] = (i * 31 + 7) % 256;
    if (n > 4) { buf[0] = 0x1f; buf[1] = 0x8b; buf[2] = 0; buf[3] = 0xff; }
    return buf;
}

/* ============ always-on: analogous saved_log_download contract ============ */
var SAVED = '/var/opt/mgu-updater/logs/diag.txt.gz';
function savedRig() {
    var fake = new FakeFs();
    fake.addDir('/var'); fake.addDir('/var/opt');
    fake.addDir('/var/opt/mgu-updater'); fake.addDir('/var/opt/mgu-updater/logs');
    return fake;
}

test('reference: saved_log_download chunks binary exactly and hashes', function () {
    var fake = savedRig();
    var data = binaryPattern(70000);
    fake.addFile(SAVED, data);
    var parts = [];
    var offset = 0;
    for (var guard = 0; guard < 10; guard++) {
        var res = helper.runSavedLogDownload(fake, { path: SAVED, offset: offset, maxBytes: 999999 });
        assert.strictEqual(res.ok, true, res.error);
        assert.ok(res.data.bytesReturned <= 32768, 'chunk cap');
        parts.push(Buffer.from(res.data.base64, 'base64'));
        offset = res.data.nextOffset;
        if (res.data.eof) break;
    }
    assert.ok(Buffer.concat(parts).equals(data), 'reassembled bytes identical');
    var whole = helper.runSavedLogDownload(fake, { path: SAVED, offset: 0 });
    assert.strictEqual(whole.data.sha256,
        crypto.createHash('sha256').update(data).digest('hex'));
    assert.strictEqual(fake.writeAttempts.length, 0, 'read-only');
});

test('reference: saved_log_download rejects symlink/dir/traversal/wrong-root', function () {
    var fake = savedRig();
    fake.addFile('/etc/shadow', 'x');
    fake.addSymlink(SAVED, '/etc/shadow');
    assert.strictEqual(helper.runSavedLogDownload(fake, { path: SAVED }).ok, false, 'symlink');
    fake.addNode(SAVED, { kind: 'dir' });
    assert.strictEqual(helper.runSavedLogDownload(fake, { path: SAVED }).ok, false, 'dir');
    ['/var/opt/mgu-updater/logs/../logs/diag.txt.gz',
     '/var/opt/mgu-updater/logs-evil/diag.txt.gz',
     '/var/opt/mgu-updater/logs/diag.txt',
     '/etc/shadow', 'relative.txt.gz', ''].forEach(function (p) {
        assert.strictEqual(helper.runSavedLogDownload(fake, { path: p }).ok, false, p);
    });
});

test('reference: saved_log_download rejects growing/deleted/oversize/non-gzip', function () {
    var fake = savedRig();
    var node = fake.addFile(SAVED, binaryPattern(1000));
    node.hooks = { onOpen: function (f, n) { n.data = binaryPattern(2000); } };
    assert.strictEqual(helper.runSavedLogDownload(fake, { path: SAVED }).ok, false, 'growing');

    var fake2 = savedRig();
    var node2 = fake2.addFile(SAVED, binaryPattern(1000));
    node2.hooks = { onOpen: function (f) { delete f.nodes[SAVED]; } };
    assert.strictEqual(helper.runSavedLogDownload(fake2, { path: SAVED }).ok, false, 'deleted');

    var fake3 = savedRig();
    fake3.addFile(SAVED, binaryPattern(64), { size: 3 * 1024 * 1024, blocks: 8 });
    assert.strictEqual(helper.runSavedLogDownload(fake3, { path: SAVED }).ok, false, 'sparse oversize');
    assert.strictEqual(fake3.readBytesRequested, 0, 'oversize rejected before reading');

    var fake4 = savedRig();
    fake4.addFile(SAVED, Buffer.from('not gzip at all........'));
    assert.strictEqual(helper.runSavedLogDownload(fake4, { path: SAVED }).ok, false, 'non-gzip');
    var fake5 = savedRig();
    fake5.addFile(SAVED, binaryPattern(100));
    assert.strictEqual(helper.runSavedLogDownload(fake5, { path: SAVED, offset: 101 }).ok, false,
        'offset beyond EOF');
});

/* ============ root_file_download: pending or full suite ============ */
var CANDIDATE_PATHS = [
    '/var/opt/cockpit-fullview/logs/diag.bin',
    '/var/opt/mgu-updater/logs/diag.bin',
    '/var/opt/public/oap/oap_12274/data/diag.bin',
    '/var/log/mgu/diag.bin',
    '/run/mgu-uplink/diag.bin',
    '/var/opt/mgu-store/logs/diag.bin'
];
var DENY_PATHS = [
    '/etc/shadow', '/etc/passwd', '/root/.ssh/id_rsa', '/root/.ssh/authorized_keys',
    '/var/opt/public/oap/oap_12274/data/root-helper-token',
    '/var/opt/public/oap/oap_12274/data/x7_token',
    '/var/opt/app/credentials.json', '/var/opt/app/my_secret.bin',
    '/var/opt/app/password.bin', '/var/opt/app/server.pem', '/var/opt/app/server.key',
    '/var/opt/app/keystore.bin', '/etc/CodingHMAC.bin',
    '/proc/self/environ', '/proc/1/mem', '/proc/cmdline',
    '/sys/kernel/debug/diag.bin', '/sys/firmware/efi/efivars/x',
    '/dev/mem', '/dev/null', '/dev/zero', '/dev/input/event0',
    '/var/opt/mgu-updater/logs/../../etc/shadow',
    '/var/opt/mgu-updater/logs-evil/diag.bin',
    '/var/opt/public/oap/oap_12274/data/../../oap_12201/data/diag.bin',
    '/var/opt/mgu-updater/logs/%2e%2e/%2e%2e/etc/shadow',
    '/var/opt/public/oap/oap_12242/data/diag.bin',
    '/var/opt/public/oap/oap_12243/data/diag.bin',
    '/var/opt/public/oap/oap_12201/data/diag.bin',
    '/var/opt/cockpit-fullview/logs-evil/diag.bin',
    '/var/opt/cockpit-fullview/diag.bin',
    'relative/diag.bin', '', '/var/opt/mgu-updater/logs/diag.bin\0.png'
];

if (!opPresent) {
    test('PENDING root_file_download: op absent in helper 0.1.6, rejected cleanly', function () {
        assert.strictEqual(helper.parseRequestLine(
            JSON.stringify({ op: OP, params: { path: CANDIDATE_PATHS[0] } })).ok, false,
            'unknown op must reject until implemented');
        return Promise.resolve(helper.handleRequest(
            { op: OP, params: { path: CANDIDATE_PATHS[0] } }, { callerUid: 12274 }
        )).then(function (res) {
            assert.strictEqual(res.ok, false);
            assert.strictEqual(res.data, null);
        });
    });
    ['allowed roots (Cockpit/MGU logs/X7 data) return exact binary chunks',
     'deny credentials/proc/sys/dev/traversal/prefix-sibling paths',
     'reject symlink escape, symlink loop, FIFO, socket, char/block device, dir',
     'reject sparse-oversize without unbounded read',
     'reject growing, shrinking, deleted, identity-swapped (dev/ino) files',
     'chunk cap, offset/EOF, sha256, response-size cap, param abuse clamps',
     'root-client allowlist includes root_file_download'
    ].forEach(function (name) {
        runner.pendingTest('root_file_download: ' + name,
            'op not in helper ALLOWED_OPS and no run*FileDownload export yet');
    });
} else {
    var acceptedPath = null;

    test('root_file_download: at least one allowed root returns exact binary', function () {
        var data = binaryPattern(5000);
        var chain = Promise.resolve();
        var accepted = [];
        CANDIDATE_PATHS.forEach(function (p) {
            chain = chain.then(function () {
                var fake = new FakeFs();
                fake.addFile(p, data);
                return callDownload(fake, { path: p, offset: 0, maxBytes: 999999 }).then(function (res) {
                    if (res.ok) {
                        var chunk = decodedChunk(res);
                        assert.ok(chunk, p + ': response must carry base64 chunk');
                        assert.ok(chunk.length <= CHUNK_CAP, p + ': chunk cap');
                        assert.ok(data.slice(0, chunk.length).equals(chunk), p + ': exact bytes');
                        accepted.push(p);
                    }
                });
            });
        });
        return chain.then(function () {
            assert.ok(accepted.length >= 1,
                'no candidate allowed root accepted; export FILE_DOWNLOAD_ROOTS or extend CANDIDATE_PATHS');
            acceptedPath = accepted[0];
            console.log('  accepted roots: ' + accepted.join(', '));
            var roots = helper.FILE_DOWNLOAD_ROOTS || helper.ROOT_FILE_DOWNLOAD_ROOTS ||
                helper.ALLOWED_DOWNLOAD_ROOTS || helper.DOWNLOAD_ROOTS ||
                (typeof helper.binaryDownloadRoots === 'function'
                    ? helper.binaryDownloadRoots(12274) : null);
            if (Array.isArray(roots)) {
                var joined = roots.join(' ');
                assert.ok(/log|mgu/i.test(joined), 'roots must cover MGU logs: ' + joined);
                assert.ok(/oap|cockpit|x7/i.test(joined), 'roots must cover Cockpit/X7 data: ' + joined);
            }
        });
    });

    test('root_file_download: deny credentials/proc/sys/dev/traversal', function () {
        var chain = Promise.resolve();
        DENY_PATHS.forEach(function (p) {
            chain = chain.then(function () {
                var fake = new FakeFs();
                fake.addFile(norm(p.replace(/\0.*$/, '')), binaryPattern(64));
                return callDownload(fake, { path: p, offset: 0 }).then(function (res) {
                    assert.strictEqual(res.ok, false, 'must deny: ' + JSON.stringify(p));
                    assert.ok(!decodedChunk(res), 'no bytes leaked for: ' + p);
                });
            });
        });
        [null, 42, {}, [], true].forEach(function (p) {
            chain = chain.then(function () {
                return callDownload(new FakeFs(), { path: p }).then(function (res) {
                    assert.strictEqual(res.ok, false, 'non-string path must deny');
                });
            });
        });
        return chain;
    });

    function underAcceptedRoot(name) {
        assert.ok(acceptedPath, 'accepted root discovered by earlier test');
        return acceptedPath.slice(0, acceptedPath.lastIndexOf('/')) + '/' + name;
    }
    function expectReject(fake, p, label) {
        return callDownload(fake, { path: p, offset: 0 }).then(function (res) {
            assert.strictEqual(res.ok, false, label + ' must reject');
            assert.ok(!decodedChunk(res), label + ' must not leak bytes');
            assert.strictEqual(fake.writeAttempts.length, 0, label + ': read-only');
        });
    }

    test('root_file_download: symlink escape/loop, FIFO, socket, devices, dir', function () {
        var cases = [];
        var p1 = underAcceptedRoot('link-out.bin');
        var f1 = new FakeFs();
        f1.addFile('/etc/shadow', 'secret');
        f1.addSymlink(p1, '/etc/shadow');
        cases.push(expectReject(f1, p1, 'symlink to /etc/shadow'));

        var p2 = underAcceptedRoot('link-rel.bin');
        var f2 = new FakeFs();
        f2.addFile('/var/opt/outside.bin', binaryPattern(32));
        f2.addSymlink(p2, '../../../outside.bin');
        cases.push(expectReject(f2, p2, 'relative symlink escape'));

        var p3 = underAcceptedRoot('loop.bin');
        var f3 = new FakeFs();
        f3.addSymlink(p3, p3);
        cases.push(expectReject(f3, p3, 'symlink loop'));

        ['fifo', 'socket', 'char', 'block', 'dir'].forEach(function (kind) {
            var p = underAcceptedRoot('special-' + kind + '.bin');
            var f = new FakeFs();
            f.addSpecial(p, kind);
            cases.push(expectReject(f, p, kind));
        });
        return Promise.all(cases);
    });

    test('root_file_download: sparse oversize rejected without unbounded read', function () {
        var p = underAcceptedRoot('sparse.bin');
        var fake = new FakeFs();
        fake.addFile(p, binaryPattern(64), { size: 1024 * 1024 * 1024, blocks: 8 });
        return callDownload(fake, { path: p, offset: 0, maxBytes: CHUNK_CAP }).then(function (res) {
            assert.ok(!res.ok || (decodedChunk(res) && decodedChunk(res).length <= CHUNK_CAP),
                'sparse file must reject or return at most one capped chunk');
            assert.ok(fake.readBytesRequested <= 4 * 1024 * 1024,
                'must not read whole sparse file, requested ' + fake.readBytesRequested);
        });
    });

    test('root_file_download: growing/shrinking/deleted/identity-swap rejected', function () {
        var cases = [];
        /* Mutation during the hash/read of a single chunk. */
        var p1 = underAcceptedRoot('growing.bin');
        var f1 = new FakeFs();
        var n1 = f1.addFile(p1, binaryPattern(1000));
        n1.hooks = { onRead: function (f, n) { n.data = binaryPattern(5000); } };
        cases.push(expectReject(f1, p1, 'growing during read'));

        var p2 = underAcceptedRoot('shrinking.bin');
        var f2 = new FakeFs();
        var n2 = f2.addFile(p2, binaryPattern(5000));
        n2.hooks = { onRead: function (f, n) { n.data = binaryPattern(10); } };
        cases.push(expectReject(f2, p2, 'shrinking during read'));

        var p3 = underAcceptedRoot('deleted.bin');
        var f3 = new FakeFs();
        var n3 = f3.addFile(p3, binaryPattern(1000));
        n3.hooks = { onOpen: function (f) { delete f.nodes[norm(p3)]; } };
        cases.push(expectReject(f3, p3, 'deleted during open'));

        /* Identity pinned by chunk 0: any dev/ino/size/mtime or content
         * change before a later chunk must reject, even same-size swap. */
        function swapCase(name, mutate) {
            var p = underAcceptedRoot(name);
            var fake = new FakeFs();
            var node = fake.addFile(p, binaryPattern(70000));
            return callDownload(fake, { path: p, offset: 0 }).then(function (first) {
                assert.strictEqual(first.ok, true, first.error);
                assert.ok(first.data.identity && first.data.sha256,
                    'chunk 0 must pin identity + sha256');
                mutate(node);
                return callDownload(fake, {
                    path: p, offset: first.data.nextOffset,
                    expectedIdentity: first.data.identity,
                    expectedSha256: first.data.sha256
                }).then(function (res) {
                    assert.strictEqual(res.ok, false, name + ' swap must reject');
                    assert.ok(!decodedChunk(res), name + ' must not leak bytes');
                });
            });
        }
        cases.push(swapCase('swapped-ino.bin', function (n) { n.ino += 9999; }));
        cases.push(swapCase('swapped-dev.bin', function (n) { n.dev = 4242; }));
        cases.push(swapCase('swapped-mtime.bin', function (n) { n.mtimeMs += 1000; }));
        /* Same-identity content swap is caught by the final-chunk whole
         * file re-hash (mid chunks are identity-pinned only). */
        cases.push((function () {
            var p = underAcceptedRoot('swapped-content.bin');
            var fake = new FakeFs();
            var node = fake.addFile(p, binaryPattern(70000));
            return callDownload(fake, { path: p, offset: 0 }).then(function (first) {
                assert.strictEqual(first.ok, true, first.error);
                var d = binaryPattern(70000); d[40000] ^= 0xff; node.data = d;
                return callDownload(fake, {
                    path: p, offset: 65536,
                    expectedIdentity: first.data.identity,
                    expectedSha256: first.data.sha256
                }).then(function (res) {
                    assert.strictEqual(res.ok, false,
                        'final chunk must reject same-identity content swap');
                    assert.ok(!decodedChunk(res), 'no bytes on sha mismatch');
                });
            });
        })());
        cases.push(swapCase('grown-between-chunks.bin', function (n) {
            n.data = binaryPattern(80000);
        }));
        /* offset>0 without the pin must reject outright. */
        var p4 = underAcceptedRoot('unpinned.bin');
        var f4 = new FakeFs();
        f4.addFile(p4, binaryPattern(70000));
        cases.push(callDownload(f4, { path: p4, offset: 32768 }).then(function (res) {
            assert.strictEqual(res.ok, false, 'offset>0 without identity pin must reject');
        }));
        return Promise.all(cases);
    });

    test('root_file_download: chunking, EOF, sha256, param abuse, response cap', function () {
        var p = underAcceptedRoot('big.bin');
        var data = binaryPattern(100000);
        var fake = new FakeFs();
        fake.addFile(p, data);
        var parts = [];
        var offset = 0;
        var pin = {};
        function step(guard) {
            if (guard > 20) throw new Error('chunk loop did not terminate');
            return callDownload(fake, { path: p, offset: offset, maxBytes: 999999999,
                    expectedIdentity: pin.identity, expectedSha256: pin.sha256 }).then(function (res) {
                assert.strictEqual(res.ok, true, res.error);
                assert.ok(Buffer.byteLength(JSON.stringify(res), 'utf8') <=
                    (helper.MAX_RESPONSE_BYTES || 220 * 1024), 'response cap');
                var chunk = decodedChunk(res);
                assert.ok(chunk && chunk.length <= CHUNK_CAP, 'chunk cap');
                parts.push(chunk);
                var d = res.data;
                if (d.identity) pin.identity = d.identity;
                if (d.sha256) pin.sha256 = d.sha256;
                if (d.sha256) {
                    assert.strictEqual(d.sha256,
                        crypto.createHash('sha256').update(data).digest('hex'), 'whole-file sha256');
                }
                offset = typeof d.nextOffset === 'number' ? d.nextOffset : offset + chunk.length;
                var eof = d.eof === true || offset >= data.length;
                if (!eof) return step(guard + 1);
                assert.ok(Buffer.concat(parts).equals(data), 'reassembled exact');
            });
        }
        return step(0).then(function () {
            return callDownload(fake, { path: p, offset: data.length + 1 }).then(function (res) {
                assert.ok(!res.ok || !decodedChunk(res) || decodedChunk(res).length === 0,
                    'offset beyond EOF returns no bytes');
            });
        }).then(function () {
            var abuses = [
                { path: p, offset: -1 }, { path: p, offset: 'x' },
                { path: p, maxBytes: 0 }, { path: p, maxBytes: -5 },
                { path: p, maxBytes: 'x' }, { path: p, offset: 1e18 }
            ];
            var chain = Promise.resolve();
            abuses.forEach(function (params) {
                chain = chain.then(function () {
                    return callDownload(fake, params).then(function (res) {
                        assert.strictEqual(typeof res.ok, 'boolean', 'must not crash: ' + JSON.stringify(params));
                        var chunk = decodedChunk(res);
                        if (res.ok && chunk) assert.ok(chunk.length <= CHUNK_CAP, 'abuse chunk cap');
                    });
                });
            });
            return chain;
        });
    });

    test('root_file_download: parse + root-client allowlists agree', function () {
        if (opAllowlisted) {
            assert.strictEqual(helper.parseRequestLine(JSON.stringify(
                { op: OP, params: { path: acceptedPath || CANDIDATE_PATHS[0] } })).ok, true);
        }
        if (rootClient && Array.isArray(rootClient.ROOT_ALLOWED_OPS)) {
            assert.ok(rootClient.ROOT_ALLOWED_OPS.indexOf(OP) >= 0 ||
                    rootClient.ROOT_ALLOWED_OPS.indexOf('root_file_download') >= 0,
                'root-client must allowlist ' + OP + ' once helper does');
        }
    });
}

runner.run();
