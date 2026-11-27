import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { createPage, railLayout, loadWidget, FakeEvent } from './page-harness.js';

// Node identity without a deep diff (DOM graphs are large).
const same = (a, b, msg = 'expected the same node') => assert.ok(a === b, msg);

const HOUR = 3600;

// Sample payload: 5-hour and weekly windows plus a ready insights snapshot.
function payload(now, { used5 = 28, usedW = 54, reset5 = 2 * HOUR + 10 * 60, resetW = 28 * HOUR, windows, syncedAgo = 8000, error = null, insights = 'ready', scannedAgo = 60000, today = 1210000 } = {}) {
  const s = now / 1000;
  const day = (o) => new Date(now + o * 86400000).toISOString().slice(0, 10);
  const daily = Array.from({ length: 7 }, (_, i) => ({ date: day(i - 6), totalTokens: i === 6 ? today : 300000 + i * 100000 }));
  const ins = insights === null ? null : insights === 'ready'
    ? { status: 'ready', scannedAt: now - scannedAgo, timeZone: 'UTC', coverage: { partial: false }, error: null,
      ranges: { day: { totals: { totalTokens: today }, daily: daily.slice(-1), models: [] }, week: { totals: { totalTokens: 4000000 }, daily, models: [] } } }
    : insights;
  return {
    windows: windows || [
      { label: '5 小时', usedPercent: used5, windowMinutes: 300, resetsAt: s + reset5 },
      { label: '每周', usedPercent: usedW, windowMinutes: 10080, resetsAt: s + resetW },
    ],
    syncedAt: syncedAgo === null ? null : now - syncedAgo, source: 'app-server', error, insights: ins,
  };
}

function setup({ height = 900, width = 52, scale = 1, config = {}, stored, lang, anchorLabel, navigatorLanguage, storageThrows, data = {}, push = true } = {}) {
  const page = createPage({ stored, lang, anchorLabel, navigatorLanguage, storageThrows });
  const layout = railLayout(page, { height, width, scale });
  const api = loadWidget(page, config);
  const send = (opts = {}) => { page.win.__sidequota.update(opts === null ? null : opts.windows !== undefined && opts.syncedAt !== undefined ? opts : payload(page.clock.now(), opts)); page.clock.advance(150); };
  if (push) send(data);
  return { page, api, layout, send, sq: page.win.__sidequota, now: () => page.clock.now() };
}
const texts = (root, sel) => root.querySelectorAll(sel).map((e) => e.textContent);
const itemEl = (api, key) => api.items.find((it) => it.key === key).el;

// ───────────────────────── preferences ─────────────────────────
const invalid = ['toString', 'constructor', '__proto__', 'unknown', '', null, 12, true, {}, ['ring']];

test('malformed configured styles fall back to the ring without throwing', () => {
  for (const value of invalid) {
    const { api } = setup({ config: { style: value } });
    assert.equal(api.prefs.style, 'ring', `Configured style ${JSON.stringify(value)}`);
    assert.equal(api.timeLabel(), '距重置');
  }
});

test('malformed stored styles fall back to a valid configured style', () => {
  for (const value of invalid) {
    const { api } = setup({ config: { style: 'coffee' }, stored: { 'sidequota:style': value } });
    assert.equal(api.prefs.style, 'coffee', `Stored style ${JSON.stringify(value)}`);
    assert.equal(api.timeLabel(), '距续杯');
  }
});

test('malformed configured time modes fall back to countdown', () => {
  for (const value of [...invalid, ['deadline']]) {
    const { api } = setup({ config: { timeDisplay: value } });
    assert.equal(api.prefs.time, 'countdown', `Configured time ${JSON.stringify(value)}`);
  }
});

test('malformed stored time modes fall back to a valid configured time mode', () => {
  for (const value of [...invalid, ['deadline']]) {
    const { api } = setup({ config: { timeDisplay: 'deadline' }, stored: { 'sidequota:time': value } });
    assert.equal(api.prefs.time, 'deadline', `Stored time ${JSON.stringify(value)}`);
    assert.equal(api.timeLabel(), '重置时间');
  }
});

test('valid styles render their expected rail labels in both time modes', () => {
  const labels = { ring: ['距重置', '重置时间'], hourglass: ['距翻转', '翻转时间'], coffee: ['距续杯', '续杯时间'], battery: ['距充满', '充满时间'] };
  for (const [style, values] of Object.entries(labels)) {
    for (const [index, timeDisplay] of ['countdown', 'deadline'].entries()) {
      for (const options of [{ config: { style, timeDisplay } }, { stored: { 'sidequota:style': style, 'sidequota:time': timeDisplay } }]) {
        const { api } = setup(options);
        assert.equal(api.prefs.style, style);
        assert.equal(api.prefs.time, timeDisplay);
        assert.equal(api.tier, 'L');
        assert.ok(texts(api.dock, '.lbl').includes(values[index]), `${style}/${timeDisplay}`);
        if (style !== 'ring') assert.ok(api.dock.querySelector(`.ico-${style}`), `icon for ${style}`);
        else assert.ok(api.dock.querySelector('.ring'));
      }
    }
  }
});

test('I18N-09: the four styles in both time modes have their own English rail labels', () => {
  const labels = { ring: ['Resets in', 'Resets at'], hourglass: ['Flips in', 'Flips at'], coffee: ['Refill in', 'Refill at'], battery: ['Full in', 'Full at'] };
  for (const [style, values] of Object.entries(labels)) {
    for (const [index, timeDisplay] of ['countdown', 'deadline'].entries()) {
      const { api } = setup({ lang: 'en', anchorLabel: 'Usage', navigatorLanguage: 'en', config: { style, timeDisplay, locale: 'en' } });
      assert.equal(api.tier, 'L');
      const rail = texts(api.dock, '.lbl');
      assert.deepEqual(rail, ['5-hour', values[index], 'Weekly', values[index], 'Today'], `${style}/${timeDisplay}: ${rail.join(' | ')}`);
      assert.ok(!rail.some((x) => /[\u3400-\u9fff]/.test(x)), `${style}/${timeDisplay}: no Chinese`);
    }
  }
});

