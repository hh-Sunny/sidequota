// 浏览器端本地快照视图；动态名称只通过 textContent 写入。
window.__codexUsageCreateInsights = (() => {
  const exact = (n) => typeof n === 'number' && Number.isFinite(n) && n >= 0 ? n.toLocaleString('zh-CN', { maximumFractionDigits: 0 }) : '—';
  const formatTokens = (n) => {
    if (typeof n !== 'number' || !Number.isFinite(n) || n < 0) return '—';
    return new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 }).format(n);
  };
  const shiftDate = (date, offset) => new Date(Date.parse(`${date}T12:00:00Z`) + offset * 86400000).toISOString().slice(0, 10);
  const heatmapData = (daily, partial = false, requestedLimit = 90, fillWindow = false) => {
    const limit = Number.isInteger(requestedLimit) && requestedLimit > 0 ? Math.min(90, requestedLimit) : 90;
    const validDate = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && Number.isFinite(Date.parse(`${s}T12:00:00Z`)) && shiftDate(s, 0) === s;
    const items = (Array.isArray(daily) ? daily : []).filter(d => d && validDate(d.date)).sort((a, b) => a.date.localeCompare(b.date)).slice(-limit);
    if (!items.length) return { cells: [], months: [], weeks: 0, start: null, end: null };
    const end = items.at(-1).date;
    const start = !fillWindow && items[0].date > shiftDate(end, 1 - limit) ? items[0].date : shiftDate(end, 1 - limit);
    const values = new Map(items.map(d => [d.date, typeof d.totalTokens === 'number' && Number.isFinite(d.totalTokens) && d.totalTokens >= 0 ? d.totalTokens : null]));
    const max = Math.max(1, ...items.map(d => Number(d.totalTokens) || 0));
    const offset = (new Date(`${start}T12:00:00Z`).getUTCDay() + 6) % 7;
    const days = Math.round((Date.parse(`${end}T12:00:00Z`) - Date.parse(`${start}T12:00:00Z`)) / 86400000) + 1;
    const weeks = Math.ceil((days + offset) / 7), cells = [], months = [];
    let priorMonth = null;
    for (let i = 0; i < weeks * 7; i++) {
      const date = shiftDate(start, i - offset), outside = date < start || date > end;
      const recorded = values.has(date) ? values.get(date) : null;
      const value = outside || recorded === null || (partial && recorded === 0) ? null : recorded;
      const level = outside ? 'outside' : value === null ? 'unknown' : value === 0 ? 0 : Math.min(4, Math.ceil(value / max * 4));
      cells.push({ date, value, level, outside });
      if (!outside && date.slice(0, 7) !== priorMonth) {
        const column = Math.floor(i / 7);
        if (!months.length || column - months.at(-1).column >= 2) months.push({ label: `${Number(date.slice(5, 7))}月`, column });
        priorMonth = date.slice(0, 7);
      }
    }
    return { cells, months, weeks, start, end };
  };
  const money = (n) => typeof n === 'number' && Number.isFinite(n) ? `$${n.toFixed(n < 1 ? 4 : 2)}` : '未定价';
  const node = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
  const create = (container, { onRequest = () => {}, onResize = () => {}, refreshMs = 30000 } = {}) => {
    const interval = Number.isFinite(refreshMs) && refreshMs >= 30000 && refreshMs <= 2147483647 ? refreshMs : 30000;
    const cadence = `${Math.round(interval / 1000)}秒`;
    let snapshot = null, lastGood = null, signature = null, period = 'week', active = false, timer = null, destroyed = false;
    const periods = { day: '今天', week: '近7天', month: '近30天', all: '全部' };
    container.innerHTML = `<style>
      .insights-pane{display:flex;flex-direction:column;min-height:0;flex:1 1 auto}.iu-content{min-height:0;overflow:auto;flex:0 1 auto}.iu-periods,.iu-meta,.iu-announcement,.iu-footer{flex-shrink:0}
      .iu-periods{display:flex;gap:4px;margin-bottom:6px}.iu-periods button,.iu-refresh{font:inherit;font-size:11px;border:1px solid var(--cardborder);border-radius:6px;background:transparent;color:var(--fg);padding:4px 7px;cursor:pointer}.iu-periods button{flex:1;padding:4px 0}.iu-periods .selected{border-color:var(--ok);color:var(--ok);background:var(--btnhover)}
      .iu-meta,.iu-price,.iu-quality,.iu-footer{font-size:10px;line-height:1.45;color:var(--muted)}.iu-meta{margin-bottom:5px}.iu-announcement{font-size:10px;color:var(--warn);line-height:1.4}.iu-announcement:empty{display:none}.iu-status{font-size:12px;color:var(--muted);padding:16px 0;line-height:1.5}
      .iu-summary{display:flex;align-items:baseline;gap:7px;margin:2px 0 1px}.iu-summary strong{font-size:27px;line-height:1.15;font-weight:650;font-variant-numeric:tabular-nums}.iu-summary span{font-size:11px;color:var(--muted)}.iu-price{min-height:14px}
      .iu-chart{display:flex;align-items:flex-end;height:40px;gap:3px;margin:10px 0 3px}.iu-chart i{display:block;flex:1;min-width:1px;background:var(--ok);border-radius:2px 2px 0 0}.iu-chart-caption{display:flex;justify-content:space-between;gap:8px;color:var(--muted);font-size:9px;margin-bottom:10px}
      .iu-heat-months{display:grid;grid-auto-columns:var(--iu-cell,8px);grid-auto-flow:column;gap:2px;height:10px;font-size:8px;color:var(--muted);margin-top:5px}.iu-heat-months span{white-space:nowrap}.iu-heatmap{display:grid;grid-template-rows:repeat(7,var(--iu-cell,8px));grid-auto-columns:var(--iu-cell,8px);grid-auto-flow:column;gap:var(--iu-gap,2px);margin:4px 0}.iu-heatmap[data-month]{grid-template-columns:repeat(7,var(--iu-cell,14px));grid-template-rows:none;grid-auto-rows:var(--iu-cell,14px);grid-auto-flow:row}.iu-cell{width:var(--iu-cell,8px);height:var(--iu-cell,8px);border-radius:2px;background:var(--track);display:block}.iu-cell[data-outside]{visibility:hidden}.iu-cell[data-level="1"]{background:color-mix(in srgb,var(--ok) 25%,var(--card))}.iu-cell[data-level="2"]{background:color-mix(in srgb,var(--ok) 45%,var(--card))}.iu-cell[data-level="3"]{background:color-mix(in srgb,var(--ok) 70%,var(--card))}.iu-cell[data-level="4"]{background:var(--ok)}.iu-cell[data-level="unknown"]{background:repeating-linear-gradient(135deg,var(--card) 0 2px,var(--track) 2px 4px);outline:1px solid var(--line);outline-offset:-1px}.iu-heat-caption{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:5px;font-size:9px;color:var(--muted);margin-bottom:5px}.iu-heat-legend{display:flex;gap:3px;align-items:center;white-space:nowrap}.iu-heat-legend .iu-cell{width:7px;height:7px}.iu-remaining{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:baseline;gap:8px}.iu-unassigned{font-size:10px;color:var(--muted);margin:3px 0;cursor:help}.iu-unassigned strong{color:var(--fg);font-weight:600}
      .iu-models-title{display:flex;justify-content:space-between;gap:8px;font-size:10px;color:var(--muted);margin-bottom:2px}.iu-row{padding:4px 0}.iu-row-head{display:flex;justify-content:space-between;gap:9px;font-size:11px}.iu-name{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0;flex:1}.iu-count{white-space:nowrap;font-variant-numeric:tabular-nums;font-weight:600}.iu-track{height:3px;border-radius:2px;background:var(--track);margin-top:3px;overflow:hidden}.iu-fill{display:block;height:100%;background:var(--ok)}.iu-other{font-size:10px;color:var(--muted);margin:3px 0}
      .iu-quality{margin-top:6px}.iu-footer{display:flex;justify-content:space-between;gap:6px;align-items:center;border-top:1px solid var(--line);padding-top:6px;margin-top:6px}.iu-refresh:disabled{opacity:.5;cursor:default}
    </style><div class="iu-periods" role="group" aria-label="统计周期"></div><div class="iu-meta">本机日志 · 尚未扫描</div><div class="iu-announcement" role="status" aria-live="polite"></div><div class="iu-content"></div><div class="iu-footer"><span class="iu-cadence"></span><button type="button" class="iu-refresh">刷新</button></div>`;
    const toolbar = container.querySelector('.iu-periods'), refresh = container.querySelector('.iu-refresh');
    refresh.title = `两次扫描至少间隔${cadence}；仅统计已落盘日志，以扫描时间为准`;
    container.querySelector('.iu-cadence').textContent = `可见时约${cadence}更新`;
    for (const [key, label] of Object.entries(periods)) {
      const b = node('button', '', label); b.type = 'button'; b.dataset.period = key;
      b.addEventListener('click', (e) => { e.stopPropagation(); period = key; render(); }); toolbar.append(b);
    }
    refresh.addEventListener('click', (e) => { e.stopPropagation(); request(); });
    function request() { if (!destroyed && active && !document.hidden && snapshot?.status !== 'disabled' && snapshot?.status !== 'loading') onRequest(); }
    function stopTimer() { if (timer !== null) clearTimeout(timer); timer = null; }
    function startTimer() {
      if (timer !== null || !active || document.hidden || snapshot?.status === 'disabled' || snapshot?.status === 'loading') return;
      const age = snapshot?.scannedAt ? Math.max(0, Date.now() - snapshot.scannedAt) : 0;
      const wait = snapshot?.status === 'ready' && age < interval ? Math.max(1000, interval - age) : interval;
      timer = setTimeout(() => { timer = null; render(); request(); startTimer(); }, wait);
    }
    function requestIfDue() { if (!snapshot?.scannedAt || snapshot.status === 'error' || Date.now() - snapshot.scannedAt >= interval) request(); }
    function visibility() { if (document.hidden) stopTimer(); else if (active) { render(); requestIfDue(); startTimer(); } }
    document.addEventListener('visibilitychange', visibility);
    function render() {
      container.style.setProperty('--iu-cell', period === 'month' ? '14px' : '8px');
      container.style.setProperty('--iu-gap', period === 'month' ? '3px' : '2px');
      toolbar.querySelectorAll('button').forEach((b) => { const selected = b.dataset.period === period; b.classList.toggle('selected', selected); b.setAttribute('aria-pressed', String(selected)); });
      const status = snapshot?.status || 'idle', data = status === 'ready' ? snapshot : lastGood;
      refresh.disabled = status === 'loading' || status === 'disabled'; refresh.textContent = status === 'loading' ? '更新中…' : '刷新';
      const meta = container.querySelector('.iu-meta'), announcer = container.querySelector('.iu-announcement');
      const announcement = status === 'loading' ? (lastGood ? '更新中，暂显示上次结果' : '正在读取本机日志…') : status === 'error' && lastGood ? '更新失败，显示上次结果' : data?.scannedAt && Date.now() - data.scannedAt > interval * 2 ? '快照已过期，等待更新' : '';
      if (announcer.textContent !== announcement) announcer.textContent = announcement;
      const body = container.querySelector('.iu-content'); body.replaceChildren();
      if (!data?.ranges?.[period] || status === 'disabled') {
        meta.textContent = '本机日志 · 尚无可用快照';
        body.append(node('div', 'iu-status', { idle: '打开统计后读取本机记录', loading: '正在统计已落盘的记录…', error: '读取失败，请稍后刷新', disabled: '本地统计已关闭' }[status] || '统计暂不可用')); onResize(); return;
      }
      const range = data.ranges[period], totals = range.totals || {}, coverage = data.coverage || {};
      const scanned = data.scannedAt ? new Date(data.scannedAt) : null;
      const stamp = scanned ? scanned.toLocaleTimeString('zh-CN', { hour12: false }) : '未知时间';
      meta.textContent = `本机日志 · 截至 ${stamp}${coverage.partial ? ' · 部分记录' : ''}`;
      meta.title = `${range.start || '已扫描起点'} 至 ${range.end || '今天'} · ${data.timeZone || '本地时区'}；扫描时间 ${scanned ? scanned.toLocaleString('zh-CN') : '未知'}。仅统计已落盘日志，并非逐秒实时或完整账号账单。`;
      const summary = node('div', 'iu-summary'); const value = node('strong', '', formatTokens(totals.totalTokens)); value.title = `${exact(totals.totalTokens)} Token`; value.setAttribute('aria-label', `${exact(totals.totalTokens)} Token`); summary.append(value, node('span', '', 'Token')); body.append(summary);
      const price = node('div', 'iu-price', Number.isFinite(totals.estimatedUsd) ? `估算 ${money(totals.estimatedUsd)} · ${totals.unpricedTokens > 0 ? '仅已定价部分 · ' : ''}非账单` : '费用未定价');
      price.title = `输入 ${exact(totals.inputTokens)} · 其中缓存 ${exact(totals.cachedInputTokens)} · 输出 ${exact(totals.outputTokens)}；使用本地配置费率估算，未定价 ${exact(totals.unpricedTokens)} Token。`; body.append(price);
      const allDaily = Array.isArray(range.daily) ? range.daily : [];
      if ((period === 'month' || period === 'all') && allDaily.length) {
        const heat = heatmapData(allDaily, !!coverage.partial, period === 'month' ? 30 : 90, period === 'all');
        if (heat.cells.length) {
        if (period === 'all') {
          const months = node('div', 'iu-heat-months'); months.style.gridTemplateColumns = `repeat(${heat.weeks}, var(--iu-cell,8px))`;
          for (const m of heat.months) { const label = node('span', '', m.label); label.style.gridColumn = String(m.column + 1); months.append(label); } body.append(months);
        }
        const grid = node('div', 'iu-heatmap'); if (period === 'month') grid.dataset.month = ''; grid.setAttribute('role', 'list'); grid.setAttribute('aria-label', `每日 Token 热力图，${heat.start}至${heat.end}；颜色深表示已观察到更多用量，条纹表示无法确认`);
        for (const d of heat.cells) {
          const square = node('i', 'iu-cell'); square.dataset.level = String(d.level);
          if (d.outside) { square.dataset.outside = ''; square.setAttribute('aria-hidden', 'true'); }
          else { square.title = d.value === null ? `${d.date} · 无可确认记录${coverage.partial ? '（扫描覆盖不完整）' : ''}` : `${d.date} · ${coverage.partial && d.value > 0 ? '已观察到 ' : ''}${exact(d.value)} Token${coverage.partial && d.value > 0 ? '（可能不完整）' : ''}`; square.setAttribute('role', 'listitem'); square.setAttribute('aria-label', square.title); }
          grid.append(square);
        }
        body.append(grid);
        const caption = node('div', 'iu-heat-caption'); caption.append(node('span', '', `${period === 'all' ? '近90天 · ' : ''}${heat.start.slice(5)}—${heat.end.slice(5)}`));
        const legend = node('span', 'iu-heat-legend'); legend.append(node('span', '', '少'));
        for (const level of [0, 1, 2, 3, 4]) { const swatch = node('i', 'iu-cell'); swatch.dataset.level = String(level); legend.append(swatch); }
        legend.append(node('span', '', '多')); if (heat.cells.some(d => d.level === 'unknown')) { const unknown = node('i', 'iu-cell'); unknown.dataset.level = 'unknown'; legend.append(unknown, node('span', '', '未确认')); }
        legend.setAttribute('aria-hidden', 'true'); caption.append(legend); body.append(caption);
        } else body.append(node('div', 'iu-quality', '暂无可用日期记录'));
      } else if (allDaily.length) {
        const daily = allDaily.slice(-7), chart = node('div', 'iu-chart'); chart.setAttribute('role', 'list'); chart.setAttribute('aria-label', '已扫描记录的每日 Token 趋势');
        const max = Math.max(1, ...daily.map(d => Number(d.totalTokens) || 0));
        for (const d of daily) { const bar = node('i'); bar.style.height = `${Number(d.totalTokens) > 0 ? Math.max(2, Math.min(100, d.totalTokens / max * 100)) : 0}%`; bar.title = `${d.date} · ${exact(d.totalTokens)} Token`; bar.setAttribute('role', 'listitem'); bar.setAttribute('aria-label', bar.title); chart.append(bar); }
        const caption = node('div', 'iu-chart-caption'); caption.append(node('span', '', daily[0].date.slice(5)), node('span', '', '每日趋势'), node('span', '', daily.at(-1).date.slice(5))); body.append(chart, caption);
      }
      const heading = node('div', 'iu-models-title'); heading.title = '按日志记录的配置模型归属；总量包含未展示的模型'; heading.append(node('span', '', '模型 Top 3'), node('span', '', '按 Token')); body.append(heading);
      const models = Array.isArray(range.models) ? range.models.filter(m => m.name !== 'Unknown').sort((a, b) => (b.totalTokens || 0) - (a.totalTokens || 0)).slice(0, 3) : [];
      let displayed = 0;
      for (const model of models) {
        const row = node('div', 'iu-row'), head = node('div', 'iu-row-head'); const name = node('span', 'iu-name', String(model.name || '未记录名称')); name.title = String(model.name || '未知模型'); const count = node('span', 'iu-count', formatTokens(model.totalTokens)); count.title = `${exact(model.totalTokens)} Token`; head.append(name, count); row.append(head);
        row.title = `${String(model.name || '未知模型')}：输入 ${exact(model.inputTokens)} · 其中缓存 ${exact(model.cachedInputTokens)} · 输出 ${exact(model.outputTokens)} · ${money(model.estimatedUsd)}`;
        const track = node('div', 'iu-track'), fill = node('i', 'iu-fill'); fill.style.width = `${Math.max(0, Math.min(100, (Number(model.totalTokens) || 0) / Math.max(1, Number(totals.totalTokens) || 0) * 100))}%`; track.append(fill); row.append(track); body.append(row); displayed += Number(model.totalTokens) || 0;
      }
      const unknownCount = Number.isFinite(totals.unknownModelTokens) ? totals.unknownModelTokens : Number(range.models?.find(m => m.name === 'Unknown')?.totalTokens) || 0;
      if (!models.length && !unknownCount) body.append(node('div', 'iu-status', '该周期暂无模型记录'));
      const remaining = node('div', 'iu-remaining');
      if (unknownCount > 0) {
        const unassigned = node('div', 'iu-unassigned', '归属未识别 '); unassigned.append(node('strong', '', formatTokens(unknownCount)), node('span', '', ' ⓘ'));
        unassigned.title = `这些 ${exact(unknownCount)} Token 来自本机 Codex 日志，但缺少可匹配的模型上下文（例如上下文在扫描范围外，或记录无法关联）。已计入总量，不代表额外模型，也不会猜分给某个模型。`;
        unassigned.setAttribute('aria-label', unassigned.title); remaining.append(unassigned);
      }
      const other = Number(totals.totalTokens) - displayed - unknownCount;
      if (other > 0) { const e = node('div', 'iu-other', `其他模型 ${formatTokens(other)}`); e.title = `${exact(other)} Token；总量始终包含前三之外的模型`; remaining.append(e); }
      if (remaining.childElementCount) body.append(remaining);
      const notes = [];
      if (coverage.legacyFallback) notes.push('含旧格式推算');
      if (notes.length) body.append(node('div', 'iu-quality', notes.join(' · ')));
      onResize();
    }
    render();
    return {
      update(value) { if (destroyed) return; const next = JSON.stringify(value || null); if (signature === next) return; signature = next; snapshot = value || null; if (snapshot?.status === 'ready') lastGood = snapshot; stopTimer(); if (active) { render(); startTimer(); } },
      activate() { if (destroyed) return; active = true; render(); requestIfDue(); startTimer(); },
      deactivate() { active = false; stopTimer(); },
      destroy() { destroyed = true; active = false; stopTimer(); document.removeEventListener('visibilitychange', visibility); },
    };
  };
  create.formatTokens = formatTokens;
  create.heatmapData = heatmapData;
  return create;
})();
