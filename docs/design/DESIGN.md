# {{NAME}} v1.0 设计规范

> 适用范围：`src/widget.js`（侧栏组件 + 详情卡片）、`src/insightsView.js`（用量统计页）、`demo/index.html`（在线演示页）、启动器。
> 静态效果图：[`mockups.html`](mockups.html)（浏览器直接打开，内联 CSS/SVG，无外部资源）。
> `{{NAME}}` 为产品显示名占位符，`{{name-id}}` 为其小写连字符形式（用于存储键、Bundle ID）。定名后全局替换。

---

## 0. 一句话方案

**把 Codex 左侧图标栏中下部的整段空白，变成一个"自下而上生长"的额度看板**：贴着原生"用量"按钮向上排布，空间够就多显示（两个额度 + 今日 Token），空间不够就按优先级逐级收起，最后只留一个异常状态条。宽侧栏下改成横向行式，不和对话列表抢地方。

设计原则（按优先级）：

1. **一眼可读**：剩余百分比是第一信息，倒计时第二；颜色只表达"是否需要注意"。
2. **不打扰**：侧栏不逐秒跳动，不做循环动画，告急不弹窗，只换色加一次轻微脉冲。
3. **不喧宾夺主**：沿用 Codex 侧栏的灰阶、字号和圆角，组件不加卡片底色和描边，悬停才出现底色。
4. **不改宿主布局**：组件只占自身内容的高度，不撑开、不挤压原生按钮，不出现滚动条。

---

## 1. 宿主与技术约束（设计必须遵守）

| 约束 | 对设计的影响 |
|---|---|
| Shadow DOM，`:host { all: initial }`，零依赖 | 样式全部自带；字体 `inherit` 跟随 Codex；不能用宿主 class |
| 挂载在 `button[aria-label="用量"\|"Usage"]` 父元素之前 | 组件天然位于空白区底部、紧贴用量按钮 → 采用**底部锚定、向上生长** |
| 深浅色由 `body` 文字亮度判断（`isDark()`） | 两套 token，每秒 `tick` 时同步 `data-theme`；切换用 200ms 颜色过渡 |
| 宿主可能有 CSS zoom（0.9 / 1 / 1.25） | 所有尺寸以缩放前的 CSS px 定义；空白测量、档位阈值都要除以缩放比 |
| 详情卡片是顶层 popover | 不受侧栏 `overflow` / `contain` 裁剪；收起侧栏时也能弹出 |
| 两种宿主宽度：窄图标栏约 48~56px；展开侧栏约 220~300px；另有 36~47px 的极窄栏（现有 `data-compact`） | 按宿主宽度切换形态：`< 120px` 为窄栏形态，`≥ 120px` 为展开形态 |

---

## 2. 空白区放什么：取舍

| 候选信息 | 结论 | 理由 |
|---|---|---|
| 5 小时 / 每周额度剩余 % + 重置时间 | **保留（核心）** | 用户最常看的数字 |
| **节奏标记（pace）** | **新增，默认开** | 回答"按现在的速度能不能撑到重置"。只依赖 `resetsAt + windowMinutes`，不需要新数据。圆环/进度条上加一根细刻度，填充落在刻度前面就说明用得偏快。不读刻度也不影响理解，懂了以后很有用 |
| **今日 Token + 近 7 日迷你柱** | **新增，空间充足时显示（L 档）** | 额度只给百分比，今日 Token 给出绝对量；7 根柱能看出"今天是不是用得特别多"。点击直接进入"用量统计 · 今天" |
| 额度告急提示 | **新增，用状态表达，不加新区块** | 换色 + 一次脉冲 + 读屏播报；不弹 Toast、不发系统通知（会打扰，且需要额外权限） |
| 同步状态 | **新增状态点** | 正常时不显示；失败/过期/停止时在看板右上角显示 6px 圆点，需要用户处理时才显示文字 |
| 模型 Top 3、费用估算 | 不放侧栏 | 信息密度高、需要解释口径，放在卡片里 |
| 90 天热力图缩略 | 不放侧栏 | 40px 宽只能画 7×13 的 4px 小格，信息量低、视觉噪声大 |
| 套餐名、当前会话 Token、时钟 | 不放 | 价值低或与 Codex 原生信息重复 |

---

## 3. 窄图标栏形态（48~56px 宽）

### 3.1 布局

```
┌──────┐
│ 导航 │  ← Codex 原生图标（不动）
│ 图标 │
│  …   │
│      │  ← 空白（被组件按需占用，自下而上）
│ 5小时│  ┐
│ (72%)│  │ 额度块 ①
│距重置│  │
│ 4:02 │  ┘
│ 每周 │  ┐
│ (46%)│  │ 额度块 ②
│距重置│  │
│1天4时│  ┘
│ 今日 │  ┐
│ 1.2M │  │ 今日块 ③（仅 L 档）
│▁▃▅▂▇ │  ┘
│ ──── │  ← 分隔线（70% 宽，1px，--line）
│  ◎   │  ← 原生用量按钮
│ (头像)│
└──────┘
```

- 看板容器 `.dock`：`display:flex; flex-direction:column; align-items:center; padding:6px 0 8px; gap:12px`（S 档 8px）。
- 每个块是一个可聚焦按钮，命中区域为整列宽 × 块高（最小 44px），悬停/聚焦时出现 `--btnhover` 底色，圆角 8px（与 Codex 导航按钮一致）。
- 块内纵向间距 2~3px，所有数字 `font-variant-numeric: tabular-nums`。
- 顺序固定：5 小时 → 每周 → 今日。今日块最靠近原生"用量"按钮，语义相邻，空间不足时也最先隐藏。

### 3.2 降级档位

组件按**实测可用空白高度**（见 3.3）选择能放下的最丰富档位。

| 档位 | 显示内容 | 本征高度：圆环 / 其他样式最大 | 去掉了什么 |
|---|---|---|---|
| **L 完整** | 2 个完整额度块 + 今日块 | 270 / 324 px | — |
| **M 标准**（= 现有设计） | 2 个完整额度块 | 210 / 264 px | 今日块 |
| **S 紧凑** | 2 个紧凑块：名称 + 28px 图标 + 时间值 | 146 / 178 px | 时间标签（"距重置"）；图标缩小 |
| **XS 单点** | 只显示**最紧张的窗口**（剩余最低；并列取较短窗口）。圆环样式用**双环**：外环每周、内环 5 小时，中心显示较低的 % | 72 / 82 px | 次要窗口降为环形或隐藏 |
| **P 状态条** | 仅在告急/失败/过期/停止时显示 20×4px 圆角条（颜色同状态）；正常时不占空间 | 12 px | 全部数字 |
| 隐藏 | 不渲染（原生用量按钮仍可用） | 0 | — |

- 只有一个额度窗口时，本征高度约减半，通常能进 L 档。
- 额度块的本征高度明细（圆环）：名称 14 + 3 + 圆环 36 + 3 + 时间标签 14 + 2 + 时间值 13 = 85px；电池样式图标高 48px、加 13px 的百分比行，为 112px。
- 粗略换算（圆环样式，计入 12px 安全边距和 16px 回差）：Codex 导航区约占 570px（顶部图标 + 底部按钮），窗口高约 ≥ 870 → L，≥ 810 → M，≥ 745 → S，≥ 670 → XS。**常见笔记本窗口高度会落在 M/S 档，降级是常态**，必须重点测试。

### 3.3 空白测量算法（研发重点）

