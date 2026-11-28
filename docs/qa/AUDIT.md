# v1.0 改版前代码审计

- 基线：分支 `feat/local-usage-insights`，提交 `86a5a8d`，`npm test` 157 个用例全部通过。
- 范围：`src/`、`bin/`、`install.sh`、`uninstall.sh`、`config/default.json`、`.github/workflows/test.yml`。
- 方法：逐行静态审阅。可疑点在仓库外的临时目录写一次性脚本复现，只调用仓库模块和合成数据，不启动或退出 Codex，不改程序坞和 `~/Applications`，不读凭证。临时脚本已删除。
- 严重度：
  - **P0**：会造成数据丢失、误删用户文件或可被直接利用的严重安全问题，必须立即修。
  - **P1**：常见场景下核心功能失效、后台进程崩溃，或有明确的安全/正确性风险，v1.0 发布前必须修复（或写明豁免理由）。
  - **P2**：边缘场景、体验问题、加固项和性能问题，建议在 v1.0 周期内处理。
- 标注“待验证”的条目代码证据成立，但触发频率或前提要在真实 Codex 上确认。

本次未发现 P0。

## 汇总

| 编号 | 严重度 | 标题 | 位置 |
|---|---|---|---|
| P1-1 | P1 | 调试端口被其他程序占用时，启动器不打开 Codex，后台进程一直占锁 | `src/commands.js:60`、`src/commands.js:185` |
| P1-2 | P1 | 调试端口对本机所有进程开放，后台进程退出或卸载后仍然开放 | `src/launcher.js:40`、`src/commands.js:98` |
| P1-3 | P1 | app-server 子进程的 stdin 没有 error 监听，EPIPE 会让整个后台进程崩溃 | `src/appServer.js:66-75`、`src/appServer.js:85` |
| P1-4 | P1 | 启动器写死 Node 的版本化真实路径，升级 Node（Homebrew）后启动器失效 | `src/commands.js:240`、`src/launcher.js:105-112` |
| P1-5 | P1 | 用量统计的文件上限按目录遍历顺序截取，而不是取最新文件，重度用户的“今天/近7天”少算甚至为 0 | `src/insights.js:81-109` |
| P2-1 | P2 | 唤醒后心跳有空档，组件会误报“同步程序已停止，请退出 Codex…” | `src/commands.js:176-201`、`src/widget.js:69,462-464` |
| P2-2 | P2 | 退出判定：基线为空/未知时识别不了普通方式重开；带调试端口自重启时宽限期太短 | `src/commands.js:134,185-192` |
| P2-3 | P2 | 退出后立刻重开有竞态，会以普通模式打开 Codex | `src/commands.js:107-121` |
| P2-4 | P2 | CDP 调用没有超时，`setInterval(async loop)` 的多次执行会重叠 | `src/cdp.js:91-98,136-141,178-183`、`src/sync.js:137`、`src/commands.js:216` |
| P2-5 | P2 | 运行锁不是原子操作，且受 PID 复用影响 | `src/commands.js:222-234` |
| P2-6 | P2 | 会话记录兜底模式下，数据没变化也会显示“同步失败” | `src/sync.js:119-129` |
| P2-7 | P2 | 统计缓存在活跃会话增长时全部失效；按日期归类是同步计算 | `src/insights.js:373-392,312-341` |
| P2-8 | P2 | 刷新绑定没有节流，并暴露给页面内所有执行上下文 | `src/cdp.js:144-147`、`src/commands.js:153` |
| P2-9 | P2 | 组件用 innerHTML 拼接窗口标签（目前安全，i18n 后会成为 XSS 入口） | `src/widget.js:407-424` |
| P2-10 | P2 | 隐私：子进程命令行片段和窗口标题会写进日志 | `src/busy.js:85`、`src/commands.js:49`、`src/cdp.js:152,154` |
| P2-11 | P2 | 日志不轮转，并且有固定频率的重复日志 | `src/launcher.js:112`、`src/sync.js:52-64`、`src/cdp.js:154` |
| P2-12 | P2 | “任务完成后确认重启”没有等待上限，自定义 MCP 服务会一直被判为忙碌 | `src/commands.js:40-52`、`src/busy.js:29-33` |
| P2-13 | P2 | 同时装有多个候选应用时，应用选择和卸载还原的目标不一致（部分待验证） | `src/app.js:21-37`、`src/commands.js:275`、`config/default.json:2-5` |
| P2-14 | P2 | `~/Applications` 是符号链接时，识别不了自己生成的启动器 | `src/ownership.js:8,19` |
| P2-15 | P2 | `--port`、`--delay`、`--relaunch-delay` 没有校验 | `src/cli.js:14`、`src/commands.js:263,281`、`src/launcher.js:202` |
| P2-16 | P2 | 版本号硬编码在四处，组件按版本号判断是否替换旧代码 | `src/widget.js:4-5`、`src/appServer.js:8`、`src/launcher.js:95`、`package.json:3` |
| P2-17 | P2 | app-server 的 `error` 不会拒绝挂起的请求；进程退出后回复服务端请求会同步抛出 | `src/appServer.js:73,104-106` |
| P2-18 | P2 | 退出应用的 AppleScript 没有转义应用名 | `src/launcher.js:30` |
| P2-19 | P2 | 后台进程启动早期失败时，点击启动器 Codex 根本不会打开 | `src/commands.js:107,222-230`、`src/launcher.js:110-114` |
| P2-20 | P2 | 程序坞编辑的异常路径没有清理；备份文件从未用于还原 | `src/launcher.js:129-170` |
| P2-21 | P2 | 卸载脚本不检查失败；CLI `uninstall` 不停止后台进程 | `uninstall.sh:7-9`、`bin/chatgpt-usage.js:32-38` |
| P2-22 | P2 | 会话目录不存在时永远不再监听；没有使用 `CODEX_HOME`（待验证） | `src/sessions.js:7`、`config/default.json:11` |
| P2-23 | P2 | 找不到挂载点时，每批 DOM 变动都会触发查找 | `src/widget.js:586-592,618-622` |
| P2-24 | P2 | Codex 装在 `~/Applications` 时安装失败，需要手动改名 | `src/launcher.js:57-64` |
| P2-25 | P2 | Codex 自动更新或普通方式重开后，组件静默消失、没有任何提示 | `src/commands.js:189` |

