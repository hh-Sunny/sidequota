# SideQuota v1.0 候选版本测试报告

- 候选版本：`1.0.0-rc.1`，基于合并提交 `aada1db`，测试分支 `qa/v1.0`。
- 日期：2026-11-27。
- 环境：macOS（Apple 芯片），本机 Node 26.4.0；无头 Chrome 用于组件渲染。Node 22 / 24 由 CI 矩阵确认（本分支未推送，见 §7）。
- 隔离：所有自动化测试都在临时 HOME 中运行，`test/sandbox.js` 拒绝调用 `open`、`osascript`、`launchctl`、`killall`、`codesign` 和读写程序坞的 `defaults`。测试结束后确认真实主目录下没有 `~/.sidequota`，`~/Applications` 和 `~/Library/Logs` 中没有本工具的新文件。没有运行 install / uninstall / start / relaunch / update / doctor，没有启动、退出或连接真实 Codex。无头 Chrome 只打开本地演示页，使用临时 profile，截图保存在仓库外的临时目录，没有提交。

## 结论摘要

- 自动化：**398 个用例全部通过**（基线 372 个），`npm run check` 全部通过。
- 代码层面：审计中的 5 个 P1 全部已修，并且都有回归测试；QA 和运营共发现 5 个小缺陷，已全部修复并补测试。没有发现 P0，也没有未关闭的代码层面 P1。
- 测试时发现的 3 个文档 P1（QA-01 至 QA-03）已在合并运营分支 `ops/v1.0` 后关闭（合并提交 `d3d82fa` 上复核，见 §6）。合并后整套 398 个用例和 `npm run check` 仍全部通过，`check-version.js --tag v1.0.0-rc.1` 通过。
- 第二轮（2026-11-27）：修复 QA-09、QA-10、QA-16、QA-18，以及 CI 和集成时发现的 QA-20、QA-21；整套增至 **418 个用例，全部通过**；GitHub Actions 上 Node 22 / 24 全部通过。
- 第三轮（2026-11-28）：用户确认 8 项待定事项按建议执行，QA-11、QA-12 按决定关闭（PRD §8、§13）；卡片设置页"关于"一行加上"非官方 / Unofficial"标识；删除 `docs/` 下六张旧图片；仓库 Secret `SENSITIVE_WORDS` 已设置。
- 真机（2026-11-28）：维护者在自己的 Mac 上实测后报告"没有问题"，并决定按现状发布 1.0。没有逐项记录 §8 的结果，只覆盖了一台机器、一个 macOS 版本。
- 准入结论：**由维护者确认放行 1.0.0**（§7）。自动化测试、CI 和所有已知问题都满足准入；§8 的条款以维护者的实测结论代替逐项记录。

## 1. 测试总数和结果

| 项目 | 基线（aada1db） | 本轮结束 |
|---|---|---|
| `HOME=$(mktemp -d) node --test "test/*.test.js"` | 372 通过 / 0 失败 | **398 通过 / 0 失败**（第二轮修复后 418 通过 / 0 失败；CI Node 22 / 24 通过） |
| `npm run check`（语法、版本、打包内容、敏感词） | 通过 | 通过（打包约 127 KB、34 个文件；合并运营文档后约 156 KB、37 个文件，上限 200 KB） |

各文件用例数：cdp 42、cli 19、core 22、dock 6、**doctor 5（新）**、insights 45、insightsView 14、install 25、lifecycle 27、migration 18、port-lock 10、**privacy-security 7（新）**、**qa-regressions 6（新）**、safety 35、static 9、update 15、widget 59、widgetLayout 21、widgetStrings 13。

新增的测试基础设施：
- `test/fake-cdp.js`：零依赖的假调试器，提供 HTTP 接口和最小 WebSocket，记录收到的全部 CDP 消息，并能向页面推送事件（对应 TEST-PLAN INF-03）。
- `test/services-child.js`：在子进程中运行与 `start` 完全相同的服务组合 `createServices()`（同步、统计、注入），连接假调试器，不查找也不启动任何应用。
- `test/fake-codex.js` 新增 `FAKE_COUNT_FILE`，用来统计 app-server 收到的额度读取请求次数。

新测试的有效性：对隐私测试做了两次变异验证，分别是让日志写入窗口标题、去掉 10 秒刷新节流，测试都会失败；对“减少动态效果”测试删掉一个选择器，测试同样失败。所有修复的回归测试都确认过：撤掉修复后测试失败。计时相关的新测试连续运行 5 次全部通过。

## 2. 本轮提交（`qa/v1.0`）

| 提交 | 内容 |
|---|---|
| `172b94f` | test：进程级隐私与安全检查（M12/M13）；抽出 `createServices()`；新增假调试器 |
| `1ad139b` | fix：组件因空间不足隐藏时 doctor 如实报告；上报无效挂载选择器（QA-04） |
| `0d8cb94` | test：为无测试的审计修复补回归（P2-4、P2-11、P2-13、PORT-07、P2-7 性能） |
| `e8cfbf8` | fix(cli)：未知命令以退出码 2 报错（QA-05） |
| `5a19e66` | test(doctor)：doctor 依赖可注入，覆盖其输出（INST-07） |
| `6ea5343` | test：开启“减少动态效果”后所有动画停止（M14） |
| `9a826f1` | test：以 root 运行时跳过依赖目录权限的对照步骤 |
| `4fefaae` | test：英文月份标签；4 种样式 × 2 种时间模式的英文侧栏标签（I18N-07/09） |
| `70b6bdb` | fix：注入配置补上 `today`、`pace`、`density`（QA-06） |
| `e1dfad2` | fix：迁移后删除旧 localStorage 键（QA-07） |
| `1c79c1a` | fix(i18n)：relaunch 提示不再说“会先退出”（QA-08） |
| 本报告所在提交 | docs(qa)：本报告和 TEST-PLAN 状态 |

## 3. TEST-PLAN §3 覆盖矩阵

图例：✅ 已自动化，◐ 部分自动化（缺口见备注），✋ 只能真机验证，— 不适用。测试位置写成“文件：测试名开头”。

### 3.1 审计回归（REG）

