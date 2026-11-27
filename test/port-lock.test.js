// Debug port selection / ownership (PORT-01/05/07) and the single-instance lock (REG-11, MIG-05).
import { tmp } from './sandbox.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import {
  pickFreePort, canBind, parseLsof, isLoopbackAddress, listeners, nonLoopbackListeners, debugPortFromArgs,
  appDebugPorts, codexDebugSession, portOccupant, PORT_MIN, PORT_MAX,
} from '../src/port.js';
import { probeDebugPort } from '../src/cdp.js';
import { acquireLock, releaseLock, readLock, isBackendCommand, isBackendPid, processInfo, stopBackend, findBackendProcesses } from '../src/lock.js';

// ---------- ports ----------
test('PORT-01: chosen ports are integers in 20000-39999, skip well-known ports and busy ones', async () => {
  // random() values map to ports 20000, 24800 and 30000 (well-known: skipped), 35000 (busy), 37500 (free).
  const span = PORT_MAX - PORT_MIN + 1;
  const seq = [20000, 24800, 30000, 35000, 37500].map((p) => (p - PORT_MIN) / span);
  const tried = [];
  const port = await pickFreePort({ random: () => seq.shift(), bind: async (p) => { tried.push(p); return p !== 35000; } });
  assert.deepEqual(tried, [35000, 37500], 'well-known ports are never tried');
  assert.equal(port, 37500);
  await assert.rejects(pickFreePort({ bind: async () => false, tries: 5 }), /no free port/);
  const real = await pickFreePort();
  assert.ok(real >= PORT_MIN && real <= PORT_MAX);
});

test('PORT-01: canBind is true for a free loopback port and false for one in use', async () => {
  const server = net.createServer();
  await new Promise((r) => server.listen({ port: 0, host: '127.0.0.1' }, r));
  const { port } = server.address();
  assert.equal(await canBind(port), false);
  await new Promise((r) => server.close(r));
  assert.equal(await canBind(port), true);
});

test('lsof parsing and loopback checks (M3: non-loopback listeners are refused)', () => {
  const rows = parseLsof('p101\ncCodex Helper\nn127.0.0.1:24567\nn[::1]:24567\np202\ncother\nn*:24567\nn192.168.1.5:24567\n');
  assert.deepEqual(rows, [
    { pid: 101, command: 'Codex Helper', address: '127.0.0.1' },
    { pid: 101, command: 'Codex Helper', address: '[::1]' },
    { pid: 202, command: 'other', address: '*' },
    { pid: 202, command: 'other', address: '192.168.1.5' },
  ]);
  assert.deepEqual(nonLoopbackListeners(rows).map((r) => r.address), ['*', '192.168.1.5']);
  for (const a of ['127.0.0.1', '[::1]', '::1', 'localhost']) assert.equal(isLoopbackAddress(a), true, a);
  for (const a of ['*', '0.0.0.0', '[::]', '10.0.0.1', '127.0.0.2']) assert.equal(isLoopbackAddress(a), false, a);
  assert.deepEqual(listeners(24567, { run: () => ({ status: 1, stdout: '' }) }), [], 'lsof exits 1 when nothing listens');
  assert.equal(listeners(24567, { run: () => ({ error: new Error('missing') }) }), null, 'unknown, not "safe"');
});

test('QA-09: portOccupant names another program on the port, ignores Codex, and falls back to a bind check', async () => {
  const rows = (...pids) => () => pids.map((pid) => ({ pid, command: `p${pid}`, address: '127.0.0.1' }));
  const never = async () => assert.fail('no bind check when lsof answered with listeners');
  assert.deepEqual(await portOccupant(24567, { list: rows(42), bind: never }), { pid: 42, command: 'p42' });
  assert.deepEqual(await portOccupant(24567, { ownPids: [7], list: rows(7, 42), bind: never }), { pid: 42, command: 'p42' });
  assert.equal(await portOccupant(24567, { ownPids: [7], list: rows(7), bind: never }), null, 'held by Codex itself');
  // Nothing visible to lsof: a failed bind means a process lsof cannot see (another user's).
  assert.equal(await portOccupant(24567, { list: rows(), bind: async () => true }), null, 'free');
  assert.deepEqual(await portOccupant(24567, { ownPids: [7], list: rows(), bind: async () => false }), { pid: null, command: null });
  // lsof unavailable: the bind check decides only while Codex is not running (it could hold the port).
  assert.deepEqual(await portOccupant(24567, { list: () => null, bind: async () => false }), { pid: null, command: null });
  assert.equal(await portOccupant(24567, { ownPids: [7], list: () => null, bind: async () => false }), null, 'unknown, not "taken"');
  // Real: a loopback listener of this process is found; with our PID as Codex's it is not.
  const server = net.createServer((socket) => socket.destroy());
  await new Promise((r) => server.listen({ port: 0, host: '127.0.0.1' }, r));
  const { port } = server.address();
  assert.equal((await portOccupant(port)).pid, process.pid);
  assert.equal(await portOccupant(port, { ownPids: [process.pid] }), null);
  await new Promise((r) => server.close(r));
  assert.equal(await portOccupant(port), null);
});

