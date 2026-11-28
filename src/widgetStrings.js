// SideQuota 页面文案表与本地化格式（在页面里运行，不能使用 Node API）。
// 注入顺序：配置前缀 + widgetStrings.js + insightsView.js + widget.js；演示页也按此顺序加载。
// 所有译文只能通过 textContent 写入页面，不能拼进 innerHTML。
window.__sidequotaStrings = (() => {
  const LOCALES = ['zh-CN', 'en'];
  const NAME = 'SideQuota';

  // key: [zh-CN, en]。en 中用 '|' 分隔单复数（one|other），配合 Intl.PluralRules 使用。
  const STRINGS = {
    // ── 通用 ──
    'app.name': [NAME, NAME],
    'common.close': ['关闭', 'Close'],
    'common.refresh': ['刷新', 'Refresh'],
    'common.refreshing': ['刷新中…', 'Refreshing…'],
    'common.updating': ['更新中…', 'Updating…'],
    'common.retry': ['重试', 'Retry'],
    'common.back': ['返回', 'Back'],
    'common.settings': ['设置', 'Settings'],
    'common.unknown': ['未知', 'Unknown'],
    'common.unknownTime': ['未知时间', 'Unknown time'],
    'common.none': ['—', '—'],

    // ── 额度窗口名称 ──
    'window.weekly': ['每周', 'Weekly'],
    'window.days': ['{n} 天', '{n}-day'],
    'window.hours': ['{n} 小时', '{n}-hour'],
    'window.minutes': ['{n} 分钟', '{n}-min'],
    'window.generic': ['额度', 'Limit'],
    'window.title': ['{label}额度', '{label} limit'],

    // ── 图标样式与时间模式 ──
    'style.ring': ['圆环', 'Ring'],
    'style.hourglass': ['沙漏', 'Hourglass'],
    'style.coffee': ['咖啡', 'Coffee'],
    'style.battery': ['电池', 'Battery'],
    'time.countdown': ['距重置', 'Countdown'],
    'time.deadline': ['截止时间', 'Reset time'],
    'label.ring.countdown': ['距重置', 'Resets in'],
    'label.ring.deadline': ['重置时间', 'Resets at'],
    'label.hourglass.countdown': ['距翻转', 'Flips in'],
    'label.hourglass.deadline': ['翻转时间', 'Flips at'],
    'label.coffee.countdown': ['距续杯', 'Refill in'],
    'label.coffee.deadline': ['续杯时间', 'Refill at'],
    'label.battery.countdown': ['距充满', 'Full in'],
    'label.battery.deadline': ['充满时间', 'Full at'],
    'label.short.countdown': ['距重置', 'In'],
    'label.short.deadline': ['重置', 'At'],
    'verb.ring': ['重置', 'resets'],
    'verb.hourglass': ['翻转', 'flips'],
    'verb.coffee': ['续杯', 'refills'],
    'verb.battery': ['充满', 'full'],

    // ── 侧栏看板 ──
    'rail.toolbar': [`${NAME} 额度`, `${NAME} usage`],
    'rail.open': ['查看剩余额度', 'View remaining usage'],
    'rail.item.aria': ['{label}额度剩余 {pct}%，{when}。按回车查看详情', '{label} limit: {pct}% left, {when}. Press Enter for details'],
    'rail.item.short': ['{label}额度剩余 {pct}%，{when}', '{label} limit: {pct}% left, {when}'],
    'rail.item.pair': ['{a}；{b}。按回车查看详情', '{a}; {b}. Press Enter for details'],
    'rail.item.usedUp': ['{label}额度已用完，{t}后恢复。按回车查看详情', '{label} limit used up, back in {t}. Press Enter for details'],
    'rail.item.resetting': ['{label}额度重置中，正在确认新额度。按回车查看详情', '{label} limit is resetting; confirming the new limit. Press Enter for details'],
    'rail.item.status': ['{text}。按回车查看详情', '{text}. Press Enter for details'],
    'rail.when.in': ['{t}后{verb}', '{verb} in {t}'],
    'rail.when.at': ['{t}{verb}', '{verb} at {t}'],
    'rail.syncing': ['同步中…', 'Syncing…'],
    'rail.syncFailed': ['同步失败', 'Sync failed'],
    'rail.stale': ['已过期', 'Stale'],
    'rail.unlimited': ['无限制', 'Unlimited'],
    'rail.stopped': ['已停止', 'Stopped'],
    'rail.resetting': ['重置中', 'Resetting'],
    'rail.usedUp': ['已用完', 'Used up'],
    'rail.today': ['今日', 'Today'],
    'rail.today.aria': ['今日本机记录 {n} Token，含近 7 天趋势。按回车查看用量统计', 'Today on this Mac: {n} tokens, with a 7-day trend. Press Enter for usage'],
    'row.in': ['{t}后{verb}', 'in {t}'],
    'row.at': ['{t} {verb}', 'at {t}'],
    'row.usedUp': ['已用完 · {t}后恢复', 'Used up · back in {t}'],
    'row.today': ['今日 {n} Token', 'Today {n} tokens'],

    // ── 悬停提示 ──
    'tip.window': ['{label}额度 · 剩余 {pct}% · {when}', '{label} limit · {pct}% left · {when}'],
    'tip.today': ['今日 {n} Token · 点击查看用量统计', 'Today {n} tokens · Click for usage'],
    'tip.syncFailed': ['同步失败，显示的是 {ago} 的数据', 'Sync failed; showing data {ago}'],
    'tip.stale': ['数据可能已过期 · {ago}', 'Data may be stale · {ago}'],
    'tip.stopped': ['同步程序已停止，请退出 Codex 后从程序坞重新打开', 'Sync helper stopped. Quit Codex and reopen it from the Dock'],

    // ── 读屏播报 ──
    'ann.warn': ['{label}额度剩余 {pct}%，已低于 {th}%', '{label} limit at {pct}%, below {th}%'],
    'ann.danger': ['{label}额度告急，剩余 {pct}%', '{label} limit critical: {pct}% left'],
    'ann.usedUp': ['{label}额度已用完，{t}后恢复', '{label} limit used up; back in {t}'],
    'ann.reset': ['{label}额度已重置', '{label} limit has reset'],
    'ann.stopped': ['同步程序已停止', 'Sync helper stopped'],

    // ── 卡片：框架 ──
    'card.quota': ['剩余额度', 'Remaining usage'],
    'card.insights': ['用量洞察', 'Usage insights'],
    'tabs.aria': ['额度与统计', 'Limits and usage'],
    'tabs.quota': ['额度', 'Limits'],
    'tabs.insights': ['用量统计', 'Usage'],
    'card.insightsUnavailable': ['统计视图暂不可用，请重新启动组件。', 'Usage view is unavailable. Restart the widget.'],

    // ── 卡片：额度页 ──
    'quota.left': ['剩余', 'left'],
    'quota.refreshTitle': ['立即同步一次（不影响自动同步）', 'Sync now (automatic sync continues)'],
    'quota.remainingFull': ['还有 {t}', '{t} left'],
    'quota.pace.ok': ['节奏正常 · 按当前速度可用到重置', 'On pace · lasts until reset'],
    'quota.pace.hot': ['节奏偏快 · 按当前速度约 {t}后用完', 'Running hot · empty in about {t} at this rate'],
    'quota.pace.tickAria': ['节奏标记：均匀使用时此刻应剩余 {pct}%', 'Pace marker: {pct}% would remain at an even pace'],
    'quota.usedUp': ['已用完 · {t}后恢复', 'Used up · back in {t}'],
    'quota.resetting': ['正在确认新额度…', 'Confirming new limit…'],
    'quota.unlimited': ['当前套餐没有额度窗口限制', 'No usage windows on this plan'],
    'quota.noData': ['还没拿到额度数据，会自动重试', 'No usage data yet. Retrying automatically'],

    // ── 卡片：页脚同步状态 ──
    'ft.stopped': ['同步程序已停止，请退出 Codex 后从程序坞重新打开', 'Sync helper stopped. Quit Codex and reopen it from the Dock'],
    'ft.reconnecting': ['正在重新连接…', 'Reconnecting…'],
    'ft.syncing': ['正在同步…', 'Syncing…'],
    'ft.failed': ['同步失败，稍后自动重试', 'Sync failed. Retrying automatically'],
    'ft.failedAgo': ['同步失败，稍后自动重试 · {ago}', 'Sync failed, retrying · {ago}'],
    'ft.stale': ['数据可能已过期 · {ago}', 'Data may be stale · {ago}'],
    'ft.auto': ['自动同步 · {ago}', 'Auto sync · {ago}'],
    'ft.fromSessions': [' · 来自会话记录', ' · from session logs'],
    'ago.now': ['刚刚更新', 'Updated just now'],
    'ago.s': ['{n} 秒前更新', 'Updated {n}s ago'],
    'ago.m': ['{n} 分钟前更新', 'Updated {n}m ago'],
    'ago.h': ['{n} 小时前更新', 'Updated {n}h ago'],

    // ── 卡片：用量统计页 ──
    'ins.periodAria': ['统计周期', 'Period'],
    'ins.period.day': ['今天', 'Today'],
    'ins.period.week': ['近7天', '7 days'],
    'ins.period.month': ['近30天', '30 days'],
    'ins.period.all': ['全部', 'All'],
    'ins.meta.notScanned': ['本机日志 · 尚未扫描', 'Local logs · not scanned yet'],
    'ins.meta.noSnapshot': ['本机日志 · 尚无可用快照', 'Local logs · no snapshot yet'],
    'ins.meta.asOf': ['本机日志 · 截至 {time}', 'Local logs · as of {time}'],
    'ins.meta.partial': [' · 部分记录', ' · partial'],
    'ins.meta.title': ['{start} 至 {end} · {tz}；扫描时间 {scanned}。仅统计已落盘日志，并非逐秒实时或完整账号账单。', '{start} to {end} · {tz}; scanned {scanned}. Counts only logs saved to disk; not real-time and not a full account bill.'],
    'ins.meta.startFallback': ['已扫描起点', 'earliest scanned'],
    'ins.meta.endFallback': ['今天', 'today'],
    'ins.meta.tzFallback': ['本地时区', 'local time zone'],
    'ins.refreshTitle': ['两次扫描至少间隔{cadence}；仅统计已落盘日志，以扫描时间为准', 'At least {cadence} between scans; counts only logs saved to disk, as of scan time'],
    'ins.cadence': ['约{cadence}更新', 'Updates about every {cadence}'],
    'ins.seconds': ['{n} 秒', '{n}s'],
    'ins.ann.loadingOld': ['更新中，暂显示上次结果', 'Updating; showing the last result'],
    'ins.ann.loading': ['正在读取本机日志…', 'Reading local logs…'],
    'ins.ann.errorOld': ['更新失败，显示上次结果', 'Update failed; showing the last result'],
    'ins.ann.stale': ['快照已过期，等待更新', 'Snapshot is stale; waiting for an update'],
    'ins.status.idle': ['打开统计后读取本机记录', 'Local records are read when this tab is open'],
    'ins.status.loading': ['正在统计已落盘的记录…', 'Counting records saved to disk…'],
    'ins.status.error': ['读取失败，请稍后刷新', 'Could not read logs. Refresh later'],
    'ins.status.disabled': ['本地统计已关闭', 'Local stats are turned off'],
    'ins.status.unavailable': ['统计暂不可用', 'Stats unavailable'],
    'ins.unit': ['Token', 'tokens'],
    'ins.totalAria': ['{n} Token', '{n} tokens'],
    'ins.price': ['估算 {money} · {partial}非账单', 'Est. {money} · {partial}not a bill'],
    'ins.price.partial': ['仅已定价部分 · ', 'priced part only · '],
    'ins.price.none': ['费用未定价', 'No pricing set'],
    'ins.price.title': ['输入 {in} · 其中缓存 {cached} · 输出 {out}；使用本地配置费率估算，未定价 {unpriced} Token。', 'Input {in} · cached {cached} · output {out}; estimated with local rates; {unpriced} tokens unpriced.'],
    'ins.money.unpriced': ['未定价', 'Unpriced'],
    'ins.month': ['{m}月', '{mon}'],
    'ins.heat.aria': ['每日 Token 热力图，{start}至{end}；颜色深表示已观察到更多用量，条纹表示无法确认', 'Daily token heatmap, {start} to {end}; darker means more observed usage, stripes mean unconfirmed'],
    'ins.heat.cellNone': ['{date} · 无可确认记录', '{date} · no confirmed records'],
    'ins.heat.cellPartial': ['（扫描覆盖不完整）', ' (scan coverage incomplete)'],
    'ins.heat.cell': ['{date} · {n} Token', '{date} · {n} tokens'],
    'ins.heat.cellObserved': ['{date} · 已观察到 {n} Token（可能不完整）', '{date} · {n} tokens observed (may be incomplete)'],
    'ins.heat.last90': ['近90天 · ', 'Last 90 days · '],
    'ins.heat.less': ['少', 'Less'],
    'ins.heat.more': ['多', 'More'],
    'ins.heat.unconfirmed': ['未确认', 'Unconfirmed'],
    'ins.heat.noDates': ['暂无可用日期记录', 'No dated records yet'],
    'ins.chart.aria': ['已扫描记录的每日 Token 趋势', 'Daily token trend from scanned records'],
    'ins.chart.caption': ['每日趋势', 'Daily trend'],
    'ins.models.title': ['模型 Top 3', 'Top 3 models'],
    'ins.models.by': ['按 Token', 'By tokens'],
    'ins.models.hint': ['按日志记录的配置模型归属；总量包含未展示的模型', 'Attributed to the model configured in logs; the total includes models not shown'],
    'ins.model.noName': ['未记录名称', 'Unnamed'],
    'ins.model.unknown': ['未知模型', 'Unknown model'],
    'ins.model.title': ['{name}：输入 {in} · 其中缓存 {cached} · 输出 {out} · {money}', '{name}: input {in} · cached {cached} · output {out} · {money}'],
    'ins.models.empty': ['该周期暂无模型记录', 'No model records in this period'],
    'ins.unassigned': ['归属未识别 {n}', 'Unattributed {n}'],
    'ins.unassigned.title': ['这些 {n} Token 来自本机 Codex 日志，但缺少可匹配的模型上下文（例如上下文在扫描范围外，或记录无法关联）。已计入总量，不代表额外模型，也不会猜分给某个模型。', 'These {n} tokens come from local Codex logs but have no matching model context (for example, the context is outside the scanned range or cannot be linked). They are counted in the total, are not an extra model, and are never guessed into one.'],
    'ins.other': ['其他模型 {n}', 'Other models {n}'],
    'ins.other.title': ['{n} Token；总量始终包含前三之外的模型', '{n} tokens; the total always includes models beyond the top 3'],
    'ins.legacy': ['含旧格式推算', 'Includes legacy-format estimates'],

    // ── 设置页 ──
    'set.title': ['设置', 'Settings'],
    'set.style': ['图标样式', 'Icon style'],
    'set.time': ['侧栏时间显示', 'Sidebar time'],
    'set.density': ['侧栏密度', 'Sidebar density'],
    'set.density.auto': ['自动', 'Auto'],
    'set.density.full': ['详细', 'Detailed'],
    'set.density.compact': ['紧凑', 'Compact'],
    'set.today': ['在侧栏显示今日 Token', 'Show today’s tokens in the sidebar'],
    'set.today.hint': ['每 5 分钟最多读取一次本机日志，窗口隐藏时暂停', 'Reads local logs at most every 5 minutes; paused while hidden'],
    'set.pace': ['显示节奏标记', 'Show pace marker'],
    'set.pace.hint': ['刻度表示均匀使用时此刻应剩余的位置', 'The tick shows where you’d be at an even pace'],
    'set.lang': ['语言', 'Language'],
    'set.lang.auto': ['跟随 Codex', 'Match Codex'],
    'set.lang.zh': ['简体中文', '简体中文'],
    'set.lang.en': ['English', 'English'],
    'set.about': [`${NAME} {version} · 非官方 · 数据只在本机处理`, `${NAME} {version} · Unofficial · Data stays on this Mac`],

    // ── 时间与时长片段 ──
    'dur.dh': ['{d}天{h}时', '{d}d {h}h'],
    'dur.hm': ['{h}:{mm}', '{h}:{mm}'],
    'dur.m': ['{m}分', '{m}m'],
    'dur.lt1m': ['<1分', '<1m'],
    'dur.fullDay': ['{d}天 ', '{d}d '],
    'dur.long.d': ['{n} 天', '{n} day|{n} days'],
    'dur.long.h': ['{n} 小时', '{n} hour|{n} hours'],
    'dur.long.m': ['{n} 分钟', '{n} minute|{n} minutes'],
    'dur.long.lt1m': ['不到 1 分钟', 'less than a minute'],
    'dur.long.resetting': ['正在重置', 'resetting'],
    'dur.long.unknown': ['时间未知', 'at an unknown time'],
    'day.today': ['今天', 'Today'],
    'day.tomorrow': ['明天', 'Tomorrow'],
    'day.tomorrowShort': ['明天', 'Tmr'],
    'day.weekday': ['周{w}', '{w}'],
    'reset.at': ['{date} {time} 重置', 'Resets {date} {time}'],
  };

  const KEYS = Object.keys(STRINGS);
  const pad = (n) => String(n).padStart(2, '0');
  const ZH_WEEK = '日一二三四五六';

  // 'zh'、'zh-Hans-CN' → 'zh-CN'；'en-GB' → 'en'；其余返回 null（交给下一级判断）
  function normalize(value) {
    if (typeof value !== 'string') return null;
    const v = value.trim().toLowerCase();
    if (!v || v === 'auto') return null;
    if (v === 'zh' || v.startsWith('zh-') || v.startsWith('zh_')) return 'zh-CN';
    if (v === 'en' || v.startsWith('en-') || v.startsWith('en_')) return 'en';
    return null;
  }
  // 挂载点的无障碍名称最能代表 Codex 当前界面语言：含中日韩文字为中文，"Usage" 为英文
  function fromAnchorLabel(label) {
    if (typeof label !== 'string' || !label.trim()) return null;
    if (/[\u3400-\u9fff]/.test(label)) return 'zh-CN';
    if (/^\s*usage\s*$/i.test(label)) return 'en';
    return null;
  }
  // 自动检测：挂载点名称 → <html lang> → navigator.language；zh* 用中文，其他一律英文
  function detect({ anchorLabel, documentLang, navigatorLanguage } = {}) {
    const lang = (v) => (typeof v === 'string' && v.trim() ? (normalize(v) || 'en') : null);
    return fromAnchorLabel(anchorLabel) || lang(documentLang) || lang(navigatorLanguage) || 'en';
  }
  // 选择顺序：设置页里用户的选择 > 配置 locale > 自动检测
  function resolve({ preference, config, ...hints } = {}) {
    return normalize(preference) || normalize(config) || detect(hints);
  }

  // 估算文字宽度（px）。浏览器里优先用 canvas 实测，这里作为测试和兜底；字宽取 SF Pro 的近似值。
  const NARROW = { i: .24, j: .24, l: .24, f: .33, t: .35, r: .36, I: .26, ' ': .27, ':': .27, '.': .27, ',': .27, ';': .27, "'": .2, '’': .2, '!': .27, '|': .24, '/': .35, '-': .4, '(': .33, ')': .33 };
  const WIDE = { m: .87, w: .78, M: .84, W: .95, '%': .97, '—': 1, '…': 1, '∞': .8, '@': .9 };
  function charWidth(ch) {
    if (/[\u2e80-\u9fff\uff00-\uffef]/.test(ch)) return 1;
    if (ch in NARROW) return NARROW[ch];
    if (ch in WIDE) return WIDE[ch];
    if (/[0-9]/.test(ch)) return .62;
    if (/[A-Z]/.test(ch)) return .68;
    if (/[a-z]/.test(ch)) return .56;
    return .6;
  }
  function textWidth(text, size = 11, weight = 400) {
    let em = 0;
    for (const ch of String(text)) em += charWidth(ch);
    return em * size * (weight >= 600 ? 1.04 : 1);
  }

  function hourCycle() {
    try { return new Intl.DateTimeFormat(undefined, { hour: 'numeric' }).resolvedOptions().hourCycle || 'h23'; } catch { return 'h23'; }
  }

  function create(requested) {
    const locale = LOCALES.includes(requested) ? requested : (normalize(requested) || 'en');
    const zh = locale === 'zh-CN';
    const idx = zh ? 0 : 1;
    let plural = null;
    try { plural = new Intl.PluralRules(locale); } catch {}

    function t(key, vars) {
      const row = STRINGS[key];
      let s = row ? (row[idx] ?? row[1]) : key;
      if (s.includes('|') && vars && typeof vars.n === 'number') {
        const [one, other] = s.split('|');
        s = plural && plural.select(vars.n) === 'one' ? one : other;
      }
      if (!vars) return s;
      return s.replace(/\{(\w+)\}/g, (m, k) => (vars[k] === undefined || vars[k] === null ? m : String(vars[k])));
    }
    // 返回按插值拆开的片段，供调用方把某个变量渲染成元素（例如加粗的数字）
    function parts(key, vars = {}) {
      const s = t(key);
      const out = [];
      let last = 0;
      s.replace(/\{(\w+)\}/g, (m, k, at) => {
        if (at > last) out.push(s.slice(last, at));
        out.push(vars[k] === undefined || vars[k] === null ? m : vars[k]);
        last = at + m.length;
        return m;
      });
      if (last < s.length) out.push(s.slice(last));
      return out;
    }

    const h12 = !zh && /^h1[12]$/.test(hourCycle());
    function time(d, narrow = false) {
      if (!h12) return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
      const h = d.getHours() % 12 || 12, pm = d.getHours() >= 12;
      return narrow ? `${h}:${pad(d.getMinutes())}${pm ? 'p' : 'a'}` : `${h}:${pad(d.getMinutes())} ${pm ? 'PM' : 'AM'}`;
    }
    function weekday(d) {
      if (zh) return t('day.weekday', { w: ZH_WEEK[d.getDay()] });
      try { return t('day.weekday', { w: d.toLocaleDateString('en-US', { weekday: 'short' }) }); } catch { return t('day.weekday', { w: '' }); }
    }
    function date(d) {
      if (zh) return `${d.getMonth() + 1}/${d.getDate()}`;
      try { return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }); } catch { return `${d.getMonth() + 1}/${d.getDate()}`; }
    }
    function month(m) {
      if (zh) return t('ins.month', { m });
      try { return t('ins.month', { mon: new Date(Date.UTC(2020, m - 1, 15)).toLocaleDateString('en-US', { month: 'short', timeZone: 'UTC' }) }); } catch { return String(m); }
    }
    const dayIndex = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
    const dayDiff = (d, nowMs) => Math.round((dayIndex(d) - dayIndex(new Date(nowMs))) / 86400000);

    const fmt = {
      locale,
      // 侧栏 / 展开行：分钟精度，向下取整
      rail(s) {
        if (s === null || s === undefined || !Number.isFinite(s)) return t('common.none');
        if (s <= 0) return t('rail.resetting');
        if (s < 60) return t('dur.lt1m');
        const d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60);
        if (d > 0) return t('dur.dh', { d, h });
        if (h > 0) return t('dur.hm', { h, mm: pad(m) });
        return t('dur.m', { m });
      },
      // 卡片：秒精度
      full(s) {
        if (s === null || s === undefined || !Number.isFinite(s)) return t('common.none');
        if (s <= 0) return `${t('rail.resetting')}…`;
        const d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60);
        return `${d > 0 ? t('dur.fullDay', { d }) : ''}${pad(h)}:${pad(m)}:${pad(Math.floor(s % 60))}`;
      },
      // 读屏：长格式
      long(s) {
        if (s === null || s === undefined || !Number.isFinite(s)) return t('dur.long.unknown');
        if (s <= 0) return t('dur.long.resetting');
        if (s < 60) return t('dur.long.lt1m');
        const d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60);
        const out = [];
        if (d > 0) { out.push(t('dur.long.d', { n: d })); if (h > 0) out.push(t('dur.long.h', { n: h })); }
        else { if (h > 0) out.push(t('dur.long.h', { n: h })); if (m > 0) out.push(t('dur.long.m', { n: m })); }
        return out.join(' ');
      },
      // 截止时刻。narrow：窄栏两行（当天只显示时刻）；row：展开行（当天只显示时刻）；默认：卡片
      deadline(ts, { narrow = false, row = false, nowMs = Date.now() } = {}) {
        if (!Number.isFinite(ts) || !ts) return t('common.none');
        const d = new Date(ts * 1000), diff = dayDiff(d, nowMs), hm = time(d, narrow);
        const sep = narrow ? '\n' : ' ';
        if (diff <= 0) return narrow || row ? hm : `${t('day.today')} ${hm}`;
        if (diff === 1) return `${narrow ? t('day.tomorrowShort') : t('day.tomorrow')}${sep}${hm}`;
        if (diff < 7) return `${weekday(d)}${sep}${hm}`;
        return `${date(d)}${narrow ? '\n' : zh ? ' ' : ', '}${hm}`;
      },
      resetAt(ts) {
        if (!Number.isFinite(ts) || !ts) return '';
        const d = new Date(ts * 1000);
        return t('reset.at', { date: date(d), time: time(d) });
      },
      ago(ms, nowMs = Date.now()) {
        const s = Math.max(0, Math.floor((nowMs - ms) / 1000));
        if (s < 10) return t('ago.now');
        if (s < 60) return t('ago.s', { n: s });
        if (s < 3600) return t('ago.m', { n: Math.floor(s / 60) });
        return t('ago.h', { n: Math.floor(s / 3600) });
      },
      // Token：两种语言都用 K/M/B；小于 1000 显示原值
      tokens(n) {
        if (typeof n !== 'number' || !Number.isFinite(n) || n < 0) return t('common.none');
        return new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 }).format(n);
      },
      exact(n) {
        return typeof n === 'number' && Number.isFinite(n) && n >= 0 ? n.toLocaleString(zh ? 'zh-CN' : 'en-US', { maximumFractionDigits: 0 }) : t('common.none');
      },
      clock(ms) {
        const d = new Date(ms);
        return h12 ? time(d) : `${pad(d.getHours())}:${pad(d.getMinutes())}`;
      },
      clockSeconds(ms) {
        const d = new Date(ms);
        return `${fmt.clock(ms)}${h12 ? '' : `:${pad(d.getSeconds())}`}`;
      },
      dateTime(ms) {
        try { return new Date(ms).toLocaleString(zh ? 'zh-CN' : 'en-US', zh ? { hour12: false } : undefined); } catch { return String(ms); }
      },
      month,
      date,
      weekday,
      time,
    };
    return { locale, t, parts, fmt };
  }

  return { NAME, LOCALES, STRINGS, KEYS, normalize, fromAnchorLabel, detect, resolve, create, textWidth };
})();