| 编号 | 状态 | 测试 | 备注 |
|---|---|---|---|
| REG-01 | ✅ | lifecycle：`REG-01 / PORT-05`、`REG-01: Codex gone while…` | |
| REG-02 | ✅ | install：`REG-02 / M16`；doctor：`INST-07 / M3` | 后台退出时写“端口仍开”的日志行没有单独测试 |
| REG-03 | ✅ | core：`REG-03` ×3 | |
| REG-04 | ◐ | install：`REG-04 / INST-02`、`PORT-09 / REG-04` | 只检查脚本内容；真实升级 Node 见 §8 A10 |
| REG-05 | ✅ | insights：`REG-05` | |
| REG-06 | ✅ | lifecycle：`REG-06 / P2-1`；widget：`after sleep or a frozen page…` | 停止后的文案保留“退出 Codex”，按用户决定（QA-11，2026-11-28） |
| REG-07 | ✅ | lifecycle：`REG-07` ×2；safety：`a replacement app…` | |
| REG-08 | ✅ | lifecycle：`REG-08` ×3 | |
| REG-09 | ✅ | widget：`strings from the payload never become markup`；privacy-security：`REG-09 / I18N-06` ×2 | 无头 Chrome 也已验证（§5.3） |
| REG-10 | ✅ | cdp：`REG-10` ×2；lifecycle：`REG-10`；qa-regressions：`P2-4 / REG-10` | |
| REG-11 | ✅ | port-lock：`REG-11` ×2 | |
| REG-12 | ✅ | core：`REG-12` ×2 | |
| REG-13 | ◐ | insights：`REG-13`；qa-regressions：`REG-13 / P2-7` | 最长同步阻塞 166–230 ms，高于示例阈值 150 ms（QA-13） |
| REG-14 | ✅ | cdp：`REG-14`；lifecycle：`REG-14`；privacy-security：进程级（100 次调用只产生 1 次读取） | |
| REG-15 | ✅ | cli：`REG-15`；cdp：`REG-15 / REG-16`；privacy-security | |
| REG-16 | ✅ | cli：`REG-16` ×2；cdp：`REG-15 / REG-16`；qa-regressions：`P2-11` | |
| REG-17 | ✅ | lifecycle：`REG-17` ×2 | |
| REG-18 | ✅ | install：`REG-18 / P2-13` | |
| REG-19 | ✅ | migration：`REG-19` | |
| REG-20 | ✅ | cli：`REG-20`、`VER-04 / REG-20` | |
| REG-21 | ✅ | core：`REG-21` ×2 | |
| REG-22 | ✅ | cli：`I18N-03 / REG-22`、`REG-22` | |
| REG-23 | ✅ | lifecycle：`REG-23` | |
| REG-24 | ✅ | dock：`DOCK-08 / REG-24`、`DOCK-09 / REG-24` | |
| REG-25 | ◐ | install：`REG-25 / M16`；static：`DOCK-01 / MIG-05 / P2-21` | `uninstall.sh` 只做静态检查（按约束不运行脚本） |
| REG-26 | ✅ | core：`REG-26` | |
| REG-27 | ✅ | widget：`without a mount point…`；widgetLayout：`PRD 6.1`；lifecycle：`REG-27 / M17` | QA 补上了 `status()` 上报（QA-04） |
| REG-28 | ✅ | install：`REG-28 / P2-24` | |
| REG-29 | ✅ | safety：`a replacement app without debugging…`（只通知一次） | 保留通知，已列为 PRD 6.3 第 5 条的例外（QA-12，2026-11-28） |

### 3.2 迁移（MIG）

| 编号 | 状态 | 测试 | 备注 |
|---|---|---|---|
| MIG-01 | ✅ | migration：`MIG-01` | |
| MIG-02 | ✅ | install：`MIG-02` | |
| MIG-03 | ✅ | migration：`MIG-03` ×3 | |
| MIG-04 | ◐ | install：`MIG-04`（假进程） | PRD 4.4 验收 B 需真机，见 §8 A8/A9 |
| MIG-05 | ✅ | port-lock：`MIG-05`；static | |
| MIG-06 | ✅ | cdp：`MIG-06 / MIG-10`；migration：`MIG-06`；widget：`old global name` | |
| MIG-07 | ✅ | widget：`MIG-07 / PRD 4.4 acceptance C` | QA-07 修复后旧键会被删除 |
| MIG-08 | ✅ | migration：`MIG-08`、`purge …` | |
| MIG-09 | ✅ | migration：`MIG-09` | |
| MIG-10 | ✅ | cdp：`MIG-06 / MIG-10`；privacy-security（恰好注册两个绑定） | |
| MIG-11 | ✅ | core：`MIG-11 / VER-01` | |
| MIG-12 | ✅ | static：`M1 / MIG-12` | |

### 3.3 端口（PORT）

| 编号 | 状态 | 测试 | 备注 |
|---|---|---|---|
| PORT-01 | ✅ | port-lock：`PORT-01` ×2 | |
| PORT-02 | ✅ | lifecycle：`PORT-02` | |
| PORT-03 | ✅ | lifecycle：`PORT-03`；install：`ports: …`；migration：`MIG-03`（保留旧的 9222） | |
| PORT-04 | ✅ | install：`ports: …`；lifecycle：`PORT-08`；doctor：`PRD 4.4-5` | 设计已变更：端口保存在 config.json，运行中的端口从 Codex 命令行读取 |
| PORT-05 | ✅ | lifecycle：`REG-01 / PORT-05`；port-lock：`PORT-05` | 非调试器占用也会被识别（QA-09 已修） |
| PORT-06 | — | — | 未采用 DevToolsActivePort |
| PORT-07 | ✅ | qa-regressions：`PORT-07`；cdp：不可信端点 | |
| PORT-08 | ✅ | lifecycle：`PORT-08`；install：`Codex states after install` | |
| PORT-09 | ✅ | install：`PORT-09 / REG-04` | |
| PORT-10 | ✅ | cli：`PORT-10` | 合并 `ops/v1.0` 后 README 只在“从旧版升级”中提到 9222 |

### 3.4 版本（VER）

| 编号 | 状态 | 测试 | 备注 |
|---|---|---|---|
| VER-01 | ✅ | core：`MIG-11 / VER-01`；install（plist 版本）；cli：`widgetSource` | |
| VER-02 | ✅ | static：`VER-02`；`check-version.js` | |
| VER-03 | ✅ | static：`VER-03`（逻辑）；`check-version.js --tag v1.0.0-rc.1` | 合并 `ops/v1.0` 后通过；预发布标签按设计匹配最终版本 `[1.0.0]` 的条目 |
| VER-04 | ✅ | cli：`VER-04 / REG-20` | |
| VER-05 | ✅ | widget：`re-injecting identical code…` | |
| VER-06 | ✅ | install：`VER-06`；doctor：`VER-06 / M8` | |

### 3.5 中英双语（I18N）

| 编号 | 状态 | 测试 | 备注 |
|---|---|---|---|
| I18N-01 | ✅ | cli：`I18N-01` ×2；widgetStrings：`every key…` | |
| I18N-02 | ✅ | cli：`I18N-02`；widgetStrings：语言选择 ×2 | Codex 运行中切换语言见 QA-14 |
| I18N-03 | ✅ | cli：`I18N-03 / REG-22` | |
| I18N-04 | ✅ | widgetStrings：`reset times…`；widgetLayout：48px 宽度 ×3 | |
| I18N-05 | ✅ | widgetStrings：`Usage` 锚点；lifecycle：`M17` | |
| I18N-06 | ✅ | privacy-security：`REG-09 / I18N-06` ×2 | |
| I18N-07 | ✅ | widgetStrings：K/M/B；insightsView：`I18N-07` | |
| I18N-08 | ✅ | cli：`I18N-08` | |
| I18N-09 | ✅ | widget：中文 4×2、`I18N-09`（英文 4×2）、`in English every visible text…` | 断言文案，不做整页快照 |

### 3.6 update（UPD）

| 编号 | 状态 | 测试 | 备注 |
|---|---|---|---|
| UPD-01 | ✅ | update：`UPD-01` | |
| UPD-02 | ✅ | update：`UPD-02` | |
| UPD-03 | ✅ | update：`UPD-03 / M8` | ZIP 安装走 npm 下载路径 |
| UPD-04 | ✅ | update：`UPD-04` ×2 | |
| UPD-05 | ✅ | update：`UPD-05` ×2 | |
| UPD-06 | ✅ | update：`UPD-06` | |
| UPD-07 | ◐ | update：`UPD-01`（只重启后台进程） | 真实 Codex 见 §8 G1 |
| UPD-08 | ✅ | update：`UPD-08` | |
| UPD-09 | ✅ | update：`UPD-09` | |

### 3.7 程序坞（DOCK）

DOCK-01 至 DOCK-10 全部 ✅。测试分布在 install（`M10 / DOCK-01`、`DOCK-02 / DOCK-05`、`DOCK-03`）、dock（`DOCK-04/06/07/08/09/10`）和 static。真实程序坞见 §8 E1。

### 3.8 安装（INST）

