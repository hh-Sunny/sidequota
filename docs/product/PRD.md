```
NAME=SideQuota                          # 产品显示名；全称 "SideQuota for Codex"，中文副标题"Codex 侧栏额度"
SLUG=sidequota                          # GitHub 仓库 hh-Sunny/sidequota；npm 包名 sidequota（2026-11-27 公共 registry 404，可用）
BIN=sidequota                           # CLI 命令名（入口 bin/sidequota.js）
BUNDLE_ID=io.github.hh-sunny.sidequota.launcher
CONFIG_PATH=~/.sidequota/config.json    # 运行状态放 ~/.sidequota/state/，运行时代码放 ~/.sidequota/runtime/
LOG_PATH=~/Library/Logs/sidequota.log   # 超过 5 MiB 轮转为 sidequota.log.1，只保留一份
STORAGE_PREFIX=sidequota:               # localStorage 键如 sidequota:style；页面全局对象 window.__sidequota
VERSION=1.0.0                           # 新名称首个正式版；私有验收期用 1.0.0-rc.N
LOCALES=zh-CN,en                        # 组件跟随 Codex 界面语言，CLI/对话框跟随 macOS 首选语言；zh* 用 zh-CN，其余一律 en；配置 locale 可覆盖
DEBUG_PORT=auto                         # 首次安装时在 20000–39999 随机选一个空闲端口写入配置；不再默认 9222；--port 或配置可覆盖；必须只监听回环地址；随机端口只用来避免冲突，不构成安全边界
DOCK_DEFAULT=ask                        # 交互安装时询问（推荐"是"，回车即是）；非交互且未显式传 --dock 时不改程序坞
UPDATE_CHECK=off                        # 默认不联网检查；sidequota update 手动更新；可设 daily/weekly 开启检查，只提示不自动安装
TELEMETRY=none                          # 不做任何上报（含崩溃上报）
NODE_MIN=22
CHANNELS=npm,github                     # v1.0 正式渠道；Homebrew tap 为 Should；签名公证安装包以后再做
```

# SideQuota v1.0 产品需求文档（PRD）

| 项 | 内容 |
|---|---|
| 产品 | SideQuota for Codex（原 chatgpt-usage-visualizer 的独立 fork） |
| 发布者 | GitHub 用户 hh-Sunny |
| 文档状态 | 草案，待第 13 节所列事项拍板后定稿 |
| 日期 | 2026-11-27 |
| 代码基线 | 分支 `feat/local-usage-insights`，HEAD `86a5a8d`，`npm test` 157 项全部通过 |
| 许可 | MIT（保留上游版权声明） |

---

## 0. 一句话定位

**SideQuota 把 Codex 的 5 小时和每周剩余额度放进 Codex 左侧图标栏中间那片空白里，也就是你工作时视线本来就在的地方。**

English tagline: *Your Codex limits, right in the sidebar's empty space.*

## 1. 背景与问题

- Codex 桌面端（ChatGPT.app 或 Codex.app，Electron）有 5 小时和每周两种额度窗口。官方查看方式是 设置 → 用量，或 CLI 里的 `/status`，都要专门去找，没法在工作中顺便看一眼。
- 用户常在长任务做到一半时撞上额度上限，或者到周末才发现每周额度快用完了。缺的是"在视线内、不用操作就能看到"的额度信息。
- 市面上已有十多个菜单栏额度工具（见第 3 节）。不过菜单栏离 Codex 工作区较远，刘海屏 MacBook 上的菜单栏图标多了还会被刘海遮住。
- Codex 左侧图标栏在导航图标之下、底部头像和"用量"按钮之上，通常留着一大片空白。**本产品的初衷就是用好这片空白。**
- 现有代码（上游 0.6.0 加上本仓库的 0.7.x 开发版）已经实现了：注入组件、app-server 同步、会话日志备用数据源、重启保护、四种图标样式、本地用量统计。离公开发布还差：名称里有商标、调试端口固定、版本号写在多处、界面只有中文、安装门槛高、没有更新机制、发布流程不完整。

## 2. 目标用户与核心场景

### 2.1 目标用户

| 层级 | 画像 | 说明 |
|---|---|---|
| 核心 | 在 macOS 上每天长时间使用 Codex 桌面端的开发者（Plus、Pro、Business 等有额度窗口的套餐） | 经常接近 5 小时或每周上限，需要据此安排任务 |
| 次要 | 关心 Token 消耗趋势的个人开发者 | 想知道"今天和这周大概用了多少、主要用的哪些模型" |
| 次要 | 中文和英文用户 | v1.0 只支持这两种语言 |
| 非目标 | Windows/Linux 用户；只用 Codex CLI 的用户；受企业 MDM 管理、禁止调试端口的设备 | 这些人可以用菜单栏工具或 ccusage 一类的 CLI |

### 2.2 核心场景

1. **开长任务前瞄一眼**：侧栏显示 5 小时额度剩 18%、42 分钟后重置，用户决定先做小任务，等重置后再开大任务。
2. **接近上限时提前察觉**：额度降到 25% 以下组件变成琥珀色，10% 以下变红。颜色变化就在视线内，用户不用打开设置页。
3. **按周规划**：周三时每周额度还剩 40%，用户据此调整这周剩下几天的使用节奏。
4. **回顾用量**：点开组件 → 用量统计，查看今天、近 7 天、近 30 天的 Token 总量、趋势和用量最多的三个模型。
5. **首次安装**：把仓库链接发给 Codex（或其他 AI 助手），它自动完成安装，并在汇报后重启 Codex，组件出现。
6. **Codex 改版后组件消失**：用户运行 `sidequota doctor` 看到"找不到挂载点"，运行 `sidequota update` 后恢复，期间不需要重启 Codex。

## 3. 竞品与差异化

### 3.1 竞品扫描（2026-11 公开信息）

| 类别 | 代表 | 形态 / 数据源 | 对本产品的启示 |
|---|---|---|---|
| 菜单栏（多家服务） | steipete/CodexBar（Homebrew cask，支持 Codex、Claude 等数十家服务，带 CLI） | 菜单栏；OAuth、Cookie 或 CLI | 用户明确说过替代品很多。**不做菜单栏** |
| 菜单栏（只看 Codex） | codex-menubar、codex-usage-bar、codex-limits、CodexUsageBar 等十多个 | 菜单栏；`codex app-server` 的 `account/rateLimits/read`、读 `~/.codex/auth.json` 调后端，或读会话日志 | 数据源跟我们一样，赛道很拥挤 |
| 刘海屏 / Dock 式 | notch-limits、QuotaRail（Dock 式） | 刘海区域或程序坞 | 都放在 Codex 窗口外 |
| **侧栏注入（直接竞品）** | jaymengxy/codex-sidebar-usage（v0.3.x，MIT，有中英 README） | CDP 注入 ChatGPT 侧栏，端口 9238；单独的"Codex Usage Launcher"带窗口，需要终端或自行构建 | **形态和我们一样**，必须在体验和稳健性上明显胜出 |
| CLI 统计 | ccusage、Claude-Code-Usage-Monitor | 终端报表 | 统计更深，但不常驻在视线内 |
| 官方 | Codex 设置 → 用量；CLI `/status` | 需要主动打开 | 没法顺便看一眼 |

### 3.2 差异化

