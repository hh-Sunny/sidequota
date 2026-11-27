import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';
import { createPage } from './page-harness.js';

// Node identity without a deep diff (DOM graphs are large).
const same = (a, b, msg = 'expected the same node') => assert.ok(a === b, msg);

const context = vm.createContext({ window: {} });
vm.runInContext(fs.readFileSync(new URL('../src/insightsView.js', import.meta.url), 'utf8'), context);
const compact = context.window.__sidequotaCreateInsights.formatTokens;

test('token display uses K M B without changing exact source values', () => {
  assert.equal(typeof compact, 'function');
  for (const [value, expected] of [[0, '0'], [999, '999'], [1000, '1K'], [12500, '12.5K'], [1410000, '1.4M'], [2100000000, '2.1B'], [999950, '1M']]) {
    assert.equal(compact(value), expected);
  }
});

test('missing or invalid token totals remain unavailable', () => {
  assert.equal(typeof compact, 'function');
  for (const value of [null, undefined, NaN, Infinity, -1, '1000']) assert.equal(compact(value), '—');
});

const heatmap = context.window.__sidequotaCreateInsights.heatmapData;

test('heatmap aligns Monday rows and keeps range padding separate from zero', () => {
  assert.equal(typeof heatmap, 'function');
  const result = heatmap([{date:'2026-11-01',totalTokens:0},{date:'2026-11-02',totalTokens:10},{date:'2026-11-03',totalTokens:40}], false, 30);
  assert.equal(result.cells.length, 14);
  assert.equal(result.cells[0].outside, true);
  assert.equal(result.cells[6].date, '2026-11-01');
  assert.equal(result.cells[6].level, 0);
  assert.equal(result.cells[7].level, 1);
  assert.equal(result.cells[8].level, 4);
});

test('partial heatmaps distinguish unobserved days from confirmed zero', () => {
  assert.equal(typeof heatmap, 'function');
  const result = heatmap([{date:'2026-11-02',totalTokens:0},{date:'2026-11-03',totalTokens:10},{date:'2026-11-04',totalTokens:null}], true, 30);
  assert.equal(result.cells[0].value, null);
  assert.equal(result.cells[0].level, 'unknown');
  assert.equal(result.cells[1].value, 10);
  assert.equal(result.cells[2].level, 'unknown');
});

test('heatmaps limit calendar history and do not shift ISO dates across DST', () => {
  assert.equal(typeof heatmap, 'function');
  const input=[{date:'2020-01-01',totalTokens:1},{date:'2026-11-01',totalTokens:2},{date:'2026-11-05',totalTokens:3}];
  const result=heatmap(input,false,90);
  assert.ok(result.cells.length<=98);
  assert.equal(result.end,'2026-11-05');
  assert.equal(result.cells.find(d=>d.date==='2026-11-01').value,2);
  assert.equal(input[0].date,'2020-01-01');
});

test('all-history heatmaps keep a 90-day window and mark dates before observed history as unknown', () => {
  const result=heatmap([{date:'2026-11-04',totalTokens:2},{date:'2026-11-05',totalTokens:3}],true,90,true);
  assert.equal(result.cells.filter(d=>!d.outside).length,90);
  assert.equal(result.start,'2026-08-08');
  assert.equal(result.cells.find(d=>d.date==='2026-08-08').level,'unknown');
  assert.equal(result.cells.filter(d=>d.value>0).length,2);
});

// ───────────────────────── rendered view ─────────────────────────
function snapshot(now, models) {
  const day = (o) => new Date(now + o * 86400000).toISOString().slice(0, 10);
  const daily = Array.from({ length: 30 }, (_, i) => ({ date: day(i - 29), totalTokens: 100000 * (1 + (i % 5)) }));
  const range = (n) => ({ start: daily.at(-n).date, end: daily.at(-1).date, daily: daily.slice(-n), models,
    totals: { totalTokens: 5000000, inputTokens: 4000000, cachedInputTokens: 2000000, outputTokens: 1000000, unknownModelTokens: 120000, unpricedTokens: 0, estimatedUsd: 12.5 } });
  return { status: 'ready', scannedAt: now - 5000, timeZone: 'UTC', coverage: { partial: false }, ranges: { day: range(1), week: range(7), month: range(30), all: range(30) }, error: null };
}
function view({ locale = 'en', models = [{ name: 'model-a', totalTokens: 3000000 }, { name: 'model-b', totalTokens: 1200000 }] } = {}) {
  const page = createPage();
  const win = page.load(['widgetStrings.js', 'insightsView.js']);
  const container = page.doc.createElement('section');
  page.doc.body.append(container);
  const requests = [];
  const L = win.__sidequotaStrings.create(locale);
  const v = win.__sidequotaCreateInsights(container, { onRequest: () => requests.push(page.clock.now()), i18n: L });
  v.update(snapshot(page.clock.now(), models));
  return { page, win, container, v, requests };
}