---

## P1

### P1-1 调试端口被其他程序占用时，启动器不打开 Codex，后台进程一直占锁

- 位置：`src/commands.js:60`（`if (await isPortOpen(cfg.debugPort)) return app;`），`src/commands.js:185`（只有端口关闭时才检查退出），`src/commands.js:194-196`（端口开着时用 `app.path` 的进程刷新基线）。
- 触发场景：用户本机已有程序监听 9222（常见于开发者：带远程调试启动的浏览器、其他 Electron 应用、IDE 调试会话）。Codex 未运行时点击程序坞里的启动器：
  1. `ensureDebugApp` 只要端口能连通就直接返回，**不会启动 Codex**，也不检查端口属于谁。
  2. 进入主循环后 `portOpen` 一直为真，`listTargets` 返回的是别的程序的页面，`pickMainTargets` 过滤后为空，所以什么都不注入。
  3. `withApp && !portOpen` 永远不成立，后台进程永不退出，运行锁一直不释放。
  4. 再次点击启动器时拿不到锁，走 `src/commands.js:117-119` 的 `open -a`，Codex 以普通模式打开，没有组件。
  - 结果：第一次点击“什么都没发生”，之后每次都没有组件。`doctor` 还会显示“调试端口 9222 已开启”，具有误导性。
- 修复建议：
  - 确认端口的归属：用 `lsof -nP -iTCP:<port> -sTCP:LISTEN -Fp` 取监听进程，判断它是否在 `getAppPids(app.path)` 里；或检查 `/json/version` 返回的 `User-Agent`/`Browser` 是否为 Electron 且与 Codex 版本一致。
  - 端口被他人占用时换一个端口（与 v1.0 随机端口一起做），不要直接返回。
  - 主循环的退出判定不能只看端口，“Codex 进程消失”本身就应触发退出。
  - 推荐改用 `--remote-debugging-port=0`，再读 Codex 用户数据目录下的 `DevToolsActivePort` 文件得到实际端口，这样不会出现选端口和启动之间的竞态（待验证 Electron 是否会写这个文件）。

### P1-2 调试端口对本机所有进程开放，后台进程退出或卸载后仍然开放

- 位置：`src/launcher.js:40`（`--remote-debugging-port=${port}`），`src/commands.js:98`。
- 现状：README“安全说明”已经披露这一点。但从代码看风险比文案写的更大：
  - 只要 Codex 以调试模式运行，端口就一直开着，**与后台进程是否存活无关**。后台进程崩溃、`uninstall.sh` 执行后，端口都要等 Codex 退出才关闭。
  - 回环地址对本机所有用户共享。另一个本机账户，或任何有网络权限的沙盒程序，都能连上 CDP，在 Codex 渲染进程里执行任意脚本：读对话、取会话令牌，并可能借助 Codex 的命令执行能力在当前用户的工作区里执行命令。
- 风险提示：v1.0 计划中的“随机端口”**不是安全边界**，本机端口扫描只需要几毫秒，不能把它当作安全措施宣传。
- 修复建议：
  1. 评估 `--remote-debugging-pipe`：由后台进程直接作为 Codex 的父进程启动，通过管道通信，完全不开 TCP 端口（待验证：Electron 是否支持；直接执行可执行文件后，程序坞和 TCC 的归属是否正常）。
  2. 如果继续使用 TCP：`uninstall` 和后台进程退出时提示“重启 Codex 以关闭调试端口”。`doctor` 显示端口当前是否开启以及监听进程。
  3. README 补充“多用户 Mac 和沙盒程序”两类风险；不要用随机端口描述安全性。

