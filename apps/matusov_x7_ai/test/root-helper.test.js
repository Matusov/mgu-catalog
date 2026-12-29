'use strict';
const assert = require('assert');
const childProcess = require('child_process');
const fs = require('fs');
const net = require('net');
const os = require('os');
const path = require('path');

const REPO_ROOT = path.resolve(__dirname, '..', '..', '..');
const TOOL_DIR = path.join(REPO_ROOT, 'apps', 'matusov-x7-ai-root');
const helper = require(path.join(TOOL_DIR, 'root-helper.js'));
const rootClient = require(path.join(__dirname, '..', 'root-client.js'));
const x7 = require(path.join(__dirname, '..', 'main.js'));

const tests = [];
let passed = 0;
function test(name, fn) {
    tests.push({ name: name, fn: fn });
}

function makeTempDir(prefix) {
    return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function rmTree(dir) {
    if (!dir || !fs.existsSync(dir)) return;
    fs.readdirSync(dir).forEach(function (name) {
        const full = path.join(dir, name);
        const st = fs.lstatSync(full);
        if (st.isDirectory()) rmTree(full);
        else fs.unlinkSync(full);
    });
    fs.rmdirSync(dir);
}

// 1. Caller UID strict parsing & rejection
test('root-helper parseCallerUid accepts only valid %i ending in -12274', function () {
    assert.deepStrictEqual(helper.parseCallerUid('0-1234-12274'), { ok: true, uid: 12274, error: null });
    assert.deepStrictEqual(helper.parseCallerUid('conn-12274'), { ok: true, uid: 12274, error: null });
    assert.strictEqual(helper.parseCallerUid('0-1234-1000').ok, false);
    assert.strictEqual(helper.parseCallerUid('0-1234-0').ok, false);
    assert.strictEqual(helper.parseCallerUid('0-1234-12275').ok, false);
    assert.strictEqual(helper.parseCallerUid('0-1234-122740').ok, false);
    assert.strictEqual(helper.parseCallerUid('12274').ok, false, 'manual bare uid must be rejected');
    assert.strictEqual(helper.parseCallerUid('').ok, false);
    assert.strictEqual(helper.parseCallerUid(null).ok, false);
    assert.strictEqual(helper.parseCallerUid('0-1234-12274 ').ok, false);
    assert.strictEqual(helper.parseCallerUid('0-1234-12274x').ok, false);
    assert.strictEqual(helper.parseCallerUid('0-1234-').ok, false);
});

// 2. Request enum, strict schema & size caps
test('root-helper parseRequestLine enforces strict enum, object shape, and 8192B cap', function () {
    assert.strictEqual(helper.parseRequestLine('{"op":"root_probe"}\n').ok, true);
    assert.strictEqual(helper.parseRequestLine('{"op":"root_scan","params":{"sections":["identity"]}}\n').ok, true);
    ['fs_list', 'fs_read', 'fs_search', 'log_tail', 'saved_log_search', 'saved_log_download'].forEach(function (op) {
        assert.strictEqual(helper.parseRequestLine(JSON.stringify({ op: op, params: {} })).ok, true);
    });
    ['shell', 'exec', 'write', 'delete', 'kill', 'restart', 'install', 'coding_write', 'clear_dtc', '__proto__'].forEach(function (bad) {
        assert.strictEqual(helper.parseRequestLine(JSON.stringify({ op: bad })).ok, false, bad + ' must reject');
    });
    assert.strictEqual(helper.parseRequestLine('[]').ok, false);
    assert.strictEqual(helper.parseRequestLine('"root_probe"').ok, false);
    assert.strictEqual(helper.parseRequestLine('{"op":"root_probe","extra":1}').ok, false);
    assert.strictEqual(helper.parseRequestLine('{"op":"root_probe","params":"bad"}').ok, false);
    assert.strictEqual(helper.parseRequestLine('{"op":"root_probe"}\n{"op":"root_scan"}').ok, false);
    assert.strictEqual(helper.parseRequestLine('{"op":"root_probe","params":{"a":"' + new Array(9000).join('x') + '"}}').ok, false);
    assert.strictEqual(helper.parseRequestLine('').ok, false);
});

// 3. Path denylist, traversal, symlink target check, and binary metadata only
test('root-helper path safety denylist, traversal, symlink check, and binary read', function () {
    const tmp = makeTempDir('x7rh_path_');
    try {
        const deniedPaths = [
            '/etc/shadow',
            '/home/root/.ssh/config',
            '/home/root/id_rsa',
            '/etc/ssl/server.pem',
            '/etc/ssl/server.key',
            '/etc/ssl/store.p12',
            '/var/opt/app/token.json',
            '/var/opt/app/my_secret.txt',
            '/var/opt/app/password.cfg',
            '/var/opt/app/credentials.json',
            '/var/opt/app/keystore',
            '/etc/CodingHMAC.bin',
            '/etc/CodingHWPKey',
            '/var/opt/matusov_x7_ai/pair_code',
            '/var/opt/matusov_x7_ai/x7_token',
            '/root/.ssh/authorized_keys',
            '/var/opt/../etc/shadow',
            'relative/path',
            '/bad\0name'
        ];
        deniedPaths.forEach(function (p) {
            assert.strictEqual(helper.validatePath(p, fs).ok, false, p + ' must be denied');
        });

        // Symlink pointing to denied filename must be denied via realpath check
        const secretTarget = path.join(tmp, 'my_secret.txt');
        const linkPath = path.join(tmp, 'innocent.txt');
        fs.writeFileSync(secretTarget, 'topsecret');
        fs.symlinkSync(secretTarget, linkPath);
        assert.strictEqual(helper.validatePath(linkPath, fs, { mustExist: true }).ok, false);

        // Safe text file & binary file
        const txtPath = path.join(tmp, 'ok.txt');
        fs.writeFileSync(txtPath, 'VIN=WBAUX11010A123456 token=abc123456 bearer eyJhbGciOiJIUzI1NiJ9.abcdef123456');
        const rTxt = helper.runFsRead(fs, { path: txtPath, maxBytes: 999999 });
        assert.strictEqual(rTxt.ok, true);
        assert.strictEqual(rTxt.data.binary, false);
        assert.strictEqual(rTxt.data.text.indexOf('WBAUX11010A123456'), -1);
        assert.strictEqual(rTxt.data.text.indexOf('abc123456'), -1);
        assert.strictEqual(rTxt.data.text.indexOf('eyJhbGciOiJIUzI1NiJ9'), -1);

        const binPath = path.join(tmp, 'blob.bin');
        fs.writeFileSync(binPath, Buffer.from([1, 2, 0, 3, 4, 5]));
        const rBin = helper.runFsRead(fs, { path: binPath });
        assert.strictEqual(rBin.ok, true);
        assert.strictEqual(rBin.data.binary, true);
        assert.strictEqual(rBin.data.text, null);
        assert.strictEqual(rBin.data.size, 6);
    } finally {
        rmTree(tmp);
    }
});

// 4. Redaction rules keep LAN IP and scrub VIN/tokens/hex/base64
test('root-helper redactText scrubs secrets and VIN while keeping LAN IPs', function () {
    const input = 'lan=192.168.1.58 vin=5UXCW2C04L9B12345 Authorization: Bearer secretTokenXYZ987654 ' +
        'x7_token="myprivatetoken123" hex=' + new Array(37).join('a') +
        ' b64=AbCdEfGhIjKlMnOpQrStUvWxYz0123456789+/==';
    const out = helper.redactText(input);
    assert.ok(out.indexOf('192.168.1.58') >= 0, 'LAN IP preserved');
    assert.strictEqual(out.indexOf('5UXCW2C04L9B12345'), -1, 'VIN redacted');
    assert.strictEqual(out.indexOf('secretTokenXYZ987654'), -1, 'bearer redacted');
    assert.strictEqual(out.indexOf('myprivatetoken123'), -1, 'x7_token redacted');
    assert.strictEqual(out.indexOf(new Array(37).join('a')), -1, 'long hex redacted');
    assert.strictEqual(out.indexOf('AbCdEfGhIjKlMnOpQrStUvWxYz0123456789'), -1, 'long base64 redacted');
});

// 5. Response cap enforcement (<220KB) & fs_list/fs_search/log_tail caps
test('root-helper enforces list/read/search/log caps and 220KB response cap', function () {
    const tmp = makeTempDir('x7rh_caps_');
    try {
        for (let i = 0; i < 340; i++) {
            fs.writeFileSync(path.join(tmp, 'seat_' + i + '.txt'), 'ok ' + i);
        }
        const lst = helper.runFsList(fs, { path: tmp, limit: 9999 });
        assert.strictEqual(lst.ok, true);
        assert.strictEqual(lst.data.entries.length, helper.LIST_CAP);
        assert.strictEqual(lst.truncated, true);

        const srch = helper.runFsSearch(fs, { path: tmp, keywords: ['seat'], limit: 999 });
        assert.strictEqual(srch.ok, true);
        assert.strictEqual(srch.data.matches.length, helper.SEARCH_MATCH_CAP);
        assert.strictEqual(srch.truncated, true);

        const logPath = path.join(tmp, 'test.log');
        fs.writeFileSync(logPath, new Array(40000).join('L') + '\nend token=zzz999\n');
        const tail = helper.runLogTail(fs, { path: logPath, maxBytes: 999999 });
        assert.strictEqual(tail.ok, true);
        assert.ok(tail.data.bytesReturned <= helper.LOG_TAIL_CAP);
        assert.strictEqual(tail.truncated, true);
        assert.strictEqual(tail.data.text.indexOf('zzz999'), -1);

        // 220KB response cap on synthetic huge root_scan
        const hugeProcs = [];
        for (let p = 0; p < 800; p++) {
            hugeProcs.push({ pid: p, cmdline: new Array(400).join('C') });
        }
        const hugeResp = {
            ok: true,
            op: 'root_scan',
            truncated: false,
            data: { sections: { processes: { ok: true, truncated: false, data: { entries: hugeProcs } } } }
        };
        const capped = helper.enforceResponseCap(hugeResp, helper.MAX_RESPONSE_BYTES);
        assert.strictEqual(capped.truncated, true);
        assert.ok(Buffer.byteLength(JSON.stringify(capped), 'utf8') <= helper.MAX_RESPONSE_BYTES);
    } finally {
        rmTree(tmp);
    }
});

// 6. root_probe & root_scan fixtures (non-fatal section errors, 12242/12243 present)
test('root-helper root_probe and root_scan return bounded sections with non-fatal errors', function () {
    const tmp = makeTempDir('x7rh_scan_');
    try {
        const procRoot = path.join(tmp, 'proc');
        const procNet = path.join(procRoot, 'net');
        const p1 = path.join(procRoot, '101');
        const p1fd = path.join(p1, 'fd');
        const oapRoot = path.join(tmp, 'oap');
        const oap12242 = path.join(oapRoot, 'oap_12242');
        const varOpt = path.join(tmp, 'varopt');
        const appCur = path.join(varOpt, 'matusov-x7-ai-root', 'current');
        const etcDir = path.join(tmp, 'etc');
        const someipPath = path.join(etcDir, 'someip-interfaces.json');

        [procNet, p1fd, oap12242, appCur, etcDir].forEach(function (d) {
            fs.mkdirSync(d, { recursive: true });
        });
        fs.writeFileSync(path.join(procRoot, 'meminfo'), 'MemTotal: 4000000 kB\nMemAvailable: 2000000 kB\n');
        fs.writeFileSync(path.join(procRoot, 'version'), 'Linux version 4.14.0-mgu');
        fs.writeFileSync(path.join(p1, 'status'), 'Name:\tnode\nUid:\t12242\t12242\t12242\t12242\nVmRSS:\t20480 kB\n');
        fs.writeFileSync(path.join(p1, 'stat'), '101 (node) S 1 1 1 0 -1 0 0 0 0 0 10 5 0 0 20 0 1 0 1 1 1');
        fs.writeFileSync(path.join(p1, 'cmdline'), '/usr/bin/node\0app.js\0--token=secret123');
        fs.writeFileSync(path.join(p1, 'cgroup'), '0::/system.slice/test.service\n');
        fs.writeFileSync(path.join(procNet, 'tcp'), '  sl  local_address rem_address   st tx_queue rx_queue tr tm->when retrnsmt   uid  timeout inode\n   0: 0100007F:20B9 00000000:0000 0A 00000000:00000000 00:00000000 00000000     0        0 55555\n');
        fs.writeFileSync(path.join(oap12242, 'package.json'), JSON.stringify({ name: 'test_app', title: 'Test App', version: '1.2.3' }));
        fs.writeFileSync(path.join(appCur, 'component.json'), JSON.stringify({ id: 'matusov-x7-ai-root', kind: 'tool', version: '0.1.7', title: 'X7 AI root helper' }));
        fs.writeFileSync(someipPath, JSON.stringify({ interfaces: { 'de.bmw.Test': {} } }));

        const fakeExec = function (bin, args, opts, cb) {
            assert.strictEqual(opts.shell, false);
            if (bin === '/bin/df') {
                cb(null, 'Filesystem 1024-blocks Used Available Capacity Mounted on\n/dev/root 1000 500 500 50% /\n', '');
            } else if (bin === '/usr/bin/systemctl') {
                cb(null, 'matusov-x7-ai-root.socket loaded active listening\n', '');
            } else {
                cb(new Error('unexpected exec: ' + bin));
            }
        };

        const deps = {
            fs: fs,
            os: os,
            process: { uid: 0, pid: 999, version: 'v8.17.0', getuid: function () { return 0; }, getgid: function () { return 0; }, geteuid: function () { return 0; }, getegid: function () { return 0; } },
            execFile: fakeExec,
            callerUid: 12274,
            procRoot: procRoot,
            oapRoot: oapRoot,
            varOptRoot: varOpt,
            storeRoots: [path.join(tmp, 'missing_store')],
            serviceRoots: [appCur],
            fsSummaryRoots: [tmp],
            logRoots: [tmp],
            scanLogTailCandidates: [],
            someipInterfacesPath: someipPath,
            etcDir: etcDir
        };

        return helper.handleRequest({ op: 'root_probe' }, deps).then(function (probe) {
            assert.strictEqual(probe.ok, true);
            assert.strictEqual(probe.data.uid, 0);
            assert.strictEqual(probe.data.uid0, true);
            assert.strictEqual(probe.data.callerUid, 12274);
            assert.ok(probe.data.disk.length === 1);
            return helper.handleRequest({ op: 'root_scan', params: { cpuSampleMs: 0 } }, deps);
        }).then(function (scan) {
            assert.strictEqual(scan.ok, true);
            const s = scan.data.sections;
            assert.ok(s.identity.ok && s.processes.ok && s.oapMapping.ok && s.storeInstalled.ok);
            assert.ok(s.services.ok && s.ports.ok && s.fsRoots.ok && s.logs.ok && s.vsomeip.ok && s.discoveryMeta.ok);
            assert.strictEqual(s.processes.data.entries[0].cmdline.indexOf('secret123'), -1);
            const uids = s.oapMapping.data.entries.map(function (e) { return e.uid; });
            assert.ok(uids.indexOf(12242) >= 0 && uids.indexOf(12243) >= 0, '12242 and 12243 must always appear');
            const entry12243 = s.oapMapping.data.entries.filter(function (e) { return e.uid === 12243; })[0];
            assert.strictEqual(entry12243.present, false);
            assert.strictEqual(s.vsomeip.data.someipInterfaces.interfaceCount, 1);
            assert.strictEqual(s.ports.data.entries[0].port, 8377); assert.strictEqual(s.ports.data.entries[0].localPort, 8377); assert.strictEqual(s.processes.data.entries[0].name, 'node'); assert.strictEqual(s.processes.data.entries[0].uid, 12242);
            rmTree(tmp);
        }).catch(function (err) {
            rmTree(tmp);
            throw err;
        });
    } catch (err) {
        rmTree(tmp);
        throw err;
    }
});

// 7. root-helper CLI rejects missing/wrong instance arg before executing
test('root-helper CLI rejects manual invocation without valid %i', function () {
    const res = childProcess.spawnSync(process.execPath, [path.join(TOOL_DIR, 'root-helper.js')], { encoding: 'utf8' });
    assert.strictEqual(res.status, 1);
    const body = JSON.parse(res.stdout.trim());
    assert.strictEqual(body.ok, false);
    assert.ok(body.error.indexOf('instance') >= 0);

    const resWrong = childProcess.spawnSync(process.execPath, [path.join(TOOL_DIR, 'root-helper.js'), '0-500-9999'], { encoding: 'utf8' });
    assert.strictEqual(resWrong.status, 1);
    const bodyWrong = JSON.parse(resWrong.stdout.trim());
    assert.strictEqual(bodyWrong.ok, false);
    assert.ok(bodyWrong.error.indexOf('rejected') >= 0);
});

// 8. component.json and systemd units exact security fields
test('matusov-x7-ai-root component.json and systemd units match exact security fields', function () {
    const comp = JSON.parse(fs.readFileSync(path.join(TOOL_DIR, 'component.json'), 'utf8'));
    assert.strictEqual(comp.id, 'matusov-x7-ai-root');
    assert.strictEqual(comp.kind, 'tool');
    assert.strictEqual(comp.version, '0.1.7');
    assert.deepStrictEqual(comp.requires, { 'mgu-deploy': '0.7.11' });
    assert.deepStrictEqual(comp.mguHmi, ['ID7']);
    assert.strictEqual(comp.uninstallable, true);
    assert.ok(comp.files.every(function (f) { return f.path !== 'install.sh'; }));

    const sockUnit = fs.readFileSync(path.join(TOOL_DIR, 'units', 'matusov-x7-ai-root.socket'), 'utf8');
    [
        'ListenStream=/run/matusov-x7-ai-root/ctl.sock',
        'Accept=yes',
        'MaxConnections=1',
        'SocketMode=0660',
        'SocketGroup=tm_oap_app',
        'DirectoryMode=0755',
        'RemoveOnStop=yes',
        'WantedBy=sockets.target'
    ].forEach(function (line) {
        assert.ok(sockUnit.indexOf(line) >= 0, 'socket unit missing: ' + line);
    });

    const svcUnit = fs.readFileSync(path.join(TOOL_DIR, 'units', 'matusov-x7-ai-root@.service'), 'utf8');
    [
        'User=root',
        'ExecStart=/usr/bin/node /var/opt/matusov-x7-ai-root/current/root-helper.js %i',
        'StandardInput=socket',
        'StandardOutput=socket',
        'StandardError=journal',
        'NoNewPrivileges=yes',
        'TimeoutStopSec=5',
        'LimitCORE=1',
        'CollectMode=inactive-or-failed',
        'RequiresMountsFor=/var/opt'
    ].forEach(function (line) {
        assert.ok(svcUnit.indexOf(line) >= 0, 'service unit missing: ' + line);
    });
    assert.strictEqual(svcUnit.indexOf('[Install]'), -1, 'template service must not have [Install]');
    assert.strictEqual(svcUnit.indexOf('Restart='), -1, 'template service must not have Restart=');
});

// 9. Static security checks: no write/delete/kill/network/arbitrary shell in helper, Node 8 clean
test('root-helper.js has no vehicle write/delete/kill/network/shell APIs and is Node 8 compatible', function () {
    const src = fs.readFileSync(path.join(TOOL_DIR, 'root-helper.js'), 'utf8');
    [
        'writeFile', 'appendFile', 'rmdir', 'rmSync',
        'chmodSync', 'chownSync', 'process.kill', "require('http')", "require('https')",
        "require('net')", "require('dgram')", 'childProcess.exec(', 'childProcess.execSync',
        'childProcess.spawn', 'shell: true', '?.', '??', '.replaceAll(', '.flatMap(',
        'Object.fromEntries(', 'Promise.allSettled('
    ].forEach(function (forbidden) {
        assert.strictEqual(src.indexOf(forbidden), -1, 'root-helper.js must not contain: ' + forbidden);
    });
    assert.ok(src.indexOf('/run/matusov-x7-ai-root') >= 0, 'binary state must stay in helper tmpfs socket dir');
    assert.strictEqual((src.match(/unlinkSync/g) || []).length, 1, 'only binary lock cleanup may unlink');
    assert.strictEqual((src.match(/renameSync/g) || []).length, 1, 'only atomic binary state replace may rename');
    assert.strictEqual((src.match(/mkdirSync/g) || []).length, 1, 'only helper tmpfs state dir may be created');
    assert.strictEqual(/catch\s*\{/.test(src), false, 'optional catch binding not allowed');
});

// 10. root-client.js mock Unix socket + app discover integration
test('root-client works with Unix socket server, errors cleanly, and integrates with runDiscover', function () {
    const tmp = makeTempDir('x7rc_');
    const sockPath = path.join(tmp, 'ctl.sock');
    const server = net.createServer(function (conn) {
        let buf = '';
        conn.on('data', function (chunk) {
            buf += chunk.toString('utf8');
            if (buf.indexOf('\n') >= 0) {
                const req = JSON.parse(buf.trim());
                if (req.op === 'root_probe') {
                    conn.end(JSON.stringify({ ok: true, op: 'root_probe', helperVersion: '0.1.1', callerUid: 12274, data: { uid: 0 } }) + '\n');
                } else {
                    conn.end(JSON.stringify({ ok: true, op: req.op, helperVersion: '0.1.1', data: { sections: { identity: { ok: true } } } }) + '\n');
                }
            }
        });
    });

    return new Promise(function (resolve, reject) {
        server.listen(sockPath, function () {
            rootClient.probeRootHelper({ socketPath: sockPath, timeoutMs: 2000 }).then(function (r1) {
                assert.strictEqual(r1.ok, true);
                assert.strictEqual(r1.data.uid, 0);
                const st = rootClient.summarizeRootStatus(r1, 1000);
                assert.strictEqual(st.state, 'ok');
                assert.strictEqual(st.label, 'OK uid0');
                return x7.runDiscover({ op: 'root_probe', params: {}, rootSocketPath: sockPath, rootTimeoutMs: 2000 });
            }).then(function (d1) {
                assert.strictEqual(d1.ok, true);
                assert.ok(x7.formatDiscoverSummary(d1).indexOf('uid=0') >= 0);
                return x7.runDiscover({ op: 'root_scan', params: { sections: ['identity', 'diagnosticMeta'] }, rootSocketPath: sockPath, rootTimeoutMs: 2000 });
            }).then(function (d2) {
                assert.strictEqual(d2.ok, true);
                assert.deepStrictEqual(d2.params.sections, ['identity', 'diagnosticMeta']);
                assert.ok(x7.formatDiscoverSummary(d2).indexOf('1 sections') >= 0);
                return x7.runDiscover({ op: 'root_scan', params: { sections: ['bogus'] }, rootSocketPath: sockPath, rootTimeoutMs: 2000 });
            }).then(function (dBogus) {
                assert.strictEqual(dBogus.ok, false);
                assert.ok(dBogus.error.indexOf('invalid root_scan section') >= 0);
                return rootClient.probeRootHelper({ socketPath: path.join(tmp, 'missing.sock'), timeoutMs: 500 });
            }).then(function (rMiss) {
                assert.strictEqual(rMiss.ok, false);
                assert.ok(rMiss.error.indexOf('not installed') >= 0);
                return rootClient.requestRootHelper('shell', {}, { socketPath: sockPath });
            }).then(function (rBad) {
                assert.strictEqual(rBad.ok, false);
                server.close(function () {
                    rmTree(tmp);
                    resolve();
                });
            }).catch(function (err) {
                server.close(function () {
                    rmTree(tmp);
                    reject(err);
                });
            });
        });
    });
});

// 11. generate.py local_tools packing + hashes + collision + ID7 check
test('generate.py add_local_tools packs matusov-x7-ai-root with sha256 and checks collisions/ID7', function () {
    const py = [
        'import json, os, sys, tarfile, tempfile',
        'sys.path.insert(0, os.getcwd())',
        'import generate',
        'sources = json.load(open("sources.json"))',
        'assert any(t["id"] == "matusov-x7-ai-root" for t in sources.get("local_tools", []))',
        'with tempfile.TemporaryDirectory() as td:',
        '    orig_root = generate.ROOT',
        '    orig_dist = os.path.join(td, "dist")',
        '    os.makedirs(orig_dist, exist_ok=True)',
        '    comp = json.load(open("apps/matusov-x7-ai-root/component.json"))',
        '    out = os.path.join(orig_dist, "matusov-x7-ai-root@0.1.7.tgz")',
        '    sz, dig = generate.pack_tool_kit("apps/matusov-x7-ai-root", comp, out)',
        '    assert sz > 0 and len(dig) == 64',
        '    with tarfile.open(out, "r:gz") as tf:',
        '        names = tf.getnames()',
        '        assert "component.json" in names',
        '        assert "files/root-helper.js" in names',
        '        assert "units/matusov-x7-ai-root.socket" in names',
        '        assert "units/matusov-x7-ai-root@.service" in names',
        '        assert not any("test" in n for n in names)',
        '        packed = json.load(tf.extractfile("component.json"))',
        '        for f in packed["files"]:',
        '            assert len(f.get("sha256", "")) == 64',
        '    merged = {}',
        '    generate.add_local_tools(sources, merged, set())',
        '    assert "matusov-x7-ai-root" in merged',
        '    entry = merged["matusov-x7-ai-root"]',
        '    assert entry["kind"] == "tool" and entry["version"] == "0.1.7"',
        '    assert entry["requires"] == {"mgu-deploy": "0.7.11"}',
        '    assert entry["mguHmi"] == ["ID7"]',
        '    # Clean up tarball written to repo dist/ during test',
        '    repo_tgz = os.path.join(orig_root, "dist", "matusov-x7-ai-root@0.1.7.tgz")',
        '    if os.path.exists(repo_tgz): os.remove(repo_tgz)',
        '    # Collision check',
        '    try:',
        '        generate.add_local_tools(sources, {"matusov-x7-ai-root": {}}, set())',
        '        raise AssertionError("collision must raise")',
        '    except SystemExit:',
        '        pass',
        'print("PY_OK")'
    ].join('\n');
    const r = childProcess.spawnSync('python3', ['-c', py], { cwd: REPO_ROOT, encoding: 'utf8' });
    assert.strictEqual(r.status, 0, 'python3 test failed: ' + r.stderr + r.stdout);
    assert.ok(r.stdout.indexOf('PY_OK') >= 0);
});

// 12. 0.1.1 ECONNRESET fix: escaped instance, registry uid, drain-before-reply, client reset parse, nav brand gone
test('0.1.1 parseCallerUid unescapes systemd instance and honors registry uid', function () {
    assert.deepStrictEqual(helper.parseCallerUid('1\\x2d4242\\x2d12274'), { ok: true, uid: 12274, error: null });
    assert.strictEqual(helper.parseCallerUid('1-4242-12300', 12300).ok, true);
    assert.strictEqual(helper.parseCallerUid('1-4242-12274', 12300).ok, false);
});

test('0.1.1 resolveAppUid reads trusted MainApp registry only', function () {
    const tmp = makeTempDir('x7reg_');
    const mgr = path.join(tmp, 'var/opt/public/oap/oap_12201');
    const appsDir = path.join(mgr, 'data', 'apps');
    fs.mkdirSync(appsDir, { recursive: true });
    // Fixture dirs are owned by the test user; stub lstat uid via fsApi wrapper.
    const realLstat = fs.lstatSync;
    const stub = {
        lstatSync: function (p) { const st = realLstat(p); return { isSymbolicLink: function () { return st.isSymbolicLink(); }, uid: 12201, mode: st.mode & ~0o002 }; },
        readFileSync: fs.readFileSync
    };
    fs.writeFileSync(path.join(appsDir, 'matusov_x7_ai.json'), JSON.stringify({ userId: 12300 }));
    assert.strictEqual(helper.resolveAppUid(stub, tmp), 12300);
    fs.writeFileSync(path.join(appsDir, 'matusov_x7_ai.json'), JSON.stringify({ userId: 12201 }));
    assert.strictEqual(helper.resolveAppUid(stub, tmp), null, 'manager uid rejected');
    fs.writeFileSync(path.join(appsDir, 'matusov_x7_ai.json'), 'not json');
    assert.strictEqual(helper.resolveAppUid(stub, tmp), null);
    assert.strictEqual(helper.resolveAppUid(stub, path.join(tmp, 'missing')), null);
    rmTree(tmp);
});

test('0.1.1 helper drains request before auth rejection (no reset-masked error)', function () {
    const r = childProcess.spawnSync(process.execPath,
        [path.join(TOOL_DIR, 'root-helper.js'), '1-4242-9999'],
        { input: '{"op":"root_probe","params":{}}\n', encoding: 'utf8', timeout: 5000 });
    assert.strictEqual(r.status, 1);
    const body = JSON.parse(r.stdout.trim());
    assert.strictEqual(body.ok, false);
    assert.ok(body.error.indexOf('caller uid 9999 rejected') >= 0, body.error);
    assert.strictEqual(body.callerUid, 9999);
});

test('0.1.1 root-client parses buffered response even when socket then resets', function () {
    const { EventEmitter } = require('events');
    const fakeNet = {
        connect: function () {
            const sock = new EventEmitter();
            sock.write = function () {
                process.nextTick(function () {
                    sock.emit('data', Buffer.from(JSON.stringify(
                        { ok: false, op: 'root_probe', helperVersion: '0.1.1', callerUid: 9999, error: 'caller uid 9999 rejected', data: null }) + '\n'));
                    const err = new Error('read ECONNRESET'); err.code = 'ECONNRESET';
                    sock.emit('error', err);
                });
            };
            sock.destroy = function () {};
            process.nextTick(function () { sock.emit('connect'); });
            return sock;
        }
    };
    return rootClient.probeRootHelper({ net: fakeNet, timeoutMs: 2000 }).then(function (r) {
        assert.strictEqual(r.ok, false);
        assert.strictEqual(r.error, 'caller uid 9999 rejected');
        assert.strictEqual(r.callerUid, 9999);
        assert.ok(r.transportError.indexOf('ECONNRESET') >= 0);
    });
});

test('0.4.5 left nav has no top X7 AI brand mark, lean 3-item rail', function () {
    const main = fs.readFileSync(path.join(__dirname, '..', 'main.js'), 'utf8');
    assert.strictEqual(main.indexOf('Compact top X7 AI brand mark'), -1);
    assert.strictEqual(main.indexOf("txt('X7 AI', railX"), -1);
    assert.ok(main.indexOf('const itemStartY = g.panelY + 2;') >= 0);
    const termIdx = main.indexOf("id: 'navTerminal', view: 'terminal', label: 'Terminal'");
    const msgIdx = main.indexOf("id: 'navMessages', view: 'messages', label: 'Messages'");
    const moreIdx = main.indexOf("id: 'navMore', view: 'more', label: 'More'");
    assert.ok(termIdx >= 0 && msgIdx > termIdx && moreIdx > msgIdx, 'Terminal/Messages/More rail order');
    assert.strictEqual(main.indexOf("id: 'navHome'"), -1, 'Home removed');
    assert.strictEqual(main.indexOf("id: 'navFeed'"), -1, 'Feed duplicate removed');
    assert.strictEqual(main.indexOf("id: 'navDashboard'"), -1, 'Dash removed');
});

test('0.1.1 service unit CollectMode is in [Unit], recmgr lists template', function () {
    const svc = fs.readFileSync(path.join(TOOL_DIR, 'units', 'matusov-x7-ai-root@.service'), 'utf8');
    assert.ok(svc.indexOf('[Unit]') < svc.indexOf('CollectMode=inactive-or-failed'));
    assert.ok(svc.indexOf('CollectMode=inactive-or-failed') < svc.indexOf('[Service]'));
    assert.strictEqual(svc.indexOf('Type=simple'), -1);
    const comp = JSON.parse(fs.readFileSync(path.join(TOOL_DIR, 'component.json'), 'utf8'));
    assert.deepStrictEqual(comp.recmgr, ['matusov-x7-ai-root', 'matusov-x7-ai-root@']);
});


// 13. 0.1.4 token fallback: car instance had no uid segment
test('0.1.4 instance shape diagnostic is redacted', function () {
    assert.strictEqual(helper.instanceShape('7'), 'shape len=1 dashes=0 digits=1 alpha=0 other=0');
    const r = helper.parseCallerUid('7');
    assert.strictEqual(r.ok, false);
    assert.ok(r.error.indexOf('missing caller uid segment (shape len=1 dashes=0') >= 0, r.error);
});

test('0.1.4 verifyTokenAuth accepts only app-owned 0600 token file', function () {
    const tmp = makeTempDir('x7tok_');
    const dataDir = path.join(tmp, 'var/opt/public/oap/oap_12274/data');
    fs.mkdirSync(dataDir, { recursive: true });
    const token = 'a'.repeat(64);
    const tokenPath = path.join(dataDir, 'root-helper-token');
    fs.writeFileSync(tokenPath, token + '\n', { mode: 0o600 });
    const realLstat = fs.lstatSync;
    const stub = {
        lstatSync: function (p) {
            const st = realLstat(p);
            return { isSymbolicLink: function () { return st.isSymbolicLink(); },
                     isDirectory: function () { return st.isDirectory(); },
                     isFile: function () { return st.isFile(); },
                     uid: p.endsWith('root-helper-token') ? 12274 : 12201, mode: p.endsWith('root-helper-token') ? st.mode : 0o40750, size: st.size };
        },
        readFileSync: fs.readFileSync
    };
    assert.strictEqual(helper.verifyTokenAuth(token, 12274, stub, tmp), true);
    assert.strictEqual(helper.verifyTokenAuth('b'.repeat(64), 12274, stub, tmp), false);
    assert.strictEqual(helper.verifyTokenAuth('short', 12274, stub, tmp), false);
    fs.chmodSync(tokenPath, 0o644);
    assert.strictEqual(helper.verifyTokenAuth(token, 12274, stub, tmp), false, 'loose mode rejected');
    fs.chmodSync(tokenPath, 0o600);
    const wwStub = { lstatSync: function (p) { const x = stub.lstatSync(p); if (!p.endsWith('root-helper-token')) x.mode = 0o40752; return x; }, readFileSync: fs.readFileSync };
    assert.strictEqual(helper.verifyTokenAuth(token, 12274, wwStub, tmp), false, 'world-writable dir rejected');
    rmTree(tmp);
});

test('0.1.4 client creates 0600 token and sends auth field', function () {
    const tmp = makeTempDir('x7cli_');
    const t1 = rootClient.ensureRootToken(tmp);
    assert.ok(/^[0-9a-f]{64}$/.test(t1));
    assert.strictEqual(fs.statSync(path.join(tmp, 'root-helper-token')).mode & 0o777, 0o600);
    assert.strictEqual(rootClient.ensureRootToken(tmp), t1, 'stable across calls');
    const { EventEmitter } = require('events');
    let sent = '';
    const fakeNet = { connect: function () {
        const sock = new EventEmitter();
        sock.write = function (line) { sent = line;
            process.nextTick(function () {
                sock.emit('data', Buffer.from(JSON.stringify({ ok: true, op: 'root_probe', data: { uid: 0 } }) + '\n'));
                sock.emit('end');
            }); };
        sock.destroy = function () {};
        process.nextTick(function () { sock.emit('connect'); });
        return sock;
    } };
    return rootClient.probeRootHelper({ net: fakeNet, dataDir: tmp, timeoutMs: 2000 }).then(function (r) {
        assert.strictEqual(r.ok, true);
        assert.strictEqual(JSON.parse(sent).auth, t1);
        rmTree(tmp);
    });
});

test('0.1.4 parseRequestLine accepts auth, rejects other fields', function () {
    const ok = helper.parseRequestLine(JSON.stringify({ op: 'root_probe', params: {}, auth: 'a'.repeat(64) }));
    assert.strictEqual(ok.ok, true);
    assert.strictEqual(ok.auth, 'a'.repeat(64));
    assert.strictEqual(helper.parseRequestLine(JSON.stringify({ op: 'root_probe', evil: 1 })).ok, false);
});


test("0.5.0 token derives uidpath when ctx dataDir missing",function(){
 const c=rootClient.tokenCandidates("",{cwd:"/nope",appDir:"/var/opt/public/oap/oap_12274/source",uid:12274});
 assert.ok(c.some(x=>x.source==="uidpath"||x.source==="dirname"&&x.dir==="/var/opt/public/oap/oap_12274/data"));
 assert.ok(c.some(x=>x.source==="dirname"));
 const tmp=makeTempDir("x7diag_");fs.mkdirSync(path.join(tmp,"data"));const r=rootClient.ensureRootTokenDetailed("",null,null,{cwd:path.join(tmp,"data"),appDir:tmp,uid:0});
 assert.ok(/^[0-9a-f]{64}$/.test(r.token));assert.ok(r.diag.indexOf("created")>=0);rmTree(tmp);
});
test("0.1.4 tokenDiag safe fields",function(){
 const d=helper.tokenDiag(12274,null,"/nonexistent");
 assert.ok(d.indexOf("tok uid12274")>=0);assert.ok(d.indexOf("file=missing")>=0);assert.ok(d.length<90);
 const ok=helper.parseRequestLine(JSON.stringify({op:"root_probe",authDiag:"uidpath:write-EACCES/root-helper-token"}));
 assert.strictEqual(ok.ok,true);assert.ok(ok.authDiag.indexOf("EACCES")>=0);
});

test("0.1.5 safeReadUtf8 reads proc pseudo-files with stat size 0", function(){
 const data=Buffer.from("Name:\tnode\nUid:\t12274\nVmRSS:\t1024 kB\n");
 const stub={statSync:function(){return{isFile:function(){return true;},size:0};},openSync:function(){return 7;},readSync:function(fd,buf,off,len,pos){const n=Math.max(0,Math.min(len,data.length-pos));data.copy(buf,off,pos,pos+n);return n;},closeSync:function(){}};
 const r=helper.safeReadUtf8(stub,"/proc/1/status",4096); assert.strictEqual(r.ok,true); assert.ok(r.text.indexOf("node")>=0); assert.strictEqual(r.bytes,data.length);
});
test("0.1.5 collectVsomeip parses interfaces file larger than 512KB", function(){
 const tmp=makeTempDir("x7vs_"); const etc=path.join(tmp,"etc"); fs.mkdirSync(etc);
 const ifaces={}; for(let i=0;i<9000;i++) ifaces["de.bmw.Interface"+i]={padding:"xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx"};
 ifaces["com.harman.infotainment.systemfunctions.tasu.tasu.InternalTasu"]={};
 const fp=path.join(etc,"someip-interfaces.json"); fs.writeFileSync(fp,JSON.stringify({interfaces:ifaces}));
 assert.ok(fs.statSync(fp).size>512*1024);
 const r=helper.collectVsomeip({fs:fs,someipInterfacesPath:fp,etcDir:etc});
 assert.strictEqual(r.data.someipInterfaces.error,null); assert.strictEqual(r.data.someipInterfaces.interfaceCount,9001); rmTree(tmp);
});
test("0.1.5 saved_log_search exact gzip path, context, caps, binary rejection", function(){
 const zlib=require("zlib"); const tmp=makeTempDir("x7saved_"); const gz=path.join(tmp,"mgu-logs.txt.gz");
 fs.writeFileSync(gz,zlib.gzipSync("boot ok\nDec 23 09:18:54 mgu-uplink wlan0 down error\nconnman wifi retry\nlast\n"));
 const exact="/var/opt/mgu-updater/logs/mgu-logs-0004-20261223T141848Z.txt.gz";
 const stub=Object.create(fs); stub.lstatSync=function(p){return fs.lstatSync(p===exact?gz:p);}; stub.realpathSync=function(p){return p===exact?exact:fs.realpathSync(p);}; stub.openSync=function(p,m){return fs.openSync(p===exact?gz:p,m);}; stub.createReadStream=function(p){return fs.createReadStream(p===exact?gz:p);};
 return helper.runSavedLogSearch(stub,{path:exact,keywords:["wlan0","connman"],contextLines:1,limit:10},{}).then(function(r){
  assert.strictEqual(r.ok,true); assert.strictEqual(r.data.matches.length,2); assert.strictEqual(r.data.keywordCounts.wlan0,1); assert.strictEqual(r.data.matches[0].before[0].text,"boot ok"); assert.strictEqual(r.data.matches[0].after[0].text,"connman wifi retry");
  return helper.runSavedLogSearch(stub,{path:"/var/opt/mgu-updater/logs/evil.gz",keywords:["wifi"]},{});
 }).then(function(bad){ assert.strictEqual(bad.ok,false);
  return helper.runSavedLogSearch(stub,{path:exact,mode:"lines",offsetLines:1,limit:2},{});
 }).then(function(lines){ assert.strictEqual(lines.ok,true); assert.deepStrictEqual(lines.data.lines.map(x=>x.line),[2,3]); rmTree(tmp); });
});


test("0.1.6 saved_log_download exact gzip chunks with hashes and caps", function(){
 const zlib=require("zlib"), crypto=require("crypto"); const tmp=makeTempDir("x7saveddl_"); const gz=path.join(tmp,"mgu-logs.txt.gz");
 const whole=zlib.gzipSync(crypto.randomBytes(70000)); fs.writeFileSync(gz,whole);
 const exact="/var/opt/mgu-updater/logs/mgu-logs-0004-20261223T141848Z.txt.gz";
 const stub=Object.create(fs); stub.lstatSync=function(p){return fs.lstatSync(p===exact?gz:p);}; stub.realpathSync=function(p){return p===exact?exact:fs.realpathSync(p);}; stub.openSync=function(p,m){return fs.openSync(p===exact?gz:p,m);};
 const a=helper.runSavedLogDownload(stub,{path:exact,offset:0,maxBytes:999999});
 assert.strictEqual(a.ok,true); assert.strictEqual(a.data.bytesReturned,32768); assert.strictEqual(a.data.eof,false);
 assert.strictEqual(a.data.sha256,crypto.createHash("sha256").update(whole).digest("hex"));
 assert.deepStrictEqual(Buffer.from(a.data.base64,"base64"),whole.slice(0,32768));
 const b=helper.runSavedLogDownload(stub,{path:exact,offset:a.data.nextOffset,maxBytes:32768});
 const c=helper.runSavedLogDownload(stub,{path:exact,offset:b.data.nextOffset,maxBytes:32768});
 assert.strictEqual(c.data.eof,true);
 assert.deepStrictEqual(Buffer.concat([Buffer.from(a.data.base64,"base64"),Buffer.from(b.data.base64,"base64"),Buffer.from(c.data.base64,"base64")]),whole);
 assert.strictEqual(helper.runSavedLogDownload(stub,{path:"/var/opt/mgu-updater/logs/evil.gz"}).ok,false);
 assert.strictEqual(helper.runSavedLogDownload(stub,{path:"/tmp/x.txt.gz"}).ok,false);
 assert.strictEqual(helper.runSavedLogDownload(stub,{path:exact,offset:whole.length+1}).ok,false);
 rmTree(tmp);
});


(async function run() {
    for (let i = 0; i < tests.length; i++) {
        const t = tests[i];
        try {
            await t.fn();
            passed++;
            console.log('PASS ' + t.name);
        } catch (err) {
            console.error('FAIL ' + t.name);
            console.error(err && err.stack || err);
            process.exit(1);
        }
    }
    console.log('ALL ' + passed + ' root-helper tests passed');
})();