不能用 `flex:1` 撑开组件（会和宿主的 spacer 平分空间、改变布局），改为**测量后自选档位**：

```js
// 返回缩放前的可用高度（px）
function measureFree(host, scale) {
  const rail = host.closest('nav, aside, [role="navigation"]') || host.parentElement;
  const top = host.getBoundingClientRect().top;
  // 上方最后一个"有内容"元素的底边：跳过没有文字/图标的 spacer，向下最多递归 4 层
  let contentBottom = rail.getBoundingClientRect().top;
  for (const el of precedingElements(host, rail)) contentBottom = Math.max(contentBottom, visibleContentBottom(el, 4));
  const currentHeight = host.getBoundingClientRect().height;
  return (top - contentBottom + currentHeight) / scale - 12; // 12px 安全边距，避免贴住最后一个导航图标
}
```

- **触发**：ResizeObserver 观察 rail 及其父元素 + `window.resize`，统一用 rAF 节流；不要每秒测量。
- **回差**：升档需要 `free ≥ 目标档高度 + 16`，降档条件为 `free < 当前档高度`，避免窗口拖动时来回跳。
- **溢出保护**：渲染后若 `rail.scrollHeight > rail.clientHeight + 1`，立即降一档（单次测量最多迭代 3 次）。
- **样式切换**：本征高度随样式变化，切换样式后重新选档。
- **档位切换**：内容 120ms 交叉淡入，不对高度做动画，避免宿主布局抖动。

### 3.4 尺寸规范（窄栏）

| 元素 | 正常宽度（≥ 48px） | 极窄（36~47px，`data-compact`） |
|---|---|---|
| 窗口名称 `.lbl` | 11px / 14px，`--muted` | 10px |
| 圆环 | 36px，描边 3.2，百分比 10.5px / 500 | 30px，9.5px |
| 沙漏 / 电池宽 | 29px（高 42 / 48px） | 24px |
| 咖啡宽 | 36px（高 41px） | 30px |
| 百分比（非圆环样式） | 10.5px，`--fg` | 10px |
| 时间标签 | 11px，`--muted` | 10px |
| 时间值 `.cd` | 10px / 13.5px，`--fg`，`letter-spacing:-.2px` | 9.5px |
| 今日数值 | 11px / 600，`--fg` | 10px |
| 迷你柱 | 7 根 × 4px，间距 1.5px，高 14px；今天一根实色，其余 45% 透明度 | 3px 宽 |
| S 档图标 | 28px（圆环）/ 高 30px（其他） | 24px |
| XS 双环 | 34px：外环 r=15、内环 r=10，描边均为 3 | 30px |

**宽度红线**：任何文字不得超过宿主内容宽度（正常 48px，极窄栏按实际宽度；zh/en 都要校验，超宽时改用 `label.short.*`）。窄栏时间值统一用分钟精度（见 §11.3），不再显示 `04:02:44`。现有 `'数据已过期'`（约 50px）改为 `'已过期'`。

### 3.5 节奏标记（pace）

- 定义：`timeLeftFrac = 剩余时间 / 窗口时长`（窗口时长取自 `windowMinutes`）。如果均匀使用，此刻应剩余 `timeLeftFrac`。
- 画法：圆环上在 `timeLeftFrac × 360°` 处画一根径向刻度（内半径 12.6 → 外半径 17.4，线宽 1.5，`--fg` 55% 透明度）；条形进度条上画 2×8px 竖线。
- 解读：**填充越过刻度＝有余量；填充没到刻度＝用得偏快**。
- 显示条件：`windowMinutes` 有值，且已过窗口的 10% 以上、已用 ≥ 3%；否则不画。XS 双环和非圆环样式的侧栏图标不画（卡片里仍显示）。
- 偏快判定（卡片文案用）：`rate = 已用% / 已过时间`；`预计用完时间 = 剩余% / rate`；早于重置时间即为"偏快"。

---

## 4. 展开侧栏形态（220~300px 宽）

展开侧栏的竖向空间要让给对话列表，所以按**侧栏总高度**选密度（不测空白，避免随列表长短来回变），用户也可在设置里固定。

| 密度 | 条件（侧栏高 H） | 布局 | 高度 |
|---|---|---|---|
| **详细** | H ≥ 720 | 每个窗口两行：①`[图标16] 名称 …… 72% · 3:42后重置` ②4px 进度条（带节奏刻度）；末尾一行"今日 1.2M Token ▁▃▅▂▇" | ≈ 116px |
| **紧凑** | 560 ≤ H < 720 | 每个窗口一行：`[迷你环14] 名称 …… 72%  3:42`，不画进度条 | ≈ 60px |
| **极简** | H < 560 | 一行两个胶囊：`◔ 72% · 3:42   ◔ 46% · 1天4时`（不显示名称，名称放在 aria 和悬停提示里） | ≈ 32px |

- 容器：左右各内缩 8px，内边距 8px 10px，圆角 10px，**无底色无描边**；悬停时 `--btnhover`。上边加 1px `--line` 分隔线，与对话列表分开。
- 行内对齐：名称左对齐，数值右对齐；百分比 12px / 600，时间 11px `--muted`。
- 宽度校验（220px 侧栏，可用 184px）：zh `5 小时 …… 72% · 3:42后重置` 约 150px ✓；en 用 `in 3:42`（不带动词）约 160px ✓。
- 图标样式在展开形态只体现在行首 16px 图标上；沙漏/咖啡在 16px 下用简化轮廓（去掉木框、蒸汽）。
- 点击整行打开详情卡片（锚定该行）；今日行打开"用量统计 · 今天"。

---

## 5. 全部状态

| 状态 | 判定（沿用现有字段） | 窄栏 | 展开行 | 卡片 |
|---|---|---|---|---|
| 正常 | 有数据、未过期 | 见 §3 | 见 §4 | 额度页 |
| **告急 warn** | 剩余 ≤ 25%（`warnRemainingPercent`） | 填充 `--warn`；百分比 `--warn-text` 600 | 同左，进度条变色 | 百分比 + 进度条变色；若偏快，显示节奏提示 |
| **危险 danger** | 剩余 ≤ 10% | 填充 `--danger`；百分比 `--danger-text` 600；进入时一次 600ms 脉冲 | 同左 | 同左 |
| **已用完** | `usedPercent ≥ 100` | 只剩轨道；`0%` 用 `--danger-text`；时间值加粗（此时恢复时间是最重要的信息） | `已用完 · 1:12后恢复` | 文案"已用完 · {t}后恢复" |
| **重置中** | `secs ≤ 0`，等待新数据 | 轨道上一段 25% 的弧缓慢旋转（1.2s/圈，最长 30s 后停）；百分比位 `—`；时间值"重置中" | `重置中…` | "正在确认新额度…" |
| **加载中** | 尚无 `syncedAt` 且无错误 | 两个骨架环（只有轨道）+ 两条 24×6 的占位条，透明度 0.5↔1 呼吸，10s 后停 | 两行骨架 | "正在同步…" |
| **同步失败（无数据）** | `error` 且无 `syncedAt` | 一个轨道环，中心是 `!`（`--muted`），下方"同步失败"（`--danger-text`） | `同步失败` + 重试 | 说明文案 + "重试"按钮 |
| **同步失败（有数据）** | `error` 且有 `syncedAt`、未过期 | 数据照常显示；右上角 6px `--warn` 实心点 | 行尾 6px 点 | 页脚红字 "同步失败，稍后自动重试 · x 分钟前更新" |
| **数据过期** | `now − syncedAt > staleAfterSec` | 所有填充变 `--stale`，百分比改为 `--muted`；右上角 6px 空心灰点；**倒计时照常走**（`resetsAt` 仍可信） | 同左 | 页脚 "数据可能已过期 · …" |
| **同步程序已停止** | 收到过推送且 120s 内无新推送 | 顶部一行 10px"已停止"（`--danger-text`），其余内容透明度 0.55；右上角 6px `--danger` 点 | 整行变淡 + "已停止" | 页脚红字说明重开方式；刷新按钮禁用 |
| **无限制** | 已同步、`windows` 为空 | 一个满环（`--ok`），中心 `∞`；名称"额度"，下方"无限制" | `∞ 无限制` | "当前套餐没有额度窗口限制" |
| **只有一个窗口** | `windows.length === 1` | 一个额度块；L 档显示今日块 | 一行 | 一个块 |