1. **位置**：放在 Codex 自己的侧栏空白里，不占菜单栏，不加窗口，视线不用移开。这是相对所有菜单栏工具的根本区别。
2. **从程序坞无缝启动**：启动器和原应用同名同图标，用户照常点程序坞打开即可；组件随 Codex 启停，没有额外窗口或终端。codex-sidebar-usage 需要用户另外打开一个启动器窗口。
3. **不误伤正在跑的任务**：需要重启时先检测忙碌状态，弹窗由用户确认，可以"等任务结束后再确认"。重启 Codex 会中断 Agent 任务，这一点很关键。
4. **不需要另外登录**：优先用 Codex 安装包里自带的 codex 程序读取额度，不读凭证；读不到时退回本地会话日志。
5. **额度和统计在一起**：点开组件就能看本地 Token 统计，全部在本机计算。
6. **细节**：四种图标样式、倒计时和截止时刻可切换、只有每周额度或无限制的套餐也能正确显示、睡眠唤醒后自动恢复。
7. **v1.0 新增**：中英双语、`update` 命令、调试端口不再固定、一条命令完成安装、旧版本自动迁移。

> 定位：**SideQuota 给 macOS 上的 Codex 桌面端用户用，让他们不离开工作区就能掌握额度。它把 5 小时和每周剩余额度放进 Codex 侧栏的空白处，菜单栏工具做不到这一点。**

## 4. 命名决策

### 4.1 候选与冲突检查

检查日期 2026-11-27。npm 检查命令为 `npm view <name> name --registry https://registry.npmjs.org`，返回 404 表示可用。GitHub 检查命令为 `gh search repos <name> --limit 5`。

| # | 候选 | 含义 | npm | GitHub | 结论 |
|---|---|---|---|---|---|
| 1 | **SideQuota** | side（侧栏）+ quota（额度），和 side quest 谐音 | `sidequota` 404 可用（`codex-sidequota` 也是 404） | 搜索 0 结果；也没有叫 `sidequota` 的用户或组织 | **推荐** |
| 2 | RailGauge | rail（Codex 左侧图标栏）+ gauge（仪表） | `railgauge` 404 | 2 个无关的小仓库（其一是 AI 护栏测试台） | 备选。名字可用，但"rail"对普通用户偏术语，还容易让人想到铁路轨距 |
| 3 | QuotaRail | 额度 + 图标栏 | `quotarail` 404 | 已有 3 个同名额度监控项目（macOS 菜单栏、Windows 任务栏、Dock 式） | 否：同一赛道已有人用 |
| 4 | Codex Headroom | headroom（余量） | `codex-headroom` 404；`headroom` 已被占用 | 已有 `codex-headroom` 仓库，"Headroom"也是 Codex 生态里一个现成的省 Token 工具 | 否：容易混淆，而且以 Codex 开头容易被当成官方产品 |
| 5 | Sidenote for Codex | 页边批注 | `sidenote` 已被占用；`codex-sidenote` 404 | 无冲突 | 否：听起来像笔记工具，看不出和额度有关 |

另外，"Codex Sidebar Usage"已被直接竞品使用，要避开。

### 4.2 推荐：SideQuota

- 两个常见英文词就说清了"在侧边看额度"，不靠 Codex 字样也能看懂。描述时用"SideQuota for Codex"，属于描述性用法。
- 名字短，9 个字母，CLI 好输入；npm 和 GitHub 上都没有冲突。
- 和 side quest 谐音，有记忆点，适合推广。
- 不含 ChatGPT、OpenAI、GPT。"Codex"只出现在描述性副标题里。
- 写法：正确的是 `SideQuota`、`SideQuota for Codex`；不要写成"Codex SideQuota"或"SideQuota Codex"；图标和宣传图里不用任何 OpenAI 标志。
- 发布前一天要重新检查 npm 和 GitHub 名称是否仍可用（名称随时可能被占）。

### 4.3 标识清单（研发照此替换）

| 项 | 旧值 | 新值 |
|---|---|---|
| 显示名 / 对话框标题 | ChatGPT Usage Visualizer / "Codex 额度组件" | SideQuota |
| 仓库 | ZGSQ-QIANG/chatgpt-usage-visualizer | hh-Sunny/sidequota |
| npm 包 | `chatgpt-usage-visualizer`（从未发布） | `sidequota` |
| CLI | `chatgpt-usage`（`bin/chatgpt-usage.js`） | `sidequota`（`bin/sidequota.js`） |
| 启动器 bundle id | `local.chatgpt-usage-visualizer.launcher` | `io.github.hh-sunny.sidequota.launcher` |
| 启动器名称 | 与原应用同名 | 不变，仍与原应用同名（ChatGPT 或 Codex）；图标是否加角标见 S3 |
| 用户配置 | `~/.chatgpt-usage-visualizer/config.json` | `~/.sidequota/config.json` |
| 运行状态 | `~/.chatgpt-usage-visualizer/run.pid`、`dock-backup.plist` | `~/.sidequota/state/run.pid`、`~/.sidequota/state/dock-backup.plist` |
| 运行时代码 | 克隆目录（固定为 `~/chatgpt-usage-visualizer`） | `~/.sidequota/runtime/` |
| 日志 | `~/Library/Logs/chatgpt-usage-visualizer.log` | `~/Library/Logs/sidequota.log` |
| localStorage | `chatgpt-usage-visualizer:style`、`:time` | `sidequota:style`、`sidequota:time`（另预留 `sidequota:locale`） |
| 页面全局对象 | `window.__codexUsageCountdown`、`__codexUsageConfig`、`__codexUsageCreateInsights` | `window.__sidequota`、`__sidequotaConfig`、`__sidequotaCreateInsights` |
| CDP 绑定名 | `__codexUsageRefresh`、`__codexUsageInsights` | `__sidequotaRefresh`、`__sidequotaInsights` |
| 宿主元素属性 | `data-chatgpt-usage-visualizer` | `data-sidequota` |
| app-server clientInfo | name `chatgpt-usage-visualizer`，title "Codex Usage Countdown" | name `sidequota`，title "SideQuota" |
| 临时文件前缀 | `chatgpt-usage-dock-` | `sidequota-dock-` |
| 调试端口 | 固定 9222 | auto（见 M3） |
| 版本号 | 0.7.4，写死在 4 处 | 1.0.0，只以 package.json 为准（见 M4） |

以下旧标识**必须继续识别**，只用于迁移和清理：`local.chatgpt-usage-visualizer.launcher`、`local.codex-usage-countdown.launcher`、`local.chatgpt-usage-visualizer.menubar`（旧菜单栏 App 和 LaunchAgent）、`~/.chatgpt-usage-visualizer/`、`~/.codex-usage-countdown/`。

### 4.4 旧名称迁移要求

老用户都是通过 git 克隆安装的（上游从未发布到 npm）。迁移由 `sidequota install` 自动完成，必须可以重复执行，每一步写一行迁移日志。

