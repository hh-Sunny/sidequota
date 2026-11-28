# SideQuota for Codex（Codex 侧栏额度）

[English](README.md) | **简体中文**

[![npm](https://img.shields.io/npm/v/sidequota?color=3d6b4f)](https://www.npmjs.com/package/sidequota) [![test](https://github.com/hh-Sunny/sidequota/actions/workflows/test.yml/badge.svg)](https://github.com/hh-Sunny/sidequota/actions/workflows/test.yml) [![license: MIT](https://img.shields.io/badge/license-MIT-3d6b4f)](LICENSE) ![macOS](https://img.shields.io/badge/platform-macOS-555) ![非官方](https://img.shields.io/badge/%E9%9D%9E%E5%AE%98%E6%96%B9-%E4%B8%8E%20OpenAI%20%E6%97%A0%E5%85%B3-888)

**把 Codex 的额度，放进侧栏那片空白里。**

SideQuota 是 macOS 上给 Codex 桌面端（Codex.app 或 ChatGPT.app）用的小工具。它把 Codex 左侧图标栏中间那片空白，变成 **5 小时额度** 和 **每周额度** 的看板：剩余多少、什么时候重置、今天用了多少 Token，工作时瞄一眼就能看到。不占菜单栏，也不多开窗口。

> [!WARNING]
> **非官方工具，与 OpenAI 无关，也未获其认可。** SideQuota 通过 Chromium 远程调试端口把组件注入 Codex 窗口，属于对官方客户端的非官方修改，可能违反 OpenAI 的使用条款，请自行评估风险。**调试端口开启期间，这台 Mac 上的任何程序都能控制 Codex**（见[安全](#安全)）。Codex 改版后组件可能暂时失效。

| | |
|---|---|
| **这是什么** | Codex 左侧栏里的一个组件，显示每个额度还剩多少、什么时候重置。点开可以看详情和本机用量统计。 |
| **装在哪里** | `~/.sidequota/`（运行文件副本、配置、状态）、`~/Applications` 下的一个启动器、日志 `~/Library/Logs/sidequota.log`；只有你同意时才会改程序坞。永远不修改 Codex 本身和 `~/.codex`。 |
| **有什么风险** | 调试端口开启期间本机程序可以控制 Codex；属于对官方客户端的非官方使用；Codex 更新后可能失效。 |
| **你的数据** | 只在本机处理，不做任何上报。联网的只有 Codex 自己的 `codex app-server`，以及你运行 `sidequota update` 或开启更新检查时访问的 npm registry。 |

<p align="center">
  <img src="docs/images/sidebar-zh-dark.png" width="360" alt="Codex 窗口的简化模拟：左侧图标栏显示 5 小时 72%（距重置 2:09）、每周 46%（距重置 1天4时）、今日 1.2M Token。模拟数据。">
</p>
<p align="center"><a href="https://hh-sunny.github.io/sidequota/demo/?lang=zh-CN"><b>▶ 在线体验</b></a>（运行真实组件代码，全部为模拟数据，无需安装）</p>

## 目录

[运行要求](#运行要求) · [安装](#安装) · [使用](#使用) · [更新](#更新) · [卸载](#卸载) · [配置](#配置) · [隐私](#隐私) · [安全](#安全) · [从 chatgpt-usage-visualizer 升级](#从-chatgpt-usage-visualizer-升级) · [常见问题](#常见问题) · [官方渠道](#官方渠道) · [参与贡献](#参与贡献) · [致谢](#致谢) · [许可](#许可)

## 运行要求

- macOS，`/Applications` 或 `~/Applications` 里装有 Codex 桌面端（`Codex.app` 或 `ChatGPT.app`）。
- Node.js 22 或更高版本（终端运行 `node -v` 查看）。没有的话运行 `brew install node`，或到 [nodejs.org](https://nodejs.org) 下载安装包。

## 安装

### 交给 AI 助手安装（推荐）

把下面这段话发给能执行终端命令的 AI 编程助手（Codex、Claude Code 等）：

```text
请帮我安装 SideQuota（Codex 侧栏额度看板）：阅读 https://github.com/hh-Sunny/sidequota 仓库中的 AGENTS.md，严格按照其中的步骤在我的 Mac 上安装，过程中不要读取任何凭证文件。
```

[AGENTS.md](AGENTS.md) 要求助手先向你说明调试端口的风险、修改程序坞前先征得同意、装完先向你汇报，最后一步才重启 Codex。

### 一条命令安装

```bash
npx -y sidequota@latest install
```

或者全局安装命令：

```bash
npm i -g sidequota
sidequota install
```

### 从 git 克隆安装

```bash
git clone https://github.com/hh-Sunny/sidequota.git
cd sidequota
./install.sh
```

`install.sh` 只负责找到 Node.js 22+，再把你传的参数原样交给 `sidequota install`。克隆目录放在哪里都可以，之后也可以移动或删除：运行所需的文件会复制到 `~/.sidequota/runtime/`。

### `install` 做了什么

1. 检查 macOS 和 Node.js，找到应用（在 `/Applications`、`~/Applications` 或通过 Spotlight 查找 `ChatGPT` 或 `Codex`）。
2. 显示安全说明。首次在终端里安装时需要你确认（`--yes` 跳过这个确认）。
3. 如果装过旧版本，自动迁移（见[升级](#从-chatgpt-usage-visualizer-升级)）。
4. 把运行文件复制到 `~/.sidequota/runtime/`。
5. 在 20000–39999 之间选一个空闲的调试端口，作为 `debugPort` 写入 `~/.sidequota/config.json`（已有的端口会保留；`--port` 可以指定）。
6. 记录要使用的 Node.js；如果路径属于版本管理器（nvm、fnm、volta 等）会给出提示。
7. 生成启动器 `~/Applications/<应用名> · SideQuota.app`，例如 `Codex · SideQuota.app`，图标是原应用图标加一个小角标。之前装过的启动器会在原位置替换，名称不变。
8. **程序坞**：在终端里会询问是否把程序坞里的原图标换成启动器（直接回车 = 是）。修改前会备份程序坞设置，卸载时还原。没有终端时（例如由 AI 助手执行），只有传了 `--dock` 才会修改程序坞。`--yes` 不代表同意修改程序坞。
9. 说明用量统计会在本机读取会话日志，并列出保留下来的旧版本文件。
10. 如果 Codex 已经以调试模式运行，后台进程直接接管，不需要重启；如果 Codex 正以普通方式运行，需要退出后从启动器重新打开一次。

最后两行是机器可读的结果：`NEEDS_RELAUNCH=yes|no` 和 `INSTALL_RESULT=ok|need_node|unsupported_os|no_app|cancelled|error`。

| 选项 | 作用 |
|---|---|
| `--dock` / `--no-dock` | 把程序坞里的原图标换成启动器 / 完全不碰程序坞 |
| `--relaunch` | 15 秒后通过启动器重新打开 Codex（`--relaunch-delay <0-300>` 改秒数）。Codex 正在运行时，启动器会先弹窗确认 |
| `--launcher-name <名称>` | 启动器名称（默认 `<应用名> · SideQuota`） |
| `--plain-icon` | 启动器使用原应用图标，不加角标 |
| `--reveal` | 安装后在访达中显示启动器 |
| `--yes` | 跳过风险确认（不会因此修改程序坞） |
| `--port <1024-65535>` | 指定调试端口，不随机选择 |
| `--app <名称>` / `--app-path <路径>` | 指定应用，例如 `--app Codex` |

所有命令都支持的全局选项：`--lang zh-CN|en`（输出语言）、`--codex-bin <路径>`（codex 可执行文件）、`--debug`（输出详细信息）。

## 使用

**从启动器打开 Codex**，不要直接打开原应用：点安装时设置好的程序坞图标，或打开 `~/Applications/Codex · SideQuota`（在 Spotlight 里也叫这个名字）。启动器会以只监听 127.0.0.1 的调试端口打开 Codex，并在后台启动一个小进程；没有窗口，也不需要终端。退出 Codex 后，后台进程几秒内自动停止，调试端口随之关闭。再次点击启动器只会把 Codex 调到前台。

- **Codex 已经以普通方式打开？** 启动器会弹窗。重启 Codex 会中断正在运行的任务，所以默认选项是"稍后手动重启"。如果检测到可能还有任务在运行，可以选"任务完成后确认重启"：SideQuota 会等到检测不到任务（最多等 30 分钟）后再问你一次。不经你点击，它不会退出 Codex。"有任务在运行"的判断依据是：最近 30 秒内有会话日志写入，或 Codex 下面有命令在运行。这只是启发式判断。
- **打开的是原应用**（通过 Spotlight、通知、登录项，或 Codex 自动更新后自行重启）？这时没有组件，也没有调试端口。退出 Codex 后从启动器重新打开即可。如果 Codex 设置了开机自动打开，请在"系统设置 → 通用 → 登录项"里换成启动器。

### 组件

- 服务端返回的每个额度窗口（5 小时和每周，或其中一个）都显示剩余百分比、名称和距重置的时间。低于 25% 变成琥珀色，低于 10% 变成红色，同时始终显示数字。
- 空间不够时（窗口较矮、侧栏收起），组件会逐级收起：先变紧凑，再只显示最先用完的那个窗口，再变成只在需要注意时才出现的小状态条，最后完全隐藏。它不会让侧栏出现滚动条，也不会挤开 Codex 自己的按钮。
- 空间足够时，额度下面会显示**今日 Token**。默认开启，可以在 ⚙ 设置里关闭。
- 点击组件（或按回车、空格）打开详情卡片：
  - **额度**：精确百分比、重置时刻、节奏提示、数据来源、最后同步时间和刷新按钮。
  - **用量统计**：今天、近 7 天、近 30 天和全部已扫描记录的 Token 总量，每日趋势或热力图，用量最多的三个模型。全部在本机根据 Codex 会话日志计算，是对已记录用量的估算，不是账单。
  - **⚙ 设置**：图标样式（圆环、沙漏、咖啡、电池）、侧栏时间显示（距重置或截止时间）、侧栏密度（自动、详细、紧凑）、今日 Token、节奏标记、语言（跟随 Codex、简体中文、English）。这些选择保存在 Codex 页面里，键名以 `sidequota:` 开头。
- 语言：组件跟随 Codex 的界面语言，命令行跟随 macOS 的语言。可以用配置项 `locale` 或 `--lang` 指定。

### 数据从哪里来

- **额度**来自 Codex 自己的 `codex app-server`（`account/rateLimits/read` 接口），优先使用 Codex 应用里自带的那份 codex 程序。登录由 Codex 自己处理，SideQuota 不读取任何凭证。
- 以下时机会自动刷新：启动时；Codex 在前台时每 60 秒，在后台时每 5 分钟；Codex 写入会话日志时（最多每 15 秒一次）；额度重置后 3 秒；app-server 推送变化时；你点刷新时（最多每 10 秒一次）。
- **备用数据源**：找不到能用的 `codex` 程序时，SideQuota 从最新几个会话日志的末尾读取最后一次额度快照。这时卡片会标注"来自会话记录"，数字只在你对话时更新。
- 读取失败会逐步拉长间隔重试。超过 10 分钟没有新数据，组件会提示数据可能已过期。后台进程停止 2 分钟后，组件会提示"同步程序已停止"。

### 命令

| 命令 | 作用 |
|---|---|
| `sidequota install` | 安装或重新安装（见上文） |
| `sidequota uninstall [--purge]` | 卸载（见[卸载](#卸载)） |
| `sidequota update [--check]` | 更新到最新版本，不重启 Codex |
| `sidequota doctor` | 检查 Node.js、应用、app-server、会话日志、调试端口（端口号、是否开启、监听地址、归属）、挂载点、后台进程和启动器 |
| `sidequota insights` | 以 JSON 输出本机用量统计（不联网） |
| `sidequota start` | 在终端前台运行组件（按 Ctrl+C 停止）。如果 Codex 没有以调试模式运行，会先询问是否重启 Codex |
| `sidequota relaunch [--delay <0-300>]` | 15 秒后（或指定秒数后）通过启动器重新打开 Codex |
| `sidequota --version` / `-v` | 显示版本号 |
| `sidequota help` | 显示帮助 |

如果是用 `npx` 安装的，命令写成 `npx -y sidequota@latest <命令>`。安装之后，无论哪种方式，`node ~/.sidequota/runtime/bin/sidequota.js <命令>` 也可以直接用，不需要下载。

## 更新

```bash
sidequota update            # 或：npx -y sidequota@latest update
sidequota update --check    # 只检查，不更新
```

`update` 从 npm 下载最新版本，替换 `~/.sidequota/runtime/`，并在原位置重新生成启动器（名称和路径不变，所以不动程序坞）。然后只重启后台进程，**不重启 Codex**，组件会以新版本重新出现。任何一步失败，都会恢复原来的运行文件和启动器。最后一行是 `UPDATE_RESULT=updated|up_to_date|available|refused|network_error|failed|manual`。如果是全局安装的命令，还要更新命令本身：`npm i -g sidequota@latest`。

在 git 克隆目录里运行 `node bin/sidequota.js update`：它会从官方的 `origin`（`https://github.com/hh-Sunny/sidequota`）拉取并快进更新。远端不是官方地址或克隆目录里有本地修改时，会拒绝更新。

SideQuota 默认不会自己检查更新。在配置里设置 `"updateCheck": "daily"` 或 `"weekly"` 后，后台进程启动时会向 npm registry 查询，每个周期最多一次。有新版本时写进日志（`[sidequota] update-available`），`sidequota doctor` 也会显示。不会自动安装任何东西。

## 卸载

```bash
sidequota uninstall         # 或：npx -y sidequota@latest uninstall；克隆目录里也可以运行 ./uninstall.sh
npm rm -g sidequota         # 仅当你全局安装过命令时需要
```

`uninstall` 会：

- 停止后台进程（只停命令行确认为 SideQuota 本身的进程，包括旧名称）；
- 如果能通过调试端口连上 Codex，从页面中移除组件和 `sidequota:` 偏好；连不上时，这几个无害的偏好键会留在 Codex 的存储里；
- 还原程序坞（有备份时用首次修改前的备份还原）；
- 删除 `~/Applications` 里带有 SideQuota（或旧版本）bundle id 的启动器，以及早期版本的菜单栏程序；
- 保留 `~/.sidequota/`（配置、运行文件副本、程序坞备份）和日志。

调试端口要等 Codex 退出才会关闭。退出 Codex，再打开原应用即可。

`sidequota uninstall --purge` 还会删除 `~/.sidequota/`、`~/Library/Logs/sidequota.log`（及 `.1`）和旧版本的文件。删除前都会核验：

- `~/.sidequota` 只有是真实目录（不是符号链接）时才删除；日志只有是普通文件时才删除。
- 旧的状态目录（`~/.chatgpt-usage-visualizer/`、`~/.codex-usage-countdown/`）：只删除旧版本写入的文件（`config.json`、`run.pid`、`dock-backup.plist`），删完后目录为空才删除目录。
- 旧的 git 克隆目录（`~/chatgpt-usage-visualizer`、`~/codex-usage-countdown`）只有在 `package.json` 显示是旧版本，**并且** git 确认不会丢失任何东西时才删除：没有未提交或未跟踪的文件，没有远端缺少的提交或标签，没有 stash。正在运行本命令的目录永远不删。无法核验的一律保留，并用 `!` 列出。
- 永远不碰 Codex 本身和 `~/.codex`。

## 配置

配置文件是 `~/.sidequota/config.json`，只写需要修改的项，其余沿用 [`config/default.json`](config/default.json)。后台进程在启动时读取配置：修改后退出 Codex、再从启动器打开即可生效。命令行每次运行都会重新读取。不需要重新安装，改 `debugPort` 也一样。

```json
{
  "style": "hourglass",
  "thresholds": { "warnRemainingPercent": 30, "dangerRemainingPercent": 10 },
  "insights": { "enabled": false }
}
```

| 配置项 | 默认值 | 含义 |
|---|---|---|
| `appNames` | `["ChatGPT", "Codex"]` | 按顺序查找的应用名 |
| `launcherName` | `null` | `install` 使用的启动器名称（`null`：沿用已有的名称，否则为 `<应用名> · SideQuota`） |
| `locale` | `"auto"` | `auto`、`zh-CN` 或 `en`，同时作用于组件和命令行 |
| `style` | `"ring"` | 默认图标样式：`ring`、`hourglass`、`coffee`、`battery` |
| `timeDisplay` | `"countdown"` | 侧栏默认时间显示：`countdown`（距重置）或 `deadline`（截止时间） |
| `debugPort` | `"auto"` | 调试端口；`install` 会把 `auto` 换成 20000–39999 之间的一个随机空闲端口 |
| `updateCheck` | `"off"` | `off`、`daily` 或 `weekly`（见[更新](#更新)） |
| `codexBin` | `null` | `codex` 可执行文件路径（`null`：先用应用自带的，再找 `PATH`） |
| `sessionsDir` | `null` | 会话日志目录（`null`：`~/.codex/sessions`，或 `$CODEX_HOME/sessions`） |
| `pollFocusedSec` / `pollBackgroundSec` | `60` / `300` | Codex 在前台 / 后台时的刷新间隔（秒） |
| `staleAfterSec` | `600` | 超过多少秒没有新数据时提示可能已过期 |
| `thresholds.warnRemainingPercent` / `dangerRemainingPercent` | `25` / `10` | 剩余低于该百分比时变琥珀色 / 红色 |
| `busy.recentWriteSec` | `30` | 会话日志在多少秒内有写入，就视为有任务在运行 |
| `busy.pollSec` / `busy.maxWaitMin` | `5` / `30` | "任务完成后确认重启"的检查间隔（秒）和最长等待（分钟） |
| `busy.ignoreCommands` | `[]` | 不视为任务的可执行文件名（例如常驻的本地服务） |
| `mount.anchorSelectors` | 用量按钮（`用量` / `Usage`） | 组件挂载位置旁边那个元素的 CSS 选择器 |
| `mount.levelsUp` / `mount.position` | `1` / `"before"` | 挂在锚点的第几层父元素旁边，放在它前面（`before`）还是后面（`after`） |
| `targetFilter` | `app://-/index.html` | 哪些 Codex 页面算主窗口（保持默认即可） |
| `insights.enabled` | `true` | 设为 `false` 后不再扫描会话日志统计 Token |
| `insights.maxFiles` / `maxBytes` / `maxFileBytes` | `500` / 64 MiB / 4 MiB | 扫描上限：最多读取的最新文件数、读取总量、每个文件从末尾读取的最大数据量 |
| `insights.minRefreshMs` | `30000` | 两次扫描之间的最短间隔（毫秒） |
| `insights.pricing` | `{}` | 可选的按模型费率，单位为美元/百万 Token（`inputPerMillion`、`cachedInputPerMillion`、`outputPerMillion`，可选 `cacheWritePerMillion`），用来估算 API 等价金额。不是账单 |

在组件 ⚙ 设置页里做的选择（图标样式、侧栏时间、密度、今日 Token、节奏标记、语言）保存在 Codex 页面里，优先于配置文件中的 `style` 和 `timeDisplay`。

## 隐私

摘要如下（详见 [PRIVACY.md](PRIVACY.md)）：

- **读取**：`~/.codex/sessions` 里的 Codex 会话日志（用于额度备用数据和用量统计：在内存中提取 Token 数、模型名和时间，不保存、不上传）；Codex 应用的包信息和图标；进程列表（用于找到 Codex、它的调试端口和正在运行的任务）；调试端口上的监听信息；只有在你同意修改程序坞或卸载时才读取程序坞设置。永远不读取 `~/.codex/auth.json` 或任何其他凭证。
- **写入**：`~/.sidequota/`（配置、运行文件副本、状态、程序坞备份）、`~/Library/Logs/sidequota.log`、`~/Applications` 下的启动器、经你同意后的程序坞，以及 Codex 页面里几个以 `sidequota:` 开头的偏好键。
- **网络**：SideQuota 本身只连接 127.0.0.1（Codex 的调试端口）。Codex 自己的 `codex app-server` 会像平常一样连接 OpenAI 的服务。只有你运行 `update` 或开启 `updateCheck` 时才会访问 npm registry。不做任何统计上报或崩溃上报。
- **日志**不记录窗口标题、对话标题、提示词和命令参数，主目录显示为 `~`。关闭用量统计：`"insights": { "enabled": false }`。

## 安全

安装前请先阅读本节。详细说明和漏洞报告方式见 [SECURITY.md](SECURITY.md)。

**威胁模型。** SideQuota 依赖 Codex 的 Chromium 远程调试端口。端口开启期间，**这台 Mac 上的任何进程（包括其他用户账户的进程）都可以连接它、在 Codex 窗口里执行脚本，并以你的身份操作 Codex**（读取对话、使用你已登录的会话、发起任务）。网页一般会被 Chromium 对调试连接的来源（Origin）校验拒绝，但这挡不住本机程序。只有从启动器（或通过 `sidequota start`、`relaunch`）打开 Codex 时端口才会开启，并且一直开到 Codex 退出，即使后台进程已停止或你已卸载。

**缓解措施。**

- Codex 以 `--remote-debugging-address=127.0.0.1` 启动，后台进程还会用 `lsof` 检查实际监听地址：只要监听在回环地址以外，就拒绝注入（`[sidequota] port-nonloopback`）。
- 端口随机（20000–39999），避免和使用 9222 的工具冲突。**这不是安全措施**：本机进程可以扫描端口。
- 只有确认端口属于 Codex（存在 `app://-/index.html` 页面）时才注入，并且只连接该端口上的字面量回环地址。
- 后台进程自己不保留任何监听端口（只在挑选端口时在 127.0.0.1 上短暂绑定一下，确认端口空闲）。它和 `codex app-server` 之间通过管道通信。
- 页面只能请求后台做两件事："刷新"和"打开统计"，都不带参数。能识别出来自其他 frame 的调用会被忽略，刷新最多每 10 秒一次。
- 永远不修改 Codex 应用本体。启动器是 `~/Applications` 下一个独立的应用。

**使用建议。** 共享电脑或受管设备上请不要使用。想临时关闭，就从 `/Applications` 打开原应用，这时不会开启调试端口。退出 Codex 即可关闭端口。`sidequota doctor` 会显示端口号、是否开启、监听地址和监听进程；也可以这样检查：

```bash
lsof -nP -iTCP:"$(node -p 'require(process.env.HOME + "/.sidequota/config.json").debugPort')" -sTCP:LISTEN
```

结果里只应出现 `127.0.0.1` 或 `[::1]`。请只从[官方渠道](#官方渠道)安装：被篡改的版本可以控制 Codex。

## 从 chatgpt-usage-visualizer 升级

SideQuota 是 `chatgpt-usage-visualizer`（以及更早的 `codex-usage-countdown`）更名后的延续。直接运行新的安装命令即可，不需要先关闭 Codex：

```bash
npx -y sidequota@latest install
```

| | 旧版（0.7.x 及更早） | SideQuota 1.0 |
|---|---|---|
| 命令 | 在克隆目录里运行 `node bin/chatgpt-usage.js <命令>` | `sidequota <命令>`（或 `npx -y sidequota@latest <命令>`） |
| 安装 / 卸载脚本 | `~/chatgpt-usage-visualizer/install.sh`、`uninstall.sh` | `sidequota install` / `sidequota uninstall`（新克隆目录里的 `./install.sh`、`./uninstall.sh`） |
| 代码位置 | git 克隆目录，固定为 `~/chatgpt-usage-visualizer` | 复制到 `~/.sidequota/runtime/` |
| 配置 | `~/.chatgpt-usage-visualizer/config.json` | `~/.sidequota/config.json` |
| 运行状态 | `~/.chatgpt-usage-visualizer/run.pid`、`dock-backup.plist` | `~/.sidequota/state/run.pid`、`dock-backup.plist`、`install.json` |
| 日志 | `~/Library/Logs/chatgpt-usage-visualizer.log` | `~/Library/Logs/sidequota.log`（超过 5 MiB 轮转） |
| 调试端口 | 固定 `9222` | 20000–39999 之间的随机空闲端口，保存在配置里 |
| 启动器 bundle id | `local.chatgpt-usage-visualizer.launcher`（更早为 `local.codex-usage-countdown.launcher`） | `io.github.hh-sunny.sidequota.launcher` |
| 启动器名称 | 与原应用同名，例如 `~/Applications/ChatGPT.app` | 新装为 `<应用名> · SideQuota`；升级时沿用原名称和原路径 |
| 页面偏好 | `chatgpt-usage-visualizer:style`、`:time` | `sidequota:style`、`:time`、`:density`、`:today`、`:pace`、`:lang` |

**自动迁移会做的事**（可以重复执行；每个有改动的步骤都会在安装输出里打印一行 `[sidequota] migrate`）：

- 停止旧的后台进程：通过旧锁文件找到它，并核对命令行确实是 `node …/bin/chatgpt-usage.js start` 或 `codex-usage.js start`。不会退出 Codex。
- 新配置不存在时，把旧配置**复制**到 `~/.sidequota/config.json`。旧配置里明确写了 `debugPort` 的会保留，没写的重新随机选择端口。
- 复制旧的程序坞备份，这样卸载时仍能把程序坞还原到装任何版本之前的样子。
- 按 bundle id 找到旧启动器，在同一路径、用同一名称换成新启动器，程序坞图标照常可用。bundle id 无法核实或是符号链接的对象一律不动。
- 删除旧的菜单栏程序和它的 LaunchAgent（只匹配确切的标识）。
- 如果 Codex 正以旧端口（例如 9222）运行，新后台在本次会话里直接接管，不重启 Codex；下次从启动器打开时换成新端口。
- 页面里，新组件挂载前会先移除旧组件，并把旧的样式和时间显示偏好复制到新键。

**不会做的事**：不删除旧配置目录、旧日志和旧克隆目录。`install` 会列出它们，确认新版正常后可以自行删除，或运行 `sidequota uninstall --purge`（核验规则见上文）。新版不提供 `chatgpt-usage` 兼容命令，旧克隆目录里的脚本也不要再用了。

## 常见问题

**组件没有出现。** 先确认 Codex 是从启动器打开的，再运行 `sidequota doctor`，并查看日志：

```bash
tail -n 50 ~/Library/Logs/sidequota.log
```

每行以时间开头，关键事件带有固定的 `[sidequota]` 标记：

| 标记 | 含义与处理 |
|---|---|
| `[sidequota] started` / `running` | 后台进程已启动，正在通过所示端口为 Codex 服务。 |
| `[sidequota] injected` | 组件已注入一个 Codex 窗口。 |
| `[sidequota] inject-failed` | 注入某个窗口失败（常见于页面正在重新加载）。持续出现时运行 `sidequota doctor`。 |
| `[sidequota] mount-missing` | 找不到侧栏锚点（用量按钮），Codex 很可能改版了。运行 `sidequota update`；仍不行就提 Issue，或调整 `mount.anchorSelectors`。出现 `mount-found` 表示已恢复。 |
| `[sidequota] app-server-connected` / `app-server-unavailable` | `codex app-server` 能否启动。不可用时额度改从会话日志读取（`[sidequota] fallback-sessions`），可能不是最新。codex 程序在别处时可设置 `codexBin`。 |
| `[sidequota] sync-failed` / `sync-recovered` | 读取额度失败（例如断网），之后又恢复了。失败期间保留原有数据。 |
| `[sidequota] port-foreign` / `port-switched` | 配置的端口上是别的程序在响应，SideQuota 没有使用它并保存了一个新端口（首次启动时也会出现 `port-switched`）。通常无需处理；组件没有出现时，退出 Codex 再从启动器打开。 |
| `[sidequota] port-nonloopback` | 调试端口监听在非回环地址上，已拒绝注入。退出 Codex，检查是否有别的东西带着调试参数启动它，再从启动器打开。 |
| `[sidequota] takeover` | Codex 已经带着另一个调试端口在运行（例如旧版本的 9222），已直接接管，没有重启。 |
| `[sidequota] waiting-debugger` / `wake` | 调试端口暂时连不上（常见于睡眠唤醒后），后台保留组件并等待。`wake` 表示检测到 Mac 刚唤醒并已刷新。 |
| `[sidequota] stopped reason=…` | 后台进程已停止：`quit`（Codex 已退出）、`reopened`（Codex 没有通过启动器重新打开）、`signal`、`error`。 |
| `[sidequota] fatal` | 意外错误。请带上这一行提 Issue。 |
| `[sidequota] update-available` | 有新版本（仅在开启 `updateCheck` 时出现）。 |

**组件显示"同步程序已停止"。** 后台进程已经不在运行。退出 Codex，再从启动器打开。

**打开启动器时弹出"SideQuota 启动器需要修复"。** 找不到 Node.js 22+ 或 `~/.sidequota/runtime`，Codex 仍会以普通方式打开。重新运行 `npx -y sidequota@latest install` 即可。启动器每次启动都会重新查找 Node（记录的路径、Homebrew、登录 shell），所以用 Homebrew 升级 Node 不会有影响。

**程序坞或 Spotlight 里有两个 Codex 图标。** Codex 运行时，程序坞会同时显示你固定的启动器和正在运行的应用，这是正常的。在 Spotlight 里请选 `Codex · SideQuota`（带小角标的启动器）。

**`--app` 要填什么？** 用 `ls /Applications | grep -i -E "codex|chatgpt"` 查到应用名后传入，例如 `sidequota install --app Codex`。

**`install` 提示启动器路径已存在且不是本工具生成的。** 用 `--launcher-name` 换一个名称。

**报错 `EPERM: process.cwd failed`。** 终端当前所在的目录已被删除或没有权限。先运行 `cd ~` 再重试。

**怎么换端口？** 在 `~/.sidequota/config.json` 里写入新的 `"debugPort"`（1024–65535），退出 Codex 后从启动器打开即可，不需要重装。

**想临时关闭组件？** 从 `/Applications` 打开原应用。想要组件时再用启动器打开。

## 官方渠道

SideQuota **只**通过以下渠道发布：

- GitHub：[github.com/hh-Sunny/sidequota](https://github.com/hh-Sunny/sidequota)（源代码；Release 页面附有 npm 包文件及其 SHA-256）
- npm：[`sidequota`](https://www.npmjs.com/package/sidequota)

在线演示 [hh-sunny.github.io/sidequota/demo](https://hh-sunny.github.io/sidequota/demo/) 只是一个网页。1.0 版没有 Homebrew 安装方式，也没有 `.app`、`.dmg`、`.pkg` 下载。其他地方使用这个名字的都不是本项目：SideQuota 能控制 Codex，被篡改的版本会很危险。

## 参与贡献

欢迎提交 Issue 和 Pull Request，尤其是 Codex 改版后的选择器适配和翻译修正。见 [CONTRIBUTING.md](CONTRIBUTING.md)。安全问题请按 [SECURITY.md](SECURITY.md) 私下报告。

## 致谢

SideQuota 是 [ZGSQ-QIANG/chatgpt-usage-visualizer](https://github.com/ZGSQ-QIANG/chatgpt-usage-visualizer)（原名 codex-usage-countdown）的**独立 fork**。侧栏组件、app-server 同步、会话日志备用数据源、重启保护和图标样式都出自原项目，在此致谢！完整的 git 历史和原作者署名均已保留。SideQuota 单独维护，SideQuota 的问题请在本仓库反馈，不要提到上游。

"Codex"、"ChatGPT"和"OpenAI"是其各自所有者的商标，这里只用来说明本工具适用于什么。SideQuota 不包含、也不分发任何 OpenAI 标志或图标；启动器图标是在你的 Mac 上根据已安装的应用生成的。

## 许可

[MIT](LICENSE)。许可证保留了上游项目原有的版权声明，并加上了 fork 的版权声明。
