// Static repository checks (TEST-PLAN VER-02/03, MIG-05/12, CI-01/04/05, DOCK-01, M1, M9).
// scripts/check-*.js run the same checks over the whole repository in CI (`npm run check`).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ROOT, walk, repoFiles } from '../scripts/lib.js';
import { findVersionLiterals, changelogSection, checkVersion } from '../scripts/check-version.js';
import { checkPackList, MAX_PACKED_BYTES } from '../scripts/check-pack.js';
import { scanText, scanRepo, loadWords } from '../scripts/scan-sensitive.js';

// Page files are owned by the widget code (they read the version from the injected config).
const PAGE_FILES = new Set(['src/widget.js', 'src/insightsView.js', 'src/widgetStrings.js']);
const nodeSources = () => [...walk('src'), ...walk('bin')].filter((f) => f.endsWith('.js') && !PAGE_FILES.has(f));
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const pkg = JSON.parse(read('package.json'));
const tmpDir = (prefix) => fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), prefix));

test('VER-02: no version literals in Node-side sources (package.json is the only source)', () => {
  assert.deepEqual(findVersionLiterals(nodeSources()), []);
  const dir = tmpDir('sq-ver-');
  fs.writeFileSync(path.join(dir, 'a.js'), "const V = '1.2.3-rc.1';\nconst ip = '127.0.0.1';\nconst x = 'v10.20.30';\n");
  assert.deepEqual(findVersionLiterals(['a.js'], { root: dir }), ['a.js:1: 1.2.3-rc.1', 'a.js:3: 10.20.30']);
});

test('VER-03: release tags must match package.json and have a CHANGELOG entry', () => {
  const text = '# Changelog\n\n## [1.0.0] - 2026-12-01\n\n- First.\n\n## 0.6.0\n\n- Old.\n';
  assert.equal(changelogSection(text, '1.0.0'), '- First.');
  assert.equal(changelogSection(text, '1.0.0-rc.1'), '- First.', 'a release candidate may use the final heading');
  assert.equal(changelogSection(text, '0.6.0'), '- Old.');
  assert.equal(changelogSection(text, '1.0.1'), null);
  assert.equal(changelogSection('## 1.0.0-rc.10\n- x\n', '1.0.0-rc.1'), null, 'no prefix matches');
  const root = tmpDir('sq-rel-');
  fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ version: '1.0.0' }));
  fs.writeFileSync(path.join(root, 'CHANGELOG.md'), text);
  assert.deepEqual(checkVersion({ root, tag: 'v1.0.0' }), []);
  assert.equal(checkVersion({ root, tag: 'v1.0.1' }).length, 1, 'tag mismatch');
  assert.equal(checkVersion({ root, tag: null }).length, 0);
  fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ version: '2.0.0' }));
  assert.deepEqual(checkVersion({ root, tag: 'v2.0.0' }), ['CHANGELOG.md has no entry for 2.0.0']);
});

test('M1 / MIG-12: older names appear only in the migration module (Node side)', () => {
  const OLD = /chatgpt-usage|codex-usage-countdown|codexUsage/i;
  const hits = [...nodeSources(), ...walk('config')].filter((f) => f !== 'src/legacy.js' && OLD.test(read(f)));
  assert.deepEqual(hits, []);
  for (const forbidden of [/chatgpt/i, /openai/i, /\bgpt\b/i]) {
    for (const value of [pkg.name, Object.keys(pkg.bin)[0], pkg.repository.url]) assert.doesNotMatch(value, forbidden);
  }
});