### P1-3 app-server 子进程的 stdin 没有 error 监听，EPIPE 会让整个后台进程崩溃

- 位置：`src/appServer.js:66-75` 只监听了 `proc` 的 `exit`/`error` 和 `stderr` 的 `data`，**没有给 `proc.stdin` 注册 `error`**。写入点在 `src/appServer.js:85`。
- 触发场景：app-server 已关闭标准输入，或正在退出、但 `exit` 事件还没处理，这时发出请求（定时轮询、会话变化触发的刷新、手动刷新、唤醒刷新）。Node 会在 stdin 上抛出异步的 `EPIPE`，没有监听者就成为未捕获异常，后台进程直接退出：
  - 运行锁留下死 PID，不影响下次启动；
  - 页面里的组件停在旧数据上，120 秒后显示“同步程序已停止”；
  - 直到用户重启 Codex 才恢复。
  - 合并进来的“超时即重启 app-server”逻辑（`src/sync.js:113`：`this.client.stop()` 后 `this.client` 要等 `exit` 才清空）会制造出这种窗口。
- 复现：在临时目录用一个“关闭标准输入但不退出”的假 app-server，`start()` 后再调用 `request()`，进程以 `UNCAUGHT EPIPE` 退出，稳定复现。真实环境中的触发频率待验证。
- 修复建议：
  - `proc.stdin.on('error', …)`：拒绝所有挂起请求，并按“已断开”处理。
  - `#send` 前检查 `proc.stdin.writable`。
  - `stop()` 后立即把 `this.client` 置空，不要等 `exit`。
  - 另外建议给后台进程加 `process.on('uncaughtException'/'unhandledRejection')`：记录日志、移除组件并释放锁，不要静默死亡。

### P1-4 启动器写死 Node 的版本化真实路径，升级 Node 后启动器失效

- 位置：`src/commands.js:240`（`nodePath: process.execPath`），`src/launcher.js:105-112`。
- 触发场景：`process.execPath` 是解析符号链接后的真实路径。在 Homebrew 安装的 Node 上，它指向 Homebrew 的**版本化 Cellar 目录**（已在本机确认：命令行 `node` 是符号链接，而 `execPath` 解析到带版本号的目录）。`brew upgrade node` 默认会清理旧版本目录，之后点击启动器会弹出“额度组件启动器已失效”，Codex 以普通模式打开。nvm/fnm 切换或卸载版本后也一样。这对 Homebrew 用户几乎必然发生。
- 修复建议：
  - 安装时优先记录稳定路径，例如 PATH 中解析到的 `node` 符号链接本身，不取 realpath。
  - 启动器脚本运行时按“记录的路径 → 常见 Homebrew 位置 → 登录 shell 的 `command -v node`”依次查找，并校验主版本 ≥ 22。
  - 失效提示里给出一行可复制的修复命令；v1.0 的 `update` 命令应顺带刷新启动器。

### P1-5 用量统计的文件上限按目录遍历顺序截取，而不是取最新文件

- 位置：`src/insights.js:81-109`。`walk` 按 `opendir` 返回的顺序遍历，达到 `maxFiles`（默认 500）后立即停止；之后才在 `src/insights.js:109` 按修改时间排序。`entryLimit`（10000 个条目）也是同样的截断方式。
- 触发场景：本地会话文件超过 500 个（每个对话一个文件，重度用户很容易超过）。APFS 的目录遍历顺序不是名称顺序，所以选中的 500 个文件是任意的，“今天/近7天”可能完全没有统计到当天的文件。界面只显示“部分记录”，看起来像真实结果。
- 复现：合成 8 天、每天 3 个文件的目录。实测某个子目录的 `opendir` 顺序为 `20,27,26,21,24,23,22,25`。
  - `maxFiles=3` 时：“今天”= 0、“近7天”= 0（应为 330 / 2310）。
  - `maxFiles=6` 时：“近7天”= 330（应为 2310）。
- 修复建议：
  - 按 Codex 的 `YYYY/MM/DD` 目录布局**按名称降序**遍历，先处理最新的日期目录；
  - 或者在 `entryLimit` 内收集所有候选文件，按修改时间排序后再取前 `maxFiles` 个。
  - 对“今天/近7天”区间，在覆盖率里单独标记“区间内文件是否被完整扫描”。

---

## P2

### P2-1 唤醒后心跳有空档，组件会误报“同步程序已停止，请退出 Codex…”

