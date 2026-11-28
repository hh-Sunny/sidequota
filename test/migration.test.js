// Migration from older names (PRD 4.4, TEST-PLAN MIG) and ownership checks. Runs in a sandbox HOME.
import { HOME, tmp, writeJson, fakeApp, git } from './sandbox.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  migrateConfig, migrateDockBackup, purgeLegacy, isDisposableClone, legacyPaths, legacyLeftovers,
  cleanupLegacyMenubar, LEGACY_LAUNCHER_IDS, LEGACY_PAGE_CLEANUP,
} from '../src/legacy.js';
import { isOwnedApp } from '../src/ownership.js';
import { isOurLauncher, findInstalledLaunchers } from '../src/launcher.js';
import { paths, BUNDLE_ID } from '../src/paths.js';
import { readUserConfig } from '../src/config.js';

const reset = () => {
  for (const e of fs.readdirSync(HOME)) fs.rmSync(path.join(HOME, e), { recursive: true, force: true });
};

// ---------- config and Dock backup ----------
test('MIG-03: only a legacy config: copied (not moved) once; a numeric debugPort is kept, none is left to auto', () => {
  reset();
  const [oldDir] = legacyPaths().dirs;
  writeJson(path.join(oldDir, 'config.json'), { style: 'hourglass', debugPort: 9222 });
  const r = migrateConfig(paths().config);
  assert.equal(r.debugPortKept, true);
  assert.deepEqual(JSON.parse(fs.readFileSync(paths().config, 'utf8')), { style: 'hourglass', debugPort: 9222 });
  assert.ok(fs.existsSync(path.join(oldDir, 'config.json')), 'the old config stays in place');
  // A second run does nothing (idempotent) and never overwrites the new config.
  writeJson(paths().config, { style: 'ring' });
  assert.deepEqual(migrateConfig(paths().config), { skipped: 'exists' });
  assert.equal(JSON.parse(fs.readFileSync(paths().config, 'utf8')).style, 'ring');
});

test('MIG-03: a legacy config without debugPort gets none (the new auto port applies); older-name config is found too', () => {
  reset();
  const older = legacyPaths().dirs[1]; // codex-usage-countdown era (acceptance D)
  writeJson(path.join(older, 'config.json'), { style: 'coffee' });
  const r = migrateConfig(paths().config);
  assert.equal(r.debugPortKept, false);
  assert.deepEqual(JSON.parse(fs.readFileSync(paths().config, 'utf8')), { style: 'coffee' });
});

test('MIG-03: an invalid legacy config is reported and not copied; readUserConfig warns instead of throwing', () => {
  reset();
  const [oldDir] = legacyPaths().dirs;
  fs.mkdirSync(oldDir, { recursive: true });
  fs.writeFileSync(path.join(oldDir, 'config.json'), '{ not json');
  assert.equal(migrateConfig(paths().config).skipped, 'invalid');
  assert.equal(fs.existsSync(paths().config), false);
  const warnings = [];
  const r = readUserConfig({ warn: (m) => warnings.push(m) });
  assert.equal(r.invalid, true);
  assert.deepEqual(r.data, {});
  assert.equal(warnings.length, 1);
});

test('MIG-08: the legacy Dock backup is copied to the new state folder once', () => {
  reset();
  const [oldBackup] = legacyPaths().dockBackups;
  fs.mkdirSync(path.dirname(oldBackup), { recursive: true });
  fs.writeFileSync(oldBackup, 'legacy-backup');
  assert.equal(migrateDockBackup(paths().dockBackup), oldBackup);
  assert.equal(fs.readFileSync(paths().dockBackup, 'utf8'), 'legacy-backup');
  fs.writeFileSync(oldBackup, 'changed');
  assert.equal(migrateDockBackup(paths().dockBackup), null, 'an existing new backup is never overwritten');
  assert.equal(fs.readFileSync(paths().dockBackup, 'utf8'), 'legacy-backup');
});

// ---------- launchers ----------
test('MIG-01: launchers of both older bundle ids are recognised; a same-name foreign app is not', () => {
  reset();
  const dir = paths().launcherDir;
  fakeApp(path.join(dir, 'ChatGPT.app'), { id: LEGACY_LAUNCHER_IDS[0], electron: false });
  fakeApp(path.join(dir, 'Codex.app'), { id: LEGACY_LAUNCHER_IDS[1], electron: false });
  fakeApp(path.join(dir, 'Other.app'), { id: 'com.example.other', electron: false, extra: { Note: LEGACY_LAUNCHER_IDS[0] } });
  fakeApp(path.join(dir, 'New.app'), { id: BUNDLE_ID, electron: false });
  assert.deepEqual(findInstalledLaunchers().map((p) => path.basename(p)).sort(), ['ChatGPT.app', 'Codex.app', 'New.app']);
  assert.equal(isOurLauncher(path.join(dir, 'Other.app')), false);
});