1. **停掉旧后台**：先按旧锁文件 `~/.chatgpt-usage-visualizer/run.pid` 找到进程，核对它的命令行确实是旧后台（`chatgpt-usage.js start` 或 `codex-usage.js start`）后再停止。不用宽泛的 `pkill` 模式误杀其他进程，**不退出 Codex**。
2. **配置**：如果新配置不存在、旧配置存在，就**复制**（不是移动）旧配置到 `~/.sidequota/config.json`。旧配置里用户显式写了 `debugPort` 的保留；没写的按新规则自动分配。旧目录原样保留。
3. **程序坞备份**：把旧的 `dock-backup.plist` 复制到新的 state 目录。卸载时要能用它还原到"装本工具之前"的程序坞。
4. **启动器**：按 bundle id 识别旧启动器（包括 codex-usage-countdown 时代的），在同一路径用新启动器替换。名称不变、路径不变，所以程序坞项不用改。无法核实归属的对象（bundle id 或 Label 不匹配、是符号链接）一律保留，沿用现有 `ownership` 规则。
5. **正在运行的 Codex**：如果 Codex 正以旧端口（例如 9222）的调试模式运行，新后台在本次会话里**沿用这个端口**直接接管，下次通过启动器打开时再换成新端口。**升级不得强制重启 Codex。**
6. **页面里的旧组件**：新组件注入时先销毁 `window.__codexUsageCountdown`，并移除所有 `[data-chatgpt-usage-visualizer]` 宿主元素。**任何时候侧栏里只能有一个组件。**
7. **localStorage**：新组件找不到新键时读旧键，写入新键后删除旧键（只有样式、时间显示这两个偏好）。
8. **旧菜单栏残留**：沿用现有 `cleanupLegacyMenubar()`。
9. **不自动删除的东西**：旧日志、旧配置目录、旧克隆目录（如 `~/chatgpt-usage-visualizer`）都不自动删除。install 输出里列出这些位置，告诉用户"确认新版正常后可以删除"。`sidequota uninstall --purge` 会一并删除它们（删除前同样核验）。
10. **旧命令**：新包不提供 `chatgpt-usage` 兼容命令（旧命令只存在于用户的克隆目录里，不在 PATH 上）。README 的"从旧版升级"一节写清新旧命令的对应关系。

**验收**（用临时 HOME 自动化测试，另在真机上手动验证一次）：

- A：存在旧启动器（与原应用同名）、程序坞项、旧配置（`style: hourglass`）和旧程序坞备份。安装后启动器在原路径被替换、程序坞项可用、样式仍是沙漏；随后 `sidequota uninstall` 能把程序坞还原到原应用。
- B：旧后台在运行，Codex 以 9222 调试模式运行。升级后 Codex 进程不变，10 秒内新后台接管，侧栏始终只有一个组件实例。
- C：旧 localStorage 键被迁移，旧键被删除。
- D：codex-usage-countdown 时代的启动器和配置同样被识别。
- E：连续执行两次 install，结果和执行一次相同。

## 5. v1.0 范围

### 5.1 Must（v1.0 必须完成）

#### M1 更换品牌与标识
- **决定**：按 4.3 节替换全部标识。"ChatGPT"只作为要检测的用户应用名（`appNames`）和兼容性说明出现。
- **验收**
  - 在 `bin/`、`src/`、`config/`、`test/` 中执行 `grep -rniE "chatgpt-usage|codex-usage-countdown|codexUsage"`，只命中旧版迁移模块及其测试。
  - 产品名、npm 包名、命令名、bundle id、仓库名都不含 ChatGPT、OpenAI、GPT。
  - README 中英文版首屏都有"非官方，与 OpenAI 无关，可能违反使用条款，请自行评估"的声明。

#### M2 旧版迁移
- **决定和验收**：见 4.4 节。

#### M3 调试端口策略
- **决定**
  - 不再固定使用 9222。9222 是 Chromium 调试最常用的端口，常被浏览器自动化工具占用，现有逻辑在"端口已开启"时会直接把它当成 Codex 的端口。
  - 首次安装时在 20000–39999 里随机选一个空闲端口（避开系统临时端口段 49152 以上和常见开发端口），写入 `~/.sidequota/config.json` 的 `debugPort`。`--port` 和配置都能覆盖。
  - 启动器运行时从配置读端口，不写死在启动器脚本里，所以改端口不需要重装。
  - 端口已开启时，先确认它属于 Codex（存在 `app://-/index.html` 页面目标），否则不注入，并换一个端口重新选择。
  - 启动参数加上 `--remote-debugging-address=127.0.0.1`。更重要的是运行时检查监听地址：发现非回环监听就拒绝注入并提示用户。
  - 文档如实说明：**随机端口只是为了避免冲突，不是安全措施**（本机进程可以扫描端口）。
- **验收**
  - 全新安装后，配置中的端口在 20000–39999 之间；`config/default.json` 里不再出现 9222。
  - 让一个非 Codex 程序占用配置端口：不注入、不误判为就绪、日志写明原因并改用新端口。
  - `lsof -nP -iTCP:<port> -sTCP:LISTEN` 只显示 127.0.0.1 或 ::1。
  - `sidequota doctor` 显示端口号、是否开启、监听地址、是否属于 Codex。
  - 升级场景沿用旧端口（见 4.4 验收 B）。

#### M4 版本号只有一个来源
- **决定**
  - 只以 `package.json` 的 `version` 为准。
  - Node 侧新增 `src/version.js` 读取它。app-server clientInfo、启动器 `CFBundleShortVersionString`（安装时写入）、注入组件的版本（通过注入配置传入）都用这个值。
  - 新增 `sidequota --version`。
- **验收**
  - CI 中的测试断言：除 `package.json` 和 CHANGELOG 外，源码里没有任何版本号字面量。
  - `--version`、`doctor`、启动器"显示简介"、详情卡片页脚显示同一个版本号。

#### M5 整理 CHANGELOG
- **决定**
  - 改为 Keep a Changelog 风格，每条中英对照。
  - 删除 0.7.0 到 0.7.4 的五个"开发中"条目，合并成 **1.0.0** 条目。内容包括：本地用量统计（总量、趋势、前三模型、热力图）、生命周期加固（调试连接短暂失败不误判退出）、更名、端口、双语、更新命令、安装方式变化。
  - 0.6.0 条目开头那三条"睡眠唤醒"修复是在 v0.6.0 标签（`306869f`）之后由 `434e84d` 补进去的，不属于 0.6.0。把它们移出，和 0.7.4 里同类的描述合并成 1.0.0 中的**一条**。
  - 0.6.0 及更早的版本放到"上游历史（ZGSQ-QIANG/chatgpt-usage-visualizer）"标题下，原文不改写。
  - 1.0.0 条目里加"破坏性变更与迁移"小节：命令名、路径、端口、bundle id。
- **验收**
  - 全文没有"开发中"字样，同一个修复只描述一次。
  - 发布流程检查：tag 对应的版本在 CHANGELOG 里有条目，否则发布失败。

#### M6 界面中英双语
- **范围**：侧栏组件、详情卡片、用量统计页、样式名和时间标签（如"距续杯"对应 "Refill in"）、悬停提示和 aria-label、CLI 输出和 `--help`、`doctor`、重启保护对话框、系统通知、启动器失效提示。
- **决定**
  - 所有文案集中到一张文案表（如 `src/i18n.js`），分 zh-CN 和 en 两种；缺失的键回落到 en。
  - 组件语言的取值顺序：配置 `locale`（auto / zh-CN / en）→ Codex 页面的 `document.documentElement.lang` → `navigator.language`。
  - CLI 和对话框语言的取值顺序：`--lang` → 配置 → macOS 首选语言。
  - 日期和时长按语言本地化，例如"明天 00:18 / 周五 00:27"对应"Tomorrow 00:18 / Fri 00:27"，"1天 04时"对应"1d 04h"。
  - 挂载锚点同时匹配 aria-label"用量"和"Usage"（现有能力保留）；不依赖界面语言的锚点见 S2。
- **验收**
  - Codex 界面为中文或英文时，组件所有可见文字、提示和对话框都是对应语言，没有中英混杂。自动化测试分别用两种语言渲染组件并断言：英文下没有中文字符。
  - 英文文案在紧凑宽度下不截断、不溢出。
  - CI 校验两张文案表的键完全一致。