状态优先级（同时满足时取最上面的）：已停止 > 同步失败（无数据）> 加载中 > 过期 > 同步失败（有数据）> 重置中 / 已用完 / 危险 / 告急 > 正常。告急类状态按窗口独立判断，同步类状态作用于整个看板。

---

## 6. 四种图标样式

| 样式 | 表意 | 侧栏 M 档尺寸 | 等级着色 | 动效 |
|---|---|---|---|---|
| 圆环 ring | 环形填充 = 剩余 | 36px | 填充随等级变色 | 数值变化 600ms 过渡 |
| 沙漏 hourglass | 上半部沙量 = 剩余（按玻璃截面积换算，现有 `SAND_LEVEL`） | 29×42 | 告急/危险/过期时沙子变色（现在只有危险/过期变色，需补告急） | **沙流改为只在消耗后 4s 内流动**（现在只要有沙就一直流，会长期吸引余光）；重置时翻转一次 |
| 咖啡 coffee | 液面 = 剩余 | 36×41 | 液体保持咖啡色（隐喻）；**告急/危险时杯身描边和百分比变色**（现在咖啡样式完全不显示等级，需补） | 蒸汽只在剩余 ≥ 30% 时显示，且只飘 3 次后静止 |
| 电池 battery | 电量 = 剩余 | 29×48 | 填充随等级变色 | 距重置 10 分钟内显示闪电 + 1.6s 呼吸 |

- 所有样式都必须**同时显示百分比文字**，不能只靠图形表达。
- 等级颜色同时作用于百分比文字（`--warn-text` / `--danger-text`），保证非圆环样式也能读出告急。
- 极窄栏和 S 档里的沙漏去掉高光线，咖啡去掉蒸汽，以免糊成一团。

---

## 7. 视觉 Token

### 7.1 色彩

v1.0 把"填充色"（图形，要求 ≥ 3:1）和"文字色"（≥ 4.5:1）拆成两组。下表的对比度基于 Codex 浅色侧栏底 `#f0f2f5`、深色侧栏底 `#18191b`，以及卡片底色。

| Token | 浅色 | 深色 | 说明 / 对比度 |
|---|---|---|---|
| `--fg` | `#2f3432` | `#e6e9e7` | 正文；11.3 / 14.4 |
| `--muted` | **`#5f6663`**（原 `#6f7673`） | `#9aa29e` | 次要文字。原值在侧栏底上只有 4.15，改后 5.25；深色 6.7 |
| `--track` | `#dde2df` | `#3a3f3d` | 轨道（装饰） |
| `--ok` | `#5e7f6b` | `#86b097` | 填充；3.96 / 7.3 |
| `--ok-text` | `#4a6a57` | `#86b097` | 选中态文字；5.36 |
| `--warn` | **`#a8731f`**（原 `#b7812f`） | `#d9a65a` | 填充。原值只有 3.02，改后 3.64 |
| `--warn-text` | `#8f6116` | `#e2b36b` | 4.81 / 9.1 |
| `--danger` | `#c0533f` | `#e07d6a` | 填充；4.11 / 6.1 |
| `--danger-text` | `#b0442f` | `#ef8a76` | 5.04 / 7.2 |
| `--stale` | **`#878d8a`**（原 `#a3a9a6`） | `#6c7370` | 过期填充。原值只有 2.13，改后 3.02；过期时文字一律用 `--muted` |
| `--line` | `#e3e6e4` | `#3a3f3d` | 分隔线 |
| `--card` / `--cardborder` | `#ffffff` / `#e6e8e7` | `#232625` / `#363a38` | 卡片 |
| `--btnhover` | `#f1f3f2`（侧栏上用 `rgba(0,0,0,.05)`） | `#2e3230`（侧栏上用 `rgba(255,255,255,.06)`） | 悬停底 |
| `--focus` | `#3d6b52` | `#86b097` | 2px 焦点环；对两种底色均 ≥ 3:1 |
| 图标专用 | `--bolt --sand --sand2 --wood1 --wood2 --glass --glassline` | 同现有 | 不变 |

- `@media (prefers-contrast: more)`：`--muted` 改用 `--fg`，`--track` 加深一级，焦点环改为 3px。
- `@media (forced-colors: active)`：填充用 `Highlight`，轨道用 `GrayText`，文字用 `CanvasText`，焦点用系统 `outline`。
- 可选增强：如果能在 `document.documentElement` 上读到 Codex 自己的颜色变量，就优先用它的前景/次要色，以上值作为后备（需要研发实测变量名）。

### 7.2 字号与字重

| 用途 | 字号 / 行高 | 字重 |
|---|---|---|
| 卡片大数字 | 22px / 1.15 | 600 |
| 统计页总量 | 26px / 1.15 | 650 |
| 卡片小节标题、页签 | 12~13px | 500 / 600 |
| 卡片正文、行 | 12px / 1.5 | 400 |
| 卡片辅助、页脚 | 11px / 1.45 | 400 |
| 侧栏名称、标签 | 11px | 400 |
| 侧栏数值 | 10~10.5px | 500 |
| **最小字号** | **10px**（现有热力图图例 9px、月份 8px，需上调到 10px） | — |

### 7.3 间距、圆角、阴影

- 基准 4px：2 / 4 / 6 / 8 / 12 / 16。
- 圆角：侧栏块 8px，展开容器 10px，卡片 14px，卡片内按钮 7~8px，页签容器 9px。
- 卡片阴影：浅色 `0 8px 28px rgba(0,0,0,.14)`；深色 `0 8px 28px rgba(0,0,0,.45)` 再加 `--cardborder` 描边。
- 卡片内边距 12px；块间距 12px；页脚上方 1px `--line`。

---

## 8. 动效（克制）

| 场景 | 动效 | 时长 / 曲线 |
|---|---|---|
| 数值变化 | 环/条/沙/液面过渡 | 600ms ease |
| 进入告急或危险 | 单次缩放脉冲 1 → 1.06 → 1，同时变色 | 600ms，**只播一次** |
| 重置完成 | 填充 0 → 新值 | 800ms ease-out；沙漏翻转 900ms（现有） |
| 重置中 | 25% 弧旋转 | 1.2s linear，最长 30s |
| 加载骨架 | 透明度呼吸 | 1.6s，最长 10s |
| 档位切换 | 交叉淡入 | 120ms |
| 卡片打开/关闭 | 透明度 0→1，位移 4px | 140ms / 100ms |
| 悬停提示 | 500ms 延迟后淡入 | 100ms |