test('stored candle migrates to battery and storage errors use configured preferences', () => {
  assert.equal(setup({ stored: { 'sidequota:style': 'candle' } }).api.prefs.style, 'battery');
  const { api } = setup({ config: { style: 'hourglass', timeDisplay: 'deadline' }, storageThrows: true });
  assert.equal(api.prefs.style, 'hourglass');
  assert.equal(api.prefs.time, 'deadline');
});

test('MIG-07 / PRD 4.4 acceptance C: legacy storage keys move to sidequota keys and the old keys are removed', () => {
  const { page, api } = setup({ stored: { 'chatgpt-usage-visualizer:style': 'coffee', 'chatgpt-usage-visualizer:time': 'deadline' } });
  assert.equal(api.prefs.style, 'coffee');
  assert.equal(api.prefs.time, 'deadline');
  assert.equal(page.store.get('sidequota:style'), 'coffee');
  assert.equal(page.store.get('sidequota:time'), 'deadline');
  assert.equal(page.store.has('chatgpt-usage-visualizer:style'), false, 'old key removed after the copy');
  assert.equal(page.store.has('chatgpt-usage-visualizer:time'), false, 'old key removed after the copy');
  // Later changes write only the new key.
  api.setPref('style', 'battery');
  assert.equal(page.store.get('sidequota:style'), 'battery');
  assert.equal(page.store.has('chatgpt-usage-visualizer:style'), false);
  // An existing new key wins and is never overwritten by the legacy value.
  const second = setup({ stored: { 'chatgpt-usage-visualizer:style': 'coffee', 'sidequota:style': 'battery' } });
  assert.equal(second.api.prefs.style, 'battery');
  assert.equal(second.page.store.get('sidequota:style'), 'battery');
  // A legacy candle value lands as-is in the new key but is read back as battery.
  const third = setup({ stored: { 'chatgpt-usage-visualizer:style': 'candle' } });
  assert.equal(third.api.prefs.style, 'battery');

  // A failed copy keeps the old key (still read as a fallback); a failed removal is silent.
  for (const fail of ['setItem', 'removeItem']) {
    const page = createPage({ stored: { 'chatgpt-usage-visualizer:style': 'hourglass' } });
    railLayout(page, { height: 900 });
    const real = page.win.localStorage[fail];
    page.win.localStorage[fail] = () => { throw new Error('Storage unavailable'); };
    const a = loadWidget(page);
    page.win.localStorage[fail] = real;
    assert.equal(a.prefs.style, 'hourglass', `${fail} failure`);
    assert.equal(page.store.get('chatgpt-usage-visualizer:style'), 'hourglass', `${fail} failure keeps the old key`);
  }
});

test('the version shown comes from the config and falls back to dev', () => {
  const { api } = setup({ config: { version: '1.2.3' } });
  assert.equal(api.VERSION, '1.2.3');
  assert.equal(api.host.getAttribute('data-sidequota'), '1.2.3');
  assert.equal(setup({ config: { version: '' } }).api.VERSION, 'dev');
  assert.equal(setup({ config: { version: 42 } }).api.VERSION, 'dev');
});

// ───────────────────────── global API and lifecycle ─────────────────────────
test('the page API keeps version, update, status and destroy under the new global name', () => {
  const { page, sq } = setup();
  assert.equal(typeof sq.update, 'function');
  assert.equal(typeof sq.destroy, 'function');
  assert.equal(sq.version, '1.0.0-test');
  const st = JSON.parse(JSON.stringify(sq.status()));
  assert.deepEqual({ ...st, tier: undefined }, { mounted: true, anchorFound: true, hasData: true, shown: true, tier: undefined, invalidSelectors: 0 });
  assert.ok(['L', 'M', 'S', 'XS'].includes(st.tier));
  assert.equal(page.win.__codexUsageCountdown, undefined);
  sq.destroy();
  assert.equal(page.doc.querySelector('[data-sidequota]'), null);
  assert.equal(page.win.__sidequota, undefined);
});

test('a widget injected under the old global name is destroyed before the new one mounts', () => {
  const page = createPage();
  railLayout(page);
  let destroyed = 0;
  page.win.__codexUsageCountdown = { destroy() { destroyed++; } };
  const stray = page.doc.createElement('div');
  stray.setAttribute('data-chatgpt-usage-visualizer', '0.7.4');
  page.bottom.before(stray);
  loadWidget(page);
  assert.equal(destroyed, 1);
  assert.equal(page.win.__codexUsageCountdown, undefined);
  assert.equal(page.doc.querySelector('[data-chatgpt-usage-visualizer]'), null);
  assert.equal(page.doc.querySelectorAll('[data-sidequota]').length, 1);
});

