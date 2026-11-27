# SideQuota v1.0 推广帖草稿

按 PRD 第 11 节"阶段 3：推广"的渠道准备。发帖前请确认 v1.0.0 已发布到 npm、仓库已公开、演示页可以打开。

## 通用要求

- **每一篇都必须写明**：① 非官方工具，与 OpenAI 无关；② 调试端口风险（端口开启期间本机任何程序都能控制 Codex，共享电脑不要用）。下面每篇草稿都已包含，改写时不要删掉。
- 只写代码里确实有的功能，不写"最好用""零风险"这类说法；不说"官方"，不用 OpenAI 标志或仿官方配色的配图。
- 名称写作 "SideQuota" 或 "SideQuota for Codex"，不要写 "Codex SideQuota"。
- 说明这是 ZGSQ-QIANG/chatgpt-usage-visualizer 的独立 fork，并致谢。
- 链接：
  - 仓库：https://github.com/hh-Sunny/sidequota
  - 中文说明：https://github.com/hh-Sunny/sidequota/blob/main/README.zh-CN.md
  - 演示页：https://hh-sunny.github.io/sidequota/demo/ （中文：`?lang=zh-CN`）
- **素材**：一段约 10 秒的 GIF，内容是侧栏空白处的组件和从程序坞启动的过程（PRD 要求）。可以用演示页的模拟数据录制（不含任何真实对话和个人信息）；静态图可用 `docs/images/` 下的两张截图。
- 发帖后两周内，评论和 Issue 尽量在 48 小时内回复。被问到风险时，直接引用 SECURITY.md 的威胁模型，不要淡化。
- 各平台都有自我推广规则（Reddit 各版块、V2EX 节点、Linux.do 分区），发帖前先读一遍版规。OpenAI 开发者社区要先确认是否允许展示第三方工具。

---

## V2EX（节点：分享创造）

**标题**：SideQuota：把 Codex 桌面端的 5 小时 / 每周额度放进左侧栏那片空白里（macOS，开源，非官方）

**正文**：

用 Codex 桌面端写代码时，我经常做到一半撞上 5 小时额度，或者到周末才发现每周额度快没了。官方要去"设置 → 用量"里看，菜单栏工具又离工作区太远，刘海屏上还容易被挡住。

Codex 左侧图标栏中间一直有一大片空白，于是做了 SideQuota：把两个额度的剩余百分比和重置倒计时直接放在那里，视线不用离开 Codex。

- 剩余低于 25% 变琥珀色、低于 10% 变红，同时始终显示数字
- 空间不够时自动逐级收起，不出现滚动条，不挤开原生按钮
- 点开有详情卡片和本机用量统计（今天 / 7 天 / 30 天的 Token、前三个模型），全部在本机计算，不上传
- 四种图标样式（圆环、沙漏、咖啡、电池），中英双语，跟随 Codex 界面语言
- 从程序坞启动，没有额外窗口；`sidequota update` 更新时不用重启 Codex

安装：把仓库链接发给 Codex / Claude Code 等 AI 助手，让它按 AGENTS.md 装；或者终端里 `npx -y sidequota@latest install`。需要 Node.js 22+。

**风险先说清楚**：这是非官方工具，与 OpenAI 无关，通过 Chromium 调试端口向 Codex 注入组件，可能违反使用条款。调试端口开启期间，本机任何程序（包括其他用户账户的程序）都能连上它控制 Codex。端口只监听 127.0.0.1，但这不是安全边界，所以共享电脑、公司受管设备请不要用。想临时关掉，直接打开原应用即可。详见仓库里的 SECURITY.md。

项目是 ZGSQ-QIANG/chatgpt-usage-visualizer 的独立 fork，感谢原作者。MIT 协议。

- 仓库：https://github.com/hh-Sunny/sidequota
- 在线演示（模拟数据，不用安装）：https://hh-sunny.github.io/sidequota/demo/?lang=zh-CN

---

## 即刻

用 Codex 桌面端的朋友：左侧图标栏中间那片空白，现在可以拿来看额度了。

SideQuota 把 5 小时和每周额度的剩余百分比、重置倒计时放在侧栏里，瞄一眼就知道还能不能开个大任务。点开还有本机用量统计，数据不出本机。macOS，开源。

注意：非官方工具，与 OpenAI 无关。它通过调试端口注入 Codex，端口开着时本机程序都能控制 Codex，共享电脑别用。

演示：https://hh-sunny.github.io/sidequota/demo/?lang=zh-CN
仓库：https://github.com/hh-Sunny/sidequota

---

## Linux.do（分区：开发调优或资源荟萃，以版规为准）