test('REG-19: a symlinked ~/Applications still identifies our launcher; a symlinked leaf or bundle content does not', () => {
  const root = tmp('sq-own-');
  const real = path.join(root, 'real');
  fakeApp(path.join(real, 'Codex.app'), { id: BUNDLE_ID, electron: false });
  fs.symlinkSync(real, path.join(root, 'linked'));
  assert.equal(isOwnedApp(path.join(root, 'linked', 'Codex.app'), [BUNDLE_ID]), true);
  fs.symlinkSync(path.join(real, 'Codex.app'), path.join(real, 'Alias.app'));
  assert.equal(isOwnedApp(path.join(real, 'Alias.app'), [BUNDLE_ID]), false);
  const hollow = path.join(real, 'Hollow.app');
  fs.mkdirSync(hollow);
  fs.symlinkSync(path.join(real, 'Codex.app', 'Contents'), path.join(hollow, 'Contents'));
  assert.equal(isOwnedApp(hollow, [BUNDLE_ID]), false);
});

test('MIG-09: the old menubar app and LaunchAgent are removed only on exact Label / bundle id', () => {
  reset();
  const lp = legacyPaths();
  fakeApp(lp.menubarApp, { id: 'local.chatgpt-usage-visualizer.menubar', electron: false });
  fs.mkdirSync(path.dirname(lp.menubarAgent), { recursive: true });
  fs.writeFileSync(lp.menubarAgent, '<?xml version="1.0"?><plist version="1.0"><dict><key>Label</key><string>local.chatgpt-usage-visualizer.menubar</string></dict></plist>');
  const calls = [];
  assert.equal(cleanupLegacyMenubar(HOME, { run: (...a) => { calls.push(a); return { status: 0 }; } }), true);
  assert.equal(fs.existsSync(lp.menubarApp), false);
  assert.equal(fs.existsSync(lp.menubarAgent), false);
  assert.equal(calls.length, 1, 'launchctl is asked to unload the agent (fake runner)');
  assert.equal(cleanupLegacyMenubar(HOME, { run: () => assert.fail('nothing left to unload') }), false);
});