test('the rail is a single-stop vertical toolbar with roving tabindex', () => {
  const { page, api } = setup();
  assert.equal(api.dock.getAttribute('role'), 'toolbar');
  assert.equal(api.dock.getAttribute('aria-orientation'), 'vertical');
  assert.equal(api.dock.getAttribute('aria-label'), 'SideQuota 额度');
  const buttons = [...api.items].map((it) => it.el);
  assert.deepEqual(buttons.map((b) => b.getAttribute('tabindex')), ['0', '-1', '-1']);
  for (const b of buttons) {
    assert.equal(b.getAttribute('aria-haspopup'), 'dialog');
    assert.equal(b.getAttribute('aria-expanded'), 'false');
    assert.ok(b.getAttribute('aria-label').length > 10);
    for (const kid of b.children) assert.equal(kid.getAttribute('aria-hidden'), 'true', 'visible text and SVG are hidden from screen readers');
  }
  buttons[0].focus();
  page.key(buttons[0], 'ArrowDown');
  same(api.root.activeElement, buttons[1]);
  page.key(buttons[1], 'End');
  same(api.root.activeElement, buttons[2]);
  assert.deepEqual(buttons.map((b) => b.getAttribute('tabindex')), ['-1', '-1', '0']);
  page.key(buttons[2], 'Home');
  same(api.root.activeElement, buttons[0]);
  page.key(buttons[0], 'ArrowUp');
  same(api.root.activeElement, buttons[0], 'stays on the first block');
});

test('screen-reader labels use the long duration format and update at most once a minute', () => {
  const { page, api } = setup();
  const first = itemEl(api, 'm300');
  assert.equal(first.getAttribute('aria-label'), '5 小时额度剩余 72%，2 小时 10 分钟后重置。按回车查看详情');
  page.clock.advance(30000);
  assert.match(first.getAttribute('aria-label'), /2 小时 10 分钟/, 'not rewritten within the minute');
  page.clock.advance(31000);
  assert.match(first.getAttribute('aria-label'), /2 小时 9 分钟/);
});

// ───────────────────────── states ─────────────────────────
test('empty successful snapshots stop claiming unlimited when a tick makes them stale', () => {
  const { page, api, send } = setup({ push: false });
  const snapshot = { windows: [], syncedAt: page.clock.now(), error: null, insights: null };
  send(snapshot);
  assert.ok(texts(api.dock, '.st').includes('无限制'));
  // The helper keeps its 30-second heartbeat while the snapshot itself ages.
  for (let i = 0; i < 21; i++) { page.clock.advance(30000); page.win.__sidequota.update(snapshot); }
  page.clock.advance(1000);
  assert.ok(texts(api.dock, '.st').includes('已过期'), 'narrow rail uses the short stale label');
  api.openCard(null, null, 'quota');
  assert.match(api.card.ft.textContent, /数据可能已过期/);
});

test('already stale empty snapshots never render unlimited', () => {
  const { page, api, send } = setup({ push: false });
  send({ windows: [], syncedAt: page.clock.now() - 700000, error: null, insights: null });
  assert.ok(texts(api.dock, '.st').includes('已过期'));
  assert.ok(!texts(api.dock, '.st').includes('无限制'));
});

test('empty snapshots move between loading, failure and unlimited and recover on fresh data', () => {
  const { page, api, send } = setup({ push: false });
  assert.ok(api.dock.querySelector('.it.breath'), 'loading shows skeleton blocks');
  assert.match(api.items[0].el.getAttribute('aria-label'), /同步中…/);
  send({ windows: [], syncedAt: null, error: 'Synthetic failure', insights: null });
  assert.ok(texts(api.dock, '.st.err').includes('同步失败'));
  api.openCard(null, null, 'quota');
  assert.equal(api.card.ft.className, 'ft err');
  assert.ok(api.card.body.querySelector('.rt'), 'the card offers a retry button');
  api.closeCard();
  send({ windows: [], syncedAt: page.clock.now(), error: null, insights: null });
  assert.ok(texts(api.dock, '.st').includes('无限制'));
  send({ windows: [], syncedAt: page.clock.now(), error: 'Synthetic failure', insights: null });
  assert.equal(api.dock.querySelector('.sdot.warn') !== null, true, 'failure with data keeps the data and shows a warn dot');
  send({ windows: [], syncedAt: null, error: null, insights: null });
  assert.ok(api.dock.querySelector('.it.breath'));
  send({});
  assert.equal(api.dock.querySelector('.it.breath'), null);
  api.openCard(null, null, 'quota');
  assert.equal(api.card.ft.className, 'ft');
  assert.match(api.card.ft.textContent, /^自动同步/);
});

test('warn, danger, used-up and resetting windows are styled by state, not only by color', () => {
  const { api, send } = setup();
  send({ used5: 80 });
  const pct = () => api.items[0].el.querySelector('.pct');
  assert.equal(pct().textContent, '20%');
  assert.ok(pct().classList.contains('t-warn'));
  send({ used5: 93 });
  assert.ok(pct().classList.contains('t-danger'));
  assert.ok(api.items[0].el.querySelector('.val').classList.contains('s-danger'));
  send({ used5: 100, reset5: 72 * 60 });
  assert.equal(pct().textContent, '0%');
  assert.ok(api.items[0].el.querySelector('.cd').classList.contains('bold'), 'used up makes the recovery time bold');
  assert.equal(api.items[0].el.querySelector('.cd').textContent, '1:12');
  send({ used5: 96, reset5: -2 });
  assert.equal(pct().textContent, '—');
  assert.equal(api.items[0].el.querySelector('.cd').textContent, '重置中');
  assert.ok(api.items[0].el.querySelector('.spin'), 'resetting spins a short arc');
});