**标题**：[开源] SideQuota：Codex 桌面端侧栏额度看板，顺便聊聊调试端口注入的风险

**正文**：

做了一个 macOS 小工具，把 Codex 桌面端的 5 小时和每周额度显示在左侧图标栏的空白处。技术上有几个点可能大家会感兴趣：

1. **数据来源**：优先调用 Codex 应用自带的 `codex app-server` 的 `account/rateLimits/read`，不读 `~/.codex/auth.json`，也不直接请求后端接口；拿不到时退回读本机会话日志末尾的额度快照。
2. **注入方式**：启动器以 `--remote-debugging-port=<随机端口> --remote-debugging-address=127.0.0.1` 打开 Codex，后台 Node 进程（零依赖）通过 CDP 注入组件，组件跑在 Shadow DOM 里。
3. **端口处理**：安装时在 20000–39999 随机选端口，不再用 9222（容易被浏览器自动化工具占用）；注入前确认端口属于 Codex，并用 `lsof` 检查只监听回环地址，否则拒绝注入。
4. **不误伤任务**：需要重启 Codex 时先检测是否有任务在跑，弹窗让你确认，可以选"任务完成后确认重启"。`update` 只重启后台进程，不重启 Codex。

**风险**：非官方，与 OpenAI 无关，可能违反使用条款。调试端口开着的时候，本机任何进程都能连上去在 Codex 里执行脚本、以你的身份操作，随机端口只是防冲突，不是安全措施。所以共享电脑、受管设备别用；想临时关掉就直接开原应用。完整的威胁模型和缓解措施写在 SECURITY.md，欢迎挑刺，安全问题请走 GitHub 私下报告。

安装：`npx -y sidequota@latest install`（Node.js 22+），或者把仓库链接丢给 AI 助手让它按 AGENTS.md 装。

本项目是 ZGSQ-QIANG/chatgpt-usage-visualizer 的独立 fork，MIT 协议。

- 仓库：https://github.com/hh-Sunny/sidequota
- 演示：https://hh-sunny.github.io/sidequota/demo/?lang=zh-CN

---

## 掘金 / 少数派（长文提纲）

**标题候选**：

- 掘金：《用 CDP 给 Electron 应用加一块侧栏看板：SideQuota 的实现与安全取舍》
- 少数派：《把 Codex 的额度放进侧栏空白：SideQuota 上手与注意事项》

**提纲**：

1. 问题：Codex 桌面端有 5 小时和每周两种额度窗口，官方查看要进设置；菜单栏工具很多，但离工作区远。
2. 思路：Codex 左侧图标栏中间的空白区，是视线本来就在的地方。
3. 效果：配演示页截图或 GIF，说明颜色阈值、逐级收起、详情卡片、用量统计、四种样式、中英双语。
4. 安装与使用（少数派侧重）：AI 助手安装、`npx -y sidequota@latest install`、从启动器打开、程序坞询问、怎样更新和卸载（`uninstall --purge` 的核验规则）。
5. 实现（掘金侧重）：启动器 + 后台 Node 进程；`codex app-server` 的 JSON-RPC；CDP 注入与 `Runtime.addBinding`；Shadow DOM；空白高度测量与降级档位；睡眠唤醒后的恢复；零依赖与测试（临时 HOME、mock 程序坞）。
6. **风险与取舍**（两篇都必须有，放在显眼位置）：非官方、可能违反条款；调试端口的威胁模型；为什么随机端口不是安全措施；做了哪些缓解（只监听回环、核验端口归属、拒绝非回环、页面只能触发两个无参动作）；不适合共享和受管设备；以后会预研无端口的 pipe 模式。
7. 隐私：读什么、写什么、只在什么时候联网（引用 PRIVACY.md 三张清单）。
8. 致谢上游，欢迎贡献选择器适配和翻译。

---

## Reddit

发帖前确认各版块的自我推广规则和 flair 要求（r/ChatGPTCoding 通常要求选择 flair）。三个版块不要同时复制粘贴同一篇，间隔一两天，按版块调整开头。

### r/codex

**Title**: I put my Codex 5-hour and weekly limits into the empty space of the desktop app's sidebar (open source, macOS, unofficial)

**Body**:

I kept hitting the 5-hour limit halfway through long tasks, and checking Settings → Usage every time breaks the flow. The Codex desktop app's left icon rail has a big empty gap in the middle, so I built **SideQuota** to show the remaining 5-hour and weekly limits right there.

- Percent left plus time to reset for each window; amber below 25%, red below 10% (numbers are always shown, not just color)
- Steps down gracefully when the window is short: never adds a scrollbar or pushes Codex's buttons away
- Click for a details card and local usage stats (tokens today / 7 / 30 days, top models), computed on your Mac
- Four icon styles, English and Chinese, follows Codex's language
- Opens from the Dock like the normal app; `sidequota update` doesn't restart Codex