test('CI-01 / interface 8: tests are collected by glob; zero runtime dependencies; Node 22+', () => {
  assert.equal(pkg.scripts.test, 'node --test "test/*.test.js"');
  assert.equal(pkg.dependencies, undefined);
  assert.equal(pkg.engines.node, '>=22');
  assert.deepEqual(pkg.bin, { sidequota: 'bin/sidequota.js' });
  for (const s of ['check-syntax', 'check-version', 'check-pack', 'scan-sensitive']) {
    assert.ok(pkg.scripts.check.includes(`scripts/${s}.js`));
    assert.ok(fs.existsSync(path.join(ROOT, 'scripts', `${s}.js`)), `${s} exists`);
  }
  assert.ok(fs.statSync(path.join(ROOT, 'bin', 'sidequota.js')).mode & 0o111, 'entry is executable');
  assert.match(read('bin/sidequota.js'), /^#!\/usr\/bin\/env node\n/);
});

test('CI-05 / M9: package contents whitelist and size limit', () => {
  const ok = ['package.json', 'LICENSE', 'README.md', 'README.zh-CN.md', 'CHANGELOG.md', 'PRIVACY.md', 'SECURITY.md',
    'bin/sidequota.js', 'src/commands.js', 'config/default.json'].map((p) => ({ path: p }));
  assert.deepEqual(checkPackList({ files: ok, size: 1000 }), []);
  for (const bad of ['test/core.test.js', 'docs/images/sidebar-en-light.png', 'CLAUDE.md', 'AGENTS.md', 'install.sh', 'uninstall.sh', 'demo/index.html', 'scripts/lib.js', '.github/workflows/test.yml']) {
    assert.equal(checkPackList({ files: [...ok, { path: bad }], size: 1000 }).length, 1, bad);
  }
  assert.equal(checkPackList({ files: ok, size: MAX_PACKED_BYTES + 1 }).length, 1);
  assert.equal(checkPackList({ files: ok.slice(1), size: 1 }).length, 1, 'package.json is required');
  for (const entry of ['test', 'docs', 'demo', 'CLAUDE.md', 'AGENTS.md', 'install.sh', 'scripts']) {
    assert.equal(pkg.files.some((f) => f.replace(/\/$/, '') === entry), false, entry);
  }
});

test('CI-04: no home or temporary folder paths in the repository; private words are reported without echoing them', () => {
  assert.deepEqual(scanRepo({ words: [] }), []);
  assert.deepEqual(scanText('a.md', 'see ~/Library/Logs and /Applications/Codex.app and /synthetic/home/x', []), []);
  // Built at run time so this file does not contain the paths it tests for.
  const abs = (...parts) => ['', ...parts].join('/');
  assert.deepEqual(scanText('a.md', `cd ${abs('Users', 'someone', 'project')}`, []), ['a.md:1: home folder path']);
  assert.deepEqual(scanText('a.md', `x ${abs('home', 'dev', 'y')}`, []), ['a.md:1: home folder path']);
  assert.deepEqual(scanText('a.md', `t ${abs('private', 'var', 'folders', 'ab', 'x')}`, []), ['a.md:1: temporary folder path']);
  assert.deepEqual(scanText('a.md', `t ${abs('tmp', 'sq-x')}`, []), ['a.md:1: temporary folder path']);
  const found = scanText('b.js', 'hello Acme-Internal tool', ['acme-internal']);
  assert.deepEqual(found, ['b.js:1: private word #1']);
  assert.deepEqual(loadWords({ env: { SENSITIVE_WORDS: ' One, two\n#comment\n' }, root: '/nonexistent' }), ['one', 'two']);
  // The local word file uploaded as the secret: a comment containing a comma stays a comment.
  assert.deepEqual(loadWords({ env: { SENSITIVE_WORDS: '# private list, one word per line\nalpha\n  # indented, note\nbeta, gamma\n' }, root: '/nonexistent' }), ['alpha', 'beta', 'gamma']);
  assert.ok(repoFiles().includes('package.json'));
});

test('DOCK-01 / MIG-05 / P2-21: install.sh and uninstall.sh are thin wrappers around the CLI', () => {
  for (const [file, cmd, result] of [['install.sh', 'install', 'INSTALL_RESULT'], ['uninstall.sh', 'uninstall', 'UNINSTALL_RESULT']]) {
    const s = read(file);
    assert.match(s, new RegExp(`exec "\\$NODE" "\\$DIR/bin/sidequota\\.js" ${cmd} "\\$@"`), `${file} passes options through`);
    assert.doesNotMatch(s, /pkill|killall|chatgpt-usage|codex-usage/, `${file}: no broad process matching or old entry names`);
    assert.doesNotMatch(s.replace(/^#.*$/gm, ''), /--dock/, `${file}: no Dock default of its own (same as the CLI)`);
    assert.match(s, new RegExp(`${result}=need_node`));
    assert.match(s, />= 22/);
    assert.match(s, /\/opt\/homebrew\/bin\/node \/usr\/local\/bin\/node/);
    assert.ok(fs.statSync(path.join(ROOT, file)).mode & 0o111, `${file} is executable`);
  }
});

test('M15: LICENSE keeps the original copyright and adds the fork', () => {
  const lic = read('LICENSE');
  assert.match(lic, /^Copyright \(c\) 2026 codex-usage-countdown contributors\nCopyright \(c\) 2026 hh-Sunny$/m);
});

test('M11: CI runs macOS with Node 22 and 24, the checks, and a tag-triggered release published with provenance', () => {
  const ci = read('.github/workflows/test.yml');
  assert.match(ci, /runs-on: macos-latest/);
  assert.match(ci, /node: \[22, 24\]/);
  assert.match(ci, /npm run check/);
  assert.match(ci, /export HOME="\$\(mktemp -d\)"/);
  const rel = read('.github/workflows/release.yml');
  const steps = rel.replace(/^\s*#.*$/gm, '');
  assert.match(steps, /tags: \['v\*'\]/);
  assert.match(steps, /check-version\.js --tag/);
  assert.match(steps, /shasum -a 256/);
  // Trusted Publishing (OIDC): the job can mint an id token, and no long-lived npm token is used.
  assert.match(steps, /id-token: write/);
  assert.doesNotMatch(steps, /NPM_TOKEN|NODE_AUTH_TOKEN|secrets\.NPM/);
  assert.match(steps, /npm publish "\$TGZ" --provenance --access public --tag "\$DIST_TAG"/);
  assert.match(steps, /\*-\*\) DIST_TAG=next/, 'pre-releases never move "latest"');
  // Publishing happens only after the version check, the tests and the repository checks, and
  // the GitHub release only after publishing succeeded.
  const at = (s) => steps.indexOf(s);
  for (const before of ['check-version.js --tag', 'npm test', 'npm run check', 'shasum -a 256']) assert.ok(at(before) >= 0 && at(before) < at('npm publish'), before);
  assert.ok(at('npm publish') < at('gh release create'));
  assert.doesNotMatch(steps, /--draft/);
});