test('QA-16: a resetting window drops its "resets in" label instead of contradicting "Resetting"', () => {
  const cases = [
    ['zh-CN', {}, { countdown: '距重置', deadline: '重置时间' }, '重置中'],
    ['en', { lang: 'en', anchorLabel: 'Usage', navigatorLanguage: 'en' }, { countdown: 'Resets in', deadline: 'Resets at' }, 'Resetting'],
  ];
  for (const [locale, opts, labels, resetting] of cases) {
    for (const timeDisplay of ['countdown', 'deadline']) {
      const where = `${locale}/${timeDisplay}`;
      const { api, send } = setup({ ...opts, config: { locale, timeDisplay } });
      const timeLabel = (i) => api.items[i].el.querySelectorAll('.lbl')[1].textContent;
      const height = api.tierHeight(api.tier, api.view());
      send({ used5: 96, reset5: -2 });
      assert.equal(api.tier, 'L', where);
      assert.equal(api.items[0].el.querySelector('.cd').textContent, resetting, where);
      assert.equal(timeLabel(0), '', `${where}: no "${labels[timeDisplay]}" above "${resetting}"`);
      assert.equal(timeLabel(1), labels[timeDisplay], `${where}: the other window keeps its label`);
      assert.equal(api.tierHeight(api.tier, api.view()), height, `${where}: the empty label keeps its line, so nothing jumps`);
      send({ used5: 3, reset5: 5 * HOUR });
      assert.equal(timeLabel(0), labels[timeDisplay], `${where}: the label returns with the new window`);
    }
  }
  const css = setup().api.root.querySelector('style').textContent;
  assert.match(css, /\.lbl:empty::before\s*\{\s*content:/, 'an empty label still takes one line');
});

test('stale data keeps the countdown but mutes fills and shows a hollow dot', () => {
  const { api, send } = setup();
  send({ syncedAgo: 700000 });
  assert.ok(api.dock.querySelector('.sdot.stale'));
  assert.ok(api.items[0].el.querySelector('.val').classList.contains('s-stale'));
  assert.ok(api.items[0].el.querySelector('.pct').classList.contains('t-muted'));
  assert.equal(api.items[0].el.querySelector('.cd').textContent, '2:10');
});

test('a single window renders one block and only the weekly name', () => {
  const { page, api, send } = setup();
  const s = page.clock.now() / 1000;
  send({ windows: [{ label: '每周', usedPercent: 40, windowMinutes: 10080, resetsAt: s + 100000 }], syncedAt: page.clock.now(), error: null, source: 'app-server', insights: null });
  assert.equal(api.items.filter((it) => it.kind === 'win').length, 1);
  assert.deepEqual(texts(api.dock, '.lbl').slice(0, 1), ['每周']);
});

// ───────────────────────── stopped helper and wake grace ─────────────────────────
test('the helper counts as stopped after 120 seconds without a push', () => {
  const { page, api } = setup();
  page.clock.advance(110000);
  assert.equal(api.view().stopped, false);
  page.clock.advance(12000);
  assert.equal(api.view().stopped, true);
  assert.ok(api.dock.classList.contains('dim'));
  assert.ok(texts(api.dock, '.stopline').includes('已停止'));
  assert.ok(api.dock.querySelector('.sdot.danger'));
  api.openCard(null, null, 'quota');
  assert.match(api.card.ft.textContent, /同步程序已停止/);
  assert.equal(api.card.rf.disabled, true, 'refresh is disabled while the helper is stopped');
});

test('after sleep or a frozen page the heartbeat gets a grace period before reporting stopped', () => {
  const { page, api, send } = setup();
  page.clock.jump(10 * 60 * 1000); // machine asleep: no timers ran, wall clock moved on
  page.clock.advance(1000);
  assert.equal(api.view().stopped, false, 'no false "stopped" right after waking');
  api.openCard(null, null, 'quota');
  assert.match(api.card.ft.textContent, /正在重新连接/);
  assert.equal(api.card.rf.disabled, false);
  page.clock.advance(30000);
  assert.equal(api.view().stopped, false);
  send({});
  assert.equal(api.view().stopped, false);
  assert.match(api.card.ft.textContent, /^自动同步/);
  // Without a push the grace period ends and the stopped state shows as usual.
  page.clock.jump(10 * 60 * 1000);
  page.clock.advance(1000);
  assert.equal(api.view().stopped, false);
  page.clock.advance(api.GRACE_MS);
  assert.equal(api.view().stopped, true);
});

// ───────────────────────── announcements and motion ─────────────────────────
test('the live region speaks only when a window crosses into a new state', () => {
  const { page, api, send } = setup();
  const said = () => { page.clock.advance(50); return api.live.textContent; };
  send({ used5: 80 });
  assert.equal(said(), '5 小时额度剩余 20%，已低于 25%');
  assert.ok(api.items[0].el.querySelector('.ring').classList.contains('pulse'), 'entering warn pulses once');
  api.live.textContent = '';
  send({ used5: 81 });
  assert.equal(said(), '', 'the same level is announced only once');
  send({ used5: 92 });
  assert.equal(said(), '5 小时额度告急，剩余 8%');
  send({ used5: 100, reset5: 72 * 60 });
  assert.equal(said(), '5 小时额度已用完，1 小时 12 分钟后恢复');
  send({ used5: 0, reset5: 5 * HOUR });
  assert.equal(said(), '5 小时额度已重置');
  api.live.textContent = '';
  page.clock.advance(125000);
  assert.equal(said(), '同步程序已停止');
});

test('the sidebar redraws on the minute, not every second', () => {
  const { page, api } = setup({ data: { reset5: 2 * HOUR + 10 * 60 + 30 } });
  const cd = api.items[0].el.querySelector('.cd');
  assert.equal(cd.textContent, '2:10');
  let writes = 0;
  const desc = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(Object.getPrototypeOf(cd)), 'textContent');
  Object.defineProperty(cd, 'textContent', { get() { return desc.get.call(this); }, set(v) { writes++; desc.set.call(this, v); } });
  page.clock.advance(29000);
  assert.equal(writes, 0);
  page.clock.advance(2000);
  assert.equal(cd.textContent, '2:09');
  assert.equal(writes, 1);
});