Install: `npx -y sidequota@latest install` (Node 22+), or hand the repo to your AI assistant and let it follow AGENTS.md.

**Please read the risks first.** It's unofficial and not affiliated with OpenAI, and it may violate the terms of use. It works by opening Codex's Chromium remote debugging port (127.0.0.1 only, random port). While that port is open, any program on your Mac can connect and control Codex, so don't use it on shared or managed machines. Opening the original app turns it off. The full threat model is in SECURITY.md.

It's an independent fork of ZGSQ-QIANG/chatgpt-usage-visualizer (MIT); thanks to the original author.

Repo: https://github.com/hh-Sunny/sidequota
Live demo with sample data: https://hh-sunny.github.io/sidequota/demo/

### r/macapps

**Title**: SideQuota: Codex usage limits inside the app's own sidebar instead of the menu bar (free, open source, unofficial)

**Body**: 以 r/codex 正文为基础，开头改成"我不想在菜单栏再加一个图标，刘海屏上本来就挤"，强调：不占菜单栏、没有额外窗口、从程序坞启动、卸载会还原程序坞、免费开源。风险段落原样保留。

### r/ChatGPTCoding

**Title**: Built a small open-source helper that shows Codex limits in the desktop app's sidebar; here's how it works and what the security trade-off is

**Body**: 以 r/codex 正文为基础，加一段实现说明（`codex app-server` 的 `account/rateLimits/read`、CDP 注入、Shadow DOM、零依赖 Node），并把风险段落放在实现说明之前。

---

## Hacker News（Show HN）

**Title**: Show HN: SideQuota – Codex usage limits in the empty space of its sidebar

**URL**: https://github.com/hh-Sunny/sidequota

**First comment（发帖后立即补充）**:

Hi HN, I built this because I kept running into Codex's 5-hour limit halfway through long agent tasks. The desktop app (Electron) has a large empty gap in the middle of its left icon rail, which is exactly where I'm looking anyway, so SideQuota puts the remaining 5-hour and weekly limits there.

How it works: a tiny launcher app opens Codex with `--remote-debugging-port` bound to 127.0.0.1 on a random port, and a zero-dependency Node process injects a Shadow DOM widget over the Chrome DevTools Protocol. The numbers come from the `codex app-server` that ships inside the app (`account/rateLimits/read`), so SideQuota never touches credentials; it falls back to the tail of local session logs if that fails. There is also a local usage view (tokens per day, top models), computed in memory from those logs.

The obvious trade-off, stated up front in the README and SECURITY.md: while the debug port is open, any local process (including other user accounts on the same Mac) can connect and drive Codex. Binding to loopback, checking the listening address with lsof and refusing to inject otherwise, and verifying that the port belongs to Codex reduce mistakes, but they are not a security boundary, and the random port only avoids collisions. So: not for shared or managed Macs. A pipe-based mode without a TCP port is something I want to explore next.

It's unofficial and not affiliated with OpenAI, and it's an independent fork of ZGSQ-QIANG/chatgpt-usage-visualizer (MIT). Demo with sample data: https://hh-sunny.github.io/sidequota/demo/. Happy to answer questions.

---

## X（英文串，3 条）

1/ Your Codex limits, right in the sidebar's empty space.
SideQuota shows the remaining 5-hour and weekly limits in the gap in the Codex desktop app's left icon rail. No menu bar icon, no extra window. Open source, macOS.
https://github.com/hh-Sunny/sidequota
（附 10 秒 GIF）

2/ Amber below 25%, red below 10%, numbers always visible. Click for local usage stats (tokens per day, top models), computed on your Mac. Install: `npx -y sidequota@latest install`, or let your AI assistant follow AGENTS.md.
Demo: https://hh-sunny.github.io/sidequota/demo/

3/ Heads-up: unofficial, not affiliated with OpenAI. It uses Codex's remote debugging port (127.0.0.1, random port); while it's open, any local program can control Codex. Don't use it on shared or managed Macs. Details in SECURITY.md. Independent fork of ZGSQ-QIANG/chatgpt-usage-visualizer, thanks to its author.

---

## awesome 清单

可以向收录 Codex 或 macOS 工具的 awesome 清单提 PR。条目示例（各清单格式不同，按其模板改写）：

```markdown
- [SideQuota](https://github.com/hh-Sunny/sidequota) - Shows Codex's 5-hour and weekly limits in the desktop app's sidebar (macOS, unofficial; uses the remote debugging port).
```