#### M7 文档中英双语与合规文档
- **决定**
  - `README.md` 用英文（默认，面向全球），`README.zh-CN.md` 用中文，两份章节一一对应、顶部互相链接。
  - `AGENTS.md` 用英文写步骤，并要求 AI 用用户的语言回复。
  - 新增 `PRIVACY.md`、`SECURITY.md`，中英双语。
  - README 写明"官方渠道"清单（GitHub 仓库、npm 包、Homebrew tap），提醒用户只从这些渠道安装。
  - 新增"从旧版升级"一节和"致谢"一节。
- **验收**
  - 文档里没有绝对路径（只用仓库相对路径或 `~`），所有命令可以直接复制运行。
  - 首次接触的用户读完 README 首屏，能说出"这是什么、装在哪、有什么风险"（3 人走查）。

#### M8 更新命令
- **决定**
  - 新增 `sidequota update`：
    - 自动识别安装来源（npm 全局、npx、Homebrew、git 克隆），获取最新版本，原子替换 `~/.sidequota/runtime/`。
    - **只重启后台进程**，由新后台重新注入组件。**不重启 Codex，不动程序坞。**
    - 下载或替换失败时回滚，保留现有安装。
  - `sidequota update --check` 只检查、不更新。
  - 自动检查默认关闭。用户可设置 `"updateCheck": "daily"` 或 `"weekly"`（默认 `"off"`）。开启后：
    - 每个周期最多向 npm registry 发一次 `GET /sidequota/latest`，不带 Cookie、账号或设备标识，User-Agent 为 `sidequota/<version>`。
    - 有新版本时不发系统通知，不自动安装。1.0 只写一行日志（`update --check` 可手动查看）；详情卡片里的"有新版本"一行放到 1.1（2026-11-28 定）。
- **验收**
  - 默认配置下监测 24 小时：本工具的进程除 127.0.0.1 外没有任何出站连接。codex app-server 子进程连接官方服务属于 Codex 的正常行为，在 PRIVACY 里说明。
  - Codex 运行中执行 `update`：30 秒内组件以新版本重新出现，Codex 进程 PID 不变。
  - 断网时执行 `update`：报错清楚，现有安装照常可用。

#### M9 降低安装门槛
- **决定**
  - **渠道**：v1.0 正式渠道是 npm 和 GitHub Release。主推"发给 AI 助手安装"，`AGENTS.md` 改为 npm 流程；git 克隆作为开发者备选。目标用户本来就有 Codex，这正是一个能执行终端命令的 AI 助手。
  - **一条命令安装**：`npx -y sidequota@latest install`，或 `npm i -g sidequota && sidequota install`。
  - **不再固定安装目录**：install 把运行所需文件复制到 `~/.sidequota/runtime/`，启动器只引用这个位置。仓库目录和 npx 缓存可以随意移动或删除。这样也绕开了"放在下载、桌面、文稿文件夹里被 macOS 隐私权限拦截"的问题。
  - **Node**：仍要求 22 以上。安装时优先记录稳定的 node 路径（Homebrew 或官方安装器的路径）。检测到 nvm、fnm、volta 这类带版本号的路径时给出警告。缺 Node 时：有 Homebrew 就提示 `brew install node`，否则引导到 nodejs.org 官方安装包。
  - **npm 包内容**：只包含 `bin/`、`src/`、`config/`、`LICENSE`、`README*.md`、`CHANGELOG.md`、`PRIVACY.md`、`SECURITY.md`。不再包含 `CLAUDE.md`、`AGENTS.md`、`docs/` 图片、`demo/`、`test/`、`install.sh`、`uninstall.sh`（这些只留在仓库里）。
  - `install.sh` 和 `uninstall.sh` 保留，作为 git 用户的薄包装，不再写死目录。
- **验收**
  - `npm pack --dry-run` 打包后不超过 200 KB（改版前约 750 KB、33 个文件；原定 100 KB，v1.0 组件和中英文案表合入后约 127 KB，2026-11-27 放宽），清单里没有图片、`CLAUDE.md` 或测试文件。
  - 在一个从未克隆过仓库的 macOS 用户账户上，只用 `npx -y sidequota@latest install` 完成安装；清掉 npx 缓存后启动器仍然可用。
  - 在下载、桌面等任意目录克隆后运行 install 都能正常工作。
  - node 路径失效时，启动器弹出双语提示（给出修复命令）并照常打开 Codex。
  - 新用户按 README 从零完成安装不超过 5 分钟（不含安装 Node），3 人走查。

#### M10 程序坞默认行为
- **决定**：`DOCK_DEFAULT=ask`。
  - 理由：修改程序坞属于系统级改动（会改写 `com.apple.dock` 并重启 Dock 进程），公开产品应先征得用户同意。但不替换的话，用户还会点原图标，组件就不出现，所以询问时**推荐选"是"**。
  - 交互安装时询问：说明会替换哪个图标、已自动备份、怎样还原。直接回车等于"是"。
  - 非交互且没有显式传 `--dock` 时，不改程序坞，只输出"把 `~/Applications/<名称>.app` 拖到程序坞"的指引。`--yes` 不代表同意 `--dock`。
  - `AGENTS.md` 要求 AI 先问用户，得到同意后才传 `--dock`。
  - 程序坞里没有原应用图标（用户没固定它）时，询问是否添加，不静默添加。
- **验收**：上面四种路径都有自动化测试（mock 程序坞读写）；`--no-dock` 全程不读写 `com.apple.dock`；卸载能用新备份或旧版备份还原。

#### M11 CI 与发布流程
- **决定**
  - **CI**（每次 push 和 PR 都跑）：
    - macOS runner，Node 22 和 24 两个版本跑 `npm test`。
    - 版本一致性检查（M4）。
    - 检查 `npm pack` 的文件白名单和体积上限（M9）。
    - 检查两种语言的文案键是否一致（M6）。
    - 扫描敏感内容：仓库里不得出现以用户主目录展开形式写成的绝对路径（文档一律用 `~`），也不得出现维护者自定义禁用词表里的词。
  - **发布**（推送 `vX.Y.Z` tag 时触发）：
    1. 校验 tag 和 package.json 版本一致，且 CHANGELOG 中有对应条目。
    2. 运行测试。
    3. 用 npm Trusted Publishing（OIDC，不存长期 token）执行 `npm publish --provenance --access public`。
    4. 创建 GitHub Release，附 CHANGELOG 片段、`npm pack` 生成的 tgz 及其 SHA-256。
    5. 预发布版本（`-rc.N`）发到 npm 的 `next` 标签，不影响 `latest`。
  - **仓库设置**：main 分支开启保护，合并必须通过 PR 且 CI 绿；Dependabot 只更新 GitHub Actions（本项目没有运行时依赖）。
  - **时机（2026-11-28 定）**：provenance 要求仓库公开，所以私有期间 `release.yml` 只生成 GitHub Release 草稿，不执行 `npm publish`。仓库转公开时再加上第 3、5 步（同时修改 `test/static.test.js` 里"工作流不含 `npm publish`"的断言），并在推送 `v1.0.0` tag 之前完成。npm 上的 `0.0.1` 占位版由维护者手动发布，只用于占住包名。
- **验收**：打 tag 之后不需要任何人工步骤，就能产出带 provenance 的 npm 包和 GitHub Release；版本不一致时发布失败。