| 编号 | 状态 | 测试 | 备注 |
|---|---|---|---|
| INST-01 | ◐ | install：`INST-05 / INST-01`（CLI 结果码）；static：脚本是否为薄包装 | 按约束没有运行 `install.sh`；没有 shellcheck |
| INST-02 | ◐ | install：`REG-04 / INST-02` | 真实 Homebrew / nvm 见 §8 A10 |
| INST-03 | — | — | v1.0 把运行文件复制到 `~/.sidequota/runtime`，不再受下载目录权限影响；仍保留真机项 §8 A6 |
| INST-04 | ✅ | install：`INST-04` | 真机见 §8 A5 |
| INST-05 | ✅ | install：`INST-05 / INST-01` | |
| INST-06 | ✅ | 同 REG-28 | |
| INST-07 | ✅ | doctor：5 个用例（新增） | |
| INST-08 | ✅ | install：`DOCK-02 / DOCK-05`（二次安装部分） | |

### 3.9 CI

| 编号 | 状态 | 测试 | 备注 |
|---|---|---|---|
| CI-01 | ✅ | static：`CI-01` | |
| CI-02 | ✅ | static：`M11`（Node 22、24） | 没有 Intel 运行器 |
| CI-03 | ◐ | `check-syntax.js`（`node --check`、`bash -n`） | 没有 shellcheck |
| CI-04 | ✅ | static：`CI-04`；`scan-sensitive.js` | |
| CI-05 | ✅ | static：`CI-05`；`check-pack.js` | |
| CI-06 | ✅ | `check-version.js --notes` | 合并 `ops/v1.0` 后能输出 1.0.0 发布说明 |
| CI-07 | ✅ | test.yml 记录测试前后的程序坞和 `~/Applications`；`sandbox.js` | |

**缺口汇总**：真正需要真机验证的是 REG-04、MIG-04、UPD-07、INST-02（§8 已覆盖）。不适用的是 PORT-06、INST-03。工具缺失的是 shellcheck。因文档或 CHANGELOG 状态而部分完成的 PORT-10、VER-03、CI-06 已在合并 `ops/v1.0` 后完成。另有待产品决定的 REG-06、REG-13。

## 4. 审计项状态（AUDIT.md）

| 编号 | 状态 | 测试或证据 | 说明 |
|---|---|---|---|
| P1-1 | 已修有测试 | lifecycle REG-01 ×2、PORT-02/03 | 非调试器占用端口也已处理（QA-09 已修） |
| P1-2 | 已修有测试（代码和文档） | install REG-02；doctor INST-07；privacy-security（只绑定回环地址） | 已加 `--remote-debugging-address=127.0.0.1`。卸载和后台退出时提示端口仍开；doctor 显示地址和监听进程。SECURITY.md 已写明威胁模型和缓解措施（合并 `ops/v1.0`） |
| P1-3 | 已修有测试 | core REG-03 ×3 | 另加了 `uncaughtException` / `unhandledRejection` 兜底 |
| P1-4 | 已修有测试 | install REG-04 ×2 | 启动器每次运行时查找 Node 并检查主版本 |
| P1-5 | 已修有测试 | insights REG-05 | |
| P2-1 | 已修有测试 | lifecycle REG-06；widget 宽限期 | 心跳和 60 秒“正在重新连接…”已实现；之后的“已停止”文案保留“退出 Codex”，按用户决定（QA-11） |
| P2-2 | 已修有测试 | lifecycle REG-07 ×2；safety | 20 秒宽限 |
| P2-3 | 已修有测试 | lifecycle REG-08 ×3 | |
| P2-4 | 已修有测试 | cdp REG-10 ×2；lifecycle REG-10；qa-regressions P2-4（新） | |
| P2-5 | 已修有测试 | port-lock REG-11 ×2 | |
| P2-6 | 已修有测试 | core REG-12 ×2 | |
| P2-7 | 已修有测试（性能有余量问题） | insights REG-13；qa-regressions REG-13（新） | 日期按 15 分钟分桶缓存，10 万条记录时最长阻塞 166–230 ms（QA-13） |
| P2-8 | 部分（与研发自述一致） | cdp REG-14；lifecycle REG-14；privacy-security（进程级） | 有 10 秒节流和上下文过滤；没有做独立世界，未知上下文默认放行。两个绑定都没有参数，残余风险低 |
| P2-9 | 已修有测试 | widget；privacy-security ×2；无头 Chrome | |
| P2-10 | 已修有测试 | cli REG-15；cdp；privacy-security | 对话框中仍会显示截短的命令行，只用于用户确认，不写日志 |
| P2-11 | 已修有测试 | cli REG-16 ×2；cdp；qa-regressions P2-11（新） | 轮转阈值按 PRD S4 定为 5 MiB |
| P2-12 | 已修有测试 | lifecycle REG-17 ×2 | 等待上限 30 分钟，可配置忽略列表 |
| P2-13 | 大部分已修 | install REG-18；qa-regressions P2-13（新） | (a)(b) 已修；(c) Spotlight 兜底只排除 `/Volumes`（QA-17） |
| P2-14 | 已修有测试 | migration REG-19 | |
| P2-15 | 已修有测试 | cli REG-20 ×2 | |
| P2-16 | 已修有测试 | static VER-02；widget VER-05；core VER-01 | |
| P2-17 | 已修有测试 | core REG-21 ×2 | |
| P2-18 | 已修有测试 | cli REG-22 | |
| P2-19 | 已修有测试 | lifecycle REG-23 | 保留系统通知，PRD 6.3 第 5 条例外（QA-12） |
| P2-20 | 已修有测试 | dock ×3；install 验收 A | 卸载时优先用备份还原 |
| P2-21 | 已修有测试（脚本只做静态检查） | install REG-25；static | |
| P2-22 | 已修有测试 | core REG-26 | |
| P2-23 | 已修（QA 补完） | widget；widgetLayout；lifecycle REG-27 | 研发已做每秒最多查找一次；QA 补上了无效选择器的上报（QA-04） |
| P2-24 | 已修有测试 | install REG-28 | 自动改名为“<应用> · SideQuota” |
| P2-25 | 已修有测试 | safety（只通知一次） | 保留系统通知，PRD 6.3 第 5 条例外（QA-12） |

## 5. 专项验证

### 5.1 隐私（PRD M12）

测试 `privacy-security.test.js` 在临时 HOME 的 `.codex/sessions/YYYY/MM/DD/` 下生成一个合成 rollout 文件，提示词、回复、会话标题、工作目录、工具参数（含 Bearer 令牌）、工具输出、模型名和套餐名里都嵌入了随机特征串。随后用真实的服务组合跑 app-server 和“仅会话记录”两种模式，并请求统计、触发刷新：

- 日志、推给页面的全部 CDP 消息、子进程输出中都**搜不到**特征串、主目录绝对路径、窗口标题和对话标题。日志按 target id 记录窗口，主目录写成 `~`（例如 `~/bin/codex`）。
- 带特征串和 `<img>` 的模型名被归到 `Unknown`，不会输出。套餐名不进入 payload。
- `sidequota insights` 的输出只有聚合数，没有特征串和路径。
- 配置 `insights.enabled: false` 后，CLI 和后台服务都返回 `disabled`，不会触碰会话目录。对照组：把会话目录的上级设为不可读时，开启状态的扫描会报错，说明关闭状态下确实没有扫描。
- 已知保留项：额度兜底仍会读取会话日志尾部（PRD 允许，需在 PRIVACY 中说明）。

### 5.2 安全（PRD M13）