- 侧栏文字**按分钟更新**，不再逐秒跳动；秒级倒计时只在卡片里出现。
- `document.hidden` 或 Codex 窗口失焦时暂停所有装饰性循环（沙流、蒸汽、充电呼吸）。
- `prefers-reduced-motion: reduce`：关闭所有过渡和循环；重置中改为静态虚线环；脉冲改为直接变色。

---

## 9. 可访问性

**键盘**

- 看板是一个 `role="toolbar"`，`aria-orientation="vertical"`，`aria-label="{{NAME}} 额度"`，在 Tab 序列里只占**一个停靠点**。
- 用 roving tabindex 在块之间移动：↑/↓ 切换块，Home/End 跳到首尾，Enter/Space 打开卡片（锚定当前块）。
- 卡片打开后焦点移到当前页签；Esc 或"关闭"按钮关闭卡片，**焦点回到打开它的块**（现在没有回焦，需补）。
- 页签 ←/→ 切换（现有），补充 Home/End；统计周期改为 `role="radiogroup"`，方向键切换。
- 焦点环：2px `--focus`，`outline-offset:1px`，只在 `:focus-visible` 时显示。

**读屏**

- 每个块是 `<button aria-haspopup="dialog" aria-expanded aria-controls>`，`aria-label` 写完整句子，例如"5 小时额度剩余 72%，4 小时 2 分钟后重置。按回车查看详情"。时长用读屏友好的长格式（§11.4）。
- 块内的可视文字和 SVG 全部 `aria-hidden="true"`，避免逐字读出。
- `aria-label` 最多每分钟更新一次。
- 在 Shadow DOM 内放一个视觉隐藏的 `role="status" aria-live="polite"`，**只在状态跳变时播报**：进入告急、进入危险、已用完、已重置、同步程序已停止。同一窗口的同一等级只播一次。
- 卡片 `role="dialog"`，`aria-label` 随页签变化（现有），`aria-modal="false"`（不锁定焦点，也不遮挡 Codex）。
- 热力图、柱图保留现有 `role="list"` 与逐项 `aria-label`。

**对比度与命中区**：文字 ≥ 4.5:1，图形 ≥ 3:1（见 §7.1）；不只用颜色表达状态（另有文字、圆点或图形）；侧栏块命中区 ≥ 44px 高、整列宽。

---

## 10. 详情卡片

### 10.1 通用

- 宽度：沿用现有逻辑（跟随展开侧栏或相邻对话面板宽度，收起时 260px），**上限从 480px 收到 340px**，避免内容被拉得太散。英文文案已按 260px 校验。
- 位置：沿用现有逻辑（rail 右侧 +10px，垂直以触发块中心对齐并在视口内夹取，支持缩放补偿）。
- **头部改造**：去掉"剩余额度 / 用量洞察"标题行，头部改为 `[额度 | 用量] 页签` + `⚙ 设置` + `× 关闭`，省出约 30px。对话框的无障碍名称仍用原标题。

```
┌───────────────────────────────┐
│ [ 额度 | 用量统计 ]      ⚙  × │  36px
├───────────────────────────────┤
│ 5 小时额度          72% 剩余  │
│ ████████████████▏░░░░░░░      │  6px 进度条 + 节奏刻度
│ 距重置 04:02:44   今天 21:51  │
│ 节奏正常 · 按当前速度可用到重置│  11px --muted（偏快时用 --warn-text）
│                               │
│ 每周额度            46% 剩余  │
│ ███████▏░░░░░░░░░░░░░░░░      │
│ 距重置 1天 04:11:43  周五 00:27│
├───────────────────────────────┤
│ ● 自动同步 · 14 秒前更新   ↻  │  页脚
└───────────────────────────────┘
```

### 10.2 额度页

- 每块三行：标题行（名称 + 大号百分比）、进度条、时间行（左边倒计时、右边重置时刻，**两种时间同时显示**，不再需要"时间显示"开关来决定卡片内容；开关只影响侧栏）。
- 第四行"节奏"按条件显示（§3.5）；已用完时改为"已用完 · {t}后恢复"。
- 样式和时间两排按钮**移到设置页**：它们是设置一次就不再改的偏好，常驻占约 56px。
- 页脚：左侧 6px 状态点（ok / warn / danger / stale）+ 文案；右侧刷新按钮改为 28px 图标按钮 `↻`，带 `aria-label="刷新"` 和 `title`，刷新中旋转。

### 10.3 用量统计页

- 周期切换使用与页签相同的分段控件样式（视觉层级低一级：高 26px，11px）。
- 总量大字 + 一行辅助（估算费用、非账单）；"本机日志 · 截至 15:00:00 · 部分记录"**移到页脚**，与刷新按钮放在一起（时间戳和刷新是同一件事）。
- 图表区：今天/7 天为柱图，30 天/全部为热力图（现有逻辑）；图例和月份字号提到 10px。
- 模型 Top 3（现有）；"归属未识别"和"其他模型"放同一行（现有）。
- 页脚：`本机日志 · 截至 15:00 · 约 30 秒更新   ↻`。
- 卡片最高 460px，内容区滚动（现有）。

### 10.4 设置页（新增，⚙ 进入，← 返回）

| 项 | 控件 | 默认 |
|---|---|---|
| 图标样式 | 4 个带小图标预览的单选块 | 圆环 |
| 时间显示（侧栏） | 分段：距重置 / 截止时间 | 距重置 |
| 侧栏密度 | 分段：自动 / 详细 / 紧凑 | 自动 |
| 在侧栏显示今日 Token | 开关 + 说明"每 5 分钟最多读取一次本机日志，窗口隐藏时暂停" | 开 |
| 显示节奏标记 | 开关 | 开 |
| 语言 | 分段：跟随 Codex / 简体中文 / English | 跟随 Codex |
| 关于 | `{{NAME}} 1.0 · 非官方 · 数据只在本机处理`（"非官方"标识，2026-11-28 定） | — |

偏好存在 `localStorage`，键名 `{{name-id}}:style`、`:time`、`:density`、`:today`、`:pace`、`:lang`；首次读取时迁移旧键 `chatgpt-usage-visualizer:style/time`。

---

## 11. 文案表与格式规则

### 11.1 语言选择

1. 设置里选了语言就用设置值；
2. 否则看命中的挂载点：`button[aria-label="用量"]` → `zh-CN`，`button[aria-label="Usage"]` → `en`；
3. 否则看 `document.documentElement.lang`，再看 `navigator.language`（`zh*` → zh-CN，其余 → en）。

窗口名称改为在组件内根据 `windowMinutes` 本地化（Node 侧继续下发 `label` 作为兼容后备）。

### 11.2 文案表

格式：`'key': ['zh-CN', 'en'],`，可直接粘贴进 JS 对象。`{x}` 为插值；`★` 为 v1.0 新增，未标注的是现有文案的迁移。en 中用 `|` 分隔单复数（`one|other`），配合 `Intl.PluralRules` 使用。

