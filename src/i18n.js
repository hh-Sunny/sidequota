// Node-side strings (CLI output, dialogs, notifications, launcher alert). The widget has its
// own table in src/widgetStrings.js. Locale order: --lang > config "locale" > macOS preferred
// language; zh* -> zh-CN, everything else -> en. Missing keys fall back to en.
// Machine-readable lines (INSTALL_RESULT=..., NEEDS_RELAUNCH=..., [sidequota] markers) are never translated.
import { spawnSync } from 'node:child_process';

export const LOCALES = ['zh-CN', 'en'];

export const STRINGS = {
  'zh-CN': {
    'window.generic': '额度',
    'window.week': '每周',
    'window.days': '{n} 天',
    'window.hours': '{n} 小时',
    'window.minutes': '{n} 分钟',

    'cli.help': `SideQuota {version}（非官方，与 OpenAI 无关）—— 在 Codex 侧栏空白处显示 5 小时与每周额度

用法：sidequota <命令> [选项]

命令：
  install              安装：复制运行文件到 ~/.sidequota/runtime，在 ~/Applications 生成启动器
                         --dock / --no-dock 是否替换程序坞中的原图标（交互安装时会询问）
                         --relaunch 15 秒后通过启动器重新打开 Codex（--relaunch-delay 秒数）
                         --launcher-name 启动器名称  --plain-icon 不给启动器图标加角标
                         --reveal 在访达中显示启动器  --yes 跳过确认（不代表同意修改程序坞）
  uninstall            停止组件、还原程序坞、删除启动器（--purge 同时删除配置、日志和旧版残留）
  update               更新到最新版本，只重启后台进程，不重启 Codex（--check 只检查）
  doctor               检查运行环境、数据源、调试端口和挂载状态
  insights             输出本机用量统计 JSON（不联网）
  start                在终端前台运行组件（按 Ctrl+C 停止）
  relaunch             稍后通过启动器重新打开 Codex（--delay 秒数，默认 15）
  --version, -v        显示版本号

选项：
  --app <名称>         指定应用名，例如 --app Codex
  --port <端口>        调试端口（1024–65535）；默认在安装时随机选择并写入配置
  --codex-bin <路径>   指定 codex 可执行文件
  --lang <zh-CN|en>    输出语言（默认跟随配置或系统）
  --debug              输出详细日志`,
    'cli.error': '错误：{message}',
    'cli.windowLeft': '{label}剩余 {pct}%',
    'cli.listSep': '，',
    'cli.noWindows': '无窗口数据',
    'cli.relaunchScheduled': '将在 {sec} 秒后通过启动器打开 Codex。如果 Codex 正以普通方式运行，会先弹窗询问是否重启，不会直接退出',
    'cli.confirmRestart': '需要重启 {app} 以开启调试端口，正在运行的任务会被中断。{detail}现在重启？',

    'err.optionValue': '选项 --{name} 缺少取值',
    'err.unknownCommand': '未知命令：{name}（运行 sidequota help 查看可用命令）',
    'err.port': '端口无效：{value}（需要 1024–65535 之间的整数）',
    'err.delay': '--{name} 无效：{value}（需要 0–300 之间的整数秒）',
    'err.lang': '语言无效：{value}（可选 auto、zh-CN、en）',
    'err.launcherName': '启动器名称无效：{value}（不能包含 / \\ : 等路径字符）',
    'err.launcherIsApp': '{path} 是原应用本身，请用 --launcher-name 换一个启动器名称',
    'err.launcherExists': '{path} 已存在且不是本工具生成的，请用 --launcher-name 换一个名称',
    'err.noApp': '找不到 Codex 应用（尝试过：{names}）。可用 --app "应用名" 指定',
    'err.noLauncher': '没有找到启动器，请先运行 sidequota install',
    'err.cancelled': '已取消。也可以先手动退出 Codex 再运行本命令。',
    'err.quitTimeout': '{app} 未能在 20 秒内退出，请手动退出后重试',
    'err.portForeign': '调试端口 {port} 被其他程序占用，且它不是 Codex。请换一个端口',
    'err.portTaken': '调试端口 {port} 在启动 Codex 时被其他程序占用。已换用新端口，请退出 Codex 后从启动器重新打开',
    'err.portNotOpen': '调试端口 {port} 没有打开。这个版本的 Codex 可能禁用了调试端口',
    'err.nonLoopback': '调试端口 {port} 监听在非回环地址上，可能被局域网访问。为安全起见不注入组件，请退出 Codex 后从启动器重新打开',

    'busy.recentWrite': '{sec} 秒前有会话写入',
    'busy.unknown': '无法确认进程状态，请手动确认任务已结束',
    'busy.command': '正在运行命令：{command}',

    'dlg.title': 'SideQuota',
    'dlg.later': '稍后手动重启',
    'dlg.restartNow': '立即重启',
    'dlg.waitIdle': '任务完成后确认重启',
    'dlg.restart': '显示额度组件需要重启 {app}，这会中断正在运行的任务。\n\n{detail}请确认所有任务已结束后再重启。',
    'dlg.busyDetail': '检测到可能仍有任务（{reason}）。',
    'dlg.idleDetail': '暂未检测到任务，但启发式检测不能保证空闲。',
    'dlg.ready': '暂未检测到活动任务。请确认 {app} 中的任务已结束；重启仍会中断新开始的任务。',
    'dlg.waitTimeout': '已等待 30 分钟，{app} 仍显示有进程在运行（{names}）。如果这些是常驻服务，可以确认后重启，或在配置 busy.ignoreCommands 中忽略它们。',

    'notify.waiting': '正在等待 {app} 的任务结束，之后将请你确认重启',
    'notify.reopened': '{app} 已以普通方式重新打开，额度组件已停止。退出后从程序坞重新打开即可显示',
    'notify.startFailed': '额度组件未能启动：{reason}',

    'launcher.broken.title': 'SideQuota 启动器需要修复',
    'launcher.broken.body': '找不到 Node.js 22+ 或 SideQuota 运行文件。Codex 将以普通方式打开。修复：在终端运行 {command}',

    'log.mountMissing': '找不到挂载点，Codex 界面可能已更新。可运行 sidequota update，或检查配置中的 mount.anchorSelectors',
    'log.alreadyRunning': '组件已在运行，无需重复启动',
    'log.notRestarted': '暂不重启，组件未启动',
    'log.notAttached': 'Codex 未以调试模式运行，后台进程不接管（下次从启动器打开时生效）',
    'log.noCodexBin': '没有找到 codex 可执行文件，将只使用会话记录作为数据源（数据可能不是最新）',
    'log.noSessionsDir': '会话目录 {dir} 尚不存在，创建后会自动开始监听',
    'log.reopened': 'Codex 已以普通方式重新打开，组件停止；从程序坞重新打开即可显示',
    'log.portStillOpen': '调试端口会保持开启，直到 Codex 退出；退出 Codex 即可关闭',
    'log.runningWithApp': '组件已运行，将随 Codex 一起退出',
    'log.runningForeground': '组件已运行，按 Ctrl+C 停止并移除组件',

    'inst.unsupportedOs': '仅支持 macOS',
    'inst.needNode': '需要 Node.js {min} 或更高版本（当前 {version}）',
    'inst.app': '应用：{path}',
    'inst.risk': `安全说明（请阅读）：
  · SideQuota 通过 Codex 的调试端口注入组件。端口开启期间，本机任何进程（包括其他用户账户的进程）
    都能连接它、在 Codex 窗口中执行脚本并以你的身份操作 Codex。
  · 缓解措施：只监听 127.0.0.1；端口随机（仅用于避免冲突，不是安全措施）；只在从启动器打开时开启；退出 Codex 即关闭。
  · 共享电脑或受管设备请勿使用。想临时关闭，从"应用程序"文件夹打开原应用即可。
  · 非官方工具，与 OpenAI 无关，可能违反使用条款，请自行评估。`,
    'inst.riskConfirm': '已了解以上风险，继续安装？',
    'inst.cancelled': '已取消安装，没有做任何修改',
    'inst.legacyConfigInvalid': '旧配置 {path} 无法解析，未迁移（原文件保留）',
    'inst.runtime': '运行文件已复制到 {path}',
    'inst.port': '调试端口：{port}（只监听 127.0.0.1；可在配置中修改，无需重装）',
    'inst.node': 'Node.js：{path}',
    'inst.nodeVersioned': '这个 Node 路径带版本号（nvm / fnm / volta 等），升级或切换版本后启动器会自动改找 Homebrew 或登录 shell 中的 node',
    'inst.launcher': '启动器"{name}"：{path}',
    'inst.iconBadge': '图标：原应用图标加额度角标（--plain-icon 可去掉）',
    'inst.iconPlain': '图标：沿用原应用图标',
    'inst.iconNone': '图标：未能读取原应用图标，使用默认图标',
    'inst.dockSkipped': '未修改程序坞（--no-dock）',
    'inst.dockManual': '未修改程序坞。可以把 {path} 拖到程序坞，以后从那里打开 Codex',
    'inst.dockStaleTile': '旧启动器已被替换；如果程序坞里还有旧图标，请把它拖出并换成新启动器',
    'inst.dockAsk': '把程序坞中的 {app} 图标替换为启动器"{launcher}"？原设置会自动备份，卸载时还原',
    'inst.dockAskAdd': '程序坞里没有原应用图标，是否把启动器"{launcher}"添加到程序坞？',
    'inst.dock.replaced': '程序坞：已把原图标替换为启动器"{launcher}"（原设置已备份）',
    'inst.dock.added': '程序坞：已添加启动器"{launcher}"',
    'inst.dock.exists': '程序坞：启动器已在程序坞中',
    'inst.dock.missing': '程序坞里没有原应用图标，未添加。需要时可把 {path} 拖到程序坞',
    'inst.dockFailed': '程序坞修改失败（{reason}），请手动把启动器拖到程序坞',
    'inst.privacy': '用量统计会在本机读取 Codex 会话日志（只提取 Token 数、模型名和时间，不保存、不上传）。关闭方法：在配置中设置 "insights": { "enabled": false }',
    'inst.leftovers': '以下旧版本文件未自动删除，确认新版正常后可以删除（或运行 sidequota uninstall --purge）：',
    'inst.attached': 'Codex 正以调试模式运行（端口 {port}），后台进程已接管，无需重启',
    'inst.portNextLaunch': '下次从启动器打开 Codex 时改用端口 {port}',
    'inst.needsRelaunch': '{app} 正在以普通方式运行：退出后从启动器重新打开，组件才会出现',
    'inst.openFromLauncher': '以后从启动器"{launcher}"打开 Codex，侧栏就会显示额度组件',
    'inst.logPath': '日志：{path}',

    'uninst.stopped': '已停止后台进程（{count} 个）',
    'uninst.storageCleared': '已从 Codex 页面移除组件和 sidequota: 偏好',
    'uninst.storageKept': '未连接到 Codex：页面中会留下两个无害的 sidequota: 偏好键（样式、时间显示）',
    'uninst.dock.restored': '程序坞已还原为原应用',
    'uninst.dock.removed': '原应用已不存在，已从程序坞移除启动器',
    'uninst.launcherRemoved': '已删除启动器 {path}',
    'uninst.menubarRemoved': '已移除旧版本的菜单栏程序',
    'uninst.nothing': '没有正在运行的组件或已安装的启动器',
    'uninst.purged': '已删除 {path}',
    'uninst.purgeKept': '未删除 {path}（无法确认可以安全删除，请手动检查）',
    'uninst.kept': '保留了配置 {config} 和日志 {log}（--purge 可一并删除）',
    'uninst.portStillOpen': 'Codex 仍以调试模式运行（端口 {port}），退出 Codex 后调试端口才会关闭',
    'uninst.npmHint': '如需删除命令本身：npm rm -g sidequota',

    'upd.current': '当前版本 {version}（安装来源：{source}）',
    'upd.brew': '通过 Homebrew 安装：请运行 brew upgrade sidequota，然后运行 sidequota install',
    'upd.untrustedRemote': '仓库远端 {url} 不是官方 HTTPS 地址，拒绝更新',
    'upd.dirty': '仓库有未提交的修改，拒绝更新（没有做任何改动）',
    'upd.network': '无法获取最新版本，请检查网络。现有安装保持不变',
    'upd.badPackage': '下载的版本内容不完整，已放弃更新。现有安装保持不变',
    'upd.upToDate': '已是最新版本 {version}',
    'upd.available': '有新版本：{from} → {to}。运行 sidequota update 更新',
    'upd.nodeTooOld': '新版本需要 Node.js {range}，请先升级 Node。现有安装保持不变',
    'upd.diverged': '本地分支与远端分叉，无法快进更新',
    'upd.failed': '更新失败，已回滚：{reason}',
    'upd.restarted': '已重启后台进程，组件将以新版本重新出现（Codex 未重启）',
    'upd.done': '已更新：{from} → {to}',
    'upd.cliHint': '命令行本身请用 npm i -g sidequota@latest 更新',

    'doc.node': 'Node.js {version}（需要 22 或更高）：{path}',
    'doc.os': '系统：{platform}（仅支持 macOS）',
    'doc.app': '应用：{path}',
    'doc.noApp': '找不到应用（尝试过：{names}）。--app 填桌面端应用的名字，可用 ls /Applications 查看',
    'doc.codexBin': 'codex 可执行文件：{path}',
    'doc.noCodexBin': '找不到 codex 可执行文件（将退回使用会话记录）',
    'doc.appServerOk': 'app-server 额度读取成功：{summary}',
    'doc.appServerFail': 'app-server 额度读取失败：{reason}',
    'doc.sessions': '会话记录备用数据：{summary}',
    'doc.noSessions': '会话记录中没有找到额度数据（{dir}）',
    'doc.portUnassigned': '调试端口：尚未分配（运行 sidequota install）',
    'doc.port': '调试端口 {port}：{state}；归属：{owner}；监听地址：{addrs}；监听进程：{owners}',
    'doc.portOpen': '已开启',
    'doc.portClosed': '未开启（从启动器打开 Codex 时会自动开启）',
    'doc.portCodex': 'Codex',
    'doc.portForeign': '其他程序（不会注入）',
    'doc.unknown': '未知',
    'doc.nonLoopback': '调试端口监听在非回环地址上：组件不会注入。请退出 Codex 后从启动器重新打开',
    'doc.portTakeover': 'Codex 当前使用端口 {port}（配置为 {configured}），下次从启动器打开时改用配置端口',
    'doc.mounted': '挂载点：已找到，组件已显示',
    'doc.mountSpace': '挂载点：已找到，但组件未显示（可能空间不足）',
    'doc.mountMissing': '挂载点：未找到。Codex 界面可能已更新，请运行 sidequota update',
    'doc.noWidget': '页面中没有组件（后台进程可能未运行）',
    'doc.badSelectors': '挂载点配置中有 {count} 个无效的选择器（已跳过），请检查 mount.anchorSelectors',
    'doc.securityNote': '调试端口开启期间，本机任何进程都能控制 Codex；随机端口只用于避免冲突，不是安全措施。详见 SECURITY.md',
    'doc.backendRunning': '后台进程：运行中（PID {pid}）',
    'doc.backendStopped': '后台进程：未运行',
    'doc.notInstalled': '启动器：未安装',
    'doc.launcher': '启动器：{path}（版本 {version}）',
    'doc.launcherOutdated': '启动器版本过旧：{path}（{version}），请运行 sidequota install',
    'doc.launcherNode': '启动器首选的 Node：{path}',
    'doc.updateAvailable': '有新版本 {latest}，运行 sidequota update 更新',
    'doc.paths': '配置：{config}\n日志：{log}（日志不记录对话、标题或命令参数；主目录显示为 ~）',
  },

  en: {
    'window.generic': 'Limit',
    'window.week': 'Weekly',
    'window.days': '{n}-day',
    'window.hours': '{n}-hour',
    'window.minutes': '{n}-minute',

    'cli.help': `SideQuota {version} (unofficial, not affiliated with OpenAI): Codex 5-hour and weekly limits in the sidebar

Usage: sidequota <command> [options]

Commands:
  install              Copy the runtime to ~/.sidequota/runtime and create a launcher in ~/Applications
                         --dock / --no-dock  replace the app's Dock icon (asked when interactive)
                         --relaunch  reopen Codex through the launcher in 15 s (--relaunch-delay seconds)
                         --launcher-name <name>  --plain-icon  no badge on the launcher icon
                         --reveal  show the launcher in Finder  --yes  skip confirmations (not the Dock)
  uninstall            Stop the widget, restore the Dock, remove the launcher
                         (--purge also removes config, logs and old-version leftovers)
  update               Update to the latest version; restarts only the background process (--check: check only)
  doctor               Check environment, data sources, debug port and mount status
  insights             Print local usage statistics as JSON (offline)
  start                Run the widget in the foreground (Ctrl+C to stop)
  relaunch             Reopen Codex through the launcher later (--delay seconds, default 15)
  --version, -v        Print the version

Options:
  --app <name>         App name, e.g. --app Codex
  --port <port>        Debug port (1024-65535); by default chosen at install time and saved in the config
  --codex-bin <path>   Path to the codex executable
  --lang <zh-CN|en>    Output language (default: config or system)
  --debug              Verbose logging`,
    'cli.error': 'Error: {message}',
    'cli.windowLeft': '{label}: {pct}% left',
    'cli.listSep': ', ',
    'cli.noWindows': 'no limit windows',
    'cli.relaunchScheduled': 'Codex will open through the launcher in {sec} s. If it is already running normally, a dialog asks before restarting it; it is never quit without asking',
    'cli.confirmRestart': '{app} must restart to open the debug port; running tasks will be interrupted. {detail}Restart now?',

    'err.optionValue': 'Option --{name} needs a value',
    'err.unknownCommand': 'Unknown command: {name} (run sidequota help to see the commands)',
    'err.port': 'Invalid port: {value} (an integer from 1024 to 65535)',
    'err.delay': 'Invalid --{name}: {value} (whole seconds from 0 to 300)',
    'err.lang': 'Invalid language: {value} (auto, zh-CN or en)',
    'err.launcherName': 'Invalid launcher name: {value} (no / \\ : or other path characters)',
    'err.launcherIsApp': '{path} is the app itself; choose another name with --launcher-name',
    'err.launcherExists': '{path} exists and was not created by this tool; choose another name with --launcher-name',
    'err.noApp': 'Codex app not found (tried: {names}). Use --app "App Name"',
    'err.noLauncher': 'No launcher found. Run sidequota install first',
    'err.cancelled': 'Cancelled. You can also quit Codex yourself and run this command again.',
    'err.quitTimeout': '{app} did not quit within 20 s. Quit it yourself and try again',
    'err.portForeign': 'Debug port {port} is used by another program that is not Codex. Choose another port',
    'err.portTaken': 'Debug port {port} was taken by another program while Codex started. A new port was saved; quit Codex and reopen it from the launcher',
    'err.portNotOpen': 'Debug port {port} did not open. This Codex version may have disabled the debug port',
    'err.nonLoopback': 'Debug port {port} listens on a non-loopback address and may be reachable from the network. The widget is not injected; quit Codex and reopen it from the launcher',

    'busy.recentWrite': 'a session was written {sec} s ago',
    'busy.unknown': 'process state unknown; please make sure tasks have finished',
    'busy.command': 'running command: {command}',

    'dlg.title': 'SideQuota',
    'dlg.later': 'Later',
    'dlg.restartNow': 'Restart Now',
    'dlg.waitIdle': 'Ask When Tasks Finish',
    'dlg.restart': 'Showing the limit widget requires restarting {app}, which interrupts running tasks.\n\n{detail}Restart only after all tasks have finished.',
    'dlg.busyDetail': 'Tasks may still be running ({reason}). ',
    'dlg.idleDetail': 'No task detected, but the check is a heuristic and cannot guarantee it. ',
    'dlg.ready': 'No active task detected. Make sure tasks in {app} have finished; restarting still interrupts anything that just started.',
    'dlg.waitTimeout': 'Waited 30 minutes and {app} still shows running processes ({names}). If these are long-running services you can restart now, or ignore them with busy.ignoreCommands in the config.',

    'notify.waiting': 'Waiting for {app} tasks to finish; you will be asked to confirm the restart',
    'notify.reopened': '{app} was reopened normally and the limit widget stopped. Quit and reopen it from the Dock to show it',
    'notify.startFailed': 'The limit widget could not start: {reason}',

    'launcher.broken.title': 'SideQuota launcher needs repair',
    'launcher.broken.body': 'Node.js 22+ or the SideQuota runtime was not found. Codex opens normally. To fix, run in Terminal: {command}',

    'log.mountMissing': 'Mount point not found; the Codex UI may have changed. Run sidequota update or check mount.anchorSelectors in the config',
    'log.alreadyRunning': 'Already running',
    'log.notRestarted': 'Not restarting; the widget was not started',
    'log.notAttached': 'Codex is not running in debug mode; not attaching (takes effect next time it opens from the launcher)',
    'log.noCodexBin': 'codex executable not found; using session logs only (data may lag)',
    'log.noSessionsDir': 'Sessions folder {dir} does not exist yet; it will be watched once created',
    'log.reopened': 'Codex was reopened normally; the widget stopped. Reopen it from the Dock to show the widget',
    'log.portStillOpen': 'The debug port stays open until Codex quits; quit Codex to close it',
    'log.runningWithApp': 'widget running; exits together with Codex',
    'log.runningForeground': 'widget running; press Ctrl+C to stop and remove it',

    'inst.unsupportedOs': 'macOS only',
    'inst.needNode': 'Node.js {min} or newer is required (found {version})',
    'inst.app': 'App: {path}',
    'inst.risk': `Security notice (please read):
  · SideQuota injects its widget through Codex's debug port. While the port is open, any process on this Mac
    (including processes of other user accounts) can connect, run scripts in Codex windows and act as you in Codex.
  · Mitigations: listens on 127.0.0.1 only; random port (avoids conflicts only, not a security measure);
    open only when Codex starts from the launcher; closes when Codex quits.
  · Do not use it on shared or managed Macs. To turn it off for a while, open the original app from Applications.
  · Unofficial and not affiliated with OpenAI; it may violate the terms of use. Evaluate the risk yourself.`,
    'inst.riskConfirm': 'I understand the risks. Continue?',
    'inst.cancelled': 'Installation cancelled; nothing was changed',
    'inst.legacyConfigInvalid': 'Old config {path} could not be parsed and was not migrated (the file is kept)',
    'inst.runtime': 'Runtime copied to {path}',
    'inst.port': 'Debug port: {port} (127.0.0.1 only; change it in the config without reinstalling)',
    'inst.node': 'Node.js: {path}',
    'inst.nodeVersioned': 'This Node path contains a version (nvm / fnm / volta ...). After upgrades the launcher falls back to Homebrew or your login shell',
    'inst.launcher': 'Launcher "{name}": {path}',
    'inst.iconBadge': 'Icon: the app icon with a limit badge (--plain-icon removes it)',
    'inst.iconPlain': 'Icon: the app icon',
    'inst.iconNone': 'Icon: the app icon could not be read; using the default icon',
    'inst.dockSkipped': 'Dock not changed (--no-dock)',
    'inst.dockManual': 'Dock not changed. Drag {path} to the Dock and open Codex from there',
    'inst.dockStaleTile': 'The old launcher was replaced; if the Dock still shows its icon, replace it with the new launcher',
    'inst.dockAsk': 'Replace the {app} icon in the Dock with the launcher "{launcher}"? Your Dock is backed up and restored on uninstall',
    'inst.dockAskAdd': 'The app is not in the Dock. Add the launcher "{launcher}" to the Dock?',
    'inst.dock.replaced': 'Dock: replaced the app icon with the launcher "{launcher}" (backup saved)',
    'inst.dock.added': 'Dock: added the launcher "{launcher}"',
    'inst.dock.exists': 'Dock: the launcher is already there',
    'inst.dock.missing': 'The app is not in the Dock; nothing added. Drag {path} to the Dock if you like',
    'inst.dockFailed': 'Could not change the Dock ({reason}); drag the launcher to the Dock yourself',
    'inst.privacy': 'Usage statistics read Codex session logs on this Mac (token counts, model names and times only; nothing is stored or uploaded). To turn off: set "insights": { "enabled": false } in the config',
    'inst.leftovers': 'Files from older versions were kept; delete them once the new version works (or run sidequota uninstall --purge):',
    'inst.attached': 'Codex is running in debug mode (port {port}); the background process took over without a restart',
    'inst.portNextLaunch': 'Port {port} will be used the next time Codex opens from the launcher',
    'inst.needsRelaunch': '{app} is running normally: quit it and reopen it from the launcher to show the widget',
    'inst.openFromLauncher': 'Open Codex from the launcher "{launcher}" to show the widget in the sidebar',
    'inst.logPath': 'Log: {path}',

    'uninst.stopped': 'Stopped background processes ({count})',
    'uninst.storageCleared': 'Removed the widget and sidequota: preferences from Codex',
    'uninst.storageKept': 'Not connected to Codex: two harmless sidequota: preference keys (style, time display) remain in the page',
    'uninst.dock.restored': 'Dock restored to the original app',
    'uninst.dock.removed': 'The original app no longer exists; removed the launcher from the Dock',
    'uninst.launcherRemoved': 'Removed launcher {path}',
    'uninst.menubarRemoved': 'Removed the old menubar app',
    'uninst.nothing': 'No running widget or installed launcher found',
    'uninst.purged': 'Deleted {path}',
    'uninst.purgeKept': 'Kept {path} (could not verify it is safe to delete; please check it yourself)',
    'uninst.kept': 'Kept config {config} and log {log} (--purge deletes them)',
    'uninst.portStillOpen': 'Codex is still running in debug mode (port {port}); the debug port closes when Codex quits',
    'uninst.npmHint': 'To remove the command itself: npm rm -g sidequota',

    'upd.current': 'Current version {version} (installed via {source})',
    'upd.brew': 'Installed with Homebrew: run brew upgrade sidequota, then sidequota install',
    'upd.untrustedRemote': 'Remote {url} is not the official HTTPS repository; update refused',
    'upd.dirty': 'The repository has uncommitted changes; update refused (nothing changed)',
    'upd.network': 'Could not fetch the latest version; check the network. The current install is unchanged',
    'upd.badPackage': 'The downloaded package is incomplete; update abandoned. The current install is unchanged',
    'upd.upToDate': 'Already up to date ({version})',
    'upd.available': 'Update available: {from} -> {to}. Run sidequota update',
    'upd.nodeTooOld': 'The new version needs Node.js {range}; upgrade Node first. The current install is unchanged',
    'upd.diverged': 'The local branch has diverged from the remote; cannot fast-forward',
    'upd.failed': 'Update failed and was rolled back: {reason}',
    'upd.restarted': 'Restarted the background process; the widget reappears with the new version (Codex was not restarted)',
    'upd.done': 'Updated: {from} -> {to}',
    'upd.cliHint': 'Update the command itself with npm i -g sidequota@latest',

    'doc.node': 'Node.js {version} (22 or newer required): {path}',
    'doc.os': 'System: {platform} (macOS only)',
    'doc.app': 'App: {path}',
    'doc.noApp': 'App not found (tried: {names}). Pass the desktop app name with --app; see ls /Applications',
    'doc.codexBin': 'codex executable: {path}',
    'doc.noCodexBin': 'codex executable not found (falls back to session logs)',
    'doc.appServerOk': 'app-server read limits: {summary}',
    'doc.appServerFail': 'app-server read failed: {reason}',
    'doc.sessions': 'Session log fallback: {summary}',
    'doc.noSessions': 'No limit data in session logs ({dir})',
    'doc.portUnassigned': 'Debug port: not assigned yet (run sidequota install)',
    'doc.port': 'Debug port {port}: {state}; owner: {owner}; listening on: {addrs}; process: {owners}',
    'doc.portOpen': 'open',
    'doc.portClosed': 'closed (opens when Codex starts from the launcher)',
    'doc.portCodex': 'Codex',
    'doc.portForeign': 'another program (not injected)',
    'doc.unknown': 'unknown',
    'doc.nonLoopback': 'The debug port listens on a non-loopback address: the widget is not injected. Quit Codex and reopen it from the launcher',
    'doc.portTakeover': 'Codex currently uses port {port} (config: {configured}); the configured port is used next time it opens from the launcher',
    'doc.mounted': 'Mount point: found, widget shown',
    'doc.mountSpace': 'Mount point: found, but the widget is hidden (possibly not enough space)',
    'doc.mountMissing': 'Mount point: not found. The Codex UI may have changed; run sidequota update',
    'doc.noWidget': 'No widget in the page (the background process may not be running)',
    'doc.badSelectors': '{count} invalid selector(s) in mount.anchorSelectors were skipped; please check the config',
    'doc.securityNote': 'While the debug port is open any local process can control Codex; the random port only avoids conflicts and is not a security measure. See SECURITY.md',
    'doc.backendRunning': 'Background process: running (PID {pid})',
    'doc.backendStopped': 'Background process: not running',
    'doc.notInstalled': 'Launcher: not installed',
    'doc.launcher': 'Launcher: {path} (version {version})',
    'doc.launcherOutdated': 'Launcher is outdated: {path} ({version}); run sidequota install',
    'doc.launcherNode': 'Launcher prefers Node at: {path}',
    'doc.updateAvailable': 'Version {latest} is available; run sidequota update',
    'doc.paths': 'Config: {config}\nLog: {log} (no conversations, titles or command arguments are logged; home shows as ~)',
  },
};

