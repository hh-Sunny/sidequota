// CLI parsing and validation, i18n, logging, versions, injected script (TEST-PLAN REG-15/16/20/22,
// VER-01/04, I18N-01/02/03/08, PORT-10, interface items 3/4).
import { HOME, tmp } from './sandbox.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import childProcess, { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs, validateArgs } from '../src/cli.js';
import { STRINGS, normalizeLocale, resolveLocale, systemLocale, t, setLocale } from '../src/i18n.js';
import { askDialog, asStr, codexBusy } from '../src/busy.js';
import { quitApp } from '../src/launcher.js';
import { createLogger, withOnce, rotateIfNeeded, MARK } from '../src/log.js';
import { VERSION, bundleVersion, compareVersions, minNodeMajor, isValidVersion } from '../src/version.js';
import { deepMerge, expandHome, loadConfig, hasAssignedPort } from '../src/config.js';
import { widgetSource } from '../src/commands.js';
import { tildify } from '../src/paths.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BIN = path.join(ROOT, 'bin', 'sidequota.js');

// ---------- arguments (P2-15) ----------
test('REG-20: invalid ports, delays, languages and launcher names are rejected before any work', () => {
  const errs = (...argv) => validateArgs(parseArgs(argv)).map((e) => e.key);
  for (const port of ['abc', '0', '70000', '1.5', '1023', '-1', ' 9222']) assert.deepEqual(errs('install', '--port', port), ['err.port'], port);
  assert.deepEqual(errs('install', '--port', '24567'), []);
  assert.deepEqual(errs('install', '--port=24567'), []);
  for (const delay of ['-1', 'abc', '301', '2.5']) assert.deepEqual(errs('relaunch', '--delay', delay), ['err.delay'], delay);
  assert.deepEqual(errs('install', '--relaunch-delay', '300'), []);
  assert.deepEqual(errs('doctor', '--lang', 'fr'), ['err.lang']);
  assert.deepEqual(errs('doctor', '--lang', 'zh-Hans'), []);
  for (const name of ['a/b', '..', 'x:y', ' ']) assert.deepEqual(errs('install', '--launcher-name', name), ['err.launcherName'], name);
  assert.deepEqual(errs('install', '--port'), ['err.optionValue']);
  assert.deepEqual(errs('install', '--port', '--dock'), ['err.optionValue', 'err.port']);
});

test('parseArgs: commands, flags, -v / -h', () => {
  const p = parseArgs(['install', '--dock', '--app', 'Codex', '--launcher-name=My App']);
  assert.equal(p.cmd, 'install');
  assert.equal(p.flag('dock'), true);
  assert.equal(p.opt('app'), 'Codex');
  assert.equal(p.opt('launcher-name'), 'My App');
  assert.equal(parseArgs(['-v']).cmd, 'version');
  assert.equal(parseArgs(['--version']).cmd, 'version');
  assert.equal(parseArgs(['doctor', '-h']).cmd, 'help');
  assert.equal(parseArgs([]).cmd, 'help');
});

const runBin = (...args) => spawnSync(process.execPath, [BIN, ...args], { encoding: 'utf8', env: { ...process.env, HOME }, timeout: 30000 });

test('VER-04 / REG-20 (process level): --version prints the package version; invalid values exit 2 and write nothing', () => {
  for (const flag of ['--version', '-v']) {
    const r = runBin(flag);
    assert.equal(r.status, 0);
    assert.equal(r.stdout.trim(), VERSION);
  }
  const before = fs.readdirSync(HOME);
  for (const args of [['insights', '--port', 'abc', '--lang', 'en'], ['insights', '--delay', '-5', '--lang', 'en'], ['insights', '--lang', 'xx']]) {
    const r = runBin(...args);
    assert.equal(r.status, 2, args.join(' '));
    assert.match(r.stderr, /^(Error|错误)：? ?/m);
  }
  assert.deepEqual(fs.readdirSync(HOME), before, 'nothing written to HOME');
});

test('a mistyped or unknown command exits 2 with an error instead of printing help as success', () => {
  for (const cmd of ['instal', 'uninstal', 'constructor', '__proto__']) {
    const r = runBin(cmd, '--lang', 'en');
    assert.equal(r.status, 2, cmd);
    assert.match(r.stderr, new RegExp(`^Error: Unknown command: ${cmd.replace(/_/g, '_')}`));
    assert.equal(r.stdout, '');
  }
  for (const args of [[], ['help'], ['--help'], ['-h']]) assert.equal(runBin(...args).status, 0, `help: ${args.join(' ')}`);
});