// ───────────────────────── today tokens (low-frequency refresh) ─────────────────────────
test('the today block asks for stats at most every five minutes and never while hidden', () => {
  const { page, api, send } = setup({ push: false });
  send({ scannedAgo: 6 * 60000 });
  assert.equal(api.tier, 'L');
  assert.ok(api.items.some((it) => it.key === 'today'));
  assert.equal(page.win.calls.insights, 1);
  page.clock.advance(60000);
  send({ scannedAgo: 7 * 60000 });
  assert.equal(page.win.calls.insights, 1, 'throttled');
  page.clock.advance(api.TODAY_MS);
  assert.equal(page.win.calls.insights, 2);
  page.doc.hidden = true;
  page.clock.advance(api.TODAY_MS + 1000);
  assert.equal(page.win.calls.insights, 2, 'paused while hidden');
});

test('no stats request when the today block is not rendered or is turned off', () => {
  const medium = setup({ height: 740, data: { scannedAgo: 6 * 60000 } });
  assert.equal(medium.api.tier, 'M');
  assert.equal(medium.page.win.calls.insights, 0);
  const off = setup({ stored: { 'sidequota:today': 'off' }, data: { scannedAgo: 6 * 60000 } });
  assert.ok(!off.api.items.some((it) => it.key === 'today'));
  assert.equal(off.page.win.calls.insights, 0);
});

test('the today block shows compact tokens and a seven-bar trend', () => {
  const { api } = setup();
  const today = itemEl(api, 'today');
  assert.equal(today.querySelector('.tv').textContent, '1.2M');
  assert.equal(today.querySelectorAll('.spark rect').length, 7);
  assert.match(today.getAttribute('aria-label'), /1,210,000/);
});

// ───────────────────────── details card ─────────────────────────
function openWithPop(api, zoom = 1) {
  api.pop.__rect = () => ({ width: (parseFloat(api.pop.style.width) || 260) * zoom, height: 280 * zoom });
}

test('opening details promotes the card to the top layer beside the rail', () => {
  const { api } = setup();
  openWithPop(api);
  api.togglePop(true);
  assert.equal(api.pop.hidden, false);
  assert.equal(api.pop._popoverOpen, true);
  assert.equal(api.pop.style.left, '62px');
  assert.equal(api.pop.getAttribute('role'), 'dialog');
  assert.equal(api.pop.getAttribute('aria-modal'), 'false');
  assert.equal(api.pop.getAttribute('aria-label'), '剩余额度');
});

test('closing details removes it from the top layer and reopening works', () => {
  const { api } = setup();
  api.togglePop(true);
  api.togglePop(false);
  assert.equal(api.pop.hidden, true);
  assert.equal(api.pop._popoverOpen, false);
  api.togglePop(true);
  assert.equal(api.pop._popoverOpen, true);
});

test('outside click and Escape close the card; clicks inside do not', () => {
  const { page, api } = setup();
  api.togglePop(true);
  page.click(api.card.body);
  assert.equal(api.pop._popoverOpen, true);
  page.click(page.top.children[0]);
  assert.equal(api.pop._popoverOpen, false);
  api.togglePop(true);
  const e = page.key(page.top.children[0], 'Escape');
  assert.equal(api.pop._popoverOpen, false);
  assert.equal(e.defaultPrevented, false, 'Escape aimed at Codex is not swallowed');
});

test('Escape inside the card closes it and returns focus to the block that opened it', () => {
  const { page, api } = setup();
  const weekly = itemEl(api, 'm10080');
  page.click(weekly);
  assert.equal(api.popOpen, true);
  assert.equal(weekly.getAttribute('aria-expanded'), 'true');
  same(api.root.activeElement, api.card.tabQuota, 'focus moves to the current tab');
  const e = page.key(api.card.tabQuota, 'Escape');
  assert.equal(e.defaultPrevented, true);
  assert.equal(api.popOpen, false);
  same(api.root.activeElement, weekly);
  assert.equal(weekly.getAttribute('tabindex'), '0');
  assert.equal(weekly.getAttribute('aria-expanded'), 'false');
  // The close button also returns focus; clicking the same block again closes the card.
  page.click(weekly);
  page.click(api.card.close);
  same(api.root.activeElement, weekly);
  page.click(weekly);
  page.click(weekly);
  assert.equal(api.popOpen, false);
});

test('clicking the today block opens usage statistics for today', () => {
  const { page, api } = setup();
  page.click(itemEl(api, 'today'));
  assert.equal(api.activeTab, 'insights');
  assert.equal(api.card.insights.hidden, false);
  assert.equal(api.card.insights.querySelector('[aria-checked="true"]').dataset.period, 'day');
});

test('tabs switch with arrow keys and Home/End', () => {
  const { page, api } = setup();
  page.click(itemEl(api, 'm300'));
  page.key(api.card.tabQuota, 'ArrowRight');
  assert.equal(api.activeTab, 'insights');
  same(api.root.activeElement, api.card.tabInsights);
  page.key(api.card.tabInsights, 'Home');
  assert.equal(api.activeTab, 'quota');
  page.key(api.card.tabQuota, 'End');
  assert.equal(api.activeTab, 'insights');
  assert.equal(api.pop.getAttribute('aria-label'), '用量洞察');
});

test('remount after native popover dismissal lets the first click reopen details', () => {
  const { api } = setup();
  api.togglePop(true);
  api.host.remove();
  api.pop._popoverOpen = false; // browsers drop a detached popover from the top layer
  api.ensureMounted();
  api.togglePop();
  assert.equal(api.pop.hidden, false);
  assert.equal(api.pop._popoverOpen, true);
});

