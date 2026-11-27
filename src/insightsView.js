// SideQuota 用量统计视图（浏览器端，渲染本机快照）。所有动态文本（模型名、日期、译文）只通过 textContent 写入。
window.__sidequotaCreateInsights = (() => {
  const strings = () => window.__sidequotaStrings;
  // 没有文案表时（例如单独加载本文件）退回到按键名显示，不影响纯函数
  const fallbackI18n = () => {
    const S = strings();
    if (S && typeof S.create === 'function') return S.create('zh-CN');
    const t = (k) => k;
    return { locale: 'zh-CN', t, parts: (k) => [k], fmt: { tokens: (n) => String(n), exact: (n) => String(n), month: (m) => `${m}月`, clockSeconds: (ms) => new Date(ms).toTimeString().slice(0, 8), dateTime: (ms) => new Date(ms).toString() } };
  };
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
        const column = Math.floor(i / 7), month = Number(date.slice(5, 7));
        // 标签之间至少隔 2 列；起始月份只露出几天时让位给下一个月（例如 08-30 开始时显示"9月"而不是"8月"）
        if (!months.length || column - months.at(-1).column >= 2) months.push({ label: `${month}月`, month, column });
        else if (months.length === 1) months[0] = { label: `${month}月`, month, column };
        priorMonth = date.slice(0, 7);
      }
    }
    return { cells, months, weeks, start, end };
  };
  const node = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
  const SVGNS = 'http://www.w3.org/2000/svg';
  const refreshIcon = () => {
    const svg = document.createElementNS(SVGNS, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('aria-hidden', 'true');
    for (const d of ['M20 11a8 8 0 1 0-2.3 5.7', 'M20 4.5V11h-6.5']) { const p = document.createElementNS(SVGNS, 'path'); p.setAttribute('d', d); svg.append(p); }
    return svg;
  };
  const PERIODS = ['day', 'week', 'month', 'all'];

  const create = (container, { onRequest = () => {}, onResize = () => {}, refreshMs = 30000, i18n = null } = {}) => {
    const interval = Number.isFinite(refreshMs) && refreshMs >= 30000 && refreshMs <= 2147483647 ? refreshMs : 30000;
    let L = i18n || fallbackI18n();
    let snapshot = null, lastGood = null, signature = null, period = 'week', active = false, timer = null, destroyed = false;
    container.innerHTML = `<style>
      .insights-pane{display:flex;flex-direction:column;min-height:0;flex:1 1 auto}.iu-content{min-height:0;overflow:auto;flex:0 1 auto}.iu-periods,.iu-announcement,.iu-footer{flex-shrink:0}
      .iu-periods{display:flex;gap:3px;margin-bottom:8px;padding:3px;background:var(--chip);border-radius:9px}.iu-periods button{flex:1;font:inherit;font-size:11px;line-height:16px;border:0;border-radius:6px;background:transparent;color:var(--muted);padding:4px 0;cursor:pointer;white-space:nowrap}.iu-periods button[aria-checked="true"]{background:var(--card);color:var(--fg);font-weight:500;box-shadow:0 1px 4px rgba(0,0,0,.08)}
      .iu-meta,.iu-price,.iu-quality{font-size:11px;line-height:1.45;color:var(--muted)}.iu-announcement{font-size:11px;color:var(--warn-text);line-height:1.4;margin-bottom:4px}.iu-announcement:empty{display:none}.iu-status{font-size:12px;color:var(--muted);padding:16px 0;line-height:1.5}
      .iu-summary{display:flex;align-items:baseline;gap:6px;margin:2px 0 1px}.iu-summary strong{font-size:26px;line-height:1.15;font-weight:650;font-variant-numeric:tabular-nums}.iu-summary span{font-size:11px;color:var(--muted)}.iu-price{min-height:16px}
      .iu-chart{display:flex;align-items:flex-end;height:42px;gap:4px;margin:10px 0 3px}.iu-chart i{display:block;flex:1;min-width:1px;background:var(--ok);border-radius:2px 2px 0 0;opacity:.55}.iu-chart i[data-today]{opacity:1}.iu-chart-caption{display:flex;justify-content:space-between;gap:8px;color:var(--muted);font-size:10px;line-height:13px;margin-bottom:10px}
      .iu-heat-months{display:grid;grid-auto-columns:var(--iu-cell,8px);grid-auto-flow:column;gap:2px;height:13px;font-size:10px;line-height:13px;color:var(--muted);margin-top:6px}.iu-heat-months span{white-space:nowrap}.iu-heatmap{display:grid;grid-template-rows:repeat(7,var(--iu-cell,8px));grid-auto-columns:var(--iu-cell,8px);grid-auto-flow:column;gap:var(--iu-gap,2px);margin:4px 0}.iu-heatmap[data-month]{grid-template-columns:repeat(7,var(--iu-cell,14px));grid-template-rows:none;grid-auto-rows:var(--iu-cell,14px);grid-auto-flow:row}.iu-cell{width:var(--iu-cell,8px);height:var(--iu-cell,8px);border-radius:2px;background:var(--track);display:block}.iu-cell[data-outside]{visibility:hidden}.iu-cell[data-level="1"]{background:color-mix(in srgb,var(--ok) 25%,var(--card))}.iu-cell[data-level="2"]{background:color-mix(in srgb,var(--ok) 45%,var(--card))}.iu-cell[data-level="3"]{background:color-mix(in srgb,var(--ok) 70%,var(--card))}.iu-cell[data-level="4"]{background:var(--ok)}.iu-cell[data-level="unknown"]{background:repeating-linear-gradient(135deg,var(--card) 0 2px,var(--track) 2px 4px);outline:1px solid var(--line);outline-offset:-1px}.iu-heat-caption{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:5px;font-size:10px;line-height:13px;color:var(--muted);margin-bottom:8px}.iu-heat-legend{display:flex;gap:2px;align-items:center;white-space:nowrap}.iu-heat-legend .iu-cell{width:7px;height:7px}.iu-heat-legend span{margin:0 2px}.iu-remaining{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:baseline;gap:8px}.iu-unassigned{font-size:10.5px;color:var(--muted);margin:3px 0;cursor:help}.iu-unassigned strong{color:var(--fg);font-weight:600}
      .iu-models-title{display:flex;justify-content:space-between;gap:8px;font-size:10.5px;color:var(--muted);margin-bottom:2px}.iu-row{padding:4px 0}.iu-row-head{display:flex;justify-content:space-between;gap:9px;font-size:11.5px}.iu-name{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0;flex:1}.iu-count{white-space:nowrap;font-variant-numeric:tabular-nums;font-weight:600}.iu-track{height:3px;border-radius:2px;background:var(--track);margin-top:3px;overflow:hidden}.iu-fill{display:block;height:100%;background:var(--ok)}.iu-other{font-size:10.5px;color:var(--muted);margin:3px 0}
      .iu-quality{margin-top:6px}.iu-footer{display:flex;justify-content:space-between;gap:7px;align-items:center;border-top:1px solid var(--line);padding-top:9px;margin-top:10px}.iu-footer .iu-meta{flex:1;min-width:0}
      .iu-refresh{flex-shrink:0;width:28px;height:28px;display:grid;place-items:center;border:1px solid var(--cardborder);border-radius:8px;background:transparent;color:var(--muted);cursor:pointer;padding:0}.iu-refresh:hover{background:var(--btnhover);color:var(--fg)}.iu-refresh svg{width:15px;height:15px;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}.iu-refresh:disabled{opacity:.5;cursor:default}.iu-refresh[data-busy] svg{animation:iu-spin 1s linear infinite}
      @keyframes iu-spin{to{transform:rotate(360deg)}}
      @media (prefers-reduced-motion: reduce){.iu-refresh[data-busy] svg{animation:none}}
    </style><div class="iu-periods" role="radiogroup"></div><div class="iu-announcement" role="status" aria-live="polite"></div><div class="iu-content"></div><div class="iu-footer"><span class="iu-meta"></span><button type="button" class="iu-refresh"></button></div>`;
    const toolbar = container.querySelector('.iu-periods'), refresh = container.querySelector('.iu-refresh');
    const meta = container.querySelector('.iu-meta'), announcer = container.querySelector('.iu-announcement'), body = container.querySelector('.iu-content');
    refresh.append(refreshIcon());
    const periodButtons = PERIODS.map((key) => {
      const b = node('button'); b.type = 'button'; b.dataset.period = key; b.setAttribute('role', 'radio');
      b.addEventListener('click', (e) => { e.stopPropagation(); select(key); });
      toolbar.append(b);
      return b;
    });
    toolbar.addEventListener('keydown', (e) => {
      const i = PERIODS.indexOf(period);
      const next = { ArrowRight: i + 1, ArrowDown: i + 1, ArrowLeft: i - 1, ArrowUp: i - 1, Home: 0, End: PERIODS.length - 1 }[e.key];
      if (next === undefined) return;
      e.preventDefault(); e.stopPropagation();
      select(PERIODS[(next + PERIODS.length) % PERIODS.length]);
      periodButtons[PERIODS.indexOf(period)].focus();
    });
    refresh.addEventListener('click', (e) => { e.stopPropagation(); request(); });

    function cadence() { return L.t('ins.seconds', { n: Math.round(interval / 1000) }); }
    function labels() {
      toolbar.setAttribute('aria-label', L.t('ins.periodAria'));
      periodButtons.forEach((b) => { b.textContent = L.t(`ins.period.${b.dataset.period}`); });
      refresh.title = L.t('ins.refreshTitle', { cadence: cadence() });
    }
    function select(key) { if (!PERIODS.includes(key)) return; period = key; render(); }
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
      const { t, fmt } = L;
      container.style.setProperty('--iu-cell', period === 'month' ? '14px' : '8px');
      container.style.setProperty('--iu-gap', period === 'month' ? '3px' : '2px');
      periodButtons.forEach((b) => { const selected = b.dataset.period === period; b.setAttribute('aria-checked', String(selected)); b.tabIndex = selected ? 0 : -1; });
      const status = snapshot?.status || 'idle', data = status === 'ready' ? snapshot : lastGood;
      refresh.disabled = status === 'loading' || status === 'disabled';
      refresh.toggleAttribute('data-busy', status === 'loading');
      refresh.setAttribute('aria-label', status === 'loading' ? t('common.updating') : t('common.refresh'));
      const announcement = status === 'loading' ? (lastGood ? t('ins.ann.loadingOld') : t('ins.ann.loading')) : status === 'error' && lastGood ? t('ins.ann.errorOld') : data?.scannedAt && Date.now() - data.scannedAt > interval * 2 ? t('ins.ann.stale') : '';
      if (announcer.textContent !== announcement) announcer.textContent = announcement;
      body.replaceChildren();
      const footer = (text) => { meta.textContent = `${text} · ${t('ins.cadence', { cadence: cadence() })}`; };
      if (!data?.ranges?.[period] || status === 'disabled') {
        footer(status === 'idle' && !snapshot ? t('ins.meta.notScanned') : t('ins.meta.noSnapshot'));
        meta.removeAttribute('title');
        body.append(node('div', 'iu-status', { idle: t('ins.status.idle'), loading: t('ins.status.loading'), error: t('ins.status.error'), disabled: t('ins.status.disabled') }[status] || t('ins.status.unavailable'))); onResize(); return;
      }
      const range = data.ranges[period], totals = range.totals || {}, coverage = data.coverage || {};
      const scanned = data.scannedAt ? new Date(data.scannedAt) : null;
      const stamp = scanned ? fmt.clockSeconds(data.scannedAt) : t('common.unknownTime');
      footer(`${t('ins.meta.asOf', { time: stamp })}${coverage.partial ? t('ins.meta.partial') : ''}`);
      meta.title = t('ins.meta.title', { start: range.start || t('ins.meta.startFallback'), end: range.end || t('ins.meta.endFallback'), tz: data.timeZone || t('ins.meta.tzFallback'), scanned: scanned ? fmt.dateTime(data.scannedAt) : t('common.unknown') });
      const money = (n) => typeof n === 'number' && Number.isFinite(n) ? `$${n.toFixed(n < 1 ? 4 : 2)}` : t('ins.money.unpriced');
      const summary = node('div', 'iu-summary'); const value = node('strong', '', formatTokens(totals.totalTokens)); value.title = t('ins.totalAria', { n: fmt.exact(totals.totalTokens) }); value.setAttribute('aria-label', value.title); summary.append(value, node('span', '', t('ins.unit'))); body.append(summary);
      const price = node('div', 'iu-price', Number.isFinite(totals.estimatedUsd) ? t('ins.price', { money: money(totals.estimatedUsd), partial: totals.unpricedTokens > 0 ? t('ins.price.partial') : '' }) : t('ins.price.none'));
      price.title = t('ins.price.title', { in: fmt.exact(totals.inputTokens), cached: fmt.exact(totals.cachedInputTokens), out: fmt.exact(totals.outputTokens), unpriced: fmt.exact(totals.unpricedTokens) }); body.append(price);
      const allDaily = Array.isArray(range.daily) ? range.daily : [];
      if ((period === 'month' || period === 'all') && allDaily.length) {
        const heat = heatmapData(allDaily, !!coverage.partial, period === 'month' ? 30 : 90, period === 'all');
        if (heat.cells.length) {
          if (period === 'all') {
            const months = node('div', 'iu-heat-months'); months.style.gridTemplateColumns = `repeat(${heat.weeks}, var(--iu-cell,8px))`;
            for (const m of heat.months) { const label = node('span', '', fmt.month(m.month)); label.style.gridColumn = String(m.column + 1); months.append(label); } body.append(months);
          }
          const grid = node('div', 'iu-heatmap'); if (period === 'month') grid.dataset.month = ''; grid.setAttribute('role', 'list'); grid.setAttribute('aria-label', t('ins.heat.aria', { start: heat.start, end: heat.end }));
          for (const d of heat.cells) {
            const square = node('i', 'iu-cell'); square.dataset.level = String(d.level);
            if (d.outside) { square.dataset.outside = ''; square.setAttribute('aria-hidden', 'true'); }
            else {
              square.title = d.value === null ? `${t('ins.heat.cellNone', { date: d.date })}${coverage.partial ? t('ins.heat.cellPartial') : ''}`
                : coverage.partial && d.value > 0 ? t('ins.heat.cellObserved', { date: d.date, n: fmt.exact(d.value) }) : t('ins.heat.cell', { date: d.date, n: fmt.exact(d.value) });
              square.setAttribute('role', 'listitem'); square.setAttribute('aria-label', square.title);
            }
            grid.append(square);
          }
          body.append(grid);
          const caption = node('div', 'iu-heat-caption'); caption.append(node('span', '', `${period === 'all' ? t('ins.heat.last90') : ''}${heat.start.slice(5)}—${heat.end.slice(5)}`));
          const legend = node('span', 'iu-heat-legend'); legend.append(node('span', '', t('ins.heat.less')));
          for (const level of [0, 1, 2, 3, 4]) { const swatch = node('i', 'iu-cell'); swatch.dataset.level = String(level); legend.append(swatch); }
          legend.append(node('span', '', t('ins.heat.more'))); if (heat.cells.some(d => d.level === 'unknown')) { const unknown = node('i', 'iu-cell'); unknown.dataset.level = 'unknown'; legend.append(unknown, node('span', '', t('ins.heat.unconfirmed'))); }
          legend.setAttribute('aria-hidden', 'true'); caption.append(legend); body.append(caption);
        } else body.append(node('div', 'iu-quality', t('ins.heat.noDates')));
      } else if (allDaily.length) {
        const daily = allDaily.slice(-7), chart = node('div', 'iu-chart'); chart.setAttribute('role', 'list'); chart.setAttribute('aria-label', t('ins.chart.aria'));
        const max = Math.max(1, ...daily.map(d => Number(d.totalTokens) || 0));
        const last = range.end || daily.at(-1).date;
        for (const d of daily) {
          const bar = node('i'); bar.style.height = `${Number(d.totalTokens) > 0 ? Math.max(2, Math.min(100, d.totalTokens / max * 100)) : 0}%`;
          if (d.date === last) bar.dataset.today = '';
          bar.title = t('ins.heat.cell', { date: d.date, n: fmt.exact(d.totalTokens) }); bar.setAttribute('role', 'listitem'); bar.setAttribute('aria-label', bar.title); chart.append(bar);
        }
        const caption = node('div', 'iu-chart-caption'); caption.append(node('span', '', String(daily[0].date).slice(5)), node('span', '', t('ins.chart.caption')), node('span', '', String(daily.at(-1).date).slice(5))); body.append(chart, caption);
      }
      const heading = node('div', 'iu-models-title'); heading.title = t('ins.models.hint'); heading.append(node('span', '', t('ins.models.title')), node('span', '', t('ins.models.by'))); body.append(heading);
      const models = Array.isArray(range.models) ? range.models.filter(m => m && m.name !== 'Unknown').sort((a, b) => (b.totalTokens || 0) - (a.totalTokens || 0)).slice(0, 3) : [];
      let displayed = 0;
      for (const model of models) {
        const row = node('div', 'iu-row'), head = node('div', 'iu-row-head'); const name = node('span', 'iu-name', String(model.name || t('ins.model.noName'))); name.title = String(model.name || t('ins.model.unknown')); const count = node('span', 'iu-count', formatTokens(model.totalTokens)); count.title = t('ins.totalAria', { n: fmt.exact(model.totalTokens) }); head.append(name, count); row.append(head);
        row.title = t('ins.model.title', { name: String(model.name || t('ins.model.unknown')), in: fmt.exact(model.inputTokens), cached: fmt.exact(model.cachedInputTokens), out: fmt.exact(model.outputTokens), money: money(model.estimatedUsd) });
        const track = node('div', 'iu-track'), fill = node('i', 'iu-fill'); fill.style.width = `${Math.max(0, Math.min(100, (Number(model.totalTokens) || 0) / Math.max(1, Number(totals.totalTokens) || 0) * 100))}%`; track.append(fill); row.append(track); body.append(row); displayed += Number(model.totalTokens) || 0;
      }
      const unknownCount = Number.isFinite(totals.unknownModelTokens) ? totals.unknownModelTokens : Number(range.models?.find(m => m && m.name === 'Unknown')?.totalTokens) || 0;
      if (!models.length && !unknownCount) body.append(node('div', 'iu-status', t('ins.models.empty')));
      const remaining = node('div', 'iu-remaining');
      if (unknownCount > 0) {
        const unassigned = node('div', 'iu-unassigned');
        for (const part of L.parts('ins.unassigned', { n: node('strong', '', formatTokens(unknownCount)) })) unassigned.append(part);
        unassigned.append(node('span', '', ' ⓘ'));
        unassigned.title = t('ins.unassigned.title', { n: fmt.exact(unknownCount) });
        unassigned.setAttribute('aria-label', unassigned.title); remaining.append(unassigned);
      }
      const other = Number(totals.totalTokens) - displayed - unknownCount;
      if (other > 0) { const e = node('div', 'iu-other', t('ins.other', { n: formatTokens(other) })); e.title = t('ins.other.title', { n: fmt.exact(other) }); remaining.append(e); }
      if (remaining.childElementCount) body.append(remaining);
      if (coverage.legacyFallback) body.append(node('div', 'iu-quality', t('ins.legacy')));
      onResize();
    }
    labels();
    render();
    return {
      update(value) { if (destroyed) return; const next = JSON.stringify(value || null); if (signature === next) return; signature = next; snapshot = value || null; if (snapshot?.status === 'ready') lastGood = snapshot; stopTimer(); if (active) { render(); startTimer(); } },
      activate() { if (destroyed) return; active = true; render(); requestIfDue(); startTimer(); },
      deactivate() { active = false; stopTimer(); },
      select(key) { if (!destroyed) select(key); },
      setI18n(next) { if (destroyed || !next) return; L = next; labels(); render(); },
      get period() { return period; },
      destroy() { destroyed = true; active = false; stopTimer(); document.removeEventListener('visibilitychange', visibility); },
    };
  };
  create.formatTokens = formatTokens;
  create.heatmapData = heatmapData;
  return create;
})();