test('periods form a radio group that arrow keys and Home/End move through', () => {
  const { page, container, v } = view();
  v.activate();
  const group = container.querySelector('.iu-periods');
  assert.equal(group.getAttribute('role'), 'radiogroup');
  assert.equal(group.getAttribute('aria-label'), 'Period');
  const radios = group.querySelectorAll('button');
  assert.deepEqual([...radios].map((b) => b.textContent), ['Today', '7 days', '30 days', 'All']);
  assert.deepEqual([...radios].map((b) => b.getAttribute('role')), ['radio', 'radio', 'radio', 'radio']);
  assert.equal(v.period, 'week');
  assert.equal(radios[1].getAttribute('aria-checked'), 'true');
  assert.equal(radios[1].tabIndex, 0);
  page.key(radios[1], 'ArrowRight');
  assert.equal(v.period, 'month');
  same(page.doc._focused, radios[2]);
  page.key(radios[2], 'End');
  assert.equal(v.period, 'all');
  page.key(radios[3], 'ArrowRight');
  assert.equal(v.period, 'day', 'wraps around');
  page.key(radios[0], 'Home');
  assert.equal(v.period, 'day');
  v.select('week');
  assert.equal(container.querySelectorAll('.iu-chart i').length, 7);
  v.select('month');
  assert.ok(container.querySelectorAll('.iu-cell').length >= 30);
});

test('the footer carries the snapshot time and an icon refresh button', () => {
  const { page, container, v, requests } = view();
  v.activate();
  const meta = container.querySelector('.iu-footer .iu-meta');
  assert.match(meta.textContent, /^Local logs · as of .+ · Updates about every 30s$/);
  assert.match(meta.getAttribute('title'), /not a full account bill/);
  const refresh = container.querySelector('.iu-footer .iu-refresh');
  assert.ok(refresh.querySelector('svg'));
  assert.equal(refresh.getAttribute('aria-label'), 'Refresh');
  page.click(refresh);
  assert.equal(requests.length, 1);
  page.doc.hidden = true;
  page.click(refresh);
  assert.equal(requests.length, 1, 'no requests while the page is hidden');
});

test('switching language relabels the view', () => {
  const { container, v, win } = view();
  v.activate();
  v.setI18n(win.__sidequotaStrings.create('zh-CN'));
  assert.deepEqual([...container.querySelectorAll('.iu-periods button')].map((b) => b.textContent), ['今天', '近7天', '近30天', '全部']);
  assert.match(container.querySelector('.iu-meta').textContent, /^本机日志 · 截至/);
  assert.equal(container.querySelector('.iu-summary span').textContent, 'Token');
});

test('model names from local logs are shown as text, never as markup', () => {
  const evil = '<img src=x onerror=alert(1)>';
  const { container, v } = view({ models: [{ name: evil, totalTokens: 3000000 }, { name: '<script>alert(1)</script>', totalTokens: 100 }] });
  v.activate();
  assert.equal(container.querySelectorAll('img, script').length, 0);
  assert.equal(container.querySelector('.iu-name').textContent, evil);
  assert.match(container.querySelector('.iu-unassigned').textContent, /^Unattributed 120K/);
});

test('statistics text is never smaller than 10px', () => {
  const { container } = view();
  const css = container.querySelector('style').textContent;
  const sizes = [...css.matchAll(/font-size:\s*([\d.]+)px/g)].map((m) => Number(m[1]));
  assert.ok(sizes.length > 5);
  for (const size of sizes) assert.ok(size >= 10, `font-size ${size}px`);
  const widget = fs.readFileSync(new URL('../src/widget.js', import.meta.url), 'utf8');
  const card = widget.slice(widget.indexOf('/* 详情卡片 */'), widget.indexOf('@media (prefers-contrast'));
  for (const m of card.matchAll(/font-size:\s*([\d.]+)px/g)) assert.ok(Number(m[1]) >= 10, `card font-size ${m[1]}px`);
});

test('an inactive view does not poll; an active one asks once its snapshot is due', () => {
  const { page, v, requests } = view();
  page.clock.advance(120000);
  assert.equal(requests.length, 0);
  v.activate();
  assert.equal(requests.length, 1, 'the snapshot is older than the 30s cadence');
  v.deactivate();
  page.clock.advance(120000);
  assert.equal(requests.length, 1);
  v.destroy();
});

test('a partly visible first month gives its heatmap label to the next month', () => {
  const daily = Array.from({ length: 90 }, (_, i) => ({ date: new Date(Date.UTC(2026, 7, 30) + i * 86400000).toISOString().slice(0, 10), totalTokens: 1 }));
  const result = heatmap(daily, false, 90, true);
  assert.equal(result.start, '2026-08-30');
  assert.deepEqual([...result.months].map((m) => m.month), [9, 10, 11]);
  for (let i = 1; i < result.months.length; i++) assert.ok(result.months[i].column - result.months[i - 1].column >= 2);
});

test('I18N-07: heatmap month labels are English short names in English and "N月" in Chinese', () => {
  for (const [locale, pattern] of [['en', /^(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)$/], ['zh-CN', /^\d{1,2}月$/]]) {
    const { container, v } = view({ locale });
    v.activate();
    v.select('all');
    const labels = [...container.querySelectorAll('.iu-heat-months span')].map((s) => s.textContent);
    assert.ok(labels.length > 0, `${locale}: month labels rendered`);
    for (const l of labels) assert.match(l, pattern, `${locale}: ${l}`);
  }
});
