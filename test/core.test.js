import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import childProcess from 'node:child_process';
import { syncBuiltinESMExports } from 'node:module';
import { fileURLToPath } from 'node:url';
import { normalizeSnapshot, mergeSnapshot, toDisplayWindows, windowLabel } from '../src/normalize.js';
import { readLatestFromSessions } from '../src/sessions.js';
import { AppServerClient } from '../src/appServer.js';
import { pickMainTargets } from '../src/cdp.js';
import { runningCommands, codexBusy } from '../src/busy.js';
import { setLocale } from '../src/i18n.js';

setLocale('zh-CN');

const here = path.dirname(fileURLToPath(import.meta.url));
const ROLLOUT = { limit_id: 'codex', primary: { used_percent: 9.0, window_minutes: 300, resets_at: 1793809099 },
  secondary: { used_percent: 53.0, window_minutes: 10080, resets_at: 1793896079 }, plan_type: 'plus' };

test('兼容会话记录的下划线字段', () => {
  const s = normalizeSnapshot(ROLLOUT);
  assert.equal(s.primary.usedPercent, 9);
  assert.equal(s.secondary.windowMinutes, 10080);
  assert.equal(s.planType, 'plus');
});

test('兼容 app-server 的驼峰字段与毫秒时间戳', () => {
  const s = normalizeSnapshot({ rateLimits: { primary: { usedPercent: 25, windowDurationMins: 300, resetsAt: 1793809099000 }, secondary: null } });
  assert.equal(s.primary.resetsAt, 1793809099);
  assert.equal(s.secondary, null);
});

test('稀疏通知只覆盖收到的窗口', () => {
  const prev = normalizeSnapshot(ROLLOUT);
  const next = normalizeSnapshot({ rateLimits: { primary: { usedPercent: 30, windowDurationMins: 300, resetsAt: 1 } } });
  const m = mergeSnapshot(prev, next);
  assert.equal(m.primary.usedPercent, 30);
  assert.equal(m.secondary.usedPercent, 53);
});

test('按时长命名并排序', () => {
  assert.equal(windowLabel(300), '5 小时');
  assert.equal(windowLabel(10080), '每周');
  const swapped = { primary: normalizeSnapshot(ROLLOUT).secondary, secondary: normalizeSnapshot(ROLLOUT).primary };
  assert.deepEqual(toDisplayWindows(swapped).map((w) => w.label), ['5 小时', '每周']);
});

test('从会话记录末尾读取最新额度', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cuc-'));
  fs.mkdirSync(path.join(dir, '2026', '11'), { recursive: true });
  const f = path.join(dir, '2026', '11', 'rollout-a.jsonl');
  fs.writeFileSync(f, [
    JSON.stringify({ type: 'message', payload: { text: '私密对话内容' } }),
    JSON.stringify({ type: 'event_msg', payload: { type: 'token_count', rate_limits: ROLLOUT } }),
  ].join('\n'));
  const r = readLatestFromSessions(dir);
  assert.equal(r.snapshot.secondary.usedPercent, 53);
  assert.ok(r.mtime > 0);
});

test('app-server 握手、读取与推送', async () => {
  const c = new AppServerClient(path.join(here, 'fake-codex.js'));
  const pushed = new Promise((res) => c.on('rateLimits', res));
  await c.start();
  const snap = await c.readRateLimits();
  assert.equal(snap.primary.usedPercent, 15);
  assert.equal((await pushed).primary.usedPercent, 16);
  c.stop();
});


import { UsageSync } from '../src/sync.js';

test('app-server 临时失败时保留较新的数据，并尽快重试', async (t) => {
  // 此用例验证同步恢复；目录事件使用桩，避免依赖系统 watcher 配额。
  t.mock.method(fs, 'watch', () => ({ close() {} }));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cuc-sync-'));
  const old = path.join(dir, 'rollout-old.jsonl');
  fs.writeFileSync(old, JSON.stringify({ payload: { rate_limits: ROLLOUT } }) + '\n');
  const oldTime = (Date.now() - 3600000) / 1000;
  fs.utimesSync(old, oldTime, oldTime); // 一小时前的旧记录
  const failFlag = path.join(dir, 'fail');
  process.env.FAKE_FAIL_FILE = failFlag;
  const logs = [];
  const sync = new UsageSync({ cfg: { sessionsDir: dir, pollFocusedSec: 60, pollBackgroundSec: 300 },
    codexBin: path.join(here, 'fake-codex.js'), log: (m) => logs.push(m) });
  try {
  await sync.start();
  assert.equal(sync.source, 'app-server');
  const goodAt = sync.syncedAt;
  fs.writeFileSync(failFlag, '1');
  await sync.refresh('测试');
  assert.equal(sync.source, 'app-server');          // 没有被旧会话记录覆盖
  assert.ok(sync.syncedAt >= goodAt);             // 仍是 app-server 的数据（期间的推送可能让时间略晚）
  assert.equal(sync.payload().error, 'sync_failed');
  assert.equal(sync.failures, 1);                    // 30 秒后重试
  fs.writeFileSync(failFlag, '0');
  await sync.refresh('测试');
  assert.equal(sync.payload().error, null);
  assert.ok(logs.some((l) => l.includes('[sidequota] sync-recovered')));
  } finally {
    sync.stop();
    delete process.env.FAKE_FAIL_FILE;
  }
});