test('Codex debug sessions are read from Codex\'s own command line and verified on the port', async () => {
  assert.equal(debugPortFromArgs('/A.app/Contents/MacOS/A --remote-debugging-port=9222 --x'), 9222);
  assert.equal(debugPortFromArgs('/A.app/Contents/MacOS/A --remote-debugging-port 24567'), 24567);
  assert.equal(debugPortFromArgs('/A.app/Contents/MacOS/A --remote-debugging-port=99999'), null);
  assert.equal(debugPortFromArgs('/A.app/Contents/MacOS/A'), null);
  const ps = [
    '  7 /Applications/Codex.app/Contents/MacOS/Codex --remote-debugging-port=9222 --remote-debugging-address=127.0.0.1',
    '  8 /Applications/Codex.app/Contents/Frameworks/Helper --remote-debugging-port=9222',
    '  9 /Applications/Codex.app/Contents/MacOS/Codex Helper --remote-debugging-port=9222',
    ' 10 /Applications/Other.app/Contents/MacOS/Other --remote-debugging-port=9333',
    ' 11 /synthetic/Applications/Codex.app/Contents/MacOS/launcher --remote-debugging-port=9444',
  ].join('\n');
  assert.deepEqual(appDebugPorts('/Applications/Codex.app', { run: () => ({ status: 0, stdout: ps }) }), [{ pid: 7, port: 9222 }]);
  assert.equal(appDebugPorts('/Applications/Codex.app', { run: () => ({ status: 1 }) }), null);
  const app = { path: '/Applications/Codex.app' };
  const ports = () => [{ pid: 7, port: 9222 }, { pid: 7, port: 9333 }];
  assert.deepEqual(await codexDebugSession(app, {}, { ports, probe: async (p) => ({ open: true, codex: p === 9333 }) }), { port: 9333 });
  assert.equal(await codexDebugSession(app, {}, { ports, probe: async () => ({ open: true, codex: false }) }), null);
});

test('PORT-05: probing tells Codex apart from another program on the same port', async () => {
  const filter = { urlPrefix: 'app://-/index.html', excludeUrlIncludes: [] };
  const page = (url) => ({ id: 'x', type: 'page', url });
  assert.deepEqual(await probeDebugPort(1, filter, { open: async () => false }), { open: false, codex: false, targets: [] });
  assert.equal((await probeDebugPort(1, filter, { open: async () => true, list: async () => [page('https://example.invalid/')] })).codex, false);
  assert.equal((await probeDebugPort(1, filter, { open: async () => true, list: async () => [page('app://-/index.html')] })).codex, true);
  assert.equal((await probeDebugPort(1, filter, { open: async () => true, list: async () => { throw new Error('bad json'); } })).codex, false);
});

// ---------- lock ----------
test('MIG-05: only `node <dir>/bin/<script> start` of ours (current or older names) counts as a background process', () => {
  for (const c of [
    'node /u/.sidequota/runtime/bin/sidequota.js start --yes --with-app',
    '/opt/homebrew/bin/node /u/.sidequota/runtime/bin/sidequota.js start',
    '/usr/local/bin/node --max-old-space-size=64 /u/x/bin/sidequota.js start',
    'node /u/chatgpt-usage-visualizer/bin/chatgpt-usage.js start --with-app',
    'node /u/codex-usage-countdown/bin/codex-usage.js start',
  ]) assert.equal(isBackendCommand(c), true, c);
  for (const c of [
    'vim /u/.sidequota/runtime/bin/sidequota.js start',
    'node /u/.sidequota/runtime/bin/sidequota.js doctor',
    'node /u/x/bin/sidequota.js starter',
    'grep chatgpt-usage.js start',
    'node /u/x/sidequota.js start',
    '/bin/zsh -c node /u/x/bin/sidequota.js start',
  ]) assert.equal(isBackendCommand(c), false, c);
});