- 启动参数固定为 `--remote-debugging-port=<端口> --remote-debugging-address=127.0.0.1`。发现请求只访问 `http://127.0.0.1:<端口>`，WebSocket 只接受同端口的字面量回环地址（PORT-07）。已有调试会话监听在非回环地址时拒绝注入。
- 后台进程不监听端口：静态扫描所有 Node 侧源码，唯一的 `createServer` / `listen` 在 `port.js` 的 `canBind`，它只在回环地址上临时绑定一下就关闭，用于挑选空闲端口。进程级检查：`lsof` 显示子进程没有任何 TCP LISTEN 或 UDP 套接字；对照组是同一 `lsof` 能看到测试进程里的假调试器。
- 页面绑定只有 `__sidequotaRefresh` 和 `__sidequotaInsights` 两个，处理函数不读取参数。来自子框架、隔离世界或未知名称的调用都被忽略。1 秒内 100 次刷新调用只让 app-server 收到 1 次读取。统计有 30 秒的最小间隔。
- 注入组件：窗口名、错误信息、来源和模型名带 `<img src=x onerror=…>` 时，中英文下都按文本显示，不创建元素、不执行脚本。无头 Chrome 中 `__pwn` 始终为 undefined。
- 页面侧网络：在 vm DOM 和无头 Chrome 中都没有调用 fetch、XHR、WebSocket、EventSource、sendBeacon 或 Image。

### 5.3 组件界面（无头 Chrome，演示页 + 真实组件）

| 演示页窗口高度 | 档位（中英文相同） | 组件高度 |
|---|---|---|
| 460 / 480 / 500 | P（正常时不占空间；告急、失败、过期时显示 20px 状态条） | 0 或 20 |
| 520–580 | XS | 78 |
| 600–640 | S | 157 |
| 660–724 | M | 217 |
| 728–1000 | L | 281 |

- 任何稳定高度都不溢出，不压最后一个导航图标，原生按钮始终可见。
- 拖动 460→1000→460（步长 20px）：两个方向都不溢出、不来回跳。升档点为 XS 540、S 620、M 680、L 740；降档点为 M 710、S 650、XS 590、P 510，符合 16px 回差。
- 缩放：对窗口或整页施加 90% / 125% 的 CSS zoom，各高度的档位与 100% 一致，不溢出。只对侧栏施加 125% 且高度 480 时，原生内容自身溢出，组件此时已隐藏，不是组件造成的。
- 展开侧栏：高度 <560 为极简，560–719 为紧凑，≥720 为详细，与 DESIGN §4 一致，行文字不溢出。
- 深浅色、中英文、7 种场景共 56 项 DOM 检查：文字都不超出侧栏；英文模式下除语言选项“简体中文”外没有中文。`demo/gallery.html` 的 16 种组合（样式 × 语言 × 主题）都没有错误。
- 唤醒模拟（时钟跳过 200 秒）：页脚显示“正在重新连接…”约 60 秒，侧栏不变；之后变为“已停止”，侧栏显示停止行并变淡，刷新按钮禁用；下一次推送立即恢复。
- 局限：无头 Chrome 的虚拟时间下 ResizeObserver 和 rAF 只触发一次，布局依靠组件每秒一次的兜底检查。所以**拖动过程中持续不到 1 秒的溢出**、动画、真实 Electron 缩放和 VoiceOver 都只能真机验证（§8 I1–I3、L1）。

### 5.4 研发自述核实

| 自述 | 结论 |
|---|---|
| 后端已修 P1-1 至 P1-5 | 属实，都有测试 |
| 已修 P2-1 至 P2-8、P2-10 至 P2-22、P2-24、P2-25；P2-8 只做了上下文过滤 | 基本属实：P2-8 另有 10 秒节流；P2-1 的停止文案未改（QA-11）；P2-13(c) 未做 |
| 没做 DevToolsActivePort（PORT-06） | 属实，不适用 |
| 安装脚本只做静态检查；doctor 输出没测；没做性能基准和 shellcheck | 属实。QA 补了 doctor 测试（5 项）和 10 万条记录的性能诊断；shellcheck 仍没有 |
| `purgeLegacy` 在有未提交、未推送、stash、无 remote、无 .git、git 失败时保留目录 | 属实，migration 中 7 种情况、git 失败和无 .git 都有测试。被忽略的文件也已纳入检查（QA-18 已修） |
| 前端已修 P2-1、P2-9、P2-16、P2-23 | P2-9、P2-16 属实；P2-1 部分（文案）；P2-23 缺上报，QA 已补 |
| 档位：≤500 P，520–580 XS，600–640 S，660–700 M，≥720 L | 基本属实；L 实际从 728px 开始（QA-15） |
| 任何高度、拖动方向、90%/125% 缩放下都不溢出 | 稳定状态下属实；拖动过程中 1 秒内的瞬时状态无法在无头环境验证 |
| 唤醒后 60 秒内显示“重新连接中” | 属实（页脚显示，侧栏不变） |
| 演示页加载真实组件和模拟数据，可用无头 Chrome 打开 | 属实 |

## 6. 发现的问题

严重度沿用 AUDIT 的定义；P3 为外观或口径问题。