test('只选择主窗口', () => {
  const t = (url, type = 'page') => ({ id: url, url, type, webSocketDebuggerUrl: 'ws://x' });
  const picked = pickMainTargets([
    t('app://-/index.html'), t('app://-/index.html?initialRoute=%2Favatar-overlay'),
    t('app://-/detached-window.html?initialRoute=%2Fdetached-window'), t('https://chatgpt.com/'),
    t('app://-/index.html', 'iframe'),
  ], { urlPrefix: 'app://-/index.html', excludeUrlIncludes: ['initialRoute='] });
  assert.equal(picked.length, 1);
});

test('识别 Codex 正在运行的命令，排除常驻 MCP 服务和应用自身进程', () => {
  const APP = '/Applications/ChatGPT.app';
  const procs = [
    { pid: 1, ppid: 0, age: 3600, command: `${APP}/Contents/MacOS/ChatGPT` },
    { pid: 2, ppid: 1, age: 3590, command: `${APP}/Contents/Resources/codex-cli/CodexCLI.app/Contents/MacOS/codex app-server` },
    { pid: 3, ppid: 2, age: 3585, command: 'npx @modelcontextprotocol/server-filesystem /synthetic' },
    { pid: 4, ppid: 2, age: 3580, command: `${APP}/Contents/Frameworks/helper` },
  ];
  assert.equal(runningCommands(APP, procs).length, 0);
  procs.push({ pid: 5, ppid: 2, age: 30, command: '/bin/zsh -lc npm run build' });
  procs.push({ pid: 6, ppid: 5, age: 29, command: 'node build.js' });
  const found = runningCommands(APP, procs);
  assert.deepEqual(found.map((p) => p.pid).sort(), [5, 6]);
});

test('最近有会话写入时视为忙碌', (t) => {
  t.mock.method(childProcess, 'execFileSync', () => '1 0 01:00:00 /usr/bin/synthetic-process');
  syncBuiltinESMExports();
  t.after(() => { t.mock.restoreAll(); syncBuiltinESMExports(); });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cuc-busy-'));
  const f = path.join(dir, 'rollout-x.jsonl');
  fs.writeFileSync(f, '{}\n');
  const app = { path: '/nonexistent/App.app' };
  assert.equal(codexBusy(app, { sessionsDir: dir, busy: {} }).busy, true);
  const old = (Date.now() - 600000) / 1000;
  fs.utimesSync(f, old, old);
  assert.equal(codexBusy(app, { sessionsDir: dir, busy: {} }).busy, false);
});


test('组件样式表包含所有关键规则（防止编辑时误删）', () => {
  const src = fs.readFileSync(path.join(here, '..', 'src', 'widget.js'), 'utf8');
  for (const sel of ['.dock {', '.pop {', '.seg {', '.seg button {', '.cft {', '.rf {', '.cbar {', '.ring {', '.ico {']) {
    assert.ok(src.includes(sel), `缺少样式规则 ${sel}`);
  }
});

test('只有每周额度的套餐（如 Pro）只显示每周', () => {
  for (const raw of [
    { primary: null, secondary: { used_percent: 40, window_minutes: 10080, resets_at: 1793896079 } },
    { primary: { used_percent: 40, window_minutes: 10080, resets_at: 1793896079 }, secondary: null },
    { rateLimits: { primary: null, secondary: { usedPercent: 40, windowDurationMins: 10080, resetsAt: 1793896079 } } },
  ]) {
    assert.deepEqual(toDisplayWindows(normalizeSnapshot(raw)).map((w) => w.label), ['每周']);
  }
  assert.deepEqual(toDisplayWindows(normalizeSnapshot({ primary: null, secondary: null })), []);
});

test('window labels follow the backend language and keep window-length naming', () => {
  assert.equal(windowLabel(300, 'en'), '5-hour');
  assert.equal(windowLabel(10080, 'en'), 'Weekly');
  assert.equal(windowLabel(1440, 'zh-CN'), '1 天');
});

// ---- app-server robustness (P1-3, P2-17, MIG-11) ----
import { CLIENT_INFO } from '../src/appServer.js';
import { VERSION } from '../src/version.js';

function fakeClient(t, mode, extraEnv = {}) {
  const saved = { ...process.env };
  process.env.FAKE_MODE = mode;
  Object.assign(process.env, extraEnv);
  t.after(() => { for (const k of ['FAKE_MODE', ...Object.keys(extraEnv)]) delete process.env[k]; Object.assign(process.env, saved); });
  return new AppServerClient(path.join(here, 'fake-codex.js'));
}