- 位置：`src/commands.js:176-180`（唤醒时只调用 `sync.refresh`），`src/commands.js:201`（心跳只在 `portOpen` 时每 10 个周期推送一次），`src/widget.js:69,462-464`。
- 触发场景：睡眠超过 2 分钟后唤醒，渲染进程立刻执行 `tick()`，`now - lastPushAt > 120s`，于是显示红字“同步程序已停止，请退出 Codex 后从程序坞重新打开”，刷新按钮被禁用。要等唤醒刷新完成，或 `ticks % 10` 的下一次心跳（最长约 30 秒，app-server 卡住时更久），这段提示才消失。这段提示还会引导用户退出 Codex，可能中断正在运行的任务。端口 HTTP 接口暂时超时但 WebSocket 正常时，心跳同样会中断。
- 修复建议：
  - 检测到唤醒时先 `injector.pushAll()` 一次（只更新心跳，数据新鲜度仍由 `syncedAt` 表示）；
  - 心跳不依赖 `portOpen`，只要有会话就推送；
  - 组件里“已停止”的判定在页面刚从隐藏/冻结恢复时给 30 秒宽限，并去掉“请退出 Codex”的建议，改成“正在重新连接…”。

### P2-2 退出判定：基线为空/未知时识别不了普通方式重开；带调试端口自重启时宽限期太短

- 位置：`src/commands.js:134`（基线 `appPids` 只采样一次），`src/commands.js:187`。
- 触发场景：
  - (a) 启动时 `getAppPids` 返回 `null`（ps 失败），或返回 `[]`（Codex 未运行，见 P1-1）。此时 `appPids?.length` 为假，只有“进程全部消失”才算退出。如果用户用普通方式重开 Codex（新 PID、无端口），后台进程会一直等待并占锁，直到这次 Codex 退出，期间点击启动器都不会出现组件。
  - (b) Codex 通过 `app.relaunch()` 自重启并保留调试参数时，旧 PID 消失、新进程起来，但端口晚于两次检查（约 6 秒）才打开。冷启动并经过系统校验时这很常见（待验证）。后台进程会判定“以普通方式重新打开”并退出，结果新 Codex 带着端口，却没有组件。
- 修复建议：
  - 基线为空时，在第一次看到 PID 时再补采样；
  - “新 PID 且端口未开”时给 20 秒左右的宽限期，再决定退出；
  - 配合 P2-3 的接管机制，不再依赖退出判定来释放锁。

### P2-3 退出后立刻重开有竞态，会以普通模式打开 Codex

- 位置：`src/commands.js:107-121`。
- 触发场景：用户按 Cmd+Q 后马上点击程序坞图标。新实例拿不到锁，而且只在“Codex 已不在运行”时才会等待（`a && !isRunning(a.path)` 只判断一次）。如果 Codex 还在退出过程中，新实例会立刻走 `open -a`，Codex 以普通模式打开；旧后台进程随后判定“以普通方式重新打开”并退出。这次会话就没有组件。
- 修复建议：
  - 等待条件改为“等旧持锁进程退出”，不再看 `isRunning`；
  - 或者实现接管：新实例确认锁里的 PID 确实是本工具的后台进程（核对命令行），发 SIGTERM 让它清理退出，然后继续正常启动。

### P2-4 CDP 调用没有超时，循环执行会重叠

- 位置：
  - `src/cdp.js:91-98`：`send` 没有超时；
  - `src/cdp.js:178-183`：`anyFocused`；
  - `src/sync.js:137`：`#schedulePoll` 要等 `isFocused()` 返回后才设置下一次定时器；
  - `src/commands.js:216`：`setInterval(loop)` 不等待上一次执行结束；
  - `src/cdp.js:136-141`：`scan` 先检查 `sessions.has`，再 `await connect`。
- 触发场景：渲染进程卡住或被暂停（例如用户按 README 用 `chrome://inspect` 调试时停在断点、页面长任务）。
  - `anyFocused` 一直挂起，定时轮询停止；
  - 每次循环里的 `status()`、`pushAll()` 不断积压挂起的 Promise。
  - 两次循环同时为同一个新窗口执行 `scan`，会建立两个会话：后一个覆盖 Map 里的条目，被覆盖的“孤儿”会话关闭时会删掉活跃会话的条目，导致反复重连。
- 修复建议：
  - `send` 默认 5 秒超时；
  - `isFocused` 超时就按后台间隔处理；
  - 循环改为“执行完再用 `setTimeout` 排下一次”，或加一个 `running` 标志防止重入；
  - `scan` 用“连接中”的占位防止重复连接；`close` 回调只删除自己对应的条目（`if (this.sessions.get(id) === s)`）。

### P2-5 运行锁不是原子操作，且受 PID 复用影响

- 位置：`src/commands.js:222-234`。
- 触发场景：
  - 两个进程几乎同时启动时，都会读到“无锁”，然后都写入成功。用临时脚本原样复制 `acquireLock` 并让两个进程同步开始，20/20 次都是双方都拿到锁。实际上需要两次点击间隔小于 Node 启动时间（约 100 毫秒，例如快速双击程序坞）。后果是出现两个后台进程、两个 app-server。如果 Codex 以普通模式在运行，会弹出两个“需要重启”对话框，用户在两个框里都点“立即重启”会让 Codex 连续重启两次。
  - 旧后台进程崩溃后，它的 PID 被无关进程复用时，`process.kill(pid, 0)` 成功，结果一直认为“组件已在运行”。
