// `doctor` output (TEST-PLAN INST-07; PRD M3, M9, M17 and 6.1) with every system lookup faked in
// a sandbox HOME: no real app, port, app-server, process or launcher is touched.
import { HOME, writeJson } from './sandbox.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { doctor } from '../src/commands.js';
import { parseArgs } from '../src/cli.js';
import { paths } from '../src/paths.js';
import { VERSION } from '../src/version.js';
import { setLocale } from '../src/i18n.js';

setLocale('en');
const APP = { name: 'Codex', path: '/Applications/Codex.app' };
const SNAP = { primary: { usedPercent: 28, windowMinutes: 300, resetsAt: 4102444800 }, secondary: { usedPercent: 54, windowMinutes: 10080, resetsAt: 4102444800 } };

function fakes({ session = null, probe = { open: true, codex: true }, rows = [{ pid: 501, command: 'Codex Helper', address: '127.0.0.1' }], status = [{ mounted: true, anchorFound: true, shown: true, tier: 'M', invalidSelectors: 0 }], launcherVersion = VERSION, appServer = 'ok', alive = true } = {}) {
  const out = [];
  const launcher = path.join(HOME, 'Applications', 'Codex · SideQuota.app');
  return {
    out,
    text: () => out.join('\n'),
    deps: {
      out: (l) => out.push(l),
      findApp: () => APP,
      findCodexBin: () => '/Applications/Codex.app/Contents/Resources/codex',
      createClient: () => ({ start: async () => { if (appServer !== 'ok') throw new Error(appServer); }, readRateLimits: async () => SNAP, stop() {} }),
      readLatestFromSessions: () => null,
      codexDebugSession: async () => session,
      probeDebugPort: async () => probe,
      listeners: () => rows,
      evaluateInMainWindows: async () => status.map((value, i) => ({ id: `w${i}`, value })),
      backendAlive: () => alive,
      findInstalledLaunchers: () => [launcher],
      readLauncherInfo: () => ({ version: launcherVersion, current: true, appPath: APP.path }),
    },
  };
}

function prepare({ port = 24567 } = {}) {
  for (const e of fs.readdirSync(HOME)) fs.rmSync(path.join(HOME, e), { recursive: true, force: true });
  writeJson(paths().config, port === null ? {} : { debugPort: port });
  writeJson(paths().installState, { appPath: APP.path, nodePath: '/opt/homebrew/bin/node' });
  writeJson(paths().lock, { pid: 4242, createdAt: Date.now() });
}
const run = async (f, args = []) => { await doctor(parseArgs(['doctor', ...args]), f.deps); return f.text(); };

test('INST-07 / M3: doctor shows app, Node, port number, state, listening address, owner and Codex ownership; paths use ~', async () => {
  prepare();
  const f = fakes();
  const text = await run(f);
  assert.equal(f.out[0], `SideQuota ${VERSION}`);
  assert.match(text, /^✓ App: \/Applications\/Codex\.app$/m);
  assert.match(text, /^✓ app-server read limits: /m);
  assert.match(text, /^✓ Debug port 24567: open; owner: Codex; listening on: 127\.0\.0\.1; process: Codex Helper\(501\)$/m);
  assert.match(text, /^✓ Mount point: found, widget shown$/m);
  assert.match(text, /^· Background process: running \(PID 4242\)$/m);
  assert.match(text, new RegExp(`^✓ Launcher: ~/Applications/Codex · SideQuota\\.app \\(version ${VERSION.replace(/\./g, '\\.')}\\)$`, 'm'));
  assert.match(text, /^· Launcher prefers Node at: \/opt\/homebrew\/bin\/node$/m);
  assert.match(text, /^Config: ~\/\.sidequota\/config\.json$/m);
  assert.match(text, /^Log: ~\/Library\/Logs\/sidequota\.log /m);
  assert.match(text, /not a security measure/);
  assert.ok(!text.includes(HOME), 'the home folder is shown as ~');
});

test('M3: a non-loopback listener and a foreign program are flagged; no mount check on a foreign port', async () => {
  prepare();
  const wide = fakes({ rows: [{ pid: 501, command: 'Codex Helper', address: '*' }] });
  const text = await run(wide);
  assert.match(text, /^✗ Debug port 24567: open; owner: Codex; listening on: \*;/m);
  assert.match(text, /^✗ The debug port listens on a non-loopback address/m);

  prepare();
  const foreign = fakes({ probe: { open: true, codex: false }, rows: [{ pid: 777, command: 'Browser', address: '127.0.0.1' }] });
  const t2 = await run(foreign);
  assert.match(t2, /^✗ Debug port 24567: open; owner: another program \(not injected\); listening on: 127\.0\.0\.1; process: Browser\(777\)$/m);
  assert.ok(!/Mount point/.test(t2), 'a foreign debugger is never queried');

  prepare();
  const closed = fakes({ probe: { open: false, codex: false }, rows: [] });
  assert.match(await run(closed), /^· Debug port 24567: closed \(opens when Codex starts from the launcher\); owner: -; listening on: -; process: -$/m);

  prepare();
  const unknown = fakes({ rows: null });
  assert.match(await run(unknown), /listening on: unknown; process: unknown$/m);
});

test('PRD 4.4-5 / M3: a Codex running on an older port is reported as taken over; an unassigned port is explained', async () => {
  prepare();
  assert.match(await run(fakes({ session: { port: 9222 } })), /^· Codex currently uses port 9222 \(config: 24567\)/m);
  prepare({ port: null });
  const text = await run(fakes({ probe: { open: false, codex: false } }));
  assert.match(text, /^· Debug port: not assigned yet \(run sidequota install\)$/m);
});

test('M17 / PRD 6.1: doctor tells "not found", "hidden for lack of space" and invalid selectors apart', async () => {
  prepare();
  assert.match(await run(fakes({ status: [{ mounted: false, anchorFound: false, invalidSelectors: 0 }] })), /^✗ Mount point: not found\. The Codex UI may have changed; run sidequota update$/m);
  prepare();
  assert.match(await run(fakes({ status: [{ mounted: true, anchorFound: true, shown: false, tier: 'H', invalidSelectors: 0 }] })), /^✗ Mount point: found, but the widget is hidden \(possibly not enough space\)$/m);
  prepare();
  const bad = await run(fakes({ status: [{ mounted: false, anchorFound: false, invalidSelectors: 2 }] }));
  assert.match(bad, /^✗ 2 invalid selector\(s\) in mount\.anchorSelectors were skipped/m);
  prepare();
  assert.match(await run(fakes({ status: [] })), /^· No widget in the page/m);
});

test('VER-06 / M8: an outdated launcher, a stopped background process and a failing app-server are reported', async () => {
  prepare();
  const text = await run(fakes({ launcherVersion: '0.7.4', alive: false, appServer: 'spawn failed' }));
  assert.match(text, /^✗ Launcher is outdated: ~\/Applications\/Codex · SideQuota\.app \(0\.7\.4\); run sidequota install$/m);
  assert.match(text, /^· Background process: not running$/m);
  assert.match(text, /^✗ app-server read failed: spawn failed$/m);
});