#### M12 隐私
- **决定**：新增 `PRIVACY.md`（中英），分三张清单列出：
  - **读取**：`~/.codex/sessions` 会话日志，用于额度备用数据和本地用量统计。读入内存的内容可能包含对话，但只提取 Token 数、模型名、时间和额度字段，不保存、不上传。另外读取 Codex 应用信息和进程列表，用于检测忙碌状态。
  - **写入**：`~/.sidequota/` 下的配置、状态和运行时代码；日志；`~/Applications` 下的启动器；程序坞（经用户同意）；Codex 页面里的两个 localStorage 偏好。
  - **网络**：本工具不上报任何数据；codex app-server 按官方行为连接官方服务；只有用户执行 `update` 或开启自动检查时才访问 npm registry。

  另外：
  - **日志不记录**窗口标题、对话标题、提示词和工具参数；路径用 `~` 代替主目录。
  - 安装输出里说明"用量统计会在本机读取会话日志"，以及关闭方法（`insights.enabled: false`）。详情卡片页脚标明"仅本机统计"。
- **验收**
  - PRIVACY 中的清单和代码逐项对得上（研发自查表加评审）。
  - 用带特征串的合成会话跑一遍完整流程，日志里搜不到特征串。
  - 关闭 insights 后不再扫描会话日志里的 Token 数据。额度备用数据源仍会读取会话日志尾部，这一点在 PRIVACY 中单独说明。

#### M13 安全：如实告知、尽量少暴露
- **决定**
  - 新增 `SECURITY.md`（中英），写明威胁模型：**调试端口开启期间，本机任何进程（包括同一台 Mac 上其他用户账户的进程）都可以连接端口、在 Codex 窗口里执行脚本，并以你的身份操作 Codex。** 网页因为 Chromium 的 Origin 校验无法直接连接，但这挡不住本机程序。
  - 写明缓解措施：只监听回环地址、端口随机、只在从启动器打开时开启、退出 Codex 即关闭；后台进程不新开任何监听端口；页面通过 CDP 绑定只能触发"刷新"和"打开统计"两个无参数动作。
  - 建议：共享电脑或受管设备不要使用；想临时关闭，就从系统"应用程序"文件夹打开原应用。
  - 首次安装时在终端显示这段风险说明，交互模式下需要用户确认。`AGENTS.md` 要求 AI 把风险说明转述给用户。
  - 漏洞通过 GitHub Security Advisories 私下报告。
- **验收**
  - 上面内容在 SECURITY 和 README 安全一节里都能找到。
  - `lsof` 检查后台进程本身没有任何监听端口。
  - 私下报告漏洞的入口可用。

#### M14 侧栏空白区的核心体验
- **决定**：按第 6 节的要求设计和实现。
- **验收**
  - 设计稿评审通过。
  - 在 4 种窗口高度 × 侧栏展开/收起 × 深浅色 × 中英文的组合下，组件不遮挡、不挤压原生按钮，不让侧栏出现滚动条。
  - 5 人走查：1 秒内能读出两个额度的剩余比例。
  - 默认样式没有持续动画；开启"减少动态效果"后所有样式都静止。
  - 空闲时组件最多每秒更新一次文字，CPU 占用可以忽略。

#### M15 版权与致谢
- **决定**
  - `LICENSE` 保留原有的 "Copyright (c) 2026 codex-usage-countdown contributors"，另起一行加 "Copyright (c) 2026 hh-Sunny"。
  - README 中英文版都加"致谢"一节：链接上游 ZGSQ-QIANG/chatgpt-usage-visualizer，说明本项目是独立 fork。
  - 保留完整 git 历史和原作者署名。
- **验收**：LICENSE 里两行版权都在；两份 README 都有致谢；仓库简介写"Independent fork of …"。

#### M16 卸载干净
- **决定**
  - `sidequota uninstall`：停止后台；用新备份或旧版备份还原程序坞；删除新旧启动器；保留配置和日志。
  - `--purge` 额外删除 `~/.sidequota/`、新旧日志、旧配置目录。
  - Codex 正在运行且已连接时，顺手删掉 `sidequota:*` 这几个 localStorage 键；连接不上时说明会留下两个无害的偏好键。
  - 永远不碰 Codex 应用本体和 `~/.codex/`。
  - 最后提示用 `npm rm -g sidequota` 删除命令本身。
- **验收**
  - `~/Applications` 里没有本工具 bundle id 的应用；程序坞恢复成原应用图标。
  - `--purge` 后逐个检查清单路径，没有残留。
  - 之后从原应用打开 Codex，调试端口没有开启。

#### M17 失效时的降级
- **决定**
  - 找不到挂载点、app-server 不可用、调试端口被 Codex 禁用时：不崩溃，不影响 Codex；日志只在状态变化时写一条。
  - `doctor` 给出原因和下一步（例如"运行 `sidequota update`"）。保留 `mount.anchorSelectors` 配置覆盖。
  - 测试里加入当前 Codex 中英文界面侧栏 DOM 的精简样本（fixture）。
- **验收**
  - 用去掉锚点的模拟页面测试：组件不挂载、不报错，日志一条，`doctor` 显示"挂载点：未找到"。
  - app-server 不可用时退回会话日志（现有能力有回归测试）。

### 5.2 Should（v1.0 尽量做，不阻塞发布）

| ID | 需求 | 验收标准 |
|---|---|---|
| S1 | Homebrew tap：`brew install hh-sunny/tap/sidequota`，由 brew 自动装好 Node 依赖，这是门槛最低的方式 | 在新机器上一条 brew 命令加 `sidequota install` 完成；发布流程自动给 tap 提交版本更新 PR |
| S2 | 挂载不依赖界面语言：除 aria-label 外，再用结构特征或稳定属性兜底，例如"底部按钮组的最后一组" | Codex 界面为 zh、en 和至少一种其他语言（如日语）时都能挂载；有 fixture 测试 |
| S3 | 启动器图标加角标：在本机用原图标叠一个小额度角标，名称保持与原应用相同 | 程序坞和 Spotlight 里能区分启动器和原应用；仓库里不包含任何 OpenAI 图标文件；**需用户拍板** |
| S4 | 日志轮转：超过 5 MiB 转存为 `.1`，只保留一份 | 连续压测后日志总量不超过 10 MiB |
| S5 | `sidequota doctor --report`：输出脱敏诊断（路径用 `~` 代替，不含标题和对话），配套 Issue 模板（安装失败、挂载失效、数据不对） | 报告可以直接贴进 Issue；评审确认没有隐私字段 |
| S6 | 侧栏显示"今日 Token"（默认开，与设计稿一致，2026-11-28 定；卡片设置或配置 `"today": false` 可关）：空白充足时在额度下方显示一行 | 关闭后侧栏不显示今日块；开启时不影响 M14 的验收 |
| S7 | 检测到 Codex 设置了开机自动打开时，`doctor` 提示改成启动器 | 能检测并给出步骤 |
| S8 | 演示页双语，GitHub Pages 迁到新仓库 | 演示页可以切换语言，链接指向新仓库 |
| S9 | 适用于上游的通用修复以 PR 回馈上游 | 至少评估一次并记录结论 |

### 5.3 Won't（v1.0 不做）