- 修复建议：
  - 用 `fs.openSync(LOCK, 'wx')` 原子创建；
  - 锁内容记录 PID、进程启动时间和命令行，校验时三者都核对（`ps -o lstart=,command= -p <pid>`）。

### P2-6 会话记录兜底模式下，数据没变化也会显示“同步失败”

- 位置：`src/sync.js:119-129`。采用兜底数据时 `syncedAt = Math.round(fallback.mtime)`，下一次比较用的是 `fallback.mtime > this.syncedAt`。
- 触发场景：找不到 codex 程序（README 写明的兜底模式），并且会话文件在两次刷新之间没有变化。
  - 修改时间的毫秒小数部分 ≥ 0.5 时，四舍五入后 `syncedAt` 比 `mtime` 大，判定为“没有更新”，于是 `failures++`，界面红字显示“同步失败，稍后自动重试”，并进入退避；
  - 小数部分 < 0.5 时，又会把同一份旧数据当作新数据反复接受。
  - 复现：同样内容的文件，`mtimeMs=…000.2` 时 `error=null`，`mtimeMs=…000.7` 时 `error=同步失败`。
- 修复建议：比较时用同一个值（两边都不取整，或都取整）。“兜底数据没有变化”不应算失败，只应在 app-server 失败且兜底不可用时报错。

### P2-7 统计缓存在活跃会话增长时全部失效；按日期归类是同步计算

- 位置：`src/insights.js:380`，缓存签名包含 `remainingRecords`；`src/insights.js:312-341`。
- 触发场景：
  - 文件按修改时间降序处理，正在进行的对话文件排在第一个。它每增长一次，后面所有文件的 `remainingRecords` 都会变，签名全部不匹配。复现：5 个文件、只追加最新的一个，缓存命中 0/5。统计页打开时，每 30 秒最多重新读取并解析 64 MiB 的日志。
  - `range()` 对 4 个区间 × 每个事件都调用一次 `Intl.formatToParts`。在记录上限（10 万）时，本机测得约 0.45 秒的同步计算，期间后台进程的 CDP 循环和心跳都会停住。
- 修复建议：
  - 签名中去掉 `remainingRecords`，记录上限改为在合并阶段截断；
  - 每个事件只计算一次 `dateKey` 并缓存；
  - 区间统计合并成一次遍历。

### P2-8 刷新绑定没有节流，并暴露给页面内所有执行上下文

- 位置：`src/cdp.js:144-147`，`Runtime.addBinding` 没有指定 `executionContextName`；`src/commands.js:153`，`onRefresh` 直接调用 `sync.refresh`。
- 触发场景：页面主世界里的任意脚本（包括同进程 iframe，是否存在待验证）都可以循环调用 `window.__codexUsageRefresh('')`。`refresh` 只合并“正在进行”的请求，没有最小间隔，于是会连续不断地请求 `account/rateLimits/read`。用量统计的绑定有 30 秒节流，刷新绑定没有。
- 修复建议：
  - Node 侧给手动刷新加最小间隔（例如 10 秒）；
  - 组件改为在独立世界（`addScriptToEvaluateOnNewDocument` 的 `worldName`）运行，绑定用 `executionContextName` 只暴露给该世界；
  - `bindingCalled` 校验 `executionContextId` 属于主框架。

### P2-9 组件用 innerHTML 拼接窗口标签（目前安全，i18n 后会成为 XSS 入口）

- 位置：`src/widget.js:407-424` 用 `innerHTML` 插入 `${w.label}`。
- 现状：目前 `label` 由 `src/normalize.js:51-57` 在 Node 侧根据数字生成，服务端字符串（如 `planType`）不会进入 `windows`，**没有可利用路径**。
- 风险：v1.0 的 i18n 如果改为由组件或语言包生成标签，或者把服务端返回的窗口名、套餐名放进显示文本，这里就会成为 Codex 渲染进程中的 XSS 入口。这个页面持有会话，可直接调用桌面端能力。
- 修复建议：结构用固定模板，所有文本一律用 `textContent` 写入；增加“标签含 `<img onerror>` 时按纯文本显示”的回归测试（见 TEST-PLAN 的 REG-09）。

### P2-10 隐私：子进程命令行片段和窗口标题会写进日志

- 位置：
  - `src/busy.js:85`，`reason` 包含 `cmds[0].command.slice(0, 60)`；
  - `src/commands.js:49` 把它写进启动器日志；
  - `src/cdp.js:152,154` 记录 `t.title`。
- 触发场景：
  - 用户选择“任务完成后确认重启”时，Codex 正在执行的命令行（可能含令牌，例如带认证头的请求命令）会写进 `~/Library/Logs/chatgpt-usage-visualizer.log`，日志又常被贴到 issue 里；
  - 如果 Codex 把会话标题设为 `document.title`，对话标题也会进日志（待验证）。
- 修复建议：
  - 日志里只记录可执行文件名和 PID，命令行只在对话框中展示；
  - 窗口只记录 target id；
  - `doctor` 增加“日志脱敏”说明。