test('REG-03: a request after app-server closed its stdin rejects instead of crashing the process', async (t) => {
  const c = fakeClient(t, 'close-stdin');
  const exits = [];
  c.on('exit', (r) => exits.push(r));
  await c.start();
  await new Promise((r) => setTimeout(r, 50));
  const t0 = Date.now();
  await assert.rejects(c.readRateLimits());
  // A second request after the pipe broke is rejected as well, without waiting for a timeout.
  await assert.rejects(c.readRateLimits());
  assert.ok(Date.now() - t0 < 5000);
  assert.ok(exits.length >= 1, 'a broken pipe is reported as a disconnect');
  c.stop();
});

test('REG-03: requests racing with app-server exit are rejected and the client reports exit', async (t) => {
  const c = fakeClient(t, 'exit-after-init');
  const exited = new Promise((r) => c.on('exit', r));
  await c.start();
  const pending = c.readRateLimits().then(() => 'resolved', () => 'rejected');
  await exited;
  assert.equal(await pending, 'rejected');
  assert.equal(c.running, false);
});

test('REG-21: a missing executable rejects start() quickly instead of waiting for the 15 s timeout', async () => {
  const c = new AppServerClient(path.join(here, 'does-not-exist'));
  const t0 = Date.now();
  await assert.rejects(c.start());
  assert.ok(Date.now() - t0 < 1000);
});

test('REG-21: a server request read after exit never throws', async (t) => {
  const c = fakeClient(t, 'request-then-exit');
  const uncaught = [];
  const onErr = (e) => uncaught.push(e);
  process.on('uncaughtException', onErr);
  t.after(() => process.off('uncaughtException', onErr));
  await c.start().catch(() => {});
  await new Promise((r) => setTimeout(r, 100));
  assert.deepEqual(uncaught, []);
});

test('MIG-11 / VER-01: clientInfo uses the new name and the package version', async (t) => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'sq-init-')), 'init.json');
  const c = fakeClient(t, '', { FAKE_INIT_FILE: file });
  await c.start();
  c.stop();
  const params = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.deepEqual(params.clientInfo, { name: 'sidequota', title: 'SideQuota', version: VERSION });
  assert.deepEqual(CLIENT_INFO, params.clientInfo);
});

test('REG-03: a stuck app-server is dropped at once on timeout so nothing writes to a closing pipe', async (t) => {
  t.mock.method(fs, 'watch', () => ({ close() {}, on() {} }));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sq-sync-'));
  let created = 0;
  const sync = new UsageSync({
    cfg: { sessionsDir: dir, pollFocusedSec: 60, pollBackgroundSec: 300 }, codexBin: '/synthetic/codex',
    createClient: () => {
      created++;
      const c = new (class extends AppServerClient {
        async start() {}
        async readRateLimits() { throw Object.assign(new Error('timed out'), { code: 'ETIMEDOUT' }); }
        stop() { this.stopped = true; this.emit('exit', 'stopped'); }
      })('/synthetic/codex');
      return c;
    },
  });
  await sync.start();
  assert.equal(created, 1);
  await sync.refresh('test');
  assert.equal(sync.client, null);
  assert.equal(sync.payload().error, 'unavailable');
  sync.stop();
});

// ---- P2-6: session-log fallback without app-server ----
for (const fraction of [0.2, 0.7]) {
  test(`REG-12: unchanged session data is not a failure (mtime fraction ${fraction})`, async (t) => {
    t.mock.method(fs, 'watch', () => ({ close() {}, on() {} }));
    const mtime = Math.floor(Date.now() - 60000) + fraction;
    const snap = normalizeSnapshot(ROLLOUT);
    const sync = new UsageSync({ cfg: { sessionsDir: '/synthetic', pollFocusedSec: 60, pollBackgroundSec: 300 }, codexBin: null,
      readFallback: () => ({ snapshot: snap, mtime }) });
    await sync.start();
    assert.equal(sync.source, 'sessions');
    await sync.refresh('again');
    await sync.refresh('again');
    assert.equal(sync.payload().error, null);
    assert.equal(sync.failures, 0);
    sync.stop();
  });
}

test('REG-26: the sessions watcher attaches once a missing folder appears; CODEX_HOME sets the default folder', async () => {
  const { watchSessions } = await import('../src/sessions.js');
  const { defaultSessionsDir } = await import('../src/config.js');
  let exists = false, attached = 0;
  const stop = watchSessions('/synthetic/sessions', () => {}, 10, { retryMs: 5, exists: () => exists, watch: () => { attached++; return { close() {}, on() {} }; } });
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(attached, 0);
  exists = true;
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(attached, 1);
  stop();
  assert.equal(defaultSessionsDir({ CODEX_HOME: '/synthetic/codex-home' }, '/synthetic/home'), '/synthetic/codex-home/sessions');
  assert.equal(defaultSessionsDir({}, '/synthetic/home'), '/synthetic/home/.codex/sessions');
});