```js
// key: [zh-CN, en]
const STRINGS = {
  // ── 通用 ──
  'app.name':                ['{{NAME}}', '{{NAME}}'],                               // ★
  'common.close':            ['关闭', 'Close'],
  'common.refresh':          ['刷新', 'Refresh'],
  'common.refreshing':       ['刷新中…', 'Refreshing…'],
  'common.updating':         ['更新中…', 'Updating…'],
  'common.retry':            ['重试', 'Retry'],                                      // ★
  'common.back':             ['返回', 'Back'],                                       // ★
  'common.settings':         ['设置', 'Settings'],                                   // ★
  'common.unknown':          ['未知', 'Unknown'],
  'common.unknownTime':      ['未知时间', 'Unknown time'],
  'common.none':             ['—', '—'],

  // ── 额度窗口名称（原 normalize.js windowLabel）──
  'window.weekly':           ['每周', 'Weekly'],
  'window.days':             ['{n} 天', '{n}-day'],
  'window.hours':            ['{n} 小时', '{n}-hour'],                                // 300 分钟 → "5 小时" / "5-hour"
  'window.minutes':          ['{n} 分钟', '{n}-min'],
  'window.generic':          ['额度', 'Limit'],
  'window.title':            ['{label}额度', '{label} limit'],                        // 卡片块标题："5 小时额度" / "5-hour limit"

  // ── 图标样式与时间模式 ──
  'style.ring':              ['圆环', 'Ring'],
  'style.hourglass':         ['沙漏', 'Hourglass'],
  'style.coffee':            ['咖啡', 'Coffee'],
  'style.battery':           ['电池', 'Battery'],
  'time.countdown':          ['距重置', 'Countdown'],
  'time.deadline':           ['截止时间', 'Reset time'],
  'label.ring.countdown':    ['距重置', 'Resets in'],
  'label.ring.deadline':     ['重置时间', 'Resets at'],
  'label.hourglass.countdown': ['距翻转', 'Flips in'],
  'label.hourglass.deadline':  ['翻转时间', 'Flips at'],
  'label.coffee.countdown':  ['距续杯', 'Refill in'],
  'label.coffee.deadline':   ['续杯时间', 'Refill at'],
  'label.battery.countdown': ['距充满', 'Full in'],
  'label.battery.deadline':  ['充满时间', 'Full at'],
  'label.short.countdown':   ['距重置', 'In'],                                       // ★ 极窄栏（< 48px）en 兜底
  'label.short.deadline':    ['重置', 'At'],                                         // ★
  'verb.ring':               ['重置', 'resets'],                                      // ★ 展开行
  'verb.hourglass':          ['翻转', 'flips'],                                       // ★
  'verb.coffee':             ['续杯', 'refills'],                                     // ★
  'verb.battery':            ['充满', 'full'],                                        // ★

  // ── 侧栏看板 ──
  'rail.toolbar':            ['{{NAME}} 额度', '{{NAME}} usage'],                     // ★ toolbar aria-label
  'rail.open':               ['查看剩余额度', 'View remaining usage'],
  'rail.item.aria':          ['{label}额度剩余 {pct}%，{when}。按回车查看详情', '{label} limit: {pct}% left, {when}. Press Enter for details'], // ★
  'rail.when.in':            ['{t}后{verb}', '{verb} in {t}'],                        // ★ 用于 aria/提示，t 为长格式时长
  'rail.when.at':            ['{t}{verb}', '{verb} at {t}'],                          // ★
  'rail.syncing':            ['同步中…', 'Syncing…'],
  'rail.syncFailed':         ['同步失败', 'Sync failed'],
  'rail.stale':              ['已过期', 'Stale'],                                    // 原 '数据已过期'，窄栏超宽
  'rail.unlimited':          ['无限制', 'Unlimited'],
  'rail.stopped':            ['已停止', 'Stopped'],                                  // ★
  'rail.resetting':          ['重置中', 'Resetting'],
  'rail.usedUp':             ['已用完', 'Used up'],                                  // ★
  'rail.today':              ['今日', 'Today'],                                      // ★
  'rail.today.aria':         ['今日本机记录 {n} Token，含近 7 天趋势。按回车查看用量统计', 'Today on this Mac: {n} tokens, with a 7-day trend. Press Enter for usage'], // ★
  'row.in':                  ['{t}后{verb}', 'in {t}'],                               // ★ 展开行："3:42后重置" / "in 3:42"
  'row.at':                  ['{t} {verb}', 'at {t}'],                                // ★ "21:51 重置" / "at 21:51"
  'row.usedUp':              ['已用完 · {t}后恢复', 'Used up · back in {t}'],         // ★
  'row.today':               ['今日 {n} Token', 'Today {n} tokens'],                  // ★

  // ── 悬停提示 ★ ──
  'tip.window':              ['{label}额度 · 剩余 {pct}% · {when}', '{label} limit · {pct}% left · {when}'],
  'tip.today':               ['今日 {n} Token · 点击查看用量统计', 'Today {n} tokens · Click for usage'],
  'tip.syncFailed':          ['同步失败，显示的是 {ago} 的数据', 'Sync failed; showing data {ago}'],
  'tip.stale':               ['数据可能已过期 · {ago}', 'Data may be stale · {ago}'],
  'tip.stopped':             ['同步程序已停止，请退出 Codex 后从程序坞重新打开', 'Sync helper stopped. Quit Codex and reopen it from the Dock'],

  // ── 读屏播报 ★ ──
  'ann.warn':                ['{label}额度剩余 {pct}%，已低于 {th}%', '{label} limit at {pct}%, below {th}%'],
  'ann.danger':              ['{label}额度告急，剩余 {pct}%', '{label} limit critical: {pct}% left'],
  'ann.usedUp':              ['{label}额度已用完，{t}后恢复', '{label} limit used up; back in {t}'],
  'ann.reset':               ['{label}额度已重置', '{label} limit has reset'],
  'ann.stopped':             ['同步程序已停止', 'Sync helper stopped'],

  // ── 卡片：框架 ──
  'card.quota':              ['剩余额度', 'Remaining usage'],                         // 对话框 aria-label
  'card.insights':           ['用量洞察', 'Usage insights'],
  'tabs.aria':               ['额度与统计', 'Limits and usage'],
  'tabs.quota':              ['额度', 'Limits'],
  'tabs.insights':           ['用量统计', 'Usage'],
  'card.insightsUnavailable':['统计视图暂不可用，请重新启动组件。', 'Usage view is unavailable. Restart the widget.'],

  // ── 卡片：额度页 ──
  'quota.left':              ['剩余', 'left'],                                       // "72% 剩余" / "72% left"
  'quota.refreshTitle':      ['立即同步一次（不影响自动同步）', 'Sync now (automatic sync continues)'],
  'quota.remainingFull':     ['还有 {t}', '{t} left'],
  'quota.pace.ok':           ['节奏正常 · 按当前速度可用到重置', 'On pace · lasts until reset'],          // ★
  'quota.pace.hot':          ['节奏偏快 · 按当前速度约 {t}后用完', 'Running hot · empty in about {t} at this rate'], // ★
  'quota.pace.tickAria':     ['节奏标记：均匀使用时此刻应剩余 {pct}%', 'Pace marker: {pct}% would remain at an even pace'], // ★
  'quota.usedUp':            ['已用完 · {t}后恢复', 'Used up · back in {t}'],          // ★
  'quota.resetting':         ['正在确认新额度…', 'Confirming new limit…'],             // ★
  'quota.unlimited':         ['当前套餐没有额度窗口限制', 'No usage windows on this plan'], // ★
  'quota.noData':            ['还没拿到额度数据，会自动重试', 'No usage data yet. Retrying automatically'], // ★

  // ── 卡片：页脚同步状态 ──
  'ft.stopped':              ['同步程序已停止，请退出 Codex 后从程序坞重新打开', 'Sync helper stopped. Quit Codex and reopen it from the Dock'],
  'ft.syncing':              ['正在同步…', 'Syncing…'],
  'ft.failed':               ['同步失败，稍后自动重试', 'Sync failed. Retrying automatically'],
  'ft.failedAgo':            ['同步失败，稍后自动重试 · {ago}', 'Sync failed, retrying · {ago}'],
  'ft.stale':                ['数据可能已过期 · {ago}', 'Data may be stale · {ago}'],
  'ft.auto':                 ['自动同步 · {ago}', 'Auto sync · {ago}'],
  'ft.fromSessions':         [' · 来自会话记录', ' · from session logs'],
  'ago.now':                 ['刚刚更新', 'Updated just now'],
  'ago.s':                   ['{n} 秒前更新', 'Updated {n}s ago'],
  'ago.m':                   ['{n} 分钟前更新', 'Updated {n}m ago'],
  'ago.h':                   ['{n} 小时前更新', 'Updated {n}h ago'],

  // ── 卡片：用量统计页（原 insightsView.js）──
  'ins.periodAria':          ['统计周期', 'Period'],
  'ins.period.day':          ['今天', 'Today'],
  'ins.period.week':         ['近7天', '7 days'],
  'ins.period.month':        ['近30天', '30 days'],
  'ins.period.all':          ['全部', 'All'],
  'ins.meta.notScanned':     ['本机日志 · 尚未扫描', 'Local logs · not scanned yet'],
  'ins.meta.noSnapshot':     ['本机日志 · 尚无可用快照', 'Local logs · no snapshot yet'],
  'ins.meta.asOf':           ['本机日志 · 截至 {time}', 'Local logs · as of {time}'],
  'ins.meta.partial':        [' · 部分记录', ' · partial'],
  'ins.meta.title':          ['{start} 至 {end} · {tz}；扫描时间 {scanned}。仅统计已落盘日志，并非逐秒实时或完整账号账单。', '{start} to {end} · {tz}; scanned {scanned}. Counts only logs saved to disk; not real-time and not a full account bill.'],
  'ins.meta.startFallback':  ['已扫描起点', 'earliest scanned'],
  'ins.meta.endFallback':    ['今天', 'today'],
  'ins.meta.tzFallback':     ['本地时区', 'local time zone'],
  'ins.refreshTitle':        ['两次扫描至少间隔{cadence}；仅统计已落盘日志，以扫描时间为准', 'At least {cadence} between scans; counts only logs saved to disk, as of scan time'],
  'ins.cadence':             ['可见时约{cadence}更新', 'Updates about every {cadence} while open'],
  'ins.seconds':             ['{n}秒', '{n}s'],
  'ins.ann.loadingOld':      ['更新中，暂显示上次结果', 'Updating; showing the last result'],
  'ins.ann.loading':         ['正在读取本机日志…', 'Reading local logs…'],
  'ins.ann.errorOld':        ['更新失败，显示上次结果', 'Update failed; showing the last result'],
  'ins.ann.stale':           ['快照已过期，等待更新', 'Snapshot is stale; waiting for an update'],
  'ins.status.idle':         ['打开统计后读取本机记录', 'Local records are read when this tab is open'],
  'ins.status.loading':      ['正在统计已落盘的记录…', 'Counting records saved to disk…'],
  'ins.status.error':        ['读取失败，请稍后刷新', 'Could not read logs. Refresh later'],
  'ins.status.disabled':     ['本地统计已关闭', 'Local stats are turned off'],
  'ins.status.unavailable':  ['统计暂不可用', 'Stats unavailable'],
  'ins.unit':                ['Token', 'tokens'],
  'ins.totalAria':           ['{n} Token', '{n} tokens'],
  'ins.price':               ['估算 {money} · {partial}非账单', 'Est. {money} · {partial}not a bill'],
  'ins.price.partial':       ['仅已定价部分 · ', 'priced part only · '],
  'ins.price.none':          ['费用未定价', 'No pricing set'],
  'ins.price.title':         ['输入 {in} · 其中缓存 {cached} · 输出 {out}；使用本地配置费率估算，未定价 {unpriced} Token。', 'Input {in} · cached {cached} · output {out}; estimated with local rates; {unpriced} tokens unpriced.'],
  'ins.money.unpriced':      ['未定价', 'Unpriced'],
  'ins.month':               ['{m}月', '{mon}'],                                     // en 用 Intl 短月名：Aug
  'ins.heat.aria':           ['每日 Token 热力图，{start}至{end}；颜色深表示已观察到更多用量，条纹表示无法确认', 'Daily token heatmap, {start} to {end}; darker means more observed usage, stripes mean unconfirmed'],
  'ins.heat.cellNone':       ['{date} · 无可确认记录', '{date} · no confirmed records'],
  'ins.heat.cellPartial':    ['（扫描覆盖不完整）', ' (scan coverage incomplete)'],
  'ins.heat.cell':           ['{date} · {n} Token', '{date} · {n} tokens'],
  'ins.heat.cellObserved':   ['{date} · 已观察到 {n} Token（可能不完整）', '{date} · {n} tokens observed (may be incomplete)'],
  'ins.heat.last90':         ['近90天 · ', 'Last 90 days · '],
  'ins.heat.less':           ['少', 'Less'],
  'ins.heat.more':           ['多', 'More'],
  'ins.heat.unconfirmed':    ['未确认', 'Unconfirmed'],
  'ins.heat.noDates':        ['暂无可用日期记录', 'No dated records yet'],
  'ins.chart.aria':          ['已扫描记录的每日 Token 趋势', 'Daily token trend from scanned records'],
  'ins.chart.caption':       ['每日趋势', 'Daily trend'],
  'ins.models.title':        ['模型 Top 3', 'Top 3 models'],
  'ins.models.by':           ['按 Token', 'By tokens'],
  'ins.models.hint':         ['按日志记录的配置模型归属；总量包含未展示的模型', 'Attributed to the model configured in logs; the total includes models not shown'],
  'ins.model.noName':        ['未记录名称', 'Unnamed'],
  'ins.model.unknown':       ['未知模型', 'Unknown model'],
  'ins.model.title':         ['{name}：输入 {in} · 其中缓存 {cached} · 输出 {out} · {money}', '{name}: input {in} · cached {cached} · output {out} · {money}'],
  'ins.models.empty':        ['该周期暂无模型记录', 'No model records in this period'],
  'ins.unassigned':          ['归属未识别 {n}', 'Unattributed {n}'],
  'ins.unassigned.title':    ['这些 {n} Token 来自本机 Codex 日志，但缺少可匹配的模型上下文（例如上下文在扫描范围外，或记录无法关联）。已计入总量，不代表额外模型，也不会猜分给某个模型。', 'These {n} tokens come from local Codex logs but have no matching model context (for example, the context is outside the scanned range or cannot be linked). They are counted in the total, are not an extra model, and are never guessed into one.'],
  'ins.other':               ['其他模型 {n}', 'Other models {n}'],
  'ins.other.title':         ['{n} Token；总量始终包含前三之外的模型', '{n} tokens; the total always includes models beyond the top 3'],
  'ins.legacy':              ['含旧格式推算', 'Includes legacy-format estimates'],

  // ── 设置页 ★ ──
  'set.title':               ['设置', 'Settings'],
  'set.style':               ['图标样式', 'Icon style'],
  'set.time':                ['侧栏时间显示', 'Sidebar time'],
  'set.density':             ['侧栏密度', 'Sidebar density'],
  'set.density.auto':        ['自动', 'Auto'],
  'set.density.full':        ['详细', 'Detailed'],
  'set.density.compact':     ['紧凑', 'Compact'],
  'set.today':               ['在侧栏显示今日 Token', 'Show today’s tokens in the sidebar'],
  'set.today.hint':          ['每 5 分钟最多读取一次本机日志，窗口隐藏时暂停', 'Reads local logs at most every 5 minutes; paused while hidden'],
  'set.pace':                ['显示节奏标记', 'Show pace marker'],
  'set.pace.hint':           ['刻度表示均匀使用时此刻应剩余的位置', 'The tick shows where you’d be at an even pace'],
  'set.lang':                ['语言', 'Language'],
  'set.lang.auto':           ['跟随 Codex', 'Match Codex'],
  'set.lang.zh':             ['简体中文', '简体中文'],
  'set.lang.en':             ['English', 'English'],
  'set.about':               ['{{NAME}} {version} · 非官方 · 数据只在本机处理', '{{NAME}} {version} · Unofficial · Data stays on this Mac'],

  // ── 时间与时长片段（规则见 §11.3 / §11.4）──
  'dur.dh':                  ['{d}天{h}时', '{d}d {h}h'],
  'dur.hm':                  ['{h}:{mm}', '{h}:{mm}'],
  'dur.m':                   ['{m}分', '{m}m'],                                      // ★
  'dur.lt1m':                ['<1分', '<1m'],                                         // ★
  'dur.fullDay':             ['{d}天 ', '{d}d '],                                     // 卡片完整倒计时前缀
  'dur.long.d':              ['{n} 天', '{n} day|{n} days'],                          // ★ 读屏
  'dur.long.h':              ['{n} 小时', '{n} hour|{n} hours'],                      // ★
  'dur.long.m':              ['{n} 分钟', '{n} minute|{n} minutes'],                  // ★
  'dur.long.lt1m':           ['不到 1 分钟', 'less than a minute'],                   // ★
  'day.today':               ['今天', 'Today'],                                      // ★ 卡片重置时刻
  'day.tomorrow':            ['明天', 'Tomorrow'],
  'day.tomorrowShort':       ['明天', 'Tmr'],                                        // ★ 窄栏
  'day.weekday':             ['周{w}', '{w}'],                                       // w：zh 日一二三四五六；en Intl weekday:'short'
  'reset.at':                ['{date} {time} 重置', 'Resets {date} {time}'],          // "11/4 16:27 重置" / "Resets Nov 4 16:27"

  // ── 启动器（Node 侧，可选）──
  'launcher.broken.title':   ['{{NAME}} 启动器已失效', '{{NAME}} launcher is broken'],
  'launcher.broken.body':    ['找不到 Node 或工具文件，请重新运行安装。', 'Node or the tool files are missing. Run the installer again.'],
};
```