test('details align vertically to the block that opened them and clamp within the viewport', () => {
  const { api } = setup();
  openWithPop(api);
  // Rail model at 900px: the dock spans 535–816.
  api.togglePop(true, { dataset: { key: 'm300' }, getBoundingClientRect: () => ({ top: 560, bottom: 620, height: 60 }) });
  assert.equal(api.pop.style.top, '450px');
  assert.equal(api.pop.style.left, '62px');
  api.togglePop(false);
  api.togglePop(true);
  assert.equal(api.pop.style.top, '536px', 'keyboard opening without a source aligns to the rail centre');
  api.togglePop(false);
  api.togglePop(true, { dataset: { key: 'today' }, getBoundingClientRect: () => ({ top: 800, bottom: 816, height: 16 }) });
  assert.equal(api.pop.style.top, '612px');
});

for (const [zoom, source, top, left] of [[0.9, { top: 504, height: 54 }, '450px', '63px'], [1.25, { top: 700, height: 75 }, '434px', '60px']]) {
  test(`card coordinates compensate for ancestor zoom ${zoom}`, () => {
    const { api } = setup({ scale: zoom });
    assert.equal(api.tier, 'L', 'tier selection works in unscaled pixels');
    openWithPop(api, zoom);
    api.togglePop(true, { dataset: { key: 'm300' }, getBoundingClientRect: () => ({ ...source, bottom: source.top + source.height }) });
    assert.equal(api.pop.style.top, top);
    assert.equal(api.pop.style.left, left);
  });
}

test('collapsed sidebar uses the 260px fallback width', () => {
  const { api } = setup();
  api.togglePop(true);
  assert.equal(api.pop.style.width, '260px');
});

for (const [width, expected] of [[220, 220], [240, 240], [300, 300], [420, 340]]) {
  test(`card follows an expanded sidebar width of ${width} up to 340px`, () => {
    const { api } = setup({ width });
    assert.equal(api.form, 'side');
    api.togglePop(true);
    assert.equal(api.pop.style.width, `${expected}px`);
  });
}

function addPanel(page, tag, width) {
  const panel = page.doc.createElement(tag);
  panel.__rect = () => ({ top: 0, left: 52, width: typeof width === 'function' ? width() : width, height: 900 });
  page.rail.after(panel);
  return panel;
}

test('a narrow icon rail uses its adjacent conversation panel rather than the main content', () => {
  const page = createPage();
  railLayout(page);
  addPanel(page, 'aside', 308);
  page.app.querySelector('main').__rect = { top: 0, left: 360, width: 1000, height: 900 };
  const api = loadWidget(page);
  api.togglePop(true);
  assert.equal(api.pop.style.width, '308px');
});

test('a narrow semantic main beside the icon rail is not treated as a sidebar', () => {
  const page = createPage();
  railLayout(page);
  page.app.querySelector('main').__rect = { top: 0, left: 52, width: 308, height: 900 };
  const api = loadWidget(page);
  api.togglePop(true);
  assert.equal(api.pop.style.width, '260px');
});

test('a hidden sibling stays observed until detached so it can restore the card width', () => {
  const page = createPage();
  railLayout(page);
  let width = 308;
  const panel = addPanel(page, 'div', () => width);
  const api = loadWidget(page);
  assert.ok(page.observed.has(panel));
  width = 0;
  api.togglePop(true);
  assert.equal(api.pop.style.width, '260px');
  assert.ok(page.observed.has(panel), 'a hidden sidebar must still notify when it becomes visible');
  width = 240;
  api.togglePop(true);
  assert.equal(api.pop.style.width, '240px');
  panel.remove();
  api.togglePop(true);
  assert.ok(!page.observed.has(panel), 'a detached sidebar is released');
});

test('the quota page shows both countdown and reset time, plus a pace line', () => {
  const { page, api, send } = setup();
  // 5-hour window: 2h50m of 5h elapsed (57%), 80% used → running hot.
  send({ used5: 80 });
  page.click(itemEl(api, 'm300'));
  const block = api.card.body.querySelector('[data-key="m300"]');
  assert.equal(block.querySelector('.big').firstChild.textContent, '20%');
  assert.match(block.querySelector('.crow').textContent, /距重置 02:(10:00|09:5\d)/);
  assert.match(block.querySelector('.crow').textContent, /今天 \d\d:\d\d|明天 \d\d:\d\d/);
  const pace = block.querySelector('.pace');
  assert.equal(pace.hidden, false);
  assert.ok(pace.classList.contains('hot'));
  assert.match(pace.textContent, /^节奏偏快 · 按当前速度约 \d+分后用完$/);
  assert.equal(block.querySelector('.cbar s').hidden, false, 'the bar carries the pace tick');
  const weekly = api.card.body.querySelector('[data-key="m10080"] .pace');
  assert.equal(weekly.textContent, '节奏正常 · 按当前速度可用到重置');
});

test('the refresh button asks the helper once and spins until data arrives', () => {
  const { page, api, send } = setup();
  api.openCard(null, null, 'quota');
  page.click(api.card.rf);
  assert.equal(page.win.calls.refresh, 1);
  assert.equal(api.card.rf.hasAttribute('data-busy'), true);
  assert.equal(api.card.rf.disabled, true);
  page.click(api.card.rf);
  assert.equal(page.win.calls.refresh, 1, 'no second request while refreshing');
  send({});
  assert.equal(api.card.rf.hasAttribute('data-busy'), false);
  assert.equal(api.card.rf.getAttribute('aria-label'), '刷新');
});