test('PORT-10: help (both languages) and default config no longer mention 9222', () => {
  for (const loc of ['en', 'zh-CN']) {
    const help = t('cli.help', { version: VERSION }, loc);
    assert.doesNotMatch(help, /9222/);
    for (const cmd of ['install', 'uninstall', 'update', 'doctor', 'insights', 'start', 'relaunch', '--version']) assert.ok(help.includes(cmd), `${loc}: ${cmd}`);
  }
  const help = runBin('help', '--lang', 'en');
  assert.equal(help.status, 0);
  assert.match(help.stdout, new RegExp(`SideQuota ${VERSION.replace(/\./g, '\\.')}`));
  const defaults = fs.readFileSync(path.join(ROOT, 'config', 'default.json'), 'utf8');
  assert.doesNotMatch(defaults, /9222/);
  assert.equal(JSON.parse(defaults).debugPort, 'auto');
  assert.equal(JSON.parse(defaults).updateCheck, 'off');
});

// ---------- i18n (M6) ----------
const placeholders = (s) => [...String(s).matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

test('I18N-01: both string tables have the same keys, no empty values and the same placeholders', () => {
  const zh = STRINGS['zh-CN'], en = STRINGS.en;
  assert.deepEqual(Object.keys(zh).sort(), Object.keys(en).sort());
  for (const [k, v] of Object.entries(en)) {
    assert.ok(String(v).trim() && String(zh[k]).trim(), `${k} is not empty`);
    assert.deepEqual(placeholders(zh[k]), placeholders(v), `${k} placeholders`);
  }
  assert.doesNotMatch(Object.values(en).join('\n'), /[一-鿿]/, 'no Chinese characters in English strings');
});

test('I18N-01: every key the code asks for exists (literal keys and the Dock result variants)', () => {
  // Page-side files use their own table (src/widgetStrings.js, checked in widgetStrings.test.js).
  const PAGE_FILES = ['widget.js', 'insightsView.js', 'widgetStrings.js'];
  const src = fs.readdirSync(path.join(ROOT, 'src')).filter((f) => f.endsWith('.js') && !PAGE_FILES.includes(f))
    .map((f) => fs.readFileSync(path.join(ROOT, 'src', f), 'utf8')).join('\n') + fs.readFileSync(BIN, 'utf8');
  const keys = new Set([...src.matchAll(/\bt\(\s*'([\w.]+)'/g)].map((m) => m[1]));
  for (const k of keys) assert.ok(k in STRINGS.en, `missing string ${k}`);
  for (const r of ['replaced', 'added', 'exists', 'missing']) assert.ok(`inst.dock.${r}` in STRINGS.en);
  for (const r of ['restored', 'removed']) assert.ok(`uninst.dock.${r}` in STRINGS.en);
  for (const e of ['err.port', 'err.delay', 'err.lang', 'err.launcherName', 'err.optionValue']) assert.ok(e in STRINGS.en);
});

test('I18N-02: --lang > config > macOS preferred language; zh* is zh-CN, anything else en', () => {
  assert.equal(normalizeLocale('zh_TW'), 'zh-CN');
  assert.equal(normalizeLocale('zh-Hans-CN'), 'zh-CN');
  assert.equal(normalizeLocale('ja-JP'), 'en');
  assert.equal(normalizeLocale('auto'), null);
  assert.equal(normalizeLocale(''), null);
  assert.equal(resolveLocale({ cli: 'en', config: 'zh-CN', system: () => 'zh-CN' }), 'en');
  assert.equal(resolveLocale({ cli: undefined, config: 'zh-CN', system: () => 'en' }), 'zh-CN');
  assert.equal(resolveLocale({ config: 'auto', system: () => 'zh-CN' }), 'zh-CN');
  assert.equal(resolveLocale({ system: () => null }), 'en');
  const fake = (stdout, status = 0) => () => ({ status, stdout });
  assert.equal(systemLocale({ run: fake('(\n    "zh-Hans-CN",\n    "en-US"\n)\n'), env: {}, cache: false }), 'zh-CN');
  assert.equal(systemLocale({ run: fake('(\n    "en-GB"\n)\n'), env: {}, cache: false }), 'en');
  assert.equal(systemLocale({ run: fake('', 1), env: { LANG: 'zh_CN.UTF-8' }, cache: false }), 'zh-CN');
  assert.equal(systemLocale({ run: () => { throw new Error('x'); }, env: {}, cache: false }), 'en');
  assert.equal(t('window.week', {}, 'en'), 'Weekly');
  assert.equal(t('no.such.key', {}, 'zh-CN'), 'no.such.key');
});

test('relaunch message matches the flow: a running Codex is asked about, never quit first', async () => {
  const zh = t('cli.relaunchScheduled', { sec: 15 }, 'zh-CN');
  const en = t('cli.relaunchScheduled', { sec: 15 }, 'en');
  assert.ok(!/先退出/.test(zh) && !/quits first/.test(en), 'no claim that Codex quits first');
  assert.match(zh, /15 秒/);
  assert.match(zh, /询问/);
  assert.match(en, /15 s/);
  assert.match(en, /asks before restarting/);
  // The flow the message describes: the launcher's start --with-app finds Codex running normally,
  // shows the restart dialog, and "Later" brings Codex forward without quitting it.
  const { ensureDebugApp, CANCELLED } = await import('../src/lifecycle.js');
  const calls = [];
  const app = { name: 'Synthetic', path: '/Applications/Synthetic.app' };
  const r = await ensureDebugApp({ appNames: ['Synthetic'], debugPort: 24567 }, { withApp: true }, {
    log() {}, findApp: () => app, isRunning: () => true, appDebugPorts: () => [], probe: async () => ({ open: false, codex: false }), listeners: () => [],
    codexBusy: () => ({ busy: false, reason: '' }), askDialog: () => { calls.push('dialog'); return 'later'; }, notify() {},
    quitApp: async () => { calls.push('quit'); return true; }, launchWithPort: async () => { calls.push('launch'); return { ok: true }; },
    openApp: () => calls.push('open'), pickFreePort: async () => 25001, persistPort() {}, confirm: async () => true, waitUntilIdle: async () => ({ result: 'idle' }),
  });
  assert.equal(r, CANCELLED);
  assert.deepEqual(calls, ['dialog', 'open']);
});

test('I18N-03 / REG-22: dialogs return the button KEY whatever the language; text is escaped', () => {
  const buttons = [{ key: 'later', label: 'Later' }, { key: 'now', label: 'Restart "now"' }];
  const scripts = [];
  const run = (stdout, status = 0) => (_bin, args) => { scripts.push(args.join('\n')); return { status, stdout }; };
  assert.equal(askDialog({ title: 'T', message: 'M', buttons, defaultKey: 'later', cancelKey: 'later', run: run('button returned:Restart "now", gave up:false\n') }), 'now');
  assert.equal(askDialog({ title: 'T', message: 'M', buttons, defaultKey: 'later', cancelKey: 'later', run: run('button returned:, gave up:true\n') }), 'later', 'timeout = cancel');
  assert.equal(askDialog({ title: 'T', message: 'M', buttons, defaultKey: 'later', cancelKey: 'later', run: run('', 1) }), 'later', 'Esc / error = cancel');
  assert.equal(askDialog({ title: 'T', message: 'M', buttons, run: run('button returned:Something else\n') }), null);
  assert.ok(scripts[0].includes('"Restart \\"now\\""'));
  assert.equal(asStr('a"b\\c\nd'), '"a\\"b\\\\c" & linefeed & "d"');
});

test('REG-22: quitting by name escapes the app name when no bundle id can be read', async () => {
  const calls = [];
  assert.equal(await quitApp({ name: 'Evil" & do shell script "x', path: path.join(tmp('sq-q-'), 'Missing.app') }, 1000, { run: (...a) => { calls.push(a[1]); return { status: 0 }; } }), true);
  assert.deepEqual(calls, [['-e', 'quit app "Evil\\" & do shell script \\"x"']]);
});

test('REG-15 / P2-10: busy-process log text holds executable names only, never arguments', (t) => {
  const app = '/Applications/Synthetic.app';
  const ps = [
    `1 0 01:00:00 ${app}/Contents/MacOS/Synthetic`,
    `2 1 59:00 ${app}/Contents/Resources/codex app-server`,
    '3 2 00:10 /usr/bin/curl -H Authorization:Bearer-SECRET-TOKEN https://example.invalid',
  ].join('\n');
  t.mock.method(childProcess, 'execFileSync', () => ps);
  syncBuiltinESMExports();
  t.after(() => { t.mock.restoreAll(); syncBuiltinESMExports(); });
  const b = codexBusy({ path: app }, { sessionsDir: tmp('sq-sessions-'), busy: {} });
  assert.equal(b.busy, true);
  assert.equal(b.logReason, 'running: curl(3)');
  assert.deepEqual(b.names, ['curl']);
});

// ---------- logging (P2-11, I18N-08) ----------
test('I18N-08: log markers are stable, English and unique', () => {
  const values = Object.values(MARK);
  for (const m of values) assert.match(m, /^\[sidequota\] [a-z][a-z-]*$/);
  assert.equal(new Set(values).size, values.length);
  for (const key of ['started', 'running', 'injected', 'stopped', 'wake', 'mountMissing', 'fallback']) assert.ok(MARK[key]);
});

test('REG-16: a repeating error is logged once and its recovery once; the home folder shows as ~', () => {
  const lines = [];
  const log = createLogger({ write: (l) => lines.push(l), home: '/synthetic/home', now: () => new Date(2026, 10, 27, 9, 5, 7) });
  for (let i = 0; i < 100; i++) log.once('sync', 'sync failed');
  log.recover('sync', 'sync recovered');
  log.recover('sync', 'sync recovered');
  log('read /synthetic/home/.codex/sessions');
  assert.deepEqual(lines, ['[2026-11-27 09:05:07] sync failed\n', '[2026-11-27 09:05:07] sync recovered\n', '[2026-11-27 09:05:07] read ~/.codex/sessions\n']);
  const plain = [];
  const wrapped = withOnce((m) => plain.push(m));
  wrapped.once('k', 'a'); wrapped.once('k', 'a'); wrapped.recover('k', 'b');
  assert.deepEqual(plain, ['a', 'b']);
  assert.strictEqual(withOnce(wrapped), wrapped);
  assert.equal(tildify('/synthetic/home/x', '/synthetic/home'), '~/x');
});

test('REG-16 / S4: the log rotates to .1 once it exceeds the limit, keeping one old copy', () => {
  const dir = tmp('sq-log-');
  const file = path.join(dir, 'sidequota.log');
  fs.writeFileSync(file, 'x'.repeat(2000));
  fs.writeFileSync(`${file}.1`, 'older');
  const log = createLogger({ file, maxBytes: 1000 });
  log('first line after rotation');
  assert.equal(fs.readFileSync(`${file}.1`, 'utf8').length, 2000);
  assert.match(fs.readFileSync(file, 'utf8'), /first line after rotation\n$/);
  assert.equal(rotateIfNeeded(file, 1000), false);
  assert.deepEqual(fs.readdirSync(dir).sort(), ['sidequota.log', 'sidequota.log.1']);
});

// ---------- versions and config (M4) ----------
test('VER: bundle version drops pre-release suffixes; semver ordering handles release candidates', () => {
  assert.equal(bundleVersion('1.0.0-rc.1'), '1.0.0');
  assert.equal(bundleVersion('2.3.4+build.5'), '2.3.4');
  assert.ok(isValidVersion(VERSION));
  const sorted = ['1.0.0', '1.0.0-rc.10', '0.9.9', '1.0.0-rc.2', '1.0.1', 'garbage'].sort(compareVersions);
  assert.deepEqual(sorted, ['garbage', '0.9.9', '1.0.0-rc.2', '1.0.0-rc.10', '1.0.0', '1.0.1']);
  assert.equal(minNodeMajor('>=22'), 22);
});

test('config: defaults < user config < CLI; prototype keys are ignored; "auto" is not an assigned port', () => {
  const merged = deepMerge({ a: { b: 1, c: 2 }, list: [1] }, JSON.parse('{"a":{"b":3},"list":[2],"__proto__":{"polluted":true}}'));
  assert.deepEqual(merged, { a: { b: 3, c: 2 }, list: [2] });
  assert.equal({}.polluted, undefined);
  assert.equal(expandHome('~/x', '/h'), '/h/x');
  assert.equal(expandHome('/abs', '/h'), '/abs');
  fs.mkdirSync(path.join(HOME, '.sidequota'), { recursive: true });
  fs.writeFileSync(path.join(HOME, '.sidequota', 'config.json'), JSON.stringify({ style: 'battery', debugPort: 31000, sessionsDir: '~/custom' }));
  const cfg = loadConfig({ debugPort: 32000 }, { warn: () => {} });
  assert.equal(cfg.style, 'battery');
  assert.equal(cfg.debugPort, 32000);
  assert.equal(cfg.portFromCli, true);
  assert.equal(cfg.sessionsDir, path.join(HOME, 'custom'));
  assert.equal(hasAssignedPort({ debugPort: 'auto' }), false);
  assert.equal(hasAssignedPort({ debugPort: 31000 }), true);
  fs.rmSync(path.join(HOME, '.sidequota'), { recursive: true, force: true });
});

// ---------- injected script (interface items 3 and 4) ----------
test('widgetSource: config prefix with locale and version, then strings, insights view and widget; missing files are skipped', () => {
  const dir = tmp('sq-widget-');
  fs.writeFileSync(path.join(dir, 'insightsView.js'), '/*insights*/');
  fs.writeFileSync(path.join(dir, 'widget.js'), '/*widget*/');
  const cfg = { mount: {}, thresholds: {}, staleAfterSec: 600, style: 'ring', timeDisplay: 'countdown', insights: { minRefreshMs: 1000 } };
  const without = widgetSource({ ...cfg, locale: 'auto' }, { dir });
  const [prefix, ...rest] = without.split('\n');
  assert.deepEqual(rest, ['/*insights*/', '/*widget*/']);
  const injected = JSON.parse(prefix.replace(/^window\.__sidequotaConfig = /, '').replace(/;$/, ''));
  assert.equal(injected.locale, 'auto');
  assert.equal(injected.version, VERSION);
  assert.equal(injected.insightsRefreshMs, 30000, 'never below 30 s');
  fs.writeFileSync(path.join(dir, 'widgetStrings.js'), '/*strings*/');
  assert.deepEqual(widgetSource({ ...cfg, locale: 'zh' }, { dir }).split('\n').slice(1), ['/*strings*/', '/*insights*/', '/*widget*/']);
  assert.match(widgetSource({ ...cfg, locale: 'zh' }, { dir }), /"locale":"zh-CN"/);
  assert.match(widgetSource({ ...cfg, locale: 'en-GB' }, { dir }), /"locale":"en"/);
  assert.match(widgetSource({ ...cfg }, { dir }), /"locale":"auto"/);
  setLocale('en');
});

test('widgetSource passes today, pace and density from the user config only when they are set', async () => {
  const base = { mount: {}, thresholds: {}, staleAfterSec: 600, style: 'ring', timeDisplay: 'countdown', insights: {}, locale: 'auto' };
  const prefix = (cfg) => JSON.parse(widgetSource(cfg).split('\n')[0].replace(/^window\.__sidequotaConfig = /, '').replace(/;$/, ''));
  const plain = prefix(base);
  for (const key of ['today', 'pace', 'density']) assert.equal(key in plain, false, `${key} absent: the widget keeps its defaults`);
  assert.deepEqual((({ today, pace, density }) => ({ today, pace, density }))(prefix({ ...base, today: false, pace: 'off', density: 'compact' })), { today: false, pace: 'off', density: 'compact' });
  assert.equal('today' in prefix({ ...base, today: null }), false, 'null / objects are not passed');
  // The defaults file does not decide these (the default for today's tokens is a product decision).
  const defaults = JSON.parse(fs.readFileSync(path.join(ROOT, 'config', 'default.json'), 'utf8'));
  for (const key of ['today', 'pace', 'density']) assert.equal(key in defaults, false);

  // End to end: the injected config with "today": false keeps the rail at M where L would fit.
  const { createPage, railLayout, loadWidget } = await import('./page-harness.js');
  const run = (cfg) => {
    const page = createPage();
    railLayout(page, { height: 900 });
    loadWidget(page, prefix(cfg));
    const now = page.clock.now(), s = now / 1000;
    page.win.__sidequota.update({ windows: [{ usedPercent: 20, windowMinutes: 300, resetsAt: s + 3600 }, { usedPercent: 40, windowMinutes: 10080, resetsAt: s + 86400 }], syncedAt: now, source: 'app-server', error: null,
      insights: { status: 'ready', scannedAt: now, timeZone: 'UTC', coverage: {}, ranges: { day: { totals: { totalTokens: 1000 }, daily: [] }, week: { totals: {}, daily: [] } } } });
    page.clock.advance(1500);
    return page.win.__sidequota.status().tier;
  };
  assert.equal(run(base), 'L');
  assert.equal(run({ ...base, today: false }), 'M');
  assert.equal(run({ ...base, density: 'compact' }), 'S');
  setLocale('en');
});