### 11.3 时长与时间格式规则

**倒计时（`s` = 距重置秒数）**

| 范围 | 窄栏 / 展开行（分钟精度） | 卡片（秒精度） | 读屏（长格式） |
|---|---|---|---|
| `s === null` | `—` | `—` | 未知 / unknown |
| `s ≤ 0` | 重置中 / Resetting | 重置中… / Resetting… | 正在重置 / resetting |
| `< 60` | `<1分` / `<1m` | `00:00:42` | 不到 1 分钟 / less than a minute |
| `60 ~ 3599` | `42分` / `42m` | `00:42:10` | 42 分钟 / 42 minutes |
| `3600 ~ 86399` | `4:02`（h:mm，小时不补零） | `04:02:44` | 4 小时 2 分钟 / 4 hours 2 minutes |
| `≥ 86400` | `1天4时` / `1d 4h`（小时不补零） | `1天 04:11:43` / `1d 04:11:43` | 1 天 4 小时 / 1 day 4 hours |

- 全部向下取整，比如 `4:02:59` 显示 `4:02`。不要四舍五入，否则会出现"已到 0 分钟但还没重置"。
- 1 小时以内改用 `42分`，是为了避免 `0:42` 被误读成"42 秒"或"0 点 42 分"。
- 侧栏文字只在分钟变化时重绘，卡片打开时才逐秒更新。

