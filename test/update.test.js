// `sidequota update` with fake git / npm / network (TEST-PLAN UPD-01..09, M8).
import { HOME, tmp, writeJson } from './sandbox.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { update, detectSource, fetchLatest, maybeCheckForUpdate, readUpdateState } from '../src/update.js';
import { writeInstallState } from '../src/install.js';
import { paths, REGISTRY_LATEST_URL, REGISTRY_URL } from '../src/paths.js';
import { VERSION } from '../src/version.js';
import { MARK } from '../src/log.js';
import { setLocale } from '../src/i18n.js';

setLocale('en');
const OFFICIAL = 'https://github.com/hh-Sunny/sidequota.git';

function reset() {
  for (const e of fs.readdirSync(HOME)) fs.rmSync(path.join(HOME, e), { recursive: true, force: true });
}

// A package folder as npm or git would provide it.
function pkgDir(version, { git = false } = {}) {
  const dir = tmp('sq-pkg-');
  writeJson(path.join(dir, 'package.json'), { name: 'sidequota', version, engines: { node: '>=22' } });
  fs.mkdirSync(path.join(dir, 'bin'));
  fs.writeFileSync(path.join(dir, 'bin', 'sidequota.js'), `// ${version}\n`);
  if (git) fs.mkdirSync(path.join(dir, '.git'));
  return dir;
}

// The installed runtime, with a marker file to detect rollbacks.
function installed(version = '1.0.0') {
  reset();
  const rt = paths().runtime;
  writeJson(path.join(rt, 'package.json'), { name: 'sidequota', version });
  fs.mkdirSync(path.join(rt, 'bin'), { recursive: true });
  fs.writeFileSync(path.join(rt, 'bin', 'sidequota.js'), '// installed\n');
  fs.writeFileSync(path.join(rt, 'marker'), 'installed');
  const launcher = path.join(paths().launcherDir, 'Codex · SideQuota.app');
  fs.mkdirSync(path.join(launcher, 'Contents'), { recursive: true });
  fs.writeFileSync(path.join(launcher, 'Contents', 'Info.plist'), 'launcher-before');
  writeInstallState({ appPath: '/Applications/Codex.app', launcherPath: launcher, launcherName: 'Codex · SideQuota' });
  return { rt, launcher };
}

// Fake git: answers by sub-command; records every call.
function gitRunner(root, { remote = OFFICIAL, status = '', fetchOk = true, remoteVersion = '1.1.0', behind = '2', mergeOk = true, nodeRange = '>=22' } = {}) {
  const calls = [];
  const run = (bin, args, opts) => {
    if (bin !== '/usr/bin/git') return spawnSync(bin, args, opts);
    assert.equal(args[1], root);
    const sub = args.slice(2);
    calls.push(sub.join(' '));
    const ok = (stdout = '') => ({ status: 0, stdout });
    switch (sub[0]) {
      case 'remote': return ok(`${remote}\n`);
      case 'status': return ok(status);
      case 'fetch': return fetchOk ? ok() : { status: 128, stdout: '', stderr: 'network' };
      case 'rev-parse': return ok(sub[1] === '--abbrev-ref' ? 'origin/main\n' : 'abc123\n');
      case 'show': return ok(JSON.stringify({ name: 'sidequota', version: remoteVersion, engines: { node: nodeRange } }));
      case 'rev-list': return ok(`${behind}\n`);
      case 'merge': return mergeOk ? ok() : { status: 1, stdout: '' };
      case 'reset': return ok();
      default: return { status: 1, stdout: '' };
    }
  };
  return { run, calls };
}

function deps(extra = {}) {
  const out = [];
  const calls = { stopped: 0, started: [], refreshed: 0 };
  return {
    out, calls,
    deps: {
      out: (l) => out.push(l),
      nodeMajor: 22,
      refreshLauncher: () => { calls.refreshed++; return { status: 0 }; },
      stopBackends: async () => { calls.stopped++; return []; },
      startBackend: (o) => calls.started.push(o),
      codexDebug: async () => ({ app: { path: '/Applications/Codex.app' }, session: { port: 24567 } }),
      fetchLatest: async () => assert.fail('no network in this test'),
      tmpDir: tmp('sq-upd-tmp-'),
      ...extra,
    },
  };
}
const result = (out) => out.find((l) => l.startsWith('UPDATE_RESULT='));

test('detectSource tells git, npx, npm global, Homebrew and the runtime copy apart', () => {
  assert.equal(detectSource(pkgDir('1.0.0', { git: true })), 'git');
  assert.equal(detectSource('/u/.npm/_npx/abc/node_modules/sidequota', { exists: () => false }), 'npx');
  assert.equal(detectSource('/opt/homebrew/lib/node_modules/sidequota', { exists: () => false }), 'npm-global');
  assert.equal(detectSource('/opt/homebrew/Cellar/sidequota/1.0.0/libexec', { exists: () => false }), 'brew');
  assert.equal(detectSource(paths().runtime, { exists: () => false }), 'runtime');
});