### P2-11 日志不轮转，并且有固定频率的重复日志

- 位置：
  - `src/launcher.js:112`（`>>` 追加，没有上限）；
  - `src/sync.js:52-57,64`（app-server 持续失败时，每 10–25 秒写两行，无退避）；
  - `src/cdp.js:154`（连接阶段失败的窗口每 3 秒记录一次“注入失败”）。
- 触发场景：codex 程序升级后无法启动 app-server，或某个窗口一直无法连接。日志会一直增长：前者每天约 7000 行，后者每天约 28000 行。
- 修复建议：
  - 启动时超过 1 MiB 就轮转为 `.1`；
  - 重连使用指数退避（上限 5 分钟）；
  - 同一错误只在首次和恢复时各记录一次。

### P2-12 “任务完成后确认重启”没有等待上限，自定义 MCP 服务会一直被判为忙碌

- 位置：`src/commands.js:40-52`（`while (true)`），`src/busy.js:29-33`（只识别 `@modelcontextprotocol/server-*`）。
- 触发场景：用户配置了自定义 MCP 服务（`uvx`、`docker`、本地脚本等，很常见），它们是 codex 进程的常驻子进程，永远被判为“有命令在运行”。用户点“任务完成后确认重启”后，后台进程会无限等待并占锁，再点启动器只会以普通模式打开 Codex。
- 修复建议：
  - 设置等待上限（例如 30 分钟），到时通知并让用户再确认一次；
  - 通知里列出被判为忙碌的进程名；
  - 允许配置忽略的服务命令（只匹配可执行文件名）。

### P2-13 同时装有多个候选应用时，应用选择和卸载还原的目标不一致

- 位置：`src/app.js:21-37`，`config/default.json:2-5`（默认先找 `ChatGPT` 再找 `Codex`），`src/commands.js:275`。
- 触发场景：
  - (a) 安装时用 `--app Codex` 指定，但卸载时没有带 `--app`，`dockRestore` 用 `findApp(['ChatGPT','Codex'])`，把程序坞图标还原成了另一个应用。
  - (b) 只按名字选择应用，不检查是否为 Electron 版 Codex。如果同名应用不是 Electron 应用，安装会替换它的程序坞图标，启动后报“调试端口没有打开”（待验证：需要确认当前 `ChatGPT.app` 的形态）。
  - (c) Spotlight 兜底可能选中挂载的磁盘映像或下载目录里的副本。
- 修复建议：
  - 安装时把原应用路径和 bundle id 写入安装状态文件（或启动器 Info.plist 的自定义键），卸载/还原只使用这个记录；
  - 按 `Contents/Frameworks/Electron Framework.framework` 和 bundle id 白名单校验候选应用；
  - 有多个候选时列出并要求用 `--app` 指定。

### P2-14 `~/Applications` 是符号链接时，识别不了自己生成的启动器

- 位置：`src/ownership.js:8,19` 要求 `realpathSync(p) === path.resolve(p)`。
- 触发场景：`~/Applications`（或主目录上级）是符号链接（同步盘、外置卷）。第一次安装能成功；之后重装会报“已存在且不是本工具生成的”，卸载找不到启动器，`findInstalledLaunchers` 返回空。
- 修复建议：只对叶子节点做 `lstat` 检查（不是符号链接、是目录），父目录先取 realpath 再比较。

### P2-15 `--port`、`--delay`、`--relaunch-delay` 没有校验

- 位置：`src/cli.js:14`（`Number('abc')` 得到 `NaN`），`src/commands.js:263,281`，`src/launcher.js:202`（`sleep NaN` 会立即失败，于是马上打开）。
- 触发场景：`--port abc` 会写进启动器参数，每次启动都要等 30 秒，然后报“调试端口 NaN 没有打开”；`--delay -5` 会立即重启 Codex，没有任何缓冲。
- 修复建议：在 CLI 入口统一校验（端口 1024–65535 的整数，延迟 0–300 的整数），非法值直接报错退出。

### P2-16 版本号硬编码在四处，组件按版本号判断是否替换旧代码

- 位置：`package.json:3`、`src/appServer.js:8`、`src/widget.js:4`、`src/launcher.js:95`。另外 README 和 `docs/usage-insights.md` 的标题里也有版本号。
- 风险：`src/widget.js:5` 在版本号相同时直接 `return`。代码改了但版本没改时（开发期间或漏改一处），后台进程重启后页面里仍然运行旧组件，直到页面重新加载。新旧 payload 格式不一致时可能出错。
- 修复建议：版本只从 `package.json` 读取，由 `widgetSource()` 注入；组件守卫改用“版本 + 源码哈希”。见 TEST-PLAN 的 VER 组。

### P2-17 app-server 的 `error` 不会拒绝挂起的请求；进程退出后回复服务端请求会同步抛出