**截止时刻（`ts` = 重置时刻）**

| 与今天相差 | 窄栏（两行） | 卡片 / 展开行 |
|---|---|---|
| 当天 | `21:51` | `今天 21:51` / `Today 21:51` |
| 明天 | `明天⏎00:18` / `Tmr⏎00:18` | `明天 00:18` / `Tomorrow 00:18` |
| 2~6 天 | `周五⏎00:27` / `Fri⏎00:27` | `周五 00:27` / `Fri 00:27` |
| ≥ 7 天 | `11/12⏎00:27` / `Nov 12⏎00:27` | `11/12 00:27` / `Nov 12, 00:27` |

- zh 一律 24 小时制。en 跟随系统 `hourCycle`：h23 显示 `16:27`；h12 在卡片显示 `4:27 PM`，在窄栏显示 `4:27p`（宽度限制）。
- 日期：zh `M/D`（不补零）；en `Intl` 的 `{month:'short', day:'numeric'}`。

**数字**

- 百分比：`Math.round(100 − usedPercent)`，夹在 0~100 之间；`0 < 剩余 < 1` 时显示 `<1%`，只有 `usedPercent ≥ 100` 才算"已用完"。
- Token：两种语言都用 `Intl.NumberFormat('en-US', {notation:'compact', maximumFractionDigits:1})` 的 K/M/B（不用"万/亿"，保持短且一致）；小于 1000 显示原值。精确值（提示、aria）用当前语言的千分位：`1,234,567`。
- 金额：`$24.02`；小于 $1 时保留 4 位小数（现有）。

### 11.4 文案语气

- zh：短句、无感叹号、不用"您"；状态用"已…/…中"。en：句首大写，不加句号（完整句子除外），用 `…` 而非 `...`。
- "额度"统一译为 *limit*，"用量"统一译为 *usage*，"Token" 在 en 中小写复数 *tokens*。

---

## 12. 交互细节

| 操作 | 行为 |
|---|---|
| 单击额度块 | 打开卡片额度页，锚定该块中心（现有 `popAnchorRatio`） |
| 单击今日块 / 今日行 | 打开卡片"用量统计"页，周期为"今天" |
| 再次单击同一块 | 关闭卡片 |
| 悬停 500ms | 顶层小提示（1 行，11px），内容为 `tip.window` 等；卡片打开时不显示 |
| 外部点击 / Esc | 关闭卡片，焦点回到触发块（Esc 时） |
| 刷新 | 图标旋转；收到新数据或 15s 后恢复（现有） |
| 同步程序已停止 | 刷新禁用；页脚和提示给出重开方式 |
| 窗口高度变化 | 自动换档（§3.3），卡片打开时同步重新定位 |

---

## 13. 今日 Token 的数据刷新（研发重点）

现状：统计扫描只在卡片"用量统计"页打开且可见时，每约 30 秒触发一次。侧栏要显示今日 Token，需要一条**低频后台节奏**：

- 只有当今日块实际渲染出来（L 档或展开"详细"密度，且设置开启）时才请求；
- 最多每 5 分钟一次；会话文件变化时触发（复用 `watchSessions`），同样受 5 分钟节流；
- `document.hidden` 时暂停；Node 侧 `minRefreshMs` 仍是下限；
- 快照超过 15 分钟未更新时，数值改用 `--muted` 并在提示里注明时间；
- 隐私不变：仍然只在本机读取，不新增上传或持久化。