test('UPD-01: git install behind the remote: fast-forward, runtime replaced, launcher refreshed, only the background process restarts', async () => {
  const { rt } = installed('1.0.0');
  const root = pkgDir('1.1.0', { git: true });
  const g = gitRunner(root);
  const d = deps({ run: g.run, packageRoot: root });
  assert.deepEqual(await update({}, d.deps), { code: 0, result: 'updated' });
  assert.ok(g.calls.includes('merge --ff-only --quiet origin/main'));
  assert.equal(JSON.parse(fs.readFileSync(path.join(rt, 'package.json'), 'utf8')).version, '1.1.0');
  assert.equal(fs.existsSync(path.join(rt, 'marker')), false);
  assert.equal(d.calls.refreshed, 1);
  assert.equal(d.calls.stopped, 1);
  assert.deepEqual(d.calls.started, [{ appPath: '/Applications/Codex.app' }]);
  assert.ok(d.out.includes('✓ Updated: 1.0.0 -> 1.1.0'));
});

for (const [name, opts, expected] of [
  ['UPD-02: local changes', { status: ' M src/app.js\n' }, 'refused'],
  ['UPD-05: an unofficial remote', { remote: 'https://example.invalid/fork/sidequota.git' }, 'refused'],
  ['UPD-05: a non-HTTPS remote', { remote: 'http://github.com/hh-Sunny/sidequota.git' }, 'refused'],
  ['UPD-04: a network failure', { fetchOk: false }, 'network_error'],
  ['UPD-09: a newer Node requirement', { nodeRange: '>=99' }, 'refused'],
  ['a diverged branch', { mergeOk: false }, 'refused'],
]) {
  test(`${name} changes nothing`, async () => {
    const { rt } = installed('1.0.0');
    const root = pkgDir('1.1.0', { git: true });
    const g = gitRunner(root, opts);
    const d = deps({ run: g.run, packageRoot: root });
    assert.equal((await update({}, d.deps)).result, expected);
    assert.equal(result(d.out), `UPDATE_RESULT=${expected}`);
    assert.ok(fs.existsSync(path.join(rt, 'marker')), 'runtime untouched');
    assert.equal(d.calls.refreshed + d.calls.stopped + d.calls.started.length, 0);
    if (opts.nodeRange) assert.equal(g.calls.some((c) => c.startsWith('merge')), false, 'stopped before switching code');
  });
}

test('UPD-06: already up to date: nothing is replaced or restarted', async () => {
  const { rt } = installed('1.1.0');
  const root = pkgDir('1.1.0', { git: true });
  const d = deps({ run: gitRunner(root, { behind: '0', remoteVersion: '1.1.0' }).run, packageRoot: root });
  assert.equal((await update({}, d.deps)).result, 'up_to_date');
  assert.ok(fs.existsSync(path.join(rt, 'marker')));
  assert.equal(d.calls.stopped, 0);
});

test('UPD-08: a failure while refreshing the launcher rolls back the runtime, the launcher and the checkout', async () => {
  const { rt, launcher } = installed('1.0.0');
  const root = pkgDir('1.1.0', { git: true });
  const g = gitRunner(root);
  const d = deps({
    run: g.run, packageRoot: root,
    refreshLauncher: () => { fs.writeFileSync(path.join(launcher, 'Contents', 'Info.plist'), 'half-written'); return { status: 1, stderr: 'boom' }; },
  });
  assert.equal((await update({}, d.deps)).result, 'failed');
  assert.equal(fs.readFileSync(path.join(rt, 'marker'), 'utf8'), 'installed');
  assert.equal(JSON.parse(fs.readFileSync(path.join(rt, 'package.json'), 'utf8')).version, '1.0.0');
  assert.equal(fs.readFileSync(path.join(launcher, 'Contents', 'Info.plist'), 'utf8'), 'launcher-before');
  assert.ok(g.calls.includes('reset --hard --quiet abc123'));
  assert.equal(d.calls.stopped, 0, 'the running background process is left alone');
  assert.deepEqual(fs.readdirSync(path.dirname(rt)).filter((n) => n.startsWith('runtime.')), []);
});