| 编号 | 严重度 | 问题 | 复现 | 状态 / 归属 |
|---|---|---|---|---|
| QA-01 | P1（发布阻塞） | AGENTS.md 仍是旧产品的安装说明：克隆上游仓库到 `~/chatgpt-usage-visualizer`，最后运行已不存在的 `bin/chatgpt-usage.js relaunch`；CLAUDE.md 又要求 AI 严格照做。README 仍有约 20 处旧名称（如 `node bin/chatgpt-usage.js doctor`）和 1 处 9222 | `grep -n chatgpt-usage AGENTS.md README.md` | **已关**（合并 `ops/v1.0`）。AGENTS.md 改为 `npx -y sidequota@latest` 流程；README 中剩余的旧命令和 9222 只出现在“从旧版升级”的对照表和说明里 |
| QA-02 | P1（发布阻塞） | CHANGELOG 没有 1.0.0 条目，仍有 5 个“开发中”条目（M5）。打 tag 后发布流程第一步失败 | `node scripts/check-version.js --tag v1.0.0-rc.1` → 退出码 1 | **已关**（合并 `ops/v1.0`）。现在有 `## [1.0.0]` 条目，`--tag v1.0.0-rc.1` 通过，`--notes` 能输出发布说明 |
| QA-03 | P1（发布阻塞） | PRIVACY.md、SECURITY.md、README.zh-CN.md 不存在。M7、M12、M13 的文档验收和 P1-2 的豁免条件都依赖它们 | `ls PRIVACY.md SECURITY.md README.zh-CN.md` | **已关**（合并 `ops/v1.0`）。三个文件都已存在，中英双语；内容与代码的逐项对照仍建议在私有验收期间评审一次 |
| QA-04 | P2 | 组件因空间不足隐藏（H 档，或 P 档且无需提示）时 doctor 仍报“组件已显示”，与 PRD 6.1 不符；配置中的无效选择器被跳过但没有上报 | 高度 460 的侧栏：`status()` 只有 mounted=true | **已修** `1ad139b` |
| QA-05 | P2 | 未知命令（如拼错的 `instal`）打印帮助并以 0 退出，脚本或 AI 会误以为成功 | `node bin/sidequota.js instal; echo $?` → 0 | **已修** `e8cfbf8` |
| QA-06 | P2（运营发现，已确认） | `widgetSource()` 没有把 `today`、`pace`、`density` 放进注入配置，用户配置 `"today": false` 等不起作用 | 配置 `today:false`，900px 侧栏仍为 L 档 | **已修** `70b6bdb`（只在用户配置时传入；default.json 不变） |
| QA-07 | P2（运营发现，已确认） | 旧 localStorage 键复制后没有删除，违反 PRD 4.4 第 7 步和验收 C | widget 测试原本断言旧键保留 | **已修** `e1dfad2`（确认写入后再删除，失败时静默） |
| QA-08 | P2（运营发现，已确认） | `relaunch` / `install --relaunch` 的提示说 Codex“会先退出”，实际是弹窗询问，不会直接退出 | 读 `lifecycle.ensureDebugApp` | **已修** `1c79c1a`（中英文同步） |
| QA-09 | P2 | 配置端口被**非调试器**程序占用（普通 HTTP 服务或任意 TCP 监听）时，被当成“端口未开”：不换端口，Codex 带该端口启动后调试端口开不起来，30 秒后报“调试端口没有打开”，之后每次点击都失败，直到用户用 `--port` 换端口。只有被另一个 Chromium 调试器占用时才会换端口 | 在 127.0.0.1 起一个返回 404 的 HTTP 服务或裸 TCP 监听：`probeDebugPort` 返回 `{open:false}`，而 `lsof` 能看到监听者 | **已修** `982f0eb`：新增 `portOccupant()`（`lsof` 查占用者并排除 Codex 自身 PID，查不到时在 127.0.0.1 短暂绑定试探），启动前和 `launchWithPort` 超时时都按“被其他调试器占用”的规则处理；配置端口会被替换并保存，`--port` 指定的端口仍拒绝而不替换；`port-foreign` 日志写明占用者。lifecycle 中用真实 TCP 监听和 404 HTTP 服务各测一次。§8 B7 仍需真机确认 |
| QA-10 | P2 | 圆环百分比文字比环内径宽：S 档（28px）两位数贴边、“100%”压环；XS 双环的所有数值都压在内环上；M 档“100%”贴边 | 演示页 `?static&lang=zh-CN&h=600`（S）、`h=540`（XS）；或把用量改为 0% | **已修** `d14f7ab`：文字按环内径排版，放不下时依次缩小字号（不低于 10px，极窄栏 9.5px）、去掉 %；XS 的数值移到环下方一行，XS 块高 78→93px，因此 XS 起始高度从 520 变为 540（520 为 P 档）。无头 Chrome 扫描 480–1000px、中英文：0/9/42/100% 在各档都不压环，任何高度都没有溢出 |
| QA-11 | P2（已决定） | “已停止”的提示仍是“同步程序已停止，请退出 Codex 后从程序坞重新打开”（`tip.stopped` / `ft.stopped`）。与 TEST-PLAN REG-06 的预期冲突，与 DESIGN §5 一致。只在 120 秒没有推送、再过 60 秒宽限后才出现 | 无头 Chrome 唤醒模拟 | **关闭**（2026-11-28 用户决定保留原文：这是用户唯一能恢复的操作）。TEST-PLAN REG-06 的预期已同步修改 |
| QA-12 | P2（已决定） | 系统通知：Codex 以普通方式重开（P2-25）、启动早期失败（P2-19）、选择“任务完成后确认重启”时各发一次系统通知。PRD 6.3 第 5 条写“不弹系统通知” | safety、lifecycle 中的通知断言 | **关闭**（2026-11-28 用户决定保留，三种通知已列为 PRD 6.3 第 5 条的例外，W9 同步修改） |
| QA-13 | P2 | 用量统计在 10 万条记录上限时，最长事件循环阻塞 166–230 ms（审计前约 450 ms；TEST-PLAN 示例阈值 150 ms）。只在统计页打开时发生，最多每 30 秒一次 | qa-regressions `REG-13 / P2-7` 的诊断输出 | 未修，归研发评估 |
| QA-14 | P2（待真机） | 组件只在加载、重新挂载或在设置里改语言时重新判断语言。如果 Codex 切换界面语言时不重建侧栏节点，组件可能保持旧语言，直到页面重载或 Codex 重开 | `src/widget.js` 中 `applyLocale()` 的调用点 | 由 §8 K1 确认 |
| QA-15 | P3 | 研发自述“≥720 为 L”：演示页实测从 728px 开始（720、724 为 M），属于阈值加回差，不是缺陷 | 无头档位扫描 | 只是口径 |
| QA-16 | P3 | 重置中的额度块标签仍是“距重置”，下面的值是“重置中” | 演示页 `scene=resetting` | **已修** `ae4f315`：重置中时不显示“距重置”标签，保留行高，布局不跳 |
| QA-17 | P3 | P2-13(c) 残留：Spotlight 兜底只排除 `/Volumes`，仍可能选中下载目录里的副本；有多个候选时没有要求 `--app` | 读 `app.findApp` | 未修，低风险 |
| QA-18 | P3 | `--purge` 判断旧克隆能否删除时不检查被忽略的文件（旧仓库只忽略 `node_modules/`、`.DS_Store`）。用户写在 `.git/info/exclude` 里的私有文件会被一起删除 | 读 `legacy.isDisposableClone` | **已修** `2bf53e6`：改用 `git status --ignored`，除 `node_modules/`、`.DS_Store` 外有任何被忽略的文件、或 git 命令失败，都保留目录；migration 中用真实临时仓库测 6 种情况 |
| QA-19 | P3 | 本机只有 Node 26，Node 22 / 24 只能由 CI 确认；仓库和 CI 都没有 shellcheck | — | Node 22 / 24 已由 CI 确认（见 QA-20、§7）；shellcheck 仍未加 |
| QA-20 | P2（CI 发现） | Node 22 上 `test/cdp.test.js` 有 5 个用例被取消：`CdpSession.send` 的超时计时器调用了 `unref()`，当进程里只剩这个计时器时，Node 22 会在调用结束前退出 | 首次推送后的 CI，Node 22 任务 | **已修** `f2d9862`：计时器不再 unref（回复到达或连接关闭时都会清除）。之后 CI 在 Node 22 / 24 上全部通过 |
| QA-21 | P2（集成时发现） | `update` 用 `npm pack` 下载新版本时没有指定源，会走用户 `~/.npmrc` 配置的镜像或私有源，而版本号是从公共 npm 核对的 | 读 `src/update.js` | **已修** `97d455f`：`npm pack` 固定使用与版本检查相同的公共源（`REGISTRY_URL`），update 测试断言 |
| QA-22 | P3（CI 发现） | 设置 Secret `SENSITIVE_WORDS` 后 CI 的敏感词扫描误报：Secret 直接从本地词表上传，词表的注释行里有逗号，读取时先按逗号拆分再去掉注释，逗号后半段被当成了一个词，命中扫描脚本自己的注释 | 提交 `7c4fd8d` 的 CI（本地读文件不按逗号拆分，所以本地通过） | **已修** `d5bffe5`：先按行去掉注释，再按逗号拆分；static 测试覆盖带逗号的注释。CI 两个 Node 版本都加载 3 个词并通过 |

## 7. 发布准入（TEST-PLAN §5 逐条）

| 条款 | 结论 | 依据 |
|---|---|---|
| 1. P1 全部修复，或在 CHANGELOG/README 写明豁免理由和缓解措施（P1-2 至少有文档和提示） | **满足**（合并 `ops/v1.0` 后） | 代码：P1-1 至 P1-5 全部已修并有测试；P1-2 的提示已实现（卸载、后台退出、doctor）。文档：SECURITY.md 和 README 安全一节已写明调试端口威胁模型和缓解措施 |
| 2. `npm test`（含新增各组用例）在 CI 矩阵上全部通过，CI-04 通过 | **满足**（代码部分） | GitHub Actions macOS 上 Node 22 和 Node 24 全部通过（修复 QA-20 后）；本地 Node 26.4 上 418/418 通过，`npm run check` 通过。CI-04：仓库 Secret `SENSITIVE_WORDS` 已于 2026-11-28 设置，CI 同时检查私有词和绝对路径 |
| 3. 人工验收在两个 macOS 主版本上执行，4.1–4.9 全部通过（如支持 Intel 再加一台） | **部分满足，维护者放行** | 2026-11-28 维护者在一台 Mac（一个 macOS 版本）上实测，报告没有问题，没有逐项记录。第二个 macOS 版本和 Intel 未测；发布后通过 Issue 收集 |
| 4. 卸载还原在“全新安装”和“从旧版升级”两种状态下各执行一次 | **未单独记录** | 包含在维护者的实测里，没有分开记录两种状态；有自动化测试覆盖（mock 程序坞） |
| 补充：PRD 阶段 1 退出条件“没有未关闭的 P0/P1、CI 全绿、3 位外部测试者安装成功” | **未满足** | P0/P1 已全部关闭；CI 已全绿；外部测试者（“发给 AI 助手安装”）可以在 AGENTS.md 更新后开始，但 npm 包尚未发布，需改用 `npm pack` 生成的 tgz |
| 补充：打 tag 的发布流程 | **版本检查通过** | 版本已改为 `1.0.0`，`check-version.js --tag v1.0.0` 通过。`release.yml` 已改为 CI 发布 npm（provenance）并创建 Release，要等仓库公开、推送 tag 后才能由 CI 实际验证 |