// ───────────────────────── settings ─────────────────────────
test('settings change style, sidebar time, pace and language and persist them', () => {
  const { page, api } = setup();
  page.click(itemEl(api, 'm300'));
  page.click(api.card.gear);
  assert.equal(api.popView, 'settings');
  assert.equal(api.card.settings.hidden, false);
  assert.equal(api.card.quota.hidden, true);
  assert.equal(api.root.activeElement.getAttribute('aria-checked'), 'true', 'focus lands on the checked option');
  const radio = (pref, value) => api.card.settings.querySelector(`[data-pref="${pref}"][data-value="${value}"]`);
  page.click(radio('style', 'hourglass'));
  assert.equal(api.prefs.style, 'hourglass');
  assert.equal(page.store.get('sidequota:style'), 'hourglass');
  assert.ok(api.dock.querySelector('.ico-hourglass'));
  assert.equal(radio('style', 'hourglass').getAttribute('aria-checked'), 'true');
  page.key(radio('style', 'hourglass'), 'ArrowRight');
  assert.equal(api.prefs.style, 'coffee', 'arrow keys move within the radio group');
  assert.equal(api.root.activeElement, radio('style', 'coffee'));
  page.click(radio('time', 'deadline'));
  assert.equal(page.store.get('sidequota:time'), 'deadline');
  assert.ok(texts(api.dock, '.lbl').includes('续杯时间'));
  page.click(api.card.settings.querySelector('[data-pref="pace"]'));
  assert.equal(page.store.get('sidequota:pace'), 'off');
  page.click(radio('lang', 'en'));
  assert.equal(page.store.get('sidequota:lang'), 'en');
  assert.equal(api.locale, 'en');
  assert.equal(api.card.tabQuota.textContent, 'Limits');
  assert.equal(api.dock.getAttribute('aria-label'), 'SideQuota usage');
  assert.match(api.card.settings.querySelector('.about').textContent, /^SideQuota 1\.0\.0-test · Unofficial · Data stays on this Mac$/);
  page.click(api.card.back);
  assert.equal(api.popView, 'quota');
  same(api.root.activeElement, api.card.tabQuota);
});

test('the compact density setting caps the narrow rail at the S tier', () => {
  const { api } = setup({ stored: { 'sidequota:density': 'compact' } });
  assert.equal(api.tier, 'S');
});

// ───────────────────────── expanded sidebar form ─────────────────────────
for (const [height, density, cls] of [[800, 'full', '.xbar'], [640, 'compact', '.xr.c'], [520, 'min', '.xmin']]) {
  test(`an expanded sidebar ${height}px tall uses the ${density} row density`, () => {
    const { api } = setup({ width: 260, height });
    assert.equal(api.form, 'side');
    assert.equal(api.density, density);
    assert.ok(api.dock.querySelector(cls));
    assert.ok(api.dock.classList.contains('side'));
    assert.equal(api.items.some((it) => it.key === 'today'), density === 'full');
  });
}

test('expanded rows read "72% · 2:10后重置" and English rows drop the verb', () => {
  const zh = setup({ width: 260, height: 800 });
  const row = zh.api.items[0].el;
  assert.equal(row.querySelector('.xn').textContent, '5 小时');
  assert.equal(row.querySelector('.xp').textContent, '72%');
  assert.equal(row.querySelector('.xt').textContent, '· 2:10后重置');
  const en = setup({ width: 260, height: 800, config: { locale: 'en' } });
  assert.equal(en.api.items[0].el.querySelector('.xn').textContent, '5-hour');
  assert.equal(en.api.items[0].el.querySelector('.xt').textContent, '· in 2:10');
});

// ───────────────────────── safety ─────────────────────────
test('strings from the payload never become markup', () => {
  const evil = '<img src=x onerror=alert(1)><script>alert(2)</script>';
  const { page, api, send } = setup({ push: false });
  const s = page.clock.now() / 1000;
  const windows = [{ label: evil, usedPercent: 10, resetsAt: s + HOUR }, { label: evil, usedPercent: 20, resetsAt: s + 2 * HOUR }];
  send({ windows, syncedAt: page.clock.now(), error: evil, source: evil, insights: null });
  page.click(api.items[0].el);
  assert.equal(api.root.querySelectorAll('img, script').length, 0);
  api.closeCard();
  send({ windows, syncedAt: page.clock.now(), error: null, source: 'app-server', insights: null });
  page.click(api.items[0].el);
  assert.ok(api.card.body.textContent.includes('<img'));
  api.showTip(api.items[1].el);
  assert.equal(api.tip.hidden, true, 'no tooltip while the card is open');
  api.closeCard();
  api.showTip(api.items[1].el);
  assert.equal(api.tip.hidden, false);
  assert.ok(api.tip.textContent.includes('<img'));
  assert.equal(api.root.querySelectorAll('img, script').length, 0);
  assert.ok(api.dock.textContent.includes('<img'), 'the label is shown as text');
});