test('UPD-03 / M8: npm install: the registry package is unpacked and swapped in; --check only reports', async () => {
  const { rt } = installed('1.0.0');
  const next = pkgDir('1.2.0');
  const tgzDir = tmp('sq-tgz-');
  const stage = path.join(tgzDir, 'package');
  fs.cpSync(next, stage, { recursive: true });
  assert.equal(spawnSync('/usr/bin/tar', ['-czf', path.join(tgzDir, 'sidequota-1.2.0.tgz'), '-C', tgzDir, 'package']).status, 0);
  const packs = [];
  const run = (bin, args, opts) => {
    if (bin === 'npm') {
      packs.push(args.join(' '));
      const dest = args[args.indexOf('--pack-destination') + 1];
      fs.copyFileSync(path.join(tgzDir, 'sidequota-1.2.0.tgz'), path.join(dest, 'sidequota-1.2.0.tgz'));
      return { status: 0, stdout: 'sidequota-1.2.0.tgz\n' };
    }
    return spawnSync(bin, args, opts);
  };
  const npmRoot = '/synthetic/lib/node_modules/sidequota';
  const check = deps({ run, packageRoot: npmRoot, fetchLatest: async () => ({ version: '1.2.0', nodeRange: '>=22' }) });
  assert.equal((await update({ check: true }, check.deps)).result, 'available');
  assert.deepEqual(packs, []);
  assert.ok(fs.existsSync(path.join(rt, 'marker')));

  const d = deps({ run, packageRoot: npmRoot, fetchLatest: async () => ({ version: '1.2.0', nodeRange: '>=22' }) });
  assert.equal((await update({}, d.deps)).result, 'updated');
  const packArgs = packs[0].split(' ');
  const dest = packArgs[packArgs.indexOf('--pack-destination') + 1];
  assert.deepEqual(packs, [`pack sidequota@1.2.0 --registry=${REGISTRY_URL} --pack-destination ${dest} --silent`]);
  // Downloaded from the registry the version was checked against, not one from the user's npm config.
  assert.ok(REGISTRY_LATEST_URL.startsWith(REGISTRY_URL));
  assert.equal(new URL(REGISTRY_URL).origin, 'https://registry.npmjs.org');
  assert.equal(JSON.parse(fs.readFileSync(path.join(rt, 'package.json'), 'utf8')).version, '1.2.0');
  assert.ok(d.out.some((l) => l.includes('npm i -g sidequota@latest')), 'npm global: hint to update the command too');
  assert.deepEqual(fs.readdirSync(d.deps.tmpDir), [], 'download folder removed');
});

test('UPD-04: npm install offline: clear error, current install unchanged', async () => {
  const { rt } = installed('1.0.0');
  const d = deps({ packageRoot: '/synthetic/_npx/1/node_modules/sidequota', fetchLatest: async () => { throw new Error('getaddrinfo ENOTFOUND'); } });
  assert.equal((await update({}, d.deps)).result, 'network_error');
  assert.ok(fs.existsSync(path.join(rt, 'marker')));
  assert.equal(d.calls.stopped, 0);
});

test('a Homebrew install is updated by brew, not by this command', async () => {
  installed('1.0.0');
  const d = deps({ packageRoot: '/opt/homebrew/Cellar/sidequota/1.0.0/libexec' });
  assert.equal((await update({}, d.deps)).result, 'manual');
});

test('M8: the registry request carries no cookies or identifiers and refuses redirects and foreign packages', async () => {
  const seen = [];
  const fetchImpl = async (url, opts) => { seen.push({ url, opts }); return { ok: true, json: async () => ({ name: 'sidequota', version: '1.2.0', engines: { node: '>=22' } }) }; };
  assert.deepEqual(await fetchLatest({ fetchImpl }), { version: '1.2.0', nodeRange: '>=22' });
  assert.equal(seen[0].url, REGISTRY_LATEST_URL);
  assert.deepEqual(Object.keys(seen[0].opts.headers).sort(), ['accept', 'user-agent']);
  assert.equal(seen[0].opts.headers['user-agent'], `sidequota/${VERSION}`);
  assert.equal(seen[0].opts.credentials, 'omit');
  assert.equal(seen[0].opts.redirect, 'error');
  await assert.rejects(fetchLatest({ fetchImpl: async () => ({ ok: true, json: async () => ({ name: 'other', version: '9.9.9' }) }) }));
  await assert.rejects(fetchLatest({ fetchImpl: async () => ({ ok: false, status: 404 }) }));
});

test('M8: automatic checks are off by default; daily checks contact the registry at most once a day and only log', async () => {
  reset();
  const file = paths().updateState;
  let fetches = 0, now = 1_000_000;
  const fetchImpl = async () => { fetches++; return { version: '99.0.0' }; };
  const logs = [];
  assert.equal(await maybeCheckForUpdate({ updateCheck: 'off' }, { fetchImpl, file }), null);
  assert.equal(await maybeCheckForUpdate({}, { fetchImpl, file }), null);
  assert.equal(fetches, 0);
  await maybeCheckForUpdate({ updateCheck: 'daily' }, { fetchImpl, file, now: () => now, log: (m) => logs.push(m) });
  now += 3600000;
  await maybeCheckForUpdate({ updateCheck: 'daily' }, { fetchImpl, file, now: () => now, log: (m) => logs.push(m) });
  assert.equal(fetches, 1);
  assert.equal(readUpdateState(file).latest, '99.0.0');
  assert.deepEqual(logs, [`${MARK.updateAvailable} ${VERSION} -> 99.0.0`]);
  now += 86400000;
  await maybeCheckForUpdate({ updateCheck: 'daily' }, { fetchImpl: async () => { throw new Error('offline'); }, file, now: () => now });
  assert.equal(readUpdateState(file).latest, '99.0.0', 'an offline check keeps the last known result');
});