---

## 14. 在线演示页（demo/index.html）改版

**目标**：首屏 5 秒内讲清"把 Codex 侧栏空白变成额度看板"，并且可以直接上手玩。

### 14.1 结构

1. **顶栏**：`{{NAME}}` 文字标 + `中文 / EN` 切换 + 深浅色切换 + GitHub 链接。语言写入 `?lang=en`，默认跟随浏览器。
2. **首屏（左文右图）**
   - 主标题：**把 Codex 侧栏的空白，变成额度看板** / *Turn the empty space in Codex's sidebar into a usage dashboard*
   - 副标题：5 小时与每周额度、重置倒计时、今日 Token——就放在你本来就会看的地方。数据只在本机处理。/ *5-hour and weekly limits, reset countdowns and today's tokens — right where you already look. Data stays on your Mac.*
   - 按钮：`复制安装指令（交给 AI 助手）`（主）、`查看源码`（次）；下方小字"非官方工具，与 OpenAI 无关"。
   - 右侧：模拟 Codex 窗口（加载真实组件代码），顶部分段控件 **`安装前 | 安装后`**。首次进入自动播放一次：空白侧栏 → 组件淡入（`prefers-reduced-motion` 时直接显示"安装后"）。
3. **试一试**（首屏下方、窗口正下方的一条控制带）
   - 场景：`正常 / 告急 / 已用完 / 重置中 / 同步失败 / 数据过期 / 只有每周额度`
   - 样式：`圆环 / 沙漏 / 咖啡 / 电池`
   - 侧栏：`图标栏 52px / 展开 260px`
   - **窗口高度滑杆（480~900px）**：直接展示 L → M → S → XS 的降级，这是 v1.0 的关键卖点
   - 保留"模拟消耗 / 重置"按钮；角落固定"模拟数据"标记。
4. **三张说明卡**：一眼可读（剩余 % + 倒计时）/ 不打扰（无弹窗、无逐秒跳动）/ 只在本机（不上传、不读取凭证）。
5. **四种样式画廊**（直接渲染真实组件；旧的 `styles.gif` 已于 2026-11-28 删除）。
6. **安装**：AI 一句话安装 + 手动三步；卸载说明。
7. **常见问题**与免责声明。

### 14.2 实现要点

- 演示页和组件**共用同一份 `STRINGS`**，切换语言时组件同步切换，演示英文界面。
- 场景按钮直接拼 payload（现有 `payload()` 的扩展）；"窗口高度"通过改变模拟窗口高度触发真实测量逻辑，不要伪造档位。
- 窄屏（< 800px）：窗口模型整体 `transform: scale()` 适配宽度，控制带改为横向滚动的标签组。
- 不引入任何第三方脚本、字体或统计（与隐私承诺一致）。
- `<title>`：`{{NAME}} — Codex 侧栏额度看板`；补 `og:image`（用 `docs/images/sidebar-en-light.png`；旧的 `preview-light.png` 已删除）。

---

## 15. 启动器图标：区分方案

**问题**：`~/Applications` 下的启动器与原应用同名同图标，Spotlight 和"启动台"里会出现两个一模一样的条目。

| 方案 | 成本 | 效果 | 结论 |
|---|---|---|---|
| A. 只改显示名 | 极低：`CFBundleName` / `CFBundleDisplayName` 与 `.app` 文件名改为 `Codex · {{NAME}}` | Spotlight、程序坞悬停能区分；图标仍相同 | **必做（默认）** |
| B. 原图标加角标 | 低：系统自带工具即可（见下） | 一眼能区分，程序坞里仍能认出是 Codex | **推荐，与 A 同时做** |
| C. 全新图标 | 需要设计资产 | 区分最明显，但用户在程序坞里找不到"Codex" | 不推荐作为默认 |

**B 的实现（只用 macOS 自带工具，无需 Xcode、Homebrew 或 npm 依赖）**

1. 取图标：用 `osascript -l JavaScript` 调用 AppKit 的 `NSWorkspace.sharedWorkspace.iconForFile(原应用路径)`。这种方式对 `.icns` 和新式 `Assets.car` / `CFBundleIconName` 都有效；现有代码只读 `CFBundleIconFile`，在新系统上可能拿不到图标。
2. 合成：同一个 JXA 脚本里，用 `NSImage` + `NSGraphicsContext` 在 16/32/64/128/256/512/1024 各尺寸上绘制原图，再在右下角画角标：
   - 直径为图标的 38%，圆心位于 (78%, 78%)；
   - 白色 6% 描边 + `#3d6b52` 底 + 白色 3/4 圆环（与组件圆环同形）；
   - 32px 及以下只画 30% 直径的实心圆点，16px 不画（看不清）。
3. 导出 `NSBitmapImageRep` PNG 到临时 `AppIcon.iconset/`，再用 `iconutil -c icns` 生成 `AppIcon.icns`，写入启动器。
4. 任一步失败都回退到方案 A，**不阻塞安装**；提供 `--plain-icon` 选项跳过角标。
5. 替换后 `touch` 启动器，刷新 Finder 图标缓存；程序坞现有流程已经 `killall Dock`。

> `sips` 只能转换和缩放，不能合成图像，所以角标需要 JXA。合成只在用户本机进行，仓库里不包含、也不分发任何第三方图标。

---

## 16. 研发实现清单

1. **空白测量 + 档位选择**（§3.3）：跳过 spacer、按缩放换算、回差、溢出保护，不改宿主布局。
2. **形态切换**：宿主宽度 `< 120` 为窄栏，`≥ 120` 为展开行；保留 `< 48` 的 `data-compact`。
3. **i18n**：抽出 `STRINGS`，`t(key, vars)` 加复数支持；窗口名称在前端按 `windowMinutes` 本地化；语言检测见 §11.1。
4. **颜色 token**：拆分填充色和文字色（§7.1），所有样式的百分比文字都按等级着色。
5. **侧栏分钟精度**：只在分钟变化时重绘；`aria-label` 每分钟最多更新一次。
6. **节奏计算**（§3.5）：`windowMinutes` 缺失时整体跳过。
7. **今日 Token 低频刷新**（§13）。
8. **可访问性**：toolbar 加 roving tabindex、Esc 回焦、只在跳变时 live 播报。
9. **装饰动画收敛**：沙流只在消耗后流动，隐藏或失焦时暂停。
10. **卡片**：头部改页签，偏好移入设置页，宽度上限 340，统计页最小字号 10px。
11. **存储迁移**：`chatgpt-usage-visualizer:*` → `{{name-id}}:*`。
12. **测试需要同步更新**：`widget.test.js` 中 `'数据已过期'` 的侧栏断言要改为 `'已过期'`（卡片页脚的"数据可能已过期"不变）；新增档位选择（各档阈值和回差）、窄栏文字宽度 ≤ 48px（zh/en 两种语言）、节奏判定、语言检测、Esc 回焦等用例。

**验收清单（人工）**：窗口高度 480~1000 逐档拖动无抖动、无滚动条；四种样式 × 深浅色 × zh/en 截图比对 `mockups.html`；缩放 90% / 125% 下档位与卡片位置正确；VoiceOver 走完"进入看板 → 切块 → 打开卡片 → 切页签 → Esc 回焦"；告急只播报一次。
