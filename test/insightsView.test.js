import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';

const context = vm.createContext({ window: {} });
vm.runInContext(fs.readFileSync(new URL('../src/insightsView.js', import.meta.url), 'utf8'), context);
const compact = context.window.__codexUsageCreateInsights.formatTokens;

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

const heatmap = context.window.__codexUsageCreateInsights.heatmapData;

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