- 位置：
  - `src/appServer.js:73`：`error` 只转发为 `exit` 事件，`pending` 不会被拒绝，所以可执行文件不存在时 `start()` 要等 15 秒超时，已复现：15002 毫秒后才拒绝；
  - `src/appServer.js:104-106`：在 readline 的 `line` 回调里调用 `#send`，进程已退出（`proc=null`）时同步抛出，成为未捕获异常。
- 触发场景：app-server 在退出前输出的最后一行是服务端请求。stdout 缓冲在 `exit` 之后才被读出，这时回复会抛出异常（待验证）。
- 修复建议：`error` 时与 `exit` 一样拒绝所有挂起请求；`#onLine` 中的回复用 try/catch 包住。

### P2-18 退出应用的 AppleScript 没有转义应用名

- 位置：`src/launcher.js:30`，`quit app "${app.name}"`（读不到 bundle id 时才使用）。
- 触发场景：`--app` 传入含双引号的名称，会拼出任意 AppleScript。这只能由用户自己注入，风险低，但 `src/busy.js:89` 已有现成的 `asStr` 转义函数，应统一使用。

### P2-19 后台进程启动早期失败时，点击启动器 Codex 根本不会打开

- 位置：`src/launcher.js:110-114`（启动器只在后台拉起 Node 就退出），`src/commands.js:107,222-230`（写锁失败、找不到应用等都在打开 Codex 之前抛出）。
- 触发场景：磁盘满（写锁 ENOSPC）、`~/.chatgpt-usage-visualizer` 被占用为普通文件、配置文件缺失、Codex 被卸载。用户点击图标后没有任何反馈，原因只在日志里。
- 修复建议：后台进程在 `ensureDebugApp` 之前的任何失败，都执行一次 `open -a <原应用>` 并发系统通知；Codex 不存在时弹出明确提示。

### P2-20 程序坞编辑的异常路径没有清理；备份文件从未用于还原

- 位置：`src/launcher.js:132`（`decodeURIComponent` 遇到非法转义会抛出），`src/launcher.js:152-161`（没有 `finally`，异常时临时 plist 留在系统临时目录），`src/launcher.js:129,167-170`（`dock-backup.plist` 只写不读）。
- 影响：程序坞里有异常条目时安装报“程序坞修改失败”；临时文件残留。README 说“原设置已备份，卸载时会还原”，但实际还原用的是改写条目，备份没有用到。
- 修复建议：用 `try/finally` 清理临时文件；`urlToPath` 解码失败时把该条目视为无路径；README 说明备份的用途，或提供 `dock --restore-backup`。

### P2-21 卸载脚本不检查失败；CLI `uninstall` 不停止后台进程

- 位置：`uninstall.sh:7-9`，`bin/chatgpt-usage.js:32-38`。
- 触发场景：
  - 找不到 Node（`uninstall.sh` 写死了一个 Homebrew 默认路径作为兜底，Intel Mac 上不对），或 Node 版本过低，卸载命令失败后脚本仍继续执行，看起来像成功了，启动器和程序坞都没有还原；
  - 直接运行 `node bin/chatgpt-usage.js uninstall` 不会停止后台进程，组件会留在界面上直到 Codex 退出。
- 修复建议：脚本使用 `set -e`，并像 `install.sh` 一样查找和校验 Node；CLI `uninstall` 读取锁里的 PID，核对命令行后发 SIGTERM。

### P2-22 会话目录不存在时永远不再监听；没有使用 `CODEX_HOME`（待验证）

- 位置：`src/sessions.js:7`，`config/default.json:11`（固定 `~/.codex/sessions`）。
- 触发场景：
  - 新装的 Codex 还没有会话目录，后台进程启动后创建的会话不会触发刷新，只能等定时轮询；
  - 设置了 `CODEX_HOME` 的用户，兜底数据和用量统计都读不到（Codex CLI 支持 `CODEX_HOME`，桌面端是否遵循待验证）。
- 修复建议：目录不存在时定期重试建立监听；默认值改为 `${CODEX_HOME:-~/.codex}/sessions`。

### P2-23 找不到挂载点时，每批 DOM 变动都会触发查找

- 位置：`src/widget.js:618-622`（监听整个 `documentElement` 的子树），`src/widget.js:586-592`。
- 触发场景：Codex 改版后选择器失效。对话流式输出时 DOM 频繁变化，每帧都要执行一轮 `querySelector`（每个选择器一次）。配置里的选择器语法错误时，每帧还会抛出异常。
- 修复建议：未挂载时把重试频率限制为每秒最多一次；启动时校验选择器，语法错误时跳过并上报 `status()`。

### P2-24 Codex 装在 `~/Applications` 时安装失败，需要手动改名

- 位置：`src/launcher.js:57-64`。
- 触发场景：启动器默认与原应用同名，两者路径相同，于是报错“请用 --launcher-name 换一个启动器名称”。`install.sh` 和 AGENTS.md 的常见问题表都没有覆盖这种情况。
- 修复建议：自动改用带后缀的名称并提示，或把启动器放到另一个目录。

