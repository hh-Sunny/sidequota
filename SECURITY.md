# Security / 安全

**English** · [中文](#中文)

## English

### Reporting a vulnerability

Please report security problems **privately** through GitHub Security Advisories: open [github.com/hh-Sunny/sidequota/security/advisories/new](https://github.com/hh-Sunny/sidequota/security/advisories/new) (Security tab → "Report a vulnerability"). Do not open a public issue for them.

Include the SideQuota version (`sidequota --version`), your macOS version, the steps to reproduce and what an attacker could do. The maintainer will reply in the advisory, keep you informed while a fix is prepared, and credit you in the release notes unless you prefer otherwise.

**Supported versions**: the latest 1.x release. Versions published under the old name chatgpt-usage-visualizer (0.x) are not supported; upgrade with `npx -y sidequota@latest install`.

**Scope**: SideQuota's command, background helper, launcher, widget and install scripts. The debug-port exposure described below is a known, documented limitation; a report about it is in scope when SideQuota makes it worse than described here (for example a port reachable from the network, a port that stays open when it should not, or a way for a web page to reach it). Problems in Codex, Chromium, Electron or Node.js themselves should go to their vendors.

### Threat model

SideQuota shows its widget by connecting to Codex's **Chromium remote debugging port** (Chrome DevTools Protocol). This port is a powerful interface:

- **While the port is open, any process on this Mac, including processes of other user accounts on the same Mac, can connect to it, run scripts in Codex windows and act as you in Codex**: read conversations, use your signed-in session, and start tasks that Codex can run on your machine.
- Web pages in a browser are generally rejected by Chromium's origin check on debugger connections, but this does not stop local programs.
- The port is opened only when Codex is started through the SideQuota launcher (also by `sidequota start` and `sidequota relaunch`). It **stays open until Codex quits**, even if the background helper stops or you uninstall SideQuota (`uninstall` and the log say so).
- Opening the original app from `/Applications` starts Codex without a debug port.

### Mitigations

| Measure | Where in the code |
|---|---|
| Codex is started with `--remote-debugging-address=127.0.0.1`. | `src/launcher.js` (`debugArgs`) |
| The helper checks the real listening address with `lsof` and **refuses to inject** if the port listens on anything other than loopback (`[sidequota] port-nonloopback`). `doctor` shows the listening address. | `src/lifecycle.js`, `src/port.js`, `src/commands.js` |
| The port is chosen at random between 20000 and 39999 at install. This only avoids conflicts with tools that use 9222; **it is not a security boundary**, since local processes can scan ports. | `src/port.js` |
| The helper uses a port only if it belongs to Codex (it serves an `app://-/index.html` page); a different program on the port is never injected into. | `src/cdp.js` (`probeDebugPort`), `src/lifecycle.js` |
| It connects only to literal loopback WebSocket addresses on the configured port and refuses HTTP redirects. | `src/cdp.js` |
| The helper keeps no listening socket of its own; it binds 127.0.0.1 only for a moment to test that a port is free. It talks to `codex app-server` over pipes. | `src/port.js`, `src/appServer.js` |
| The page can call only two bindings, "refresh" and "open usage". Their payload is ignored, calls identified as coming from another frame or an isolated world are ignored (best effort), and refresh runs at most once per 10 seconds. | `src/cdp.js`, `src/commands.js` |
| Every debugger call has a timeout, so a frozen page cannot pile up work. | `src/cdp.js` |
| The widget runs in a Shadow DOM and writes data and translations as text only, never as HTML. | `src/widget.js` |
| SideQuota never modifies the Codex app bundle or `~/.codex`, and never reads credentials. | `src/install.js`, `src/launcher.js` |
| Old launchers, the old menu bar app and background processes are removed only after an exact bundle id, Label or command-line match; symbolic links are never followed; no broad `pkill`. | `src/ownership.js`, `src/lock.js`, `src/legacy.js` |
| `uninstall --purge` deletes old git clones only if git proves nothing would be lost. | `src/legacy.js` (`isDisposableClone`) |
| `update` accepts only the package named `sidequota` from the npm registry, or a fast-forward from the official HTTPS GitHub remote of a clean clone, and rolls back on failure. | `src/update.js` |

### What SideQuota cannot protect against

- Malicious software already running on your Mac, or other people with an account on it, while Codex runs with the debug port.
- Someone who knows or scans for the port number.
- A modified copy of SideQuota installed from an unofficial source. Install only from [GitHub](https://github.com/hh-Sunny/sidequota) or [npm](https://www.npmjs.com/package/sidequota). Release pages carry the npm tarball and a `.sha256` file; with both in one folder you can check them with `shasum -a 256 -c sidequota-<version>.tgz.sha256`.

### Recommendations

- **Do not use SideQuota on shared or managed Macs**, or on machines where untrusted software runs.
- To turn it off for a while, open the original app from `/Applications`: no debug port is opened.
- Quit Codex to close the port, for example after uninstalling.
- Check the port with `sidequota doctor`, or directly:

  ```bash
  lsof -nP -iTCP:"$(node -p 'require(process.env.HOME + "/.sidequota/config.json").debugPort')" -sTCP:LISTEN
  ```

  Only `127.0.0.1` or `[::1]` should appear.
- Keep SideQuota up to date with `sidequota update`.

---

## 中文

### 报告漏洞

请通过 GitHub Security Advisories **私下**报告安全问题：打开 [github.com/hh-Sunny/sidequota/security/advisories/new](https://github.com/hh-Sunny/sidequota/security/advisories/new)（Security 页签 → "Report a vulnerability"）。请不要为安全问题开公开 Issue。

请写明 SideQuota 版本（`sidequota --version`）、macOS 版本、复现步骤，以及攻击者能做到什么。维护者会在 advisory 中回复，修复期间同步进展；除非你另有要求，会在发布说明中致谢。

**支持的版本**：最新的 1.x 版本。以旧名称 chatgpt-usage-visualizer 发布的版本（0.x）不再支持，请用 `npx -y sidequota@latest install` 升级。

**范围**：SideQuota 的命令、后台进程、启动器、组件和安装脚本。下文所述的调试端口暴露是已知并已公开说明的限制；如果 SideQuota 让情况比这里描述的更糟（例如端口能从网络访问、端口在不该开启时仍开着、网页能连上端口），属于报告范围。Codex、Chromium、Electron 或 Node.js 本身的问题请报告给相应厂商。

### 威胁模型

SideQuota 通过 Codex 的 **Chromium 远程调试端口**（Chrome DevTools Protocol）显示组件。这个端口权限很大：

- **端口开启期间，这台 Mac 上的任何进程（包括同一台 Mac 上其他用户账户的进程）都可以连接它、在 Codex 窗口里执行脚本，并以你的身份操作 Codex**：读取对话、使用你已登录的会话、发起 Codex 能在你电脑上执行的任务。
- 浏览器里的网页一般会被 Chromium 对调试连接的来源（Origin）校验拒绝，但这挡不住本机程序。
- 只有通过 SideQuota 启动器打开 Codex 时（`sidequota start`、`sidequota relaunch` 也一样）端口才会开启，并且**一直开到 Codex 退出**，即使后台进程已停止或你已卸载 SideQuota（`uninstall` 和日志都会提示这一点）。
- 从 `/Applications` 打开原应用时，Codex 不带调试端口。

### 缓解措施

| 措施 | 代码位置 |
|---|---|
| Codex 以 `--remote-debugging-address=127.0.0.1` 启动。 | `src/launcher.js`（`debugArgs`） |
| 后台进程用 `lsof` 检查实际监听地址，只要监听在回环地址以外就**拒绝注入**（`[sidequota] port-nonloopback`）。`doctor` 会显示监听地址。 | `src/lifecycle.js`、`src/port.js`、`src/commands.js` |
| 安装时在 20000–39999 之间随机选择端口。这只是为了避免和使用 9222 的工具冲突，**不是安全边界**：本机进程可以扫描端口。 | `src/port.js` |
| 只有确认端口属于 Codex（存在 `app://-/index.html` 页面）时才使用；端口上是其他程序时绝不注入。 | `src/cdp.js`（`probeDebugPort`）、`src/lifecycle.js` |
| 只连接所配置端口上的字面量回环 WebSocket 地址，拒绝 HTTP 重定向。 | `src/cdp.js` |
| 后台进程自己不保留任何监听端口，只在确认端口空闲时在 127.0.0.1 上短暂绑定一下。它通过管道与 `codex app-server` 通信。 | `src/port.js`、`src/appServer.js` |
| 页面只能调用"刷新"和"打开统计"两个绑定。调用携带的内容会被忽略，能识别出来自其他 frame 或隔离环境的调用会被忽略（尽力而为），刷新最多每 10 秒一次。 | `src/cdp.js`、`src/commands.js` |
| 所有调试协议调用都有超时，卡住的页面不会让任务越积越多。 | `src/cdp.js` |
| 组件运行在 Shadow DOM 中，数据和译文只以纯文本写入，从不作为 HTML 写入。 | `src/widget.js` |
| SideQuota 从不修改 Codex 应用包或 `~/.codex`，也不读取凭证。 | `src/install.js`、`src/launcher.js` |
| 只有在 bundle id、Label 或命令行完全匹配时才删除旧启动器、旧菜单栏程序或停止后台进程；从不跟随符号链接；不使用宽泛的 `pkill`。 | `src/ownership.js`、`src/lock.js`、`src/legacy.js` |
| `uninstall --purge` 只有在 git 证明不会丢失任何内容时才删除旧克隆目录。 | `src/legacy.js`（`isDisposableClone`） |
| `update` 只接受 npm registry 上名为 `sidequota` 的包，或在干净的克隆目录中从官方 HTTPS GitHub 远端快进更新，失败时回滚。 | `src/update.js` |

### SideQuota 防不住什么

- Codex 带调试端口运行期间，已经在你 Mac 上运行的恶意软件，或在这台 Mac 上有账户的其他人。
- 知道或扫描到端口号的人。
- 从非官方渠道安装的被篡改版本。请只从 [GitHub](https://github.com/hh-Sunny/sidequota) 或 [npm](https://www.npmjs.com/package/sidequota) 安装。Release 页面附有 npm 包文件和 `.sha256` 文件；把两者放在同一目录，可以用 `shasum -a 256 -c sidequota-<版本号>.tgz.sha256` 校验。

### 使用建议

- **不要在共享电脑或受管设备上使用 SideQuota**，也不要在运行不可信软件的电脑上使用。
- 想临时关闭，就从 `/Applications` 打开原应用，这时不会开启调试端口。
- 退出 Codex 即可关闭端口，例如卸载之后。
- 用 `sidequota doctor` 检查端口，或直接运行：

  ```bash
  lsof -nP -iTCP:"$(node -p 'require(process.env.HOME + "/.sidequota/config.json").debugPort')" -sTCP:LISTEN
  ```

  结果里只应出现 `127.0.0.1` 或 `[::1]`。
- 用 `sidequota update` 保持最新版本。
