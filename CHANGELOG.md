# Changelog / 更新日志

All notable changes to SideQuota are recorded here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and versions follow [Semantic Versioning](https://semver.org/). Every entry is given in English and Chinese. Release candidates (`1.0.0-rc.N`) are described under the version they lead to.

本文件记录 SideQuota 的所有重要变更。格式参照 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/)，版本号遵循[语义化版本](https://semver.org/lang/zh-CN/)。每条均为中英对照。预发布版本（`1.0.0-rc.N`）的内容写在对应正式版本的条目下。

## [1.0.0] - Unreleased

The first release under the name SideQuota. It continues chatgpt-usage-visualizer 0.6.0 and includes everything from the unreleased 0.7.x development builds.
以 SideQuota 为名发布的第一个版本，承接 chatgpt-usage-visualizer 0.6.0，并包含未发布的 0.7.x 开发版的全部内容。

### Breaking changes and migration / 破坏性变更与迁移

| | Before / 之前 | 1.0.0 |
|---|---|---|
| Command / 命令 | `node bin/chatgpt-usage.js <command>` in the clone / 在克隆目录中运行 | `sidequota <command>` (npm package / npm 包 `sidequota`) |
| Code location / 代码位置 | git clone fixed at / 固定克隆在 `~/chatgpt-usage-visualizer` | runtime copy in / 运行文件复制到 `~/.sidequota/runtime/` |
| Config / 配置 | `~/.chatgpt-usage-visualizer/config.json` | `~/.sidequota/config.json` |
| State / 运行状态 | `~/.chatgpt-usage-visualizer/` | `~/.sidequota/state/` |
| Log / 日志 | `~/Library/Logs/chatgpt-usage-visualizer.log` | `~/Library/Logs/sidequota.log` |
| Debug port / 调试端口 | fixed / 固定 `9222` | random free port in 20000–39999, saved in the config / 20000–39999 之间随机选择的空闲端口，保存在配置中 |
| Launcher bundle id / 启动器 bundle id | `local.chatgpt-usage-visualizer.launcher` | `io.github.hh-sunny.sidequota.launcher` |
| Launcher name / 启动器名称 | same as the app / 与原应用同名 | `<App> · SideQuota` for new installs; upgrades keep the old name and path / 新装为 `<应用名> · SideQuota`，升级沿用原名称和路径 |
| Page preferences / 页面偏好 | `chatgpt-usage-visualizer:*` | `sidequota:*` |
| Dock / 程序坞 | `install.sh` changed it by default / `install.sh` 默认修改 | asked in a terminal; otherwise only with `--dock` / 终端中询问，否则只在传 `--dock` 时修改 |

- `sidequota install` migrates an older installation automatically and can be run repeatedly: it stops the old background process after verifying its command line, copies (never moves) the old config and Dock backup, replaces the old launcher at the same path, removes the old menu bar app, and takes over a Codex that is still running on the old port without restarting it. Old config folders, logs and clones are kept; `sidequota uninstall --purge` removes them after verification. There is no `chatgpt-usage` compatibility command.
  `sidequota install` 会自动迁移旧版安装，可重复执行：核对命令行后停止旧后台进程，复制（不是移动）旧配置和程序坞备份，在原路径替换旧启动器，删除旧菜单栏程序；Codex 仍以旧端口运行时直接接管，不重启。旧配置目录、旧日志和旧克隆目录都会保留，`sidequota uninstall --purge` 核验后删除。不提供 `chatgpt-usage` 兼容命令。

### Added / 新增

- New name SideQuota and the `sidequota` command, installable with `npx -y sidequota@latest install` or `npm i -g sidequota`; `sidequota --version` (`-v`).
  新名称 SideQuota 和 `sidequota` 命令，可用 `npx -y sidequota@latest install` 或 `npm i -g sidequota` 安装；新增 `sidequota --version`（`-v`）。
- Sidebar dashboard redesigned around the icon rail's empty space: it measures the free height and steps down from full to standard, compact, single-window and status-bar forms (or hides), never adding a scrollbar or pushing Codex's buttons away. The expanded sidebar has detailed, compact and minimal densities. A pace marker shows where an even pace would be.
  围绕图标栏空白区重新设计侧栏看板：按实测空白高度从完整逐级降到标准、紧凑、单窗口和状态条（或隐藏），不出现滚动条、不挤开 Codex 的按钮。展开侧栏有详细、紧凑、极简三种密度。新增节奏标记，显示均匀使用时此刻应在的位置。
- Today's tokens in the sidebar when there is room, on by default and switchable in Settings; refreshed at most every 5 minutes and paused while the window is hidden.
  空间足够时在侧栏显示今日 Token，默认开启，可在设置中关闭；最多每 5 分钟更新一次，窗口隐藏时暂停。
- Settings page (⚙) in the details card: icon style, sidebar time, density, today's tokens, pace marker and language.
  详情卡片新增设置页（⚙）：图标样式、侧栏时间显示、密度、今日 Token、节奏标记和语言。
- Local usage insights (Usage tab): token totals shown as K/M/B for today, 7 days, 30 days and all scanned history, a daily trend, 30- and 90-day heatmaps and the top three models. Tokens without a model context are shown separately and still counted in the total. Optional per-model pricing gives an API-equivalent estimate (not a bill). Scanning is local, bounded (500 newest files, 64 MiB in total, the last 4 MiB of each file), kept in memory only, marks partial coverage, and refreshes about every 30 seconds only while the tab is visible. `sidequota insights` prints the same statistics as JSON.
  本地用量统计（"用量统计"页）：今天、近 7 天、近 30 天和全部已扫描记录的 Token 总量（K/M/B 显示）、每日趋势、30 天和 90 天热力图、用量最多的三个模型。无法关联模型的 Token 单独列出，仍计入总量。可选按模型配置费率，估算 API 等价金额（不是账单）。扫描只在本机进行，有上限（最新 500 个文件、合计 64 MiB、每个文件末尾 4 MiB），只保存在内存中，覆盖不完整时会标注；仅在统计页可见时约每 30 秒更新一次。`sidequota insights` 以 JSON 输出同样的统计。
- Chinese and English everywhere: widget, details card, usage view, command output and help, `doctor`, the restart dialog, notifications and the launcher alert. The widget follows Codex's interface language, the command line follows macOS; `locale` in the config and `--lang` override.
  全面支持中英文：组件、详情卡片、用量统计、命令输出和帮助、`doctor`、重启对话框、系统通知和启动器提示。组件跟随 Codex 界面语言，命令行跟随 macOS 语言；可用配置项 `locale` 或 `--lang` 指定。
- `sidequota update` replaces the runtime, refreshes the launcher in place and restarts only the background helper, without restarting Codex or touching the Dock, and rolls back on failure; `--check` only checks. Optional `updateCheck` (`daily` / `weekly`, default `off`) only reports a newer version.
  新增 `sidequota update`：替换运行文件、原位刷新启动器，只重启后台进程，不重启 Codex、不动程序坞，失败时回滚；`--check` 只检查。可选配置 `updateCheck`（`daily` / `weekly`，默认 `off`）只提示有新版本。
- `sidequota doctor` shows the debug port number, whether it is open, its listening address and owner, the mount status (including "found but hidden"), the background helper and the launcher version, plus a security note.
  `sidequota doctor` 显示调试端口号、是否开启、监听地址和归属，挂载状态（包括"已找到但空间不足"），后台进程和启动器版本，并附安全提示。
- The launcher is named `<App> · SideQuota` and gets the app's icon with a small badge, drawn on your Mac (`--plain-icon` for none); its Get Info shows the SideQuota version.
  启动器名为 `<应用名> · SideQuota`，图标是在本机生成的原应用图标加小角标（`--plain-icon` 不加角标）；"显示简介"中显示 SideQuota 的版本。
- `install` shows a security notice (confirmed on the first interactive install), asks about the Dock, explains the local usage scan, and prints machine-readable `INSTALL_RESULT` and `NEEDS_RELAUNCH` lines; `uninstall`, `update` and `relaunch` print `UNINSTALL_RESULT`, `UPDATE_RESULT` and `RELAUNCH_RESULT`. New options `--no-dock`, `--plain-icon`, `--app-path`, `--relaunch-delay` and `--lang`; the launcher is shown in Finder only with `--reveal` (replaces `--no-reveal`).
  `install` 显示安全说明（首次交互安装时需确认），询问是否修改程序坞，说明本机用量扫描，并输出机器可读的 `INSTALL_RESULT` 和 `NEEDS_RELAUNCH`；`uninstall`、`update`、`relaunch` 分别输出 `UNINSTALL_RESULT`、`UPDATE_RESULT`、`RELAUNCH_RESULT`。新增选项 `--no-dock`、`--plain-icon`、`--app-path`、`--relaunch-delay` 和 `--lang`；只有传 `--reveal` 才在访达中显示启动器（取代 `--no-reveal`）。
- Stable `[sidequota]` markers on key log lines, and log rotation at 5 MiB (one `.1` file is kept).
  关键日志行带有固定的 `[sidequota]` 标记；日志超过 5 MiB 时轮转（保留一份 `.1`）。
- `sidequota uninstall --purge` also deletes `~/.sidequota`, the logs and files of older versions, each only after verification. Uninstall removes the widget and its page preferences when Codex is reachable.
  `sidequota uninstall --purge` 还会删除 `~/.sidequota`、日志和旧版本文件，每一项都先核验。能连上 Codex 时，卸载会移除组件和页面偏好。
- English README with a Chinese edition, `PRIVACY.md`, `SECURITY.md`, an `AGENTS.md` for AI assistants, and issue templates.
  英文 README 及中文版、`PRIVACY.md`、`SECURITY.md`、给 AI 助手的 `AGENTS.md`，以及 Issue 模板。
- CI on macOS with Node.js 22 and 24 (tests, single version source, npm package whitelist and size, sensitive-content scan); pushing a version tag publishes the npm package with provenance through npm Trusted Publishing (no stored npm token) and creates a GitHub release with the same tarball and its SHA-256.
  CI 在 macOS 上用 Node.js 22 和 24 运行（测试、版本号唯一来源、npm 包白名单与体积、敏感内容扫描）；推送版本 tag 会通过 npm Trusted Publishing 发布带来源证明（provenance）的 npm 包（不保存 npm 令牌），并创建附带同一个包文件及其 SHA-256 的 GitHub Release。

### Changed / 变更

- The debug port is a random free port between 20000 and 39999 chosen at install and saved in `~/.sidequota/config.json`, instead of 9222; `--port` or the config can set it, and changing it needs no reinstall because the launcher no longer contains the port.
  调试端口改为安装时在 20000–39999 之间随机选择的空闲端口，保存在 `~/.sidequota/config.json`，不再使用 9222；可用 `--port` 或配置指定。启动器里不再写死端口，改端口无需重装。
- `install` copies the runtime to `~/.sidequota/runtime/`, so the clone or npx cache can be moved or deleted. `install.sh` and `uninstall.sh` are thin wrappers that only find Node.js 22+; `install.sh` no longer runs `doctor` or changes the Dock on its own.
  `install` 把运行文件复制到 `~/.sidequota/runtime/`，克隆目录或 npx 缓存可以随意移动或删除。`install.sh`、`uninstall.sh` 只负责找到 Node.js 22+ 再调用命令；`install.sh` 不再运行 `doctor`，也不再自行修改程序坞。
- The launcher looks for Node.js at every start (recorded path, Homebrew, login shell). If Node.js or the runtime is missing, it still opens Codex normally and shows a bilingual alert with the fix.
  启动器每次启动都重新查找 Node.js（记录的路径、Homebrew、登录 shell）。找不到 Node.js 或运行文件时照常打开 Codex，并弹出中英双语的修复提示。
- The Dock is changed only with consent, and the backup taken before the first change is now used to restore the original tile on uninstall.
  只有经过同意才修改程序坞；卸载时用首次修改前的备份还原原图标。
- The version number comes only from `package.json`.
  版本号只以 `package.json` 为准。
- "Ask When Tasks Finish" waits at most `busy.maxWaitMin` (30 minutes) and executables listed in `busy.ignoreCommands` no longer count as running tasks.
  "任务完成后确认重启"最多等待 `busy.maxWaitMin`（30 分钟）；`busy.ignoreCommands` 中列出的可执行文件不再视为任务。
- Logs no longer record window titles or command lines (only executable names, PIDs and target ids), show the home folder as `~`, and write recurring conditions once until they recover.
  日志不再记录窗口标题和命令行（只记录可执行文件名、PID 和页面 target id），主目录显示为 `~`，持续性状况只在出现和恢复时各写一条。
- The npm package contains only the runtime files and user documents.
  npm 包只包含运行文件和面向用户的文档。

### Fixed / 修复

- Sleep, wake and short debugger outages no longer stop the widget: an unreachable debug port is no longer taken as "Codex quit". The helper confirms that Codex's main process is really gone and keeps waiting while it still runs or its state is unknown, re-injects when the port answers again, syncs right after wake and restarts app-server when a request times out. The widget shows "Sync helper stopped" after 2 minutes without updates instead of refreshing forever. Quitting Codex or reopening it without the launcher still stops the helper and releases its lock.
  睡眠唤醒和调试连接短暂中断不再让组件停止：调试端口暂时无响应不再被当成"Codex 已退出"。后台进程会核实 Codex 主进程确实消失；进程仍在或状态未知时继续等待，端口恢复后重新注入；唤醒后立即同步，app-server 请求超时时自动重启它。超过 2 分钟没有收到更新时，组件提示"同步程序已停止"，不再一直显示刷新中。真正退出 Codex 或以普通方式重新打开时，仍会停止后台进程并释放运行锁。
- A different program answering on the debug port is no longer mistaken for Codex: nothing is injected and a new port is chosen.
  调试端口上是其他程序时不再被误认为 Codex：不注入，并改选新端口。
- A broken pipe to app-server no longer crashes the background helper.
  与 app-server 之间的管道断开不再导致后台进程崩溃。
- Clicking the launcher right after quitting Codex no longer opens Codex without the widget.
  退出 Codex 后立刻点击启动器，不再以没有组件的方式打开 Codex。
- If the helper fails before Codex is open, Codex still opens and a notification explains why.
  后台进程在 Codex 打开前失败时，Codex 照常打开，并用通知说明原因。
- Codex installed in `~/Applications` no longer clashes with the launcher's name.
  Codex 安装在 `~/Applications` 时，不再与启动器重名冲突。
- When the scan budget is exceeded, usage insights keep the newest session files rather than an arbitrary subset.
  用量统计超出扫描上限时保留最新的会话文件，而不是随机的一部分。
- Session-log-only mode no longer reports "sync failed" when the data simply has not changed.
  只用会话日志的模式下，数据没有变化时不再显示"同步失败"。
- A sessions folder that appears after start is watched once it exists, and `CODEX_HOME` is respected.
  启动后才出现的会话目录会在出现后开始监听；支持 `CODEX_HOME`。

### Security / 安全

- Codex is started with `--remote-debugging-address=127.0.0.1`, and the helper refuses to inject when the port listens on a non-loopback address.
  Codex 以 `--remote-debugging-address=127.0.0.1` 启动；端口监听在非回环地址时，后台进程拒绝注入。
- The helper injects only into a port that serves Codex's page and connects only to literal loopback addresses, without following redirects.
  只向确认属于 Codex 页面的端口注入，只连接字面量回环地址，不跟随重定向。
- Page-to-helper calls carry no data, are ignored from other frames and limited to one refresh per 10 seconds; every debugger call has a timeout.
  页面对后台的调用不携带数据，来自其他 frame 的调用会被忽略，刷新最多每 10 秒一次；所有调试协议调用都有超时。
- The widget writes all data and translations as text, never as HTML.
  组件只以纯文本写入数据和译文，从不作为 HTML 写入。
- Old launchers, the menu bar app and background processes are removed only after an exact bundle id, Label or command-line match (no symbolic links, no broad `pkill`).
  只有在 bundle id、Label 或命令行完全匹配时才清理旧启动器、菜单栏程序和后台进程（不处理符号链接，不使用宽泛的 `pkill`）。

### Removed / 移除

- The `chatgpt-usage` command and the fixed `~/chatgpt-usage-visualizer` install folder.
  移除 `chatgpt-usage` 命令和固定的 `~/chatgpt-usage-visualizer` 安装目录。
- The fixed default debug port 9222.
  移除固定的默认调试端口 9222。

## 上游历史（ZGSQ-QIANG/chatgpt-usage-visualizer） / Upstream history

The entries below are kept as originally written in [ZGSQ-QIANG/chatgpt-usage-visualizer](https://github.com/ZGSQ-QIANG/chatgpt-usage-visualizer) (Chinese only). The three sleep-and-wake items that were added to 0.6.0 after its tag are part of the 1.0.0 fix above.

以下条目保留 [ZGSQ-QIANG/chatgpt-usage-visualizer](https://github.com/ZGSQ-QIANG/chatgpt-usage-visualizer) 的原文（仅中文）。在 0.6.0 标签之后才补进 0.6.0 的三条睡眠唤醒修复，已并入上文 1.0.0 的修复条目。

### 0.6.0

- 新增在线演示页 `demo/index.html`（通过 GitHub Pages 发布），加载真实组件代码，可在浏览器中体验四种样式、模拟额度变化
- 只有一个额度窗口的套餐（例如只有每周额度）只显示该额度；完全没有额度限制时显示"无限制"，不再一直显示"同步中…"
- 修复：详情卡片中"样式""时间"两行的排版错乱（文字过大、按钮挤在一起），点击后不再出现蓝色焦点框
- 新增侧栏图标样式：圆环（默认）、沙漏、咖啡、电池。只改变外观，不影响任何功能
- 沙漏：木质框架、玻璃高光与渐变蓝沙；只要还有剩余额度，细沙就会持续从瓶颈落下，额度被消耗时沙流更明显，重置时沙漏翻转；沙量按玻璃的实际截面积计算，看到的多少与剩余比例一致
- 咖啡：咖啡液面是剩余额度，热气会飘动，额度越少热气越少
- 电池：比其他样式略小一些，电量是剩余额度，偏低时变橙、变红；距重置 10 分钟内出现闪电并闪烁"充电"
- 在详情卡片里可直接切换样式，也可在配置文件中用 `style` 设置默认样式
- 新增时间显示方式："距重置"显示倒计时，"截止时间"显示具体的重置时刻（今天显示 00:18，之后显示"明天 / 周五"加时间）；可在详情卡片切换，或用配置项 `timeDisplay`（`countdown` / `deadline`）
- 时间标签随样式变化：圆环"距重置 / 重置时间"、沙漏"距翻转 / 翻转时间"、咖啡"距续杯 / 续杯时间"、电池"距充满 / 充满时间"

### 0.5.0

- 修复：app-server 临时读取失败（如网络中断、电脑刚唤醒）时，不再用旧的会话记录覆盖较新的数据，而是保留原数据并显示"同步失败，稍后自动重试"，30 秒后重试；恢复后日志记录"额度读取已恢复"
- 新增手动刷新：详情卡片右下角"刷新"按钮，不影响自动同步
- 同步状态中标注数据来源，退回会话记录时显示"来自会话记录"

### 0.4.0

- 项目更名为 chatgpt-usage-visualizer，命令改为 `chatgpt-usage`
- 兼容旧名称（codex-usage-countdown）生成的启动器和配置文件，安装新版时自动替换

### 0.3.0

- 修复：Codex 退出后很快又以普通方式打开时，组件进程不退出、一直占用运行锁，导致点启动器没有反应
- 对话框自动置顶，5 分钟无操作按"稍后手动重启"处理
- 修复：启动器改为在后台运行组件后立即退出，解决再次点击程序坞图标时提示"应用程序已不能再打开"
- 重启保护：Codex 以普通方式运行且可能正在执行任务时，弹窗让用户选择任务完成后自动重启、立即重启或稍后手动重启
- 启动器默认与原应用同名（如 ChatGPT），可用 `--launcher-name` 自定义；自动清理旧名称的启动器
- 按 bundle id 退出应用、精确匹配进程，避免同名启动器造成误判
- 支持交给 AI 助手自动安装：新增 `AGENTS.md`、`install.sh`、`uninstall.sh`
- `install --dock` 自动把程序坞里的原图标替换为启动器，卸载时还原
- 新增 `relaunch` 命令：延迟后通过启动器重启 Codex

### 0.2.0

- 新增 `chatgpt-usage install`：生成"Codex 额度"启动器，与 Codex 一起启动、一起退出
- 防止重复启动多个实例
- 优先使用 ChatGPT.app 内置的 codex 程序，自动跳过安装损坏的 CLI
- 调试端口已开启时，找不到应用也能正常启动
- 侧栏较窄时自动切换紧凑显示

### 0.1.0

- 首个版本：侧栏额度圆环与倒计时、详情卡片、app-server 自动同步、会话记录备用数据源

[1.0.0]: https://github.com/hh-Sunny/sidequota/releases/tag/v1.0.0