| ID | 不做的事 | 原因 / 以后怎么办 |
|---|---|---|
| W1 | 菜单栏、桌面小组件、独立悬浮窗 | 用户已定：坚持注入侧栏的形态 |
| W2 | 签名公证的 .app、.dmg、.pkg，以及内置 Node 的一键安装包 | 需要 Apple Developer Program 账号；放到 1.x 以后评估 |
| W3 | 自动下载并安装更新 | 违背"用户主动"原则；只提供手动更新和可选的检查提示 |
| W4 | 任何遥测、统计上报、崩溃上报 | 坚持默认不联网上报 |
| W5 | 读取 `~/.codex/auth.json`，或直接调用 chatgpt.com 的后端接口 | 涉及凭证，条款风险高 |
| W6 | Windows、Linux | 启动器和程序坞的实现都依赖 macOS |
| W7 | Claude Code 等其他工具的额度 | 不在侧栏注入这个定位里 |
| W8 | 多账号 | Codex 桌面端同一时间只登录一个账号 |
| W9 | 额度相关的系统通知或声音提醒 | 和"低打扰"相冲突；以后可以做成默认关闭的选项。工具自身失效时的三种通知是例外，见 6.3 第 5 条 |
| W10 | 内置模型价格表 | 价格会变，也容易误导；保留用户自行配置 |
| W11 | 用 `--remote-debugging-pipe` 实现无端口模式 | 安全上更好（只有父进程能控制），但需要绕开 `open -a` 直接拉起应用，对程序坞和应用激活的影响未知；1.1 先做技术预研 |
| W12 | 远程下发选择器配置 | 需要联网；以后可以挂在可选的更新检查下 |
| W13 | MCP、Skill 调用统计 | 日志不完整，统计不可靠（现状已撤下） |
| W14 | 中英以外的界面语言 | 文案表结构要支持以后扩展，欢迎社区翻译 |

## 6. 侧栏空白区：产品层面的设计要求

> 这是本产品存在的理由。视觉细节交给设计；本节规定"放在哪、显示什么、先显示什么、不能做什么"。

### 6.1 位置与空间

- **区域**：Codex 左侧图标栏中，顶部导航图标组之下、底部头像和"用量"按钮组之上的空白区。组件贴着底部按钮组向上延伸，沿用现有挂载方式（用量按钮所在分组之前），不占导航图标组的位置。
- **随空间降级**：组件高度跟着可用空白变化，分四档降级。任何一档都**不能让侧栏出现滚动条，也不能把原生按钮挤出可视范围**。

| 档位 | 触发条件（阈值由设计给出） | 显示内容 |
|---|---|---|
| 完整 | 空白充足 | 每个额度窗口显示：图形、剩余百分比、窗口标签（5h / 周，英文为 5h / Wk）、重置时间 |
| 紧凑 | 空白有限，或侧栏较窄（现有规则是宽度小于 48px） | 图形和百分比；重置时间用短格式（如 2:14、3d） |
| 极简 | 放不下两个窗口 | 只显示更紧张的那个窗口（剩余比例更低的），用小标记提示还有另一个 |
| 隐藏 | 连极简也放不下 | 不显示、不占位；`doctor` 报告"空间不足" |

- 侧栏展开和收起两种形态都要支持（现有能力保留）。

### 6.2 显示什么，按什么优先级

| 优先级 | 信息 | 要求 |
|---|---|---|
| P0 | 每个服务端实际返回的额度窗口的剩余比例（最多两个：5 小时和每周） | 1 秒内可读。颜色阈值默认 25% 和 10%（可配置）。颜色不能是唯一的表达，必须同时有数字 |
| P0 | 哪个窗口是瓶颈 | 两个窗口里剩余比例更低的那个要更醒目，因为它决定用户还能用多久。具体怎么表现由设计决定 |
| P1 | 离重置还有多久（或具体的重置时刻） | 用户可以在倒计时和截止时刻之间切换（现有能力） |
| P2 | 数据状态：同步中、可能过期（超过 10 分钟没有新数据）、同步失败、同步程序已停止、无限制、来自会话记录 | 侧栏上用低打扰的方式表现（变灰、小圆点），文字解释放在详情卡片里 |
| P3 | 只在点开的卡片里显示：精确百分比、精确重置时刻、数据来源、最后同步时间、刷新、样式和时间显示设置、用量统计页、版本、"SideQuota · 非官方"标识（1.0，在设置页的"关于"一行）、"有新版本"提示和文档链接（1.1） | 侧栏上不显示 |

- **侧栏上不显示**：Token 数、模型名、金额、任何对话信息。一是防止屏幕共享或旁人看到时泄露，二是避免信息过载。唯一例外是 S6 的"今日 Token"：默认开启，只显示当天合计，不含模型名和对话内容，可以关闭。
- 只有每周额度的套餐只显示一个窗口；没有额度限制时显示"无限制"（现有能力）。
- 首次同步之前显示中性的"同步中"，不显示 0%，免得让用户以为额度用完了。

### 6.3 不能做的事

1. **不遮挡、不挤压、不改样式**：原生导航、头像、用量按钮的位置和外观保持不变；组件样式隔离在 Shadow DOM 里。
2. **不放和额度无关的内容**：没有广告、推广、新闻、"小贴士"，也不在侧栏常驻作者链接。
3. **不冒充官方**：不用 OpenAI、ChatGPT、Codex 的标志，不用仿官方的徽章或配色，不能让人误以为这是 Codex 自带的功能。
4. **默认静止**：默认样式（圆环）没有持续动画。沙漏、咖啡、电池这些带动画的样式要用户主动选择，而且动画幅度小、频率低。必须遵从系统的"减少动态效果"设置。这片区域在余光范围内，持续的动画会一直抢注意力。
5. **不打断用户**：不弹系统通知，不发声，不弹模态框，不抢焦点，不拦截 Codex 的快捷键。只在自己打开的卡片里响应 Esc。
   - **例外（2026-11-28 定）**：以下三种情况各发一次系统通知。前两种情况下组件不会出现，不通知的话用户只会看到组件不见了，却不知道原因；第三种是用户自己选择的等待。
     1. Codex 被以普通方式打开（没有带调试端口），组件无法注入。
     2. 从程序坞点开后，启动早期就失败；Codex 照常打开，通知说明原因。
     3. 用户在重启确认里选了"任务完成后再确认重启"，通知告知正在等待。
6. **侧栏上不放长文本**：每项文字在英文下也必须能放进紧凑宽度。
7. **不制造焦虑**：数据未知时不显示 0%，数据过期时不显示成"危险"色。

### 6.4 交互与无障碍

- 点击、回车或空格打开详情卡片；再点一次、按 Esc 或点外部关闭；卡片靠近触发点显示，不超出窗口（现有能力）。
- 悬停提示和 aria-label 用完整的句子。例如"5 小时额度剩余 62%，2 小时 14 分后重置"；英文为 "5-hour limit: 62% left, resets in 2h 14m"。
- 支持键盘操作，焦点样式清晰可见；文字对比度达到 WCAG AA。
- 跟随 Codex 的深浅色主题。

### 6.5 设计交付物

1. 侧栏状态矩阵：{完整、紧凑、极简} × {两个窗口、仅每周、无限制} × {正常、预警、危险、过期、失败、同步程序停止、同步中} × {浅色、深色} × {中文、英文}。
2. 详情卡片和用量统计页的英文版。
3. 四种样式在英文下的时间标签文案，以及窗口标签的短写法。
4. 启动器角标方案（如果 S3 获批）。
5. 安装、迁移、程序坞询问、端口风险提示的 CLI 文案（中英）。

## 7. 非功能要求

| 类别 | 要求 |
|---|---|
| 兼容性 | macOS 版本与 Codex 桌面端支持的范围一致；Apple 芯片必须支持，Intel 视 Codex 自身支持情况而定；ChatGPT.app 和 Codex.app 两种应用名都要支持；Node 22 和 24 |
| 依赖 | 保持零运行时依赖，ESM |
| 性能 | 后台进程常驻内存一般不超过 80 MB；空闲时 CPU 接近 0；用量扫描继续使用现有的上限（500 个文件、合计 64 MiB、单文件尾部 4 MiB） |
| 可靠性 | 睡眠唤醒、Codex 页面重载、多窗口、后台进程异常退出（组件提示"同步程序已停止"）都有回归测试 |
| 测试 | 现有 157 项保持通过；新增迁移、多语言、端口、版本一致性、打包白名单的测试 |
| 可维护性 | 文案、选择器、端口策略都要能通过配置或单个文件修改 |