test('MIG-06: the page cleanup destroys the old global and removes old host elements', () => {
  assert.match(LEGACY_PAGE_CLEANUP, /window\.__codexUsageCountdown\.destroy\(\)/);
  assert.match(LEGACY_PAGE_CLEANUP, /\[data-chatgpt-usage-visualizer\]/);
  assert.match(LEGACY_PAGE_CLEANUP, /try \{/);
});

// ---------- --purge and old clones ----------
function legacyClone(home, name = 'chatgpt-usage-visualizer') {
  const remote = tmp('sq-remote-');
  git(remote, 'init', '--bare', '--quiet');
  const dir = path.join(home, name);
  fs.mkdirSync(dir);
  git(dir, 'init', '--quiet');
  writeJson(path.join(dir, 'package.json'), { name, version: '0.6.0' });
  fs.writeFileSync(path.join(dir, '.gitignore'), 'node_modules/\n.DS_Store\n'); // what the old repositories ignored
  git(dir, 'add', '.');
  git(dir, 'commit', '--quiet', '-m', 'initial');
  git(dir, 'remote', 'add', 'origin', remote);
  git(dir, 'push', '--quiet', 'origin', 'HEAD:main');
  git(dir, 'fetch', '--quiet', 'origin');
  return dir;
}

test('purge removes legacy state files, logs and a clean, fully pushed clone', () => {
  reset();
  const lp = legacyPaths();
  writeJson(path.join(lp.dirs[0], 'config.json'), {});
  fs.writeFileSync(path.join(lp.dirs[0], 'run.pid'), '1');
  fs.mkdirSync(path.dirname(lp.logs[0]), { recursive: true });
  fs.writeFileSync(lp.logs[0], 'log');
  fs.writeFileSync(`${lp.logs[0]}.1`, 'log');
  const clone = legacyClone(HOME);
  assert.ok(legacyLeftovers().includes(clone));
  const r = purgeLegacy();
  assert.deepEqual(r.kept, []);
  for (const p of [lp.dirs[0], lp.logs[0], `${lp.logs[0]}.1`, clone]) {
    assert.equal(fs.existsSync(p), false, `${path.basename(p)} removed`);
    assert.ok(r.removed.includes(p));
  }
});

for (const [name, change] of [
  ['uncommitted changes', (dir) => fs.writeFileSync(path.join(dir, 'package.json'), '{"name":"chatgpt-usage-visualizer","edited":true}')],
  ['an untracked file', (dir) => fs.writeFileSync(path.join(dir, 'notes.txt'), 'mine')],
  ['an unpushed commit', (dir) => { fs.writeFileSync(path.join(dir, 'a.txt'), 'x'); git(dir, 'add', '.'); git(dir, 'commit', '--quiet', '-m', 'local'); }],
  ['an unpushed commit on another branch', (dir) => { git(dir, 'checkout', '--quiet', '-b', 'side'); fs.writeFileSync(path.join(dir, 'b.txt'), 'x'); git(dir, 'add', '.'); git(dir, 'commit', '--quiet', '-m', 'side'); git(dir, 'checkout', '--quiet', 'main'); }],
  ['a commit only on a detached HEAD', (dir) => { git(dir, 'checkout', '--quiet', '--detach'); fs.writeFileSync(path.join(dir, 'c.txt'), 'x'); git(dir, 'add', '.'); git(dir, 'commit', '--quiet', '-m', 'detached'); }],
  ['a stash', (dir) => { fs.writeFileSync(path.join(dir, 'package.json'), '{"name":"chatgpt-usage-visualizer","wip":1}'); git(dir, 'stash', '--quiet'); }],
  ['no remote at all', (dir) => git(dir, 'remote', 'remove', 'origin')],
]) {
  test(`purge keeps a legacy clone with ${name}`, () => {
    reset();
    const clone = legacyClone(HOME);
    change(clone);
    const r = purgeLegacy();
    assert.ok(fs.existsSync(path.join(clone, 'package.json')), 'clone untouched');
    assert.deepEqual(r.kept, [clone]);
    assert.equal(r.removed.includes(clone), false);
  });
}

// QA-18: ignored files are in no commit, so they would be lost with the clone. Only what the old
// repositories ignored themselves (node_modules/, .DS_Store) may go.
const pushAll = (dir) => { git(dir, 'push', '--quiet', 'origin', 'HEAD:main'); git(dir, 'fetch', '--quiet', 'origin'); };
for (const [name, change] of [
  ['a private file listed in .git/info/exclude', (dir) => {
    fs.appendFileSync(path.join(dir, '.git', 'info', 'exclude'), 'secret.txt\n');
    fs.writeFileSync(path.join(dir, 'secret.txt'), 'mine');
  }],
  ['a private folder listed in .git/info/exclude', (dir) => {
    fs.appendFileSync(path.join(dir, '.git', 'info', 'exclude'), 'notes/\n');
    fs.mkdirSync(path.join(dir, 'notes'));
    fs.writeFileSync(path.join(dir, 'notes', 'todo.md'), 'mine');
  }],
  ['a file ignored by the user\'s global excludes file', (dir) => {
    const global = path.join(HOME, 'global-gitignore');
    fs.writeFileSync(global, '*.local\n');
    git(dir, 'config', 'core.excludesFile', global);
    fs.writeFileSync(path.join(dir, 'settings.local'), 'mine');
  }],
  ['a file ignored by another committed pattern', (dir) => {
    fs.appendFileSync(path.join(dir, '.gitignore'), '.env\n');
    git(dir, 'commit', '--quiet', '-am', 'ignore .env');
    pushAll(dir);
    fs.writeFileSync(path.join(dir, '.env'), 'TOKEN=mine');
  }],
  ['an ignored private file next to node_modules/ and .DS_Store', (dir) => {
    fs.mkdirSync(path.join(dir, 'node_modules', 'dep'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'node_modules', 'dep', 'index.js'), '');
    fs.writeFileSync(path.join(dir, '.DS_Store'), '');
    fs.appendFileSync(path.join(dir, '.git', 'info', 'exclude'), 'secret.txt\n');
    fs.writeFileSync(path.join(dir, 'secret.txt'), 'mine');
  }],
]) {
  test(`QA-18: purge keeps a legacy clone with ${name}`, () => {
    reset();
    const clone = legacyClone(HOME);
    assert.equal(isDisposableClone(clone), true, 'disposable before the change');
    change(clone);
    const r = purgeLegacy();
    assert.deepEqual(r.kept, [clone]);
    assert.equal(r.removed.includes(clone), false);
    assert.ok(fs.existsSync(path.join(clone, 'package.json')), 'clone untouched');
  });
}

test('QA-18: node_modules/ (at any depth) and .DS_Store files alone do not keep a clone', () => {
  reset();
  const clone = legacyClone(HOME);
  for (const f of ['node_modules/dep/lib/index.js', 'node_modules/.DS_Store', 'tools/demo/node_modules/x/y.js', '.DS_Store', 'tools/.DS_Store']) {
    fs.mkdirSync(path.dirname(path.join(clone, f)), { recursive: true });
    fs.writeFileSync(path.join(clone, f), '');
  }
  assert.equal(isDisposableClone(clone), true);
  const r = purgeLegacy();
  assert.deepEqual(r.kept, []);
  assert.ok(r.removed.includes(clone));
  assert.equal(fs.existsSync(clone), false);
});

test('QA-18: the clone is kept when the ignored-files check fails or reports anything else', () => {
  reset();
  const clone = legacyClone(HOME);
  const seen = [];
  const withStatus = (answer) => (bin, args, opts) => {
    seen.push(args);
    return args.includes('status') ? answer(args) : spawnGit(bin, args, opts);
  };
  assert.equal(isDisposableClone(clone, { run: withStatus(() => ({ status: 128, stdout: '', stderr: 'fatal' })) }), false);
  assert.ok(seen.some((a) => a.includes('--ignored=matching') && a.includes('-z')), 'ignored files are part of the check');
  assert.equal(isDisposableClone(clone, { run: withStatus(() => ({ error: new Error('spawn failed') })) }), false);
  for (const out of ['!! private.txt\0', '!! .DS_Store \0', '!! node_modules\0', '?? node_modules/x.js\0', '!! a/.DS_Store/\0']) {
    assert.equal(isDisposableClone(clone, { run: withStatus(() => ({ status: 0, stdout: out })) }), false, JSON.stringify(out));
  }
  for (const out of ['', '!! node_modules/\0!! .DS_Store\0!! sub/node_modules/\0!! sub/.DS_Store\0']) {
    assert.equal(isDisposableClone(clone, { run: withStatus(() => ({ status: 0, stdout: out })) }), true, JSON.stringify(out));
  }
});

test('purge keeps a clone when any git command fails, when it has no .git, or when it is not its own repository', () => {
  reset();
  const clone = legacyClone(HOME);
  for (const failing of [['status'], ['rev-list'], ['stash'], ['rev-parse']]) {
    const run = (bin, args, opts) => (args.includes(failing[0]) ? { status: 128, stdout: '', stderr: 'fatal' } : spawnGit(bin, args, opts));
    assert.equal(isDisposableClone(clone, { run }), false, `${failing[0]} failure keeps the clone`);
    assert.equal(isDisposableClone(clone, { run: (bin, args, opts) => (args.includes(failing[0]) ? { error: new Error('spawn failed') } : spawnGit(bin, args, opts)) }), false);
  }
  assert.equal(isDisposableClone(clone), true, 'the same clone is disposable when git answers');

  reset();
  const zip = path.join(HOME, 'codex-usage-countdown');
  writeJson(path.join(zip, 'package.json'), { name: 'codex-usage-countdown' });
  const r = purgeLegacy({ run: () => assert.fail('no git command for a folder without .git') });
  assert.ok(r.kept.includes(zip) && fs.existsSync(zip), 'a copy without git history cannot be verified');

  // A folder whose .git is not a repository, inside another repository (here: HOME itself).
  reset();
  git(HOME, 'init', '--quiet');
  const inner = path.join(HOME, 'chatgpt-usage-visualizer');
  writeJson(path.join(inner, 'package.json'), { name: 'chatgpt-usage-visualizer' });
  fs.mkdirSync(path.join(inner, '.git'));
  git(HOME, 'add', '.');
  git(HOME, 'commit', '--quiet', '-m', 'home');
  assert.equal(isDisposableClone(inner), false);
  assert.deepEqual(purgeLegacy().kept, [inner]);
  assert.ok(fs.existsSync(inner));
});

test('purge never removes the clone the command itself runs from, nor folders of other projects', () => {
  reset();
  const clone = legacyClone(HOME);
  const r = purgeLegacy({ keep: [path.join(clone, 'bin', '..')] });
  assert.deepEqual(r.kept, [clone]);
  reset();
  const other = path.join(HOME, 'chatgpt-usage-visualizer');
  writeJson(path.join(other, 'package.json'), { name: 'something-else' });
  assert.deepEqual(purgeLegacy(), { removed: [], kept: [] });
  assert.ok(fs.existsSync(other));
});

import { spawnSync } from 'node:child_process';
const spawnGit = (bin, args, opts) => spawnSync(bin, args, opts);