// 'auto' / unknown -> null; zh* -> zh-CN; any other language tag -> en.
export function normalizeLocale(value) {
  if (typeof value !== 'string') return null;
  const s = value.trim().replace(/_/g, '-').toLowerCase();
  if (!s || s === 'auto') return null;
  if (s === 'zh' || s.startsWith('zh-')) return 'zh-CN';
  return /^[a-z]{2,3}(?:-|$)/.test(s) ? 'en' : null;
}

let systemCache;
// macOS preferred language (System Settings > Language & Region), then the environment.
export function systemLocale({ run = spawnSync, env = process.env, cache = true } = {}) {
  if (cache && systemCache !== undefined) return systemCache;
  let found = null;
  try {
    const r = run('/usr/bin/defaults', ['read', '-g', 'AppleLanguages'], { encoding: 'utf8', timeout: 2000 });
    if (!r.error && r.status === 0) {
      const m = String(r.stdout || '').match(/\(\s*"?([A-Za-z]{2,3}(?:[-_][A-Za-z0-9]+)*)"?/);
      if (m) found = normalizeLocale(m[1]);
    }
  } catch {}
  if (!found) found = normalizeLocale((env.LC_ALL || env.LC_MESSAGES || env.LANG || '').split('.')[0]);
  const result = found || 'en';
  if (cache) systemCache = result;
  return result;
}

export function resolveLocale({ cli, config, system = systemLocale } = {}) {
  return normalizeLocale(cli) || normalizeLocale(config) || normalizeLocale(system()) || 'en';
}

let current = null;
export function setLocale(locale) { current = normalizeLocale(locale) || 'en'; return current; }
export function getLocale() { if (!current) current = resolveLocale(); return current; }

export function t(key, vars = {}, locale) {
  const loc = normalizeLocale(locale) || getLocale();
  const template = STRINGS[loc]?.[key] ?? STRINGS.en[key] ?? key;
  return template.replace(/\{(\w+)\}/g, (m, name) => (Object.hasOwn(vars, name) ? String(vars[name]) : m));
}