**结论：维护者放行 1.0.0。**
- 依据：没有未关闭的 P0/P1；自动化测试全部通过，CI 在 Node 22 / 24 上全绿；QA-11、QA-12 已决定；维护者真机实测没有问题。
- 风险（已接受）：第二个 macOS 版本、Intel 和外部测试者没有覆盖，§8 没有逐项记录。发布后前两周重点关注安装和挂载相关的 Issue。
- 历史：CI 矩阵和 QA-09 于 2026-11-27 完成；QA-11、QA-12 的决定、Secret `SENSITIVE_WORDS` 和维护者实测于 2026-11-28 完成。

## 8. 真机手工验收清单

由用户在自己的 Mac 和真实 Codex 上执行。共 **69 项**，标 ★ 的是研发列出的真机验证点。每项记录“通过 / 失败 / 备注”；失败时附 `~/Library/Logs/sidequota.log` 的相关片段（日志已脱敏，贴出前仍请看一遍）。

### 8.0 准备

1. 记录 macOS 版本、芯片、Codex 版本、Node 版本和安装方式（Homebrew / nvm / 官方安装包），以及 `node bin/sidequota.js --version` 的输出。
2. 截图当前程序坞，并保存指纹：`defaults export com.apple.dock - | shasum > ~/sq-dock-before.txt`。
3. 验收期间不要在 Codex 里跑重要任务，部分步骤会重启 Codex。
4. 在仓库根目录设置变量（应用是 ChatGPT.app 时相应替换）：
   ```bash
   SQ="node $PWD/bin/sidequota.js"          # 安装后也可以用 node ~/.sidequota/runtime/bin/sidequota.js
   APP=/Applications/Codex.app
   ```
5. 常用只读命令：

   | 用途 | 命令 |
   |---|---|
   | 配置的端口 | `PORT=$(node -p "require(require('os').homedir()+'/.sidequota/config.json').debugPort"); echo $PORT` |
   | 后台进程 | `pgrep -fl "sidequota.js start"` |
   | Codex 主进程 | `pgrep -f "^$APP/Contents/MacOS/"` |
   | Codex 的调试参数 | `ps -axww -o pid=,command= \| grep -- --remote-debugging-port \| grep -v grep` |
   | 端口监听 | `lsof -nP -iTCP:$PORT -sTCP:LISTEN` |
   | 日志 | `tail -n 40 ~/Library/Logs/sidequota.log` |
   | 诊断 | `$SQ doctor` |

### A. 安装与升级

| 编号 | 步骤 | 预期结果 |
|---|---|---|
| A1 | 未装过任何版本。在终端运行 `./install.sh`；风险说明后的确认输入 `y`；问到程序坞时直接回车 | 先显示调试端口风险说明，并要求确认（默认 N）。输出依次有：找到的应用、`~/.sidequota/runtime`、端口（20000–39999 之间）、Node 路径、启动器 `~/Applications/<应用> · SideQuota.app`、程序坞已替换、隐私说明、日志路径；最后一行 `INSTALL_RESULT=ok`。全程不要求密码。`codesign -v "$APP"` 仍然通过 |
| A2 | `./uninstall.sh` 后运行 `./install.sh --no-dock` | 不询问程序坞；`defaults export com.apple.dock - \| shasum` 在安装前后一致（安装前先记录一次）；输出提示把启动器拖到程序坞；启动器存在 |
| A3 | 卸载后用非交互方式安装：`./install.sh --yes < /dev/null` | 不出现任何提问；仍打印风险说明；程序坞不变；`INSTALL_RESULT=ok` |
| A4 | 带 `--dock` 连续安装两次，每次安装后运行 `shasum ~/.sidequota/state/dock-backup.plist` | 第二次提示启动器已在程序坞中；程序坞里只有一个启动器；`ls ~/Applications \| grep -c SideQuota` 为 1；两次备份的哈希相同 |
| A5 | 把仓库复制到 `~/我的 工具/sidequota`，从那里安装；点击启动器后，再删掉这个副本并再点一次启动器 | 安装成功，两次点击都出现组件（启动器只依赖 `~/.sidequota/runtime`） |
| A6 | 把仓库放在“下载”目录里安装，点击启动器 | 安装成功，组件正常出现，没有隐私权限错误 |
| A7 | （仅当机器上没有 Homebrew 版 Node 时）让 PATH 中找不到 Node 后运行 `./install.sh` | 提示需要 Node 22+ 和安装方法；`INSTALL_RESULT=need_node`，退出码 2；没有产生任何文件 |
| A8 | 从旧版升级（PRD 4.4 验收 A/D）：在装有旧版的机器上（启动器在程序坞里，样式设为沙漏）运行新版 `./install.sh --dock` | 旧后台进程被停止（输出 `[sidequota] migrate stopped-legacy-backend`）；启动器在原路径被替换，程序坞图标可用且没有多出一个；样式仍是沙漏；旧配置目录和旧日志被列为“确认后可删除”；随后从程序坞打开 Codex，组件正常 |
| A9 ★ | 不重启 Codex 接管 9222：先确认 Codex 以 9222 调试模式运行（旧版启动器打开；没有旧版时，退出 Codex 后运行 `open -a "$APP" --args --remote-debugging-port=9222 --remote-debugging-address=127.0.0.1`）。记下 `pgrep -f "^$APP/Contents/MacOS/"` 的输出，然后运行 `$SQ install --no-dock` | Codex 的 PID 不变，没有弹出重启对话框；10 秒内侧栏出现组件，且只有一个；日志出现 `[sidequota] takeover port=9222`；安装输出写明“下次从启动器打开时改用 <新端口>”；`$SQ doctor` 显示“Codex currently uses port 9222 (config: <新端口>)” |
| A10 ★ | brew 升级 Node 后点击启动器：安装后运行 `brew upgrade node`（已是最新时用 `brew reinstall node`；用 nvm 的话切换一次版本）。退出 Codex，再从程序坞点击启动器 | 组件正常出现，没有“启动器已失效”的提示；日志 `[sidequota] started` 一行之后正常运行。另测一次：临时把 Node 移走或卸载后再点击，应弹出中英双语提示和修复命令，Codex 照常以普通方式打开 |
| A11 ★ | 启动器角标：分别在程序坞、Spotlight、访达 `~/Applications` 中查看启动器图标；然后运行 `$SQ install --plain-icon --no-dock` 再看；在启动器上“显示简介” | 默认图标带额度角标，与原应用能区分；加 `--plain-icon` 后是原图标、无角标；名称为“<应用> · SideQuota”；简介中的版本为 1.0.0（Info.plist 中的 SideQuotaVersion 为 1.0.0-rc.1） |
| A12 | （如果 Codex 装在 `~/Applications`）安装 | 自动使用带后缀的启动器名称，不报名称冲突 |
| A13 | npm 包方式：`npm pack`，再运行 `npx -y ./sidequota-1.0.0-rc.1.tgz install --no-dock`；然后清掉 npx 缓存（`rm -rf ~/.npm/_npx`）并点击启动器 | 安装成功；清缓存后启动器仍能用 |

### B. 首次启动、端口与安全