### P2-25 Codex 自动更新或普通方式重开后，组件静默消失

- 位置：`src/commands.js:189`，只写日志，不通知用户。
- 触发场景：Codex 更新后自行重启，新进程不带调试参数，后台进程按设计退出。用户不知道组件为什么不见了。
- 修复建议：退出前发一条系统通知（“Codex 已重新打开，退出后从程序坞重新打开即可显示额度组件”），同一会话只通知一次。

---

## 睡眠唤醒合并逻辑专项复核

合并后的主干：
- 唤醒检测：两次循环间隔超过 30 秒时，把 `closedChecks` 清零并立即同步。
- 退出判定：`getAppPids` 连续两次确认原进程消失或被替换，才停止。
- 进程查询失败（`null`）不判为退出。
- 端口恢复后更新基线。
- 心跳：每 30 秒推送一次。组件超过 120 秒没收到推送就提示“已停止”。

逐个场景对照：

| 场景 | 端口 | 进程查询结果 | 当前行为 | 结论 |
|---|---|---|---|---|
| 唤醒后端口暂时无响应 | 关 | 原 PID 仍在 | 计数清零，继续等待，恢复后继续注入 | 正确（已有测试） |
| 唤醒后 ps 失败 | 关 | `null` | 不计入退出 | 正确（已有测试） |
| 用户真正退出 Codex | 关 | `[]` 两次 | 移除组件、释放锁、退出 | 正确（已有测试） |
| 以普通方式重开 | 关 | 新 PID 两次 | 释放锁并退出 | 正确（已有测试），但没有提示，见 P2-25 |
| 带调试端口重开，端口先于检查打开 | 开 | 新 PID | 基线更新为新 PID | 正确（已有测试） |
| 带调试端口重开，端口晚于约 6 秒才打开 | 关 | 新 PID 两次 | 判为普通重开并退出，组件丢失 | **不一致**，见 P2-2(b) |
| 启动时基线为 `null` 或 `[]` | 关 | 新 PID | 永不判定为重开，一直占锁 | **不一致**，见 P2-2(a) |
| 端口被其他程序占用 | 开 | 任意 | 不启动 Codex，永不退出 | **错误**，见 P1-1 |
| 唤醒后的心跳 | — | — | 组件先误报“已停止”，等下一次推送 | **不一致**，见 P2-1 |
| 渲染进程卡住 | 开 | — | 轮询停止、循环重叠 | **风险**，见 P2-4 |

时间参数之间的关系：唤醒阈值 30 秒 > 循环间隔 3/5 秒；心跳间隔 30/50 秒 < 组件阈值 120 秒；退出确认约 6 秒 < 第二实例等待锁的 8 秒。这几组关系本身是合理的。问题在于：退出确认窗口和“第二实例只在 Codex 已不在运行时才等待”叠加后，会产生 P2-3 的竞态；心跳只在端口开着时发送，因而产生 P2-1。

## 已核查、未发现问题的部分

- 启动器脚本中的路径都经过 `shq` 单引号转义，路径含空格、单引号、中文都安全；Info.plist 的名称经过 XML 转义。
- 程序坞路径经 `pathToFileURL` 百分号编码，PlistBuddy 命令中没有空格或命令注入。
- 清理旧版本（菜单栏程序、LaunchAgent、旧启动器）都要求精确的 bundle id/Label，并且拒绝符号链接，不会误删同名的用户文件。
- 启动器重装只删除 bundle id 精确匹配的目录；启动器名称拒绝路径分隔符、`.` 和 `..`。
- CDP 端点只接受字面量回环地址和配置端口，发现请求禁止重定向并有 1.5 秒超时；绑定回调不读取页面传来的参数。
- 推送给页面的数据由 `JSON.stringify` 嵌入表达式，没有注入问题；统计视图的动态文本全部使用 `textContent`。
- 用量统计只保留白名单投影（计数、哈希后的 ID、通过正则校验的模型名和 MCP 名），不保留正文，结果中没有路径；兜底读取只解析含 `rate_limits` 的行，不写日志。
- 全程没有读取凭证文件。对话框文本经过 `asStr` 转义。

## 待验证清单（需在真实 Codex 上确认）

1. Codex 是否把会话标题写入 `document.title`（P2-10）。
2. Codex 页面中是否有同进程 iframe 能拿到绑定（P2-8）。
3. Codex 的“重启以更新”和设置类重启是否保留调试参数，以及冷启动时端口打开要多久（P2-2(b)、P2-25）。
4. Electron 是否支持 `--remote-debugging-pipe`，以及 `--remote-debugging-port=0` 时是否写出 `DevToolsActivePort`（P1-1、P1-2）。
5. 桌面端是否遵循 `CODEX_HOME`（P2-22）。
6. 默认应用名 `ChatGPT` 对应的应用是否都是 Electron 版 Codex（P2-13(b)）。
7. app-server 是否会在退出前发出服务端请求（P2-17）。