## 8. 关键议题决定汇总

| 议题 | v1.0 决定 | 以后 |
|---|---|---|
| 名称 | SideQuota / `sidequota` | — |
| 端口 | 安装时在 20000–39999 随机选端口并保存，必须只监听回环地址，可覆盖 | 预研 pipe 无端口模式（W11） |
| 程序坞 | 询问，推荐选"是"；非交互时不改 | — |
| 更新 | `update` 手动；`--check`；自动检查默认关，开启后只提示 | 可选的选择器热修复（W12） |
| 界面语言 | zh-CN、en，跟随 Codex 界面语言 | 社区翻译 |
| 文档语言 | 英文默认，加中文版；PRIVACY、SECURITY 双语 | — |
| 分发 | npm 和 GitHub Release；AI 助手安装为主推；git 为备选 | Homebrew tap（S1，尽量 1.0 就做）；签名安装包（W2） |
| 安装路径 | 运行时复制到 `~/.sidequota/runtime/`，不再固定克隆目录 | — |
| 版本号 | 只以 package.json 为准，从 1.0.0 开始 | — |
| 隐私 | 不上报；日志脱敏；PRIVACY 清单 | — |
| 安全 | 如实告知风险，尽量少暴露；漏洞私下报告 | pipe 模式 |
| 今日 Token | 侧栏默认显示，可关（S6） | — |
| 系统通知 | 只在工具自身失效或用户选择等待时通知，共三种（6.3 第 5 条） | 可选的低额度提醒（W9） |
| 停止提示 | 保留"同步程序已停止，请退出 Codex 后从程序坞重新打开"：这是用户唯一能恢复的操作，约 3 分钟没有收到数据后才出现 | — |
| 睡眠唤醒 | 唤醒后页脚先显示最多 60 秒"正在重新连接…"，侧栏不变 | — |
| 非官方标识 | 卡片设置页"关于"一行写明"非官方" | 卡片里的"有新版本"提示和文档链接 |
| 包体积 | `npm pack` 不超过 200 KB（M9） | — |
| npm 自动发布 | 私有期间只生成 Release 草稿；转公开时加入 CI 发布（M11） | — |

## 9. 成功指标

不做遥测，所以只用公开数据和人工测试衡量。

| 维度 | 指标 | 30 天目标 | 90 天目标 |
|---|---|---|---|
| 采用 | GitHub Star | 150 | 500 |
| 采用 | npm 周下载量 | 100 | 300 |
| 质量 | 发布前测试矩阵的首装成功率 | 不低于 95% | 保持 |
| 质量 | 在全部 Issue 中，安装相关问题的占比 | 不超过 40% | 不超过 25% |
| 响应 | Codex 改版导致失效后，到修复版发布的时间 | 中位数不超过 3 天 | 中位数不超过 3 天，P90 不超过 7 天 |
| 社区 | 外部贡献 PR（选择器适配、翻译等） | 1 | 3 |
| 底线 | 安全事故；因本工具导致任务被中断的确认报告 | 0 | 0 |

## 10. 风险与应对

| 风险 | 可能性 / 影响 | 应对 |
|---|---|---|
| **OpenAI 条款**：注入界面属于对官方客户端的非官方修改 | 中 / 高（最坏情况是账号被处理，或被要求下架） | 不修改应用本体和安装包；不读凭证；不调用私有后端接口，只用官方 app-server 的只读接口，并控制频率（前台 60 秒、后台 5 分钟一次）；不绕过任何限制，只做展示；README 首屏声明风险；收到权利方要求时配合处理；可以随时一键卸载 |
| **调试端口安全**：端口开启期间，本机进程可以控制 Codex | 中 / 高 | 见 M13：如实告知、只监听回环地址、端口随机、退出 Codex 即关闭、后台不开额外端口；1.1 预研 pipe 模式；不建议在共享设备上使用 |
| **Codex 改版导致失效**：挂载点变化、调试端口被禁用、应用改名或合并、app-server 接口或会话日志格式变化 | 高 / 中 | 挂载有多种兜底策略（S2）加配置覆盖；用 fixture 测试；每周关注 Codex 版本发布；`doctor` 明确报告原因；`update` 不需要重启 Codex；失效时不影响 Codex 本身（M17）。如果调试端口被官方永久禁用，就在 README 里说明并停止维护，不改用修改应用本体的做法 |
| **仿冒（他人冒充本项目）**：恶意修改版因为能控制 Codex，危害很大 | 中 / 高 | README 列出官方渠道；npm 带 provenance；Release 附 SHA-256；npm 自身会拦截只差标点的相似包名 |
| **商标（本项目被认为冒用 OpenAI 商标）** | 低 / 中 | 名称不含 OpenAI、ChatGPT、GPT；"for Codex"只做描述性用法；不用 OpenAI 标志；启动器的同名同图标只是在用户本机根据已安装的应用生成，仓库不包含也不分发 OpenAI 图标；S3 加角标可以进一步区分 |
| **重启导致任务中断** | 中 / 高 | 保留现有的忙碌检测和二次确认；`AGENTS.md` 要求 AI 先汇报，再把重启作为最后一步；升级不重启 Codex（M8 和 4.4 节） |
| **隐私顾虑**（读取会话日志） | 中 / 中 | M12：只在本机读、在内存里处理、日志脱敏；可以关闭统计 |
| **Node 环境五花八门**（nvm 等） | 高 / 低 | 记录稳定路径；遇到带版本号的路径时警告；启动器给出自检提示；S1 用 Homebrew 消除这个问题 |
| **和上游的关系** | 低 / 低 | 遵守 MIT，保留版权，写致谢，公开前告知上游作者，通用修复回馈上游 |
| **维护者只有一个人** | 中 / 中 | 文档、测试、CI 齐全；写贡献指南；选择器适配方式写清楚，方便外部贡献 |

## 11. 发布计划

### 阶段 0：准备（约 3 天）
- 新建**私有**仓库 `hh-Sunny/sidequota`，用"新建仓库后推送完整历史"的方式，**不用 GitHub 的 Fork 按钮**。原因是 Fork 出来的仓库必须公开，还会挂在上游的 fork 网络下。保留 `upstream` 远程，方便同步和回馈。
- 配置分支保护和 Actions。**需要本人操作**：登录 npm 账号，开启 2FA，为 `sidequota` 配置 Trusted Publishing。
- 发布前一天再查一次 npm 和 GitHub 名称是否仍然可用。

### 阶段 1：私有验收（约 1–2 周）
- 完成全部 Must。发布 rc 版本时用 `npm pack` 生成 tgz 并本地安装测试（`npx ./sidequota-1.0.0-rc.N.tgz install`）。npm provenance 要求仓库公开，所以私有期间不发布到 npm。
- 测试矩阵：
  - ChatGPT.app 和 Codex.app
  - Codex 界面为中文和英文
  - 当前和上一个 macOS 版本，Apple 芯片（有条件的话加 Intel）
  - 全新安装；从上游 0.6.0 的 git 安装升级；从 0.7.4 开发版升级
  - 卸载、`--purge`、睡眠唤醒、Codex 自动更新、断网
  - Node 来自 Homebrew、官方安装包、nvm 三种情况