| 编号 | 步骤 | 预期结果 |
|---|---|---|
| B1 | 退出 Codex 后点击程序坞里的启动器 | Codex 打开；30 秒内“用量”按钮上方出现组件；日志有 `[sidequota] injected target=…` 和 `[sidequota] running port=…` |
| B2 | 打开组件卡片，对照 Codex 自带的用量页面；点卡片里的刷新按钮，并在 10 秒内连点几次 | 5 小时和每周的剩余百分比、重置时间一致；刷新后显示“刚刚更新”；连点不会让按钮一直转，也不会报错 |
| B3 | 以普通方式打开 Codex（从“应用程序”目录），然后点击启动器：第一次选“稍后手动重启”，第二次选“立即重启” | 弹出“需要重启”对话框。选“稍后”：Codex 被调到前台，没有退出。选“立即重启”：Codex 重启，之后出现组件 |
| B4 | 在 Codex 里运行一个长命令时重复 B3，选“任务完成后确认重启” | 对话框有第三个按钮；任务结束后再次询问，不会直接退出；如果等待超过 30 分钟，会再次询问并列出被判为忙碌的程序名 |
| B5 | B3 的对话框出现后 5 分钟不操作 | 按“稍后”处理，Codex 没有退出 |
| B6 ★ | 组件运行中执行 `lsof -nP -iTCP:$PORT -sTCP:LISTEN`；再对后台进程执行 `lsof -nP -a -p $(pgrep -f "sidequota.js start") -iTCP -sTCP:LISTEN` | 第一条只显示 `127.0.0.1:<端口>` 或 `[::1]:<端口>`，进程为 Codex；第二条没有任何输出（后台进程不监听端口） |
| B7 | 端口被占用：退出 Codex，用另一个 Chromium 调试器占住配置端口（`"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" --remote-debugging-port=$PORT --user-data-dir="$(mktemp -d)"`），再点击启动器；之后关掉 Chrome。再换成非调试器程序占用同一端口（`python3 -m http.server $PORT --bind 127.0.0.1`），重复一次 | 用 Chrome 占用时：日志有 `[sidequota] port-foreign` 和 `[sidequota] port-switched port=<新端口>`，Codex 带新端口打开，组件出现，没有向 Chrome 注入任何东西。用 python 占用时：**按当前代码预计失败**（QA-09），请记录现象（约 30 秒后提示“调试端口没有打开”，之后的点击是否仍然失败） |
| B8 | `$SQ doctor` | 显示应用路径、Node、端口号、开启状态、监听地址（127.0.0.1）、监听进程、归属 Codex、“挂载点：已找到，组件已显示”、后台进程 PID、启动器版本；路径都用 `~` 表示 |

### C. 重复点击、退出与重开

| 编号 | 步骤 | 预期结果 |
|---|---|---|
| C1 | 组件运行中再次点击程序坞图标 | Codex 被调到前台；不重启、不弹窗；`pgrep -fl "sidequota.js start"` 只有 1 行 |
| C2 | Codex 未运行时，快速连续点击图标 3 次 | 只打开一个 Codex；后台进程只有 1 个；不出现重复对话框 |
| C3 ★ | Cmd+Q 退出 Codex 后 2 秒内点击图标，重复 3 次 | 每次 Codex 都带组件打开，而不是普通模式；后台进程只有 1 个；日志可能出现 `[sidequota] stopped reason=quit`，随后有新的 `started` |
| C4 | 在 Codex 中打开第二个主窗口 | 两个窗口都显示组件，数据一致 |
| C5 | 退出 Codex，等 15 秒 | `pgrep -fl "sidequota.js start"` 没有输出；再次点击能正常启动 |
| C6 ★ | 带调试端口自重启的 20 秒宽限。① 模拟“带调试参数的自重启”：`osascript -e "quit app \"$(basename "$APP" .app)\""; sleep 1; open -a "$APP" --args --remote-debugging-port=$PORT --remote-debugging-address=127.0.0.1`。② 模拟“普通方式重开”：同样的命令，但 `open -a "$APP"` 后面不带参数 | ①：后台进程 PID 不变，30 秒内新窗口出现组件，日志里没有 `reason=reopened`。②：约 20–26 秒后日志出现 `[sidequota] stopped reason=reopened`，收到一条系统通知（是否保留见 QA-12），后台进程退出；之后从程序坞打开即恢复 |

### D. 睡眠唤醒

| 编号 | 步骤 | 预期结果 |
|---|---|---|
| D1 ★ | 组件运行中让电脑睡眠 10 分钟以上后唤醒，立即打开组件卡片看页脚 | 组件仍在；页脚可能短暂显示“正在重新连接…”（最多 60 秒，记录实际时长）；30 秒内变为“刚刚更新”；**不应**出现“同步程序已停止”；日志有 `[sidequota] wake paused ~N min` |
| D2 | 睡眠 2 小时以上，跨过一次 5 小时窗口的重置 | 唤醒后倒计时正确，重置后的百分比已更新 |
| D3 | 睡眠前断网，唤醒后仍断网，然后恢复网络 | 断网期间显示“同步失败，稍后自动重试”，保留旧数据；联网后几分钟内自动恢复 |
| D4 | 先退出 Codex 再睡眠，唤醒后检查 | 后台进程已退出；点击图标能正常启动 |
| D5 | 连续睡眠唤醒 3 次，前后各执行一次 `ps -o rss= -p $(pgrep -f "sidequota.js start")` | 后台进程只有 1 个；日志没有刷屏；内存稳定，一般低于 80 MB |
| D6 | 模拟后台进程卡住：`kill -STOP $(pgrep -f "sidequota.js start")`，保持卡片打开 3 分钟，然后 `kill -CONT <同一 PID>` | 约 2 分钟后页脚显示“正在重新连接…”，再过约 60 秒变为“已停止”，侧栏显示“已停止”并变淡，刷新按钮禁用；`kill -CONT` 后 30 秒内恢复正常（停止后的文案见 QA-11） |

### E. 程序坞

| 编号 | 步骤 | 预期结果 |
|---|---|---|
| E1 ★ | 真实程序坞替换与还原：原应用固定在程序坞某个位置时运行 `./install.sh --dock`，截图；然后运行 `./uninstall.sh`，再截图并与 8.0 的截图对比 | 安装后原图标在**原位置**换成启动器（带角标），没有新增条目，程序坞只重启一次。卸载后原应用图标、名称和位置与安装前完全一致，启动器条目消失 |
| E2 | 把原应用从程序坞移除后，以交互方式运行 `./install.sh` | 询问是否把启动器添加到程序坞；选“否”时程序坞不变 |
| E3 | 程序坞修改后，检查 `~/.sidequota/state/dock-backup.plist` | 文件存在；它就是安装前的程序坞（卸载时用于还原） |

### F. Codex 自动更新

| 编号 | 步骤 | 预期结果 |
|---|---|---|
| F1 | Codex 提示更新时选择“重启以更新” | 如果新进程带着调试参数，组件继续显示；如果不带，约 20 秒后后台退出，收到一次通知。记录属于哪种情况 |
| F2 | 更新后退出 Codex，再从程序坞打开 | 组件恢复，数据正常；`$SQ doctor` 显示 codex 程序可用 |
| F3 | 如果更新后组件不出现 | 日志有 `[sidequota] mount-missing`；`$SQ doctor` 显示“挂载点：未找到”；Codex 本身使用正常，输入不卡顿 |

### G. update 命令 ★