test('page scripts make no network requests and only assign static templates to innerHTML', () => {
  for (const file of ['widget.js', 'widgetStrings.js', 'insightsView.js']) {
    const src = fs.readFileSync(new URL(`../src/${file}`, import.meta.url), 'utf8').replaceAll('http://www.w3.org/2000/svg', 'svg-namespace');
    for (const banned of ['fetch(', 'XMLHttpRequest', 'WebSocket', 'EventSource', 'sendBeacon', 'new Image', 'import(', 'http://', 'https://']) {
      assert.ok(!src.includes(banned), `${file} must not contain ${banned}`);
    }
  }
  const widget = fs.readFileSync(new URL('../src/widget.js', import.meta.url), 'utf8');
  const sinks = [...widget.matchAll(/\.innerHTML\s*=\s*([^;]+);/g)].map((m) => m[1].trim());
  assert.ok(sinks.length > 0);
  for (const rhs of sinks) assert.match(rhs, /^(iconMarkup\(|TILE\[k\]|markup$|`<svg)/, `unexpected innerHTML source: ${rhs}`);
  for (const call of widget.matchAll(/iconButton\('[\w-]+'(?:,\s*([^)]+))?\)/g)) if (call[1]) assert.match(call[1], /^(GEAR|REFRESH)$/);
});

test('Escape and outside clicks are ignored while the card is closed', () => {
  const { page, api } = setup();
  const e = page.key(page.top.children[0], 'Escape');
  assert.equal(e.defaultPrevented, false);
  assert.equal(api.popOpen, false);
  const click = new FakeEvent('click', { bubbles: true });
  page.top.children[0].dispatchEvent(click);
  assert.equal(api.popOpen, false);
});

// ───────────────────────── mounting, theme, language purity ─────────────────────────
test('without a mount point the widget stays out, throws nothing, and retries at most once a second', () => {
  const page = createPage();
  railLayout(page);
  page.usage.setAttribute('aria-label', 'Something else');
  const api = loadWidget(page, { mount: { anchorSelectors: ['button[aria-label="用量"]', 'button[aria-label=', 'button[aria-label="Usage"]'], levelsUp: 1, position: 'before' } });
  const sq = page.win.__sidequota;
  // REG-27: the invalid selector is skipped and reported.
  assert.deepEqual(JSON.parse(JSON.stringify(sq.status())), { mounted: false, anchorFound: false, hasData: false, shown: false, tier: null, invalidSelectors: 1 });
  sq.update(payload(page.clock.now()));
  assert.equal(page.doc.querySelector('[data-sidequota]'), null);
  let lookups = 0;
  const original = page.doc.querySelector.bind(page.doc);
  page.doc.querySelector = (sel) => { if (/aria-label/.test(sel)) lookups++; return original(sel); };
  for (let i = 0; i < 50; i++) { page.mutate(); page.clock.advance(10); }
  page.clock.advance(1000);
  assert.ok(lookups <= 2 * 3, `lookups during streaming: ${lookups}`);
  // The anchor appears (e.g. Codex finished rendering): the widget mounts with the data it already has.
  page.usage.setAttribute('aria-label', '用量');
  page.mutate();
  page.clock.advance(1100);
  assert.equal(sq.status().mounted, true);
  assert.equal(sq.status().shown, true);
  assert.equal(api.items.length > 0, true);
});

test('the widget follows the Codex theme from the page text color', () => {
  const light = createPage({ color: 'rgb(30, 30, 30)' });
  railLayout(light);
  assert.equal(loadWidget(light).host.getAttribute('data-theme'), 'light');
  const dark = createPage({ color: 'rgb(230, 233, 231)' });
  railLayout(dark);
  assert.equal(loadWidget(dark).host.getAttribute('data-theme'), 'dark');
});

test('re-injecting identical code keeps the widget; changed code replaces it', () => {
  const page = createPage();
  railLayout(page);
  const api = loadWidget(page);
  const first = api.host;
  loadWidget(page);
  assert.equal(page.doc.querySelectorAll('[data-sidequota]').length, 1);
  assert.ok(page.doc.querySelector('[data-sidequota]') === first, 'same version and source: no remount');
  assert.ok(first.isConnected);
  const src = fs.readFileSync(new URL('../src/widget.js', import.meta.url), 'utf8').replace("'use strict';", "'use strict'; // changed");
  page.load([{ name: 'widget.js', source: src }]);
  const hosts = page.doc.querySelectorAll('[data-sidequota]');
  assert.equal(hosts.length, 1);
  assert.ok(hosts[0] !== first, 'same version but different code: the old widget is replaced');
  assert.equal(first.isConnected, false);
});

test('in English every visible text, label and tooltip is free of Chinese characters', () => {
  const CJK = /[㐀-鿿＀-￯]/;
  const scan = (root, where) => {
    const walk = (node) => {
      if (node.nodeType === 3) assert.ok(!CJK.test(node.data), `${where}: text "${node.data}"`);
      if (node.nodeType !== 1) return;
      if (node.localName === 'style' || node.getAttribute('lang') === 'zh-CN') return; // the "简体中文" option names itself
      for (const attr of ['aria-label', 'title', 'data-aria']) { const v = node.getAttribute(attr); if (v) assert.ok(!CJK.test(v), `${where}: ${attr} "${v}"`); }
      node.childNodes.forEach(walk);
    };
    root.childNodes.forEach(walk);
  };
  const scenes = {
    normal: {}, warn: { used5: 80 }, danger: { used5: 95 }, usedUp: { used5: 100 }, resetting: { reset5: -2 }, failed: { error: 'x' }, stale: { syncedAgo: 700000 },
    weekly: { windows: 'weekly' }, unlimited: { windows: [] }, failedNoData: { windows: [], syncedAgo: null, error: 'x' }, loading: { windows: [], syncedAgo: null },
  };
  for (const [name, opts] of Object.entries(scenes)) {
    for (const [width, height] of [[52, 1000], [52, 760], [52, 700], [52, 620], [260, 800], [260, 640], [260, 520]]) {
      const { page, api, send } = setup({ width, height, config: { locale: 'en' }, push: false });
      const now = page.clock.now();
      const o = { ...opts };
      if (o.windows === 'weekly') o.windows = [{ label: '每周', usedPercent: 40, windowMinutes: 10080, resetsAt: now / 1000 + 90000 }];
      if (o.windows) { send({ ...payload(now, o), windows: o.windows }); } else send(o);
      api.showTip(api.items[0] ? api.items[0].el : null);
      scan(api.root, `${name} ${width}x${height} ${api.form}/${api.tier || api.density}`);
      api.openCard(api.items[0] ? api.items[0].el : null, null, 'quota');
      scan(api.root, `${name} quota card`);
      api.openCard(null, null, 'insights');
      scan(api.root, `${name} usage card`);
      page.click(api.card.gear);
      scan(api.root, `${name} settings`);
    }
  }
  const { page, api } = setup({ config: { locale: 'en' } });
  page.clock.advance(130000);
  scan(api.root, 'stopped');
});
