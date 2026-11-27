# Privacy / 隐私

**English** · [中文](#中文)

## English

SideQuota runs entirely on your Mac. It has no server, no account, no telemetry and no crash reporting. This page lists everything it reads, writes and sends, so you can check it against the code (file names in brackets).

### What SideQuota reads

| What | Why | Details |
|---|---|---|
| Codex session logs in `~/.codex/sessions` (or `$CODEX_HOME/sessions`, or the `sessionsDir` setting) | **Limit fallback** when `codex app-server` cannot be used, and in `doctor` [`src/sessions.js`] | The newest 5 `.jsonl` files, at most the last 512 KiB of each. Only lines containing `rate_limits` are parsed, and only the limit fields are kept. |
| | **Usage statistics** (Usage tab, today's tokens, `sidequota insights`) [`src/insights.js`] | At most the 500 newest files, 64 MiB in total and the last 4 MiB of each file. Each line is parsed in memory and only this is kept: token counts, the model name, timestamps, SHA-256 hashes of file paths and of session, turn, response and call ids, and the names of MCP tools with their call counts. Messages, prompts, tool arguments and outputs are discarded right away. Results live only in the background helper's memory and in the widget inside the Codex page; nothing is written to disk. |
| | **Running-task check** before a restart [`src/busy.js`] | Modification times of the session files only. |
| | **Change notifications** [`src/sessions.js`] | macOS file-change events for the folder, so data refreshes soon after Codex writes. |
| Rate limits from `codex app-server` | The main data source [`src/appServer.js`] | SideQuota starts Codex's own `codex` program (preferably the one bundled in the app) and asks `account/rateLimits/read`: percentages used, window lengths and reset times. Codex handles sign-in itself. |
| The Codex app bundle | Find the app, draw the launcher icon [`src/app.js`, `src/icon.js`] | Its location (`/Applications`, `~/Applications` or Spotlight), bundle id and icon. |
| The process list (`ps`, `pgrep`) | Find Codex and its debug port, detect running tasks, find SideQuota's own background processes [`src/app.js`, `src/port.js`, `src/busy.js`, `src/lock.js`] | Command lines are matched in memory. Only executable names and process ids are logged. The restart dialog may show the first 60 characters of one running command on screen; that text is never logged. |
| Listening sockets on the debug port (`lsof`) | Make sure only Codex listens, and only on loopback [`src/port.js`] | Process name, id and address. |
| The Codex page, through the debug port | Inject and update the widget [`src/cdp.js`, `src/widget.js`] | The list of open pages (to find main windows), whether the window has focus, whether the widget is mounted, the Usage button's label, the page language and sidebar sizes. Page titles are not stored or logged. |
| Dock preferences (`com.apple.dock`) | Replace or restore the Dock icon [`src/dock.js`] | Only after you agree to a Dock change, and during uninstall. |
| Your macOS preferred language | Choose the command-line language [`src/i18n.js`] | `defaults read -g AppleLanguages`. |

SideQuota never reads `~/.codex/auth.json`, the keychain, cookies or any other credential, and never stores, logs or sends conversation content.

### What SideQuota writes

| Location | Content | Removed by |
|---|---|---|
| `~/.sidequota/config.json` | Your settings and the chosen `debugPort` | `uninstall --purge` |
| `~/.sidequota/runtime/` | A copy of SideQuota's own code | `uninstall --purge` |
| `~/.sidequota/state/install.json` | Version, app name and path, launcher name and path, Node.js path, Dock state, install and update times | `uninstall` |
| `~/.sidequota/state/run.pid` | Process id of the background helper and the time it took the lock | The helper when it stops; `uninstall --purge` |
| `~/.sidequota/state/dock-backup.plist` | A full export of your Dock preferences, taken once before the first Dock change | `uninstall --purge` |
| `~/.sidequota/state/update-check.json` | Time of the last update check and the latest version seen (only with `updateCheck` enabled) | `uninstall --purge` |
| `~/Library/Logs/sidequota.log` and `sidequota.log.1` | The log (rotated at 5 MiB, one old file kept) | `uninstall --purge` |
| `~/Applications/<App> · SideQuota.app` | The launcher. It records the app path, the Node.js path and the version, and is signed locally (ad hoc) | `uninstall` |
| Dock | The app's tile pointed at the launcher, or a launcher tile added; the Dock restarts | `uninstall` restores it |
| The Codex page | The widget (in a Shadow DOM) while the helper is connected, and these preferences in the page's `localStorage`: `sidequota:style`, `:time`, `:density`, `:today`, `:pace`, `:lang`. They are written when you change a setting; `style` and `time` are also copied once from an older version's keys. | `uninstall`, when Codex is reachable on its debug port |
| The macOS temporary folder | Working files for the launcher icon, Dock edits and updates | Deleted right after use |
| Older versions' files | The old config and Dock backup are copied (not moved). The old menu bar app (`~/Applications/ChatGPT Usage.app`) and its LaunchAgent are deleted after an exact identifier check. | — |

SideQuota never writes to the Codex app bundle or to `~/.codex`.

### Network

- **SideQuota itself** connects only to Codex's debug port on 127.0.0.1 (`/json/version`, `/json/list` and the page's WebSocket) and refuses redirects [`src/cdp.js`]. The widget inside Codex makes no network requests.
- **`codex app-server`** is Codex's own program. While SideQuota uses it, it contacts OpenAI's services as Codex normally does. SideQuota only receives the rate-limit answer. `doctor` also starts it once to test it.
- **npm registry**, only when you run `sidequota update` / `update --check`, or set `updateCheck` to `daily` or `weekly`: `GET https://registry.npmjs.org/sidequota/latest` with the User-Agent `sidequota/<version>`, without cookies, account or device identifiers. An update then downloads the package with `npm pack`, using your npm settings [`src/update.js`]. Running `npx -y sidequota@latest …` downloads the package through npm as well.
- **GitHub**, only when you run `update` in a git clone: `git fetch` from `https://github.com/hh-Sunny/sidequota`.
- No telemetry, analytics or crash reports, ever.

### Logs and diagnostics

The log records timestamps, the version, process ids, the debug port, the language, the app name, the path of the `codex` program, page target ids, error messages, executable names and ids of running tasks, and dialog choices. It does **not** record window or conversation titles, prompts, messages, command arguments or credentials. In lines SideQuota writes, your home folder appears as `~` [`src/log.js`]. If the helper crashes unexpectedly, the raw error output is appended as is and may contain file paths.

Before you paste the log, `sidequota doctor` output or `sidequota insights` output into an issue, check them: they can contain folder names, executable names, model names and MCP tool names.

### Turning things off

- **Usage statistics**: set `"insights": { "enabled": false }` in `~/.sidequota/config.json`. Session logs are then no longer scanned for tokens, and today's tokens disappear from the sidebar. The limit fallback still reads the tail of the newest session logs (only `rate_limits` lines) when `codex app-server` is unavailable, and the running-task check still reads file modification times.
- **Today's tokens only**: switch it off in the widget's ⚙ Settings.
- **Update checks**: off by default (`"updateCheck": "off"`).
- **Everything**: `sidequota uninstall --purge`.

---

## 中文

SideQuota 完全在你的 Mac 上运行，没有服务器，没有账号，不做任何统计上报或崩溃上报。本页列出它读取、写入和发送的全部内容，方便对照代码核查（方括号里是对应的源文件）。

### 读取什么

| 内容 | 用途 | 说明 |
|---|---|---|
| `~/.codex/sessions` 里的 Codex 会话日志（或 `$CODEX_HOME/sessions`，或配置项 `sessionsDir`） | `codex app-server` 不可用时的**额度备用数据**，以及 `doctor` [`src/sessions.js`] | 最新的 5 个 `.jsonl` 文件，每个最多读取末尾 512 KiB。只解析包含 `rate_limits` 的行，只保留额度字段。 |
| | **用量统计**（用量统计页、今日 Token、`sidequota insights`）[`src/insights.js`] | 最多最新的 500 个文件、合计 64 MiB、每个文件末尾 4 MiB。每一行在内存中解析后只保留：Token 数、模型名、时间、文件路径以及会话/轮次/响应/调用 ID 的 SHA-256 哈希，以及 MCP 工具名和调用次数。消息、提示词、工具参数和输出读入后立即丢弃。结果只保存在后台进程内存和 Codex 页面里的组件中，不写入磁盘。 |
| | 重启前的**任务检测** [`src/busy.js`] | 只读取会话文件的修改时间。 |
| | **变化通知** [`src/sessions.js`] | macOS 对该目录的文件变化事件，用于 Codex 写入后尽快刷新。 |
| `codex app-server` 返回的额度 | 主要数据来源 [`src/appServer.js`] | SideQuota 启动 Codex 自己的 `codex` 程序（优先使用应用里自带的那份），调用 `account/rateLimits/read`：已用百分比、窗口长度和重置时间。登录由 Codex 自己处理。 |
| Codex 应用包 | 找到应用、生成启动器图标 [`src/app.js`、`src/icon.js`] | 应用位置（`/Applications`、`~/Applications` 或 Spotlight）、bundle id 和图标。 |
| 进程列表（`ps`、`pgrep`） | 找到 Codex 及其调试端口、检测正在运行的任务、找到 SideQuota 自己的后台进程 [`src/app.js`、`src/port.js`、`src/busy.js`、`src/lock.js`] | 命令行只在内存中匹配。日志只记录可执行文件名和进程 ID。重启对话框可能在屏幕上显示某条正在运行的命令的前 60 个字符，这段文字不会写进日志。 |
| 调试端口上的监听信息（`lsof`） | 确认只有 Codex 在监听，并且只监听回环地址 [`src/port.js`] | 进程名、进程 ID 和地址。 |
| 通过调试端口访问 Codex 页面 | 注入和更新组件 [`src/cdp.js`、`src/widget.js`] | 已打开页面的列表（用于找到主窗口）、窗口是否在前台、组件是否已挂载、用量按钮的标签、页面语言和侧栏尺寸。页面标题不保存、不写日志。 |
| 程序坞设置（`com.apple.dock`） | 替换或还原程序坞图标 [`src/dock.js`] | 只在你同意修改程序坞后，以及卸载时读取。 |
| macOS 首选语言 | 决定命令行输出语言 [`src/i18n.js`] | `defaults read -g AppleLanguages`。 |

SideQuota 永远不读取 `~/.codex/auth.json`、钥匙串、Cookie 或任何其他凭证，也从不保存、记录或发送对话内容。

### 写入什么

| 位置 | 内容 | 由谁删除 |
|---|---|---|
| `~/.sidequota/config.json` | 你的设置和选定的 `debugPort` | `uninstall --purge` |
| `~/.sidequota/runtime/` | SideQuota 自身代码的副本 | `uninstall --purge` |
| `~/.sidequota/state/install.json` | 版本、应用名和路径、启动器名称和路径、Node.js 路径、程序坞状态、安装和更新时间 | `uninstall` |
| `~/.sidequota/state/run.pid` | 后台进程的进程 ID 和它取得运行锁的时间 | 后台进程退出时删除；`uninstall --purge` |
| `~/.sidequota/state/dock-backup.plist` | 首次修改程序坞前导出的完整程序坞设置（只备份一次） | `uninstall --purge` |
| `~/.sidequota/state/update-check.json` | 上次检查更新的时间和看到的最新版本（仅在开启 `updateCheck` 时） | `uninstall --purge` |
| `~/Library/Logs/sidequota.log` 和 `sidequota.log.1` | 日志（超过 5 MiB 轮转，只保留一份旧文件） | `uninstall --purge` |
| `~/Applications/<应用名> · SideQuota.app` | 启动器，记录应用路径、Node.js 路径和版本，在本机做临时（ad hoc）签名 | `uninstall` |
| 程序坞 | 把原应用的图标指向启动器，或添加启动器图标；程序坞会重启 | `uninstall` 还原 |
| Codex 页面 | 后台进程连接期间的组件（在 Shadow DOM 中），以及页面 `localStorage` 里的偏好：`sidequota:style`、`:time`、`:density`、`:today`、`:pace`、`:lang`。在你修改设置时写入；`style` 和 `time` 还会从旧版本的键复制一次。 | `uninstall`（能通过调试端口连上 Codex 时） |
| macOS 临时文件夹 | 生成启动器图标、编辑程序坞和更新时用的临时文件 | 用完立即删除 |
| 旧版本的文件 | 复制（不是移动）旧配置和程序坞备份。核对确切标识后，删除旧菜单栏程序（`~/Applications/ChatGPT Usage.app`）及其 LaunchAgent。 | — |

SideQuota 从不写入 Codex 应用包或 `~/.codex`。

### 网络

- **SideQuota 本身**只连接 127.0.0.1 上 Codex 的调试端口（`/json/version`、`/json/list` 和页面的 WebSocket），并拒绝重定向 [`src/cdp.js`]。Codex 页面里的组件不发起任何网络请求。
- **`codex app-server`** 是 Codex 自己的程序。SideQuota 使用它期间，它会像 Codex 平常一样连接 OpenAI 的服务。SideQuota 只接收额度结果。`doctor` 也会启动它一次做检查。
- **npm registry**：只在你运行 `sidequota update` / `update --check`，或把 `updateCheck` 设为 `daily`、`weekly` 时访问：`GET https://registry.npmjs.org/sidequota/latest`，User-Agent 为 `sidequota/<版本号>`，不带 Cookie、账号或设备标识。更新时再用 `npm pack` 下载安装包，使用你自己的 npm 设置 [`src/update.js`]。运行 `npx -y sidequota@latest …` 本身也会通过 npm 下载安装包。
- **GitHub**：只在 git 克隆目录里运行 `update` 时，从 `https://github.com/hh-Sunny/sidequota` 执行 `git fetch`。
- 任何时候都不做统计上报、行为分析或崩溃上报。

### 日志与诊断信息

日志记录时间、版本、进程 ID、调试端口、语言、应用名、`codex` 程序路径、页面 target ID、错误信息、正在运行的任务的可执行文件名和 ID，以及对话框中的选择。**不**记录窗口标题、对话标题、提示词、消息、命令参数或凭证。在 SideQuota 写入的日志行里，主目录显示为 `~` [`src/log.js`]。如果后台进程意外崩溃，原始错误输出会原样追加到日志，可能包含文件路径。

把日志、`sidequota doctor` 或 `sidequota insights` 的输出贴到 Issue 之前，请先检查：其中可能有文件夹名、可执行文件名、模型名和 MCP 工具名。

### 如何关闭

- **用量统计**：在 `~/.sidequota/config.json` 中设置 `"insights": { "enabled": false }`。之后不再扫描会话日志中的 Token，侧栏的今日 Token 也会消失。`codex app-server` 不可用时，额度备用数据源仍会读取最新会话日志的末尾（只解析 `rate_limits` 行），任务检测仍会读取文件修改时间。
- **只关闭今日 Token**：在组件的 ⚙ 设置里关闭。
- **更新检查**：默认关闭（`"updateCheck": "off"`）。
- **全部**：`sidequota uninstall --purge`。