- 维护者自己连续使用至少 7 天；另找 3 位外部测试者，用"发给 AI 助手"的方式完成安装。
- 最后检查：文档和安全自查，敏感词和绝对路径扫描，PRIVACY 和 SECURITY 评审。
- **退出条件**：全部 Must 验收通过；没有未关闭的 P0/P1 问题；CI 全绿；3 位外部测试者都安装成功。

### 阶段 2：公开发布（D 日）
1. 仓库改为公开，设置简介、topics（codex、macos、quota、usage、electron）和社交预览图（不含 OpenAI 标志）。
2. 推送 `v1.0.0` tag，CI 自动发布 npm 包（带 provenance）和 GitHub Release；GitHub Pages 演示页上线。
3. 在上游仓库开一个 Issue 或 Discussion 告知 fork 一事并致谢（礼貌性的）。

### 阶段 3：推广（D+1 到 D+30）
- **中文渠道**：V2EX"分享创造"、即刻、Linux.do、掘金或少数派的文章。
- **英文渠道**：Reddit（r/codex、r/macapps、r/ChatGPTCoding）、Hacker News 的 Show HN、X，以及向 awesome 类清单提 PR。OpenAI 开发者社区要先确认版规允许展示第三方工具。
- **素材**：一段 10 秒的 GIF，展示侧栏空白处的组件和从程序坞启动的过程；每篇帖子都写明"非官方"和调试端口风险。
- 前两周内，Issue 在 48 小时内首次回复。Product Hunt 等到 1.1 版再考虑。

### 阶段 4：维护与 1.1 规划
- 每周检查 Codex 新版本，按 9 节的响应目标发布补丁版。
- 1.1 候选：Homebrew tap（如果 1.0 没做）、不依赖界面语言的挂载点、pipe 无端口模式预研、默认关闭的低额度提醒。

## 12. 版本号建议

**fork 后从 1.0.0 开始。**

- 新名称、新 npm 包，不需要和上游的 0.x 版本号连续（上游从未发布到 npm）。
- 这一版有破坏性变更：命令名、配置和日志路径、端口、bundle id 都变了，按 semver 本来就该升主版本。
- 1.0 表示对公开用户承诺稳定的接口：配置字段、CLI 命令、目录结构。
- 私有验收期使用 `1.0.0-rc.N`。上游的 `v0.5.0`、`v0.6.0` 标签留在历史里，不会和新标签冲突。
- **之后的规则**：配置、命令或路径有不兼容的变化时升主版本；新增功能升次版本；修复和选择器适配升修订版本。

## 13. 需要用户本人拍板的事项

> **2026-11-27 已定**：1) 名称确认 SideQuota / `sidequota`；2) README 英文为默认（README.md），中文另附（README.zh-CN.md）；3) 启动器角标按设计规范的方案执行；4) Homebrew tap 不进 1.0，1.0 渠道为 npm + GitHub；5) 是否告知上游作者由用户在公开前自行决定。
>
> **2026-11-28 已定**（测试和运营阶段提出的 8 项，用户确认按建议执行）：1) "今日 Token"默认开（S6）；2) 保留停止提示原文（QA-11）；3) 三种系统通知列为 6.3 第 5 条的例外（QA-12）；4) "非官方"标识放 1.0，"有新版本"提示放 1.1（M8、6.2）；5) npm 包上限 200 KB（M9）；6) 睡眠唤醒后先显示最多 60 秒"正在重新连接…"；7) 删除 `docs/` 下六张旧设计图片；8) CI 自动发布 npm 在仓库转公开时再加（M11）。

1. **名称**：是否确认用 SideQuota / `sidequota`（备选 RailGauge）。
2. **README 默认语言**：建议英文为默认，另附中文版；在中文社区推广时直接贴中文版链接。
3. **启动器图标是否加角标**（S3）：建议加，方便区分启动器和原应用；名称保持与原应用相同。
4. **Homebrew tap 是否进 1.0**（S1）：需要另建一个公开仓库 `hh-Sunny/homebrew-tap`。
5. **公开前是否告知上游作者**，以及是否把通用修复回馈上游（建议两者都做）。

## 附录 A：现有代码中需要改的硬编码点（研发清单）

- 版本号：`package.json`、`src/widget.js`（`VERSION`）、`src/appServer.js`（`VERSION`）、`src/launcher.js`（`CFBundleShortVersionString`）。
- 名称和路径：`src/config.js`（`USER_CONFIG_PATH`、`LEGACY_CONFIG_PATH`）、`src/launcher.js`（`LAUNCHER_ID`、`LAUNCHER_LOG`、`DOCK_BACKUP`、临时文件名、启动器脚本里的提示文案）、`src/app.js`（`GENERATED_ID_PREFIXES`）、`src/legacy.js`、`src/commands.js`（`TOOL_PATH`、`LOCK`、`TITLE`）、`src/appServer.js`（clientInfo、错误信息）、`src/cdp.js`（`__codexUsage*` 绑定和全局对象）、`src/widget.js`（`STYLE_KEY`、`TIME_KEY`、`__codexUsageCountdown`、`data-chatgpt-usage-visualizer`）、`src/insightsView.js`（`__codexUsageCreateInsights`）、`bin/chatgpt-usage.js`（文件名和帮助文案，帮助里写着"默认 9222"）。
- 配置：`config/default.json` 中的 `debugPort: 9222`（改为 auto）和 `mount.anchorSelectors`（S2）。
- 脚本和文档：`install.sh`、`uninstall.sh`（`pkill` 模式和 `~/chatgpt-usage-visualizer` 提示）、`README.md`、`AGENTS.md`（固定的克隆目录、上游仓库地址）、`demo/index.html`（`__codexUsage*`）、README 里的演示页链接（指向上游的 GitHub Pages）。
- 打包：`package.json` 的 `files`、`bin`、`name`、`description`、`keywords`、`repository`。
- 测试：`test/` 中引用旧标识的用例要同步更新，并新增迁移测试。

## 附录 B：竞品参考来源

- [steipete/CodexBar](https://github.com/steipete/CodexBar)
- [jaymengxy/codex-sidebar-usage](https://github.com/jaymengxy/codex-sidebar-usage)
- [sangimed/codex-menubar](https://github.com/sangimed/codex-menubar)
- [alisov66/codex-usage-bar](https://github.com/alisov66/codex-usage-bar)
- [ar1gel/codex-limits](https://github.com/ar1gel/codex-limits)
- [ssimeth/codex-bar](https://github.com/ssimeth/codex-bar)
- [shaobai-antintl/CodexUsageBar](https://github.com/shaobai-antintl/CodexUsageBar)
- [matheusm/notch-limits](https://github.com/matheusm/notch-limits)
- [ArrivaRUS/claude-codex-limits](https://github.com/ArrivaRUS/claude-codex-limits)
- [Allan-Aa/QuotaRail](https://github.com/Allan-Aa/QuotaRail)、[PopLogic-pl/quotarail](https://github.com/PopLogic-pl/quotarail)
- [gabriquaranta/codex-ui-injection](https://github.com/gabriquaranta/codex-ui-injection)
- [ccusage 介绍（ClaudeLog）](https://claudelog.com/faqs/what-is-ccusage-tool/)
- [OpenAI Codex 官方定价与额度说明](https://developers.openai.com/codex/pricing)
- [openai/codex Issue #47816（桌面端"设置 → 用量"）](https://github.com/openai/codex/issues/47816)

注：有第三方报道说 Codex 应用已在 2026 年合并进 ChatGPT 桌面端，这尚未得到官方确认。产品层面同时支持 ChatGPT.app 和 Codex.app 两种应用名即可，不依赖这一说法。