test('process info parsing and the start-time guard against PID reuse', () => {
  const info = processInfo(42, { run: () => ({ status: 0, stdout: 'Thu Nov 27 10:00:00 2026     node /x/bin/sidequota.js start\n' }) });
  assert.equal(info.command, 'node /x/bin/sidequota.js start');
  assert.equal(new Date(info.startedAt).getMinutes(), 0);
  const backend = (startedAt) => () => ({ startedAt, command: 'node /x/bin/sidequota.js start' });
  assert.equal(isBackendPid(42, { info: backend(1000), notAfter: 5000 }), true);
  assert.equal(isBackendPid(42, { info: backend(9000), notAfter: 5000 }), false, 'started after the lock was written: a reused PID');
  assert.equal(isBackendPid(42, { info: () => ({ startedAt: 1, command: 'sleep 100' }) }), false);
  assert.equal(processInfo(0), null);
});

test('REG-11: a stale lock (dead PID, reused PID, unreadable) is replaced; a live verified holder is respected', () => {
  const file = path.join(tmp('sq-lock-'), 'state', 'run.pid');
  assert.deepEqual(acquireLock(file, { pid: 100 }), { acquired: true });
  assert.equal(readLock(file).pid, 100);
  assert.deepEqual(acquireLock(file, { pid: 200, alive: () => true, verify: () => true }), { acquired: false, holder: 100 });
  assert.deepEqual(acquireLock(file, { pid: 200, alive: () => true, verify: () => false }), { acquired: true }, 'PID alive but not ours');
  assert.deepEqual(acquireLock(file, { pid: 300, alive: () => false, verify: () => true }), { acquired: true }, 'dead PID');
  fs.writeFileSync(file, '4242');
  assert.deepEqual(readLock(file), { pid: 4242, createdAt: null }, 'older plain-PID format');
  releaseLock(file, 1);
  assert.ok(fs.existsSync(file), 'never releases a lock held by someone else');
  releaseLock(file, 4242);
  assert.equal(fs.existsSync(file), false);
});

test('REG-11: two processes racing for the lock: exactly one wins, every round', async () => {
  const dir = tmp('sq-race-');
  const lockUrl = new URL('../src/lock.js', import.meta.url).href;
  for (let round = 0; round < 5; round++) {
    const file = path.join(dir, `r${round}`, 'run.pid');
    const at = Date.now() + 400;
    const script = `import { acquireLock } from ${JSON.stringify(lockUrl)};
      while (Date.now() < ${at}) {}
      const r = acquireLock(${JSON.stringify(file)}, { verify: () => true });
      process.stdout.write(String(r.acquired));
      setTimeout(() => {}, 300);`;
    const run = () => new Promise((resolve) => {
      const c = spawn(process.execPath, ['--input-type=module', '-e', script], { stdio: ['ignore', 'pipe', 'inherit'] });
      let out = '';
      c.stdout.on('data', (d) => { out += d; });
      c.on('exit', () => resolve(out));
    });
    const results = await Promise.all([run(), run()]);
    assert.deepEqual(results.sort(), ['false', 'true'], `round ${round}`);
  }
});

test('stopBackend never signals an unverified process; a verified one gets SIGTERM', async () => {
  const signals = [];
  assert.equal(await stopBackend(42, { alive: () => true, verify: () => false, kill: (p, s) => signals.push([p, s]) }), false);
  assert.deepEqual(signals, []);
  let alive = true;
  assert.equal(await stopBackend(42, { alive: () => alive, verify: () => true, kill: (p, s) => { signals.push([p, s]); alive = false; } }), true);
  assert.deepEqual(signals, [[42, 'SIGTERM']]);
  const listing = { status: 0, stdout: `  5 node /x/bin/sidequota.js start\n  6 vim /x/bin/sidequota.js start\n  7 node /y/bin/chatgpt-usage.js start --with-app\n ${process.pid} node /x/bin/sidequota.js start\n` };
  assert.deepEqual(findBackendProcesses({ run: () => listing }).map((p) => p.pid), [5, 7]);
});