| 编号 | 步骤 | 预期结果 |
|---|---|---|
| G1 ★ | git 方式：在一个干净的检出中执行（`git remote get-url origin` 必须是 `https://github.com/hh-Sunny/sidequota.git`）。Codex 带组件运行，记下 Codex 和后台进程的 PID，然后运行 `$SQ update --check`，再运行 `$SQ update` | `--check` 输出 `UPDATE_RESULT=up_to_date` 或 `available`。远端有新提交时 `update` 输出“旧版本 -> 新版本”和 `UPDATE_RESULT=updated`。Codex 的 PID 不变，后台进程 PID 变化；30 秒内组件以新版本重新出现（卡片页脚显示版本）；程序坞不变 |
| G2 | 在检出中修改一个文件后运行 `$SQ update` | `UPDATE_RESULT=refused`，提示有本地修改；没有任何改动 |
| G3 | 断网后运行 `$SQ update` | `UPDATE_RESULT=network_error`，说明清楚；现有组件照常可用 |
| G4 ★ | npm 方式：用 A13 的 tgz 安装后，运行 `node ~/.sidequota/runtime/bin/sidequota.js update --check` | 私有期 npm 上还没有这个包，应提示网络或仓库错误（`network_error`），现有安装不变。公开发布后复测：应显示 `available` 或 `up_to_date`，`update` 能完成替换 |

### H. 卸载还原

| 编号 | 步骤 | 预期结果 |
|---|---|---|
| H1 | 全新安装状态下，Codex 运行中执行 `./uninstall.sh` | 组件立即消失；后台进程退出；程序坞还原；`~/Applications` 下的启动器被删除；提示“重启 Codex 以关闭调试端口”；最后一行 `UNINSTALL_RESULT=ok` |
| H2 | 卸载后退出 Codex，再点击程序坞图标；运行 `ps -axww -o command= \| grep -c -- --remote-debugging-port` | 以普通方式打开原应用；计数为 0（调试端口没有开启） |
| H3 | 没有安装时运行 `./uninstall.sh` | 不报错，提示无需卸载 |
| H4 | 运行 `./uninstall.sh --purge` 后检查残留：`ls -d ~/.sidequota ~/Library/Logs/sidequota.log* ~/.chatgpt-usage-visualizer 2>&1` | 都不存在；有未推送提交或本地修改的旧克隆被保留，并在输出中列出；Codex 本体和 `~/.codex` 没有变化 |
| H5 | 从旧版升级（A8）后，重复 H1 和 H2 | 程序坞还原到安装旧版**之前**的原应用条目（使用迁移过来的旧备份） |

### I. 侧栏空间与缩放

| 编号 | 步骤 | 预期结果 |
|---|---|---|
| I1 ★ | 窄图标栏状态下，把 Codex 窗口高度从约 480px 慢慢拉到最大，再慢慢缩回 | 任何时刻侧栏都不出现滚动条（包括拖动过程中），原生导航和“用量”按钮不被挤出，组件不来回闪；依次经过 P / XS / S / M / L（记录各档出现时的大致高度）。另记录 S、XS 档的百分比是否压在圆环上（QA-10） |
| I2 | 展开侧栏状态下，窗口高度在 500–900px 之间拖动 | 依次为极简（一行胶囊）、紧凑（每个窗口一行）、详细（带进度条和今日行）；对话列表不被挤压，没有滚动条异常 |
| I3 ★ | Codex 界面缩放到 90%（Cmd -）和 125%（Cmd +），在 I1 的几个高度上重复，并打开卡片；最后按 Cmd 0 复原 | 档位与 100% 时基本一致；不溢出；卡片位置对准点击的额度块，不超出窗口 |
| I4 | 收起和展开侧栏；在侧栏收起时点击组件；卡片打开时切换侧栏 | 收起后进入紧凑显示，文字不溢出；卡片完整显示在侧栏外，没有被裁切；卡片宽度跟随侧栏，位置始终在窗口内 |
| I5 | 依次用 Esc、点击外部、再次点击组件来关闭卡片 | 每次都能正常打开和关闭；用 Esc 关闭后焦点回到打开它的那个块 |

### J. 深浅色与样式

| 编号 | 步骤 | 预期结果 |
|---|---|---|
| J1 | Codex 主题设为“跟随系统”，在系统设置中切换浅色和深色 | 组件 1 秒内跟随，文字清晰，颜色与侧栏协调 |
| J2 | 把 Codex 强制设为浅色或深色，系统设为相反主题 | 组件跟随 Codex 实际显示的主题 |
| J3 | 在卡片 ⚙ 中依次切换四种样式（圆环、沙漏、咖啡、电池），各看一遍两种主题，并在用量较高时观察 | 图标、百分比和颜色等级正确（正常、告急、危险、过期）；百分比文字始终显示 |
| J4 | 开启“系统设置 → 辅助功能 → 显示 → 减少动态效果” | 所有样式都完全静止（沙漏不流沙、咖啡没有蒸汽、电池不呼吸、刷新按钮不旋转） |

### K. 中英文

| 编号 | 步骤 | 预期结果 |
|---|---|---|
| K1 ★ | 组件运行中把 Codex 界面语言在中文和英文之间切换；如果组件没有立即跟随，再退出 Codex 并从程序坞重开 | 组件文案与 Codex 界面语言一致，没有中英混排。记录是立即跟随，还是重开后才跟随（QA-14） |
| K2 ★ | 英文界面下，在窄栏的 L / M / S / XS 档、收起的侧栏、四种样式和倒计时 / 截止时间两种模式下查看标签（Resets in、Flips in、Refill in、Full in、Resets at 等） | 所有英文标签都在侧栏宽度内，不截断、不溢出 |
| K3 | 系统语言设为英文后执行 A1、B3、H1 | 终端输出和对话框都是英文；点击英文按钮时行为正确（Restart Now 确实重启，Later 不退出） |
| K4 | 卡片 ⚙ 中切换到截止时间模式，分别看重置时间在今天、明天、本周其他日子的显示 | 中文为“明天 00:18 / 周五 00:27”，英文为“Tomorrow …/ Fri …”；英文跟随系统的 12/24 小时制，中文为 24 小时制 |

### L. 无障碍

| 编号 | 步骤 | 预期结果 |
|---|---|---|
| L1 ★ | 打开 VoiceOver（Cmd+F5），用 VO 键移到组件，用方向键在块之间移动；回车打开卡片，用 Tab 移到页签并切换，按 Esc 关闭 | 朗读完整的句子，例如“5-hour limit: 62% left, resets in 2h 14m”或“5 小时额度剩余 62%，…后重置”；整个组件是一个工具栏，方向键在块之间移动；Esc 后焦点回到原来的块；额度进入告急时只播报一次 |
| L2 | 不用鼠标，只用键盘完成 L1 的流程 | 焦点框清晰可见，所有操作都能完成，不拦截 Codex 自己的快捷键 |

### M. 隐私、配置与资源

| 编号 | 步骤 | 预期结果 |
|---|---|---|
| M1 | 正常使用一天后，查看日志：`grep -c "$HOME" ~/Library/Logs/sidequota.log`，再通读最近 100 行 | 计数为 0（路径都写成 `~`）；没有对话内容、窗口或对话标题、命令行参数 |
| M2 | 在 `~/.sidequota/config.json` 中加入 `"insights": {"enabled": false}`，退出 Codex 后从程序坞重开，打开统计页；再运行 `$SQ insights` | 统计页显示已关闭；命令输出 `"status": "disabled"` |
| M3 | 在配置中加入 `"today": false`，重开 Codex（QA-06 的修复） | 窄栏不再显示“今日”块，空间足够时停在 M 档 |
| M4 | 打开统计页 1 分钟后关闭，观察活动监视器中的后台进程 | 打开时约每 30 秒更新一次；关闭后 CPU 回到接近 0 |
| M5 | 会话文件超过 500 个的用户查看“今天” | 与当天实际使用相符；页脚标出“部分记录”时，“今天”和“近 7 天”仍应完整 |
| M6 | 从旧版升级后，用卸载输出或 Codex 开发者工具（如可用）检查 localStorage | 旧的 `chatgpt-usage-visualizer:*` 键已删除，`sidequota:*` 中保留原来的样式和时间偏好（QA-07 的修复） |
