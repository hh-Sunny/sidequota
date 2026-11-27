# SideQuota for Codex

**English** | [简体中文](README.zh-CN.md)

[![npm](https://img.shields.io/npm/v/sidequota?color=3d6b4f)](https://www.npmjs.com/package/sidequota) [![test](https://github.com/hh-Sunny/sidequota/actions/workflows/test.yml/badge.svg)](https://github.com/hh-Sunny/sidequota/actions/workflows/test.yml) [![license: MIT](https://img.shields.io/badge/license-MIT-3d6b4f)](LICENSE) ![macOS](https://img.shields.io/badge/platform-macOS-555) ![unofficial](https://img.shields.io/badge/unofficial-not%20affiliated%20with%20OpenAI-888)

**Your Codex limits, right in the sidebar's empty space.**

SideQuota is a small macOS helper for the Codex desktop app (Codex.app or ChatGPT.app). It turns the empty middle of Codex's left icon rail into a dashboard of your remaining **5-hour** and **weekly** limits, their reset times and today's token count, so you can see them without leaving your work. No menu bar icon, no extra window.

> [!WARNING]
> **Unofficial. Not affiliated with or endorsed by OpenAI.** SideQuota injects its widget into the Codex window through Chromium's remote debugging port. That is an unofficial modification of the official client and may violate OpenAI's terms of use; evaluate the risk yourself. **While the debug port is open, any program on this Mac can control Codex** (see [Security](#security)). The widget may stop working when Codex changes its interface.

| | |
|---|---|
| **What it is** | A widget in Codex's left sidebar showing how much of each limit is left and when it resets. Click it for details and local usage statistics. |
| **Where it installs** | `~/.sidequota/` (runtime copy, config, state), a launcher app in `~/Applications`, a log at `~/Library/Logs/sidequota.log`, and, only if you agree, your Dock. Codex itself and `~/.codex` are never modified. |
| **Risks** | The debug port lets local programs control Codex while it is open; unofficial use of the client; may break after Codex updates. |
| **Your data** | Stays on your Mac. No telemetry. The only network access is Codex's own `codex app-server`, plus the npm registry when you run `sidequota update` or turn on update checks. |

<p align="center">
  <img src="docs/images/readme-hero.gif" width="560" alt="Animation of a simplified Codex window: as the window height shrinks from 790 to 565 px, the widget in the left icon rail steps down from Full (5-hour 72%, weekly 46%, today 1.2M tokens) to Standard, Compact and a single dual ring, and the rail never scrolls. Sample data.">
</p>
<p align="center"><a href="https://hh-sunny.github.io/sidequota/demo/"><b>▶ Try the live demo</b></a> (runs the real widget code with sample data; no install needed)</p>

## Contents

[Requirements](#requirements) · [Install](#install) · [Usage](#usage) · [Update](#update) · [Uninstall](#uninstall) · [Configuration](#configuration) · [Privacy](#privacy) · [Security](#security) · [Upgrading from chatgpt-usage-visualizer](#upgrading-from-chatgpt-usage-visualizer) · [FAQ](#faq) · [Official channels](#official-channels) · [Contributing](#contributing) · [Acknowledgements](#acknowledgements) · [License](#license)

## Requirements

- macOS with the Codex desktop app (`Codex.app` or `ChatGPT.app`) in `/Applications` or `~/Applications`.
- Node.js 22 or newer (`node -v`). Without it: `brew install node`, or the installer from [nodejs.org](https://nodejs.org).

## Install

### Ask your AI assistant (recommended)

Send this to an AI coding assistant that can run terminal commands (Codex, Claude Code, ...):

```text
Please install SideQuota (a usage dashboard for the Codex sidebar) on my Mac: read AGENTS.md in https://github.com/hh-Sunny/sidequota and follow its steps exactly. Do not read any credential files.
```

[AGENTS.md](AGENTS.md) tells the assistant to explain the debug-port risk first, ask before changing your Dock, report back, and only then restart Codex as its very last step.

### One command

```bash
npx -y sidequota@latest install
```

Or install the command globally:

```bash
npm i -g sidequota
sidequota install
```

### From a git clone

```bash
git clone https://github.com/hh-Sunny/sidequota.git
cd sidequota
./install.sh
```

`install.sh` only finds Node.js 22+ and runs `sidequota install` with the options you pass. The clone can live anywhere and can be moved or deleted later: the runtime is copied to `~/.sidequota/runtime/`.

### What `install` does

1. Checks macOS and Node.js, and finds the app (`ChatGPT` or `Codex` in `/Applications`, `~/Applications`, or via Spotlight).
2. Prints the security notice. On the first install in a terminal you must confirm it (`--yes` skips the question).
3. Migrates an older installation, if any (see [Upgrading](#upgrading-from-chatgpt-usage-visualizer)).
4. Copies the runtime to `~/.sidequota/runtime/`.
5. Picks a free debug port between 20000 and 39999 and saves it as `debugPort` in `~/.sidequota/config.json` (an existing value is kept; `--port` overrides).
6. Records which Node.js to use and warns if the path belongs to a version manager (nvm, fnm, volta, ...).
7. Creates the launcher `~/Applications/<App> · SideQuota.app`, for example `Codex · SideQuota.app`, with the app's icon plus a small badge. A launcher from an earlier install is replaced in place and keeps its name.
8. **Dock**: in a terminal it asks whether to replace the app's Dock icon with the launcher (Enter = yes). Your Dock is backed up first and restored on uninstall. Without a terminal (for example when an AI assistant runs it), the Dock is changed only with `--dock`. `--yes` never implies `--dock`.
9. Explains that usage statistics read local session logs, and lists files of older versions that were kept.
10. If Codex is already running with a debug port, the background helper takes over without restarting it. If Codex is running normally, you need to quit it and reopen it from the launcher once.

The last lines are machine-readable: `NEEDS_RELAUNCH=yes|no` and `INSTALL_RESULT=ok|need_node|unsupported_os|no_app|cancelled|error`.

| Option | Meaning |
|---|---|
| `--dock` / `--no-dock` | Replace the app's Dock icon with the launcher / never touch the Dock |
| `--relaunch` | Reopen Codex through the launcher 15 s later (`--relaunch-delay <0-300>` seconds). If Codex is open, the launcher asks before restarting it |
| `--launcher-name <name>` | Launcher name (default `<App> · SideQuota`) |
| `--plain-icon` | Use the app's icon without the badge |
| `--reveal` | Show the launcher in Finder afterwards |
| `--yes` | Skip the risk confirmation (does not change the Dock) |
| `--port <1024-65535>` | Use this debug port instead of a random one |
| `--app <name>` / `--app-path <path>` | Choose the app, for example `--app Codex` |

Global options for every command: `--lang zh-CN|en` (output language), `--codex-bin <path>` (codex executable), `--debug` (verbose output).

## Usage

**Open Codex from the launcher**, not from the original app: click the Dock icon the installer set up, or open `~/Applications/Codex · SideQuota` (Spotlight shows it under that name). The launcher opens Codex with a debug port on 127.0.0.1 and starts a small background helper; there is no window and no terminal. When you quit Codex, the helper stops within seconds and the debug port closes. Clicking the launcher again only brings Codex to the front.

- **Codex already open normally?** The launcher shows a dialog. Restarting Codex interrupts running tasks, so the default is **Later**. If a task may still be running you can choose **Ask When Tasks Finish**: SideQuota waits (up to 30 minutes) until no task is detected and asks again. It never quits Codex without your click. A task counts as running when a session log was written in the last 30 seconds or a command is running under Codex. The check is a heuristic.
- **Opened the original app** (from Spotlight, a notification, a login item, or after a Codex auto-update)? Then there is no widget and no debug port. Quit Codex and open it from the launcher. If Codex opens at login, replace it with the launcher in System Settings → General → Login Items.

### The widget

- Each limit window the server reports (5-hour and weekly, or only one of them) shows the percentage left, a label and the time to reset. It turns amber below 25% and red below 10%, and always shows the number as well.
- When space is short (small window, collapsed sidebar), the widget steps down: a compact form, then only the window that will run out first, then a small status bar that appears only when something needs attention, and finally nothing. It never adds a scrollbar or pushes Codex's own buttons away.
- **Today's tokens** is shown under the limits when there is room. It is on by default; turn it off in ⚙ Settings.
- Click it (or press Enter or Space) to open the details card:
  - **Limits**: exact percentages, reset times, a pace hint, the data source, the last sync time and a refresh button.
  - **Usage**: token totals for today, 7 days, 30 days and everything scanned; a daily trend or heatmap; the top three models. Everything is computed on your Mac from Codex's session logs. It is an estimate of logged usage, not a bill.
  - **⚙ Settings**: icon style (ring, hourglass, coffee, battery), sidebar time (countdown or reset time), density (auto, detailed, compact), today's tokens, pace marker, and language (match Codex, 简体中文, English). These choices are stored in the Codex page under `sidequota:` keys.
- Language: the widget follows Codex's interface language; the command line follows your macOS language. Override with the `locale` setting or `--lang`.

### Where the numbers come from

- **Limits** come from Codex's own `codex app-server` (`account/rateLimits/read`), preferably the copy bundled inside the Codex app. Codex handles sign-in; SideQuota reads no credentials.
- They refresh at start, every 60 s while Codex is in front (5 min in the background), when Codex writes a session log (at most every 15 s), 3 s after a reset, when app-server pushes a change, and when you press refresh (at most every 10 s).
- **Fallback**: if no working `codex` executable is found, SideQuota reads the last limit snapshot from the tail of the newest session logs. The card then says "from session logs", and the numbers only change while you chat.
- Failed reads are retried with growing delays. After 10 minutes without new data the widget shows the data as possibly stale. If the background helper stops, the widget says so after 2 minutes.

### Commands

| Command | What it does |
|---|---|
| `sidequota install` | Install or reinstall (see above) |
| `sidequota uninstall [--purge]` | Remove SideQuota (see [Uninstall](#uninstall)) |
| `sidequota update [--check]` | Update to the latest version without restarting Codex |
| `sidequota doctor` | Check Node.js, the app, app-server, session logs, the debug port (number, open, listening address, owner), the mount point, the helper and the launcher |
| `sidequota insights` | Print the local usage statistics as JSON (no network) |
| `sidequota start` | Run the widget in the foreground (Ctrl+C stops it). If Codex is running without a debug port, it asks before restarting Codex |
| `sidequota relaunch [--delay <0-300>]` | Reopen Codex through the launcher after 15 s (or the given delay) |
| `sidequota --version` / `-v` | Print the version |
| `sidequota help` | Show help |

If you installed with `npx`, run commands as `npx -y sidequota@latest <command>`. After any install, `node ~/.sidequota/runtime/bin/sidequota.js <command>` also works without a download.

## Update

```bash
sidequota update            # or: npx -y sidequota@latest update
sidequota update --check    # only check
```

`update` downloads the latest release from npm, replaces `~/.sidequota/runtime/` and regenerates the launcher in place (same name and path, so the Dock is not touched). Then it restarts only the background helper; **Codex is not restarted** and the widget reappears with the new version. If anything fails, the previous runtime and launcher are restored. The last line is `UPDATE_RESULT=updated|up_to_date|available|refused|network_error|failed|manual`. With a global npm install, also update the command itself: `npm i -g sidequota@latest`.

In a git clone, run `node bin/sidequota.js update`: it fetches the official `origin` (`https://github.com/hh-Sunny/sidequota`) and fast-forwards. It refuses if the remote is different or the clone has local changes.

SideQuota does not check for updates by itself. Set `"updateCheck": "daily"` or `"weekly"` in the config to let the background helper ask the npm registry at most once per period when it starts. A newer version is then reported in the log (`[sidequota] update-available`) and by `sidequota doctor`. Nothing is installed automatically.

## Uninstall

```bash
sidequota uninstall         # or: npx -y sidequota@latest uninstall, or ./uninstall.sh in a clone
npm rm -g sidequota         # only if you installed the command globally
```

`uninstall`:

- stops the background helper (only processes whose command line is SideQuota's own, current or older name);
- if Codex is reachable on its debug port, removes the widget and the `sidequota:` preferences from the page; otherwise those few harmless preference keys stay in Codex's storage;
- restores the Dock (from the backup taken before the first change, if there is one);
- deletes launchers in `~/Applications` that carry SideQuota's bundle id (or an older version's), and the old menu bar app of earlier versions;
- keeps `~/.sidequota/` (config, runtime copy, Dock backup) and the log.

The debug port stays open until Codex quits. Quit Codex and open the original app to close it.

`sidequota uninstall --purge` additionally deletes `~/.sidequota/`, `~/Library/Logs/sidequota.log` (and `.1`), and the files of older versions. Deletion is guarded:

- `~/.sidequota` is deleted only if it is a real folder (not a symbolic link); logs only if they are regular files.
- Old state folders (`~/.chatgpt-usage-visualizer/`, `~/.codex-usage-countdown/`): only the files those versions wrote (`config.json`, `run.pid`, `dock-backup.plist`) are deleted, and the folder only if it is then empty.
- Old git clones (`~/chatgpt-usage-visualizer`, `~/codex-usage-countdown`) are deleted only if their `package.json` names an old version **and** git confirms nothing would be lost: no uncommitted or untracked files, no commits or tags missing from a remote, no stashes. The folder the command runs from is never deleted. Anything that cannot be verified is kept and listed with `!`.
- Codex itself and `~/.codex` are never touched.

## Configuration

Settings live in `~/.sidequota/config.json`; write only the keys you want to change, everything else comes from [`config/default.json`](config/default.json). The background helper reads the file when it starts: quit Codex and reopen it from the launcher to apply changes. Commands read it every time. No reinstall is needed, not even for a new `debugPort`.

```json
{
  "style": "hourglass",
  "thresholds": { "warnRemainingPercent": 30, "dangerRemainingPercent": 10 },
  "insights": { "enabled": false }
}
```

| Key | Default | Meaning |
|---|---|---|
| `appNames` | `["ChatGPT", "Codex"]` | App names to look for, in order |
| `launcherName` | `null` | Launcher name used by `install` (`null`: keep the existing one, otherwise `<App> · SideQuota`) |
| `locale` | `"auto"` | `auto`, `zh-CN` or `en`, for the widget and the command line |
| `style` | `"ring"` | Default icon style: `ring`, `hourglass`, `coffee`, `battery` |
| `timeDisplay` | `"countdown"` | Default sidebar time: `countdown` or `deadline` (reset time) |
| `debugPort` | `"auto"` | Debug port; `install` replaces `auto` with a random free port in 20000–39999 |
| `updateCheck` | `"off"` | `off`, `daily` or `weekly` (see [Update](#update)) |
| `codexBin` | `null` | Path to the `codex` executable (`null`: bundled in the app, then `PATH`) |
| `sessionsDir` | `null` | Session logs folder (`null`: `~/.codex/sessions`, or `$CODEX_HOME/sessions`) |
| `pollFocusedSec` / `pollBackgroundSec` | `60` / `300` | Refresh interval while Codex is in front / in the background |
| `staleAfterSec` | `600` | Show data as possibly stale after this many seconds without an update |
| `thresholds.warnRemainingPercent` / `dangerRemainingPercent` | `25` / `10` | Amber / red below this percentage left |
| `busy.recentWriteSec` | `30` | A session log written this recently counts as a running task |
| `busy.pollSec` / `busy.maxWaitMin` | `5` / `30` | "Ask When Tasks Finish": check interval and maximum wait |
| `busy.ignoreCommands` | `[]` | Executable names that never count as a running task (for example a long-running local server) |
| `mount.anchorSelectors` | Usage button (`用量` / `Usage`) | CSS selectors of the element the widget mounts next to |
| `mount.levelsUp` / `mount.position` | `1` / `"before"` | Which ancestor of the anchor to mount next to, `before` or `after` it |
| `targetFilter` | `app://-/index.html` | Which Codex pages count as main windows (leave as is) |
| `insights.enabled` | `true` | `false` stops scanning session logs for token statistics |
| `insights.maxFiles` / `maxBytes` / `maxFileBytes` | `500` / 64 MiB / 4 MiB | Scan budget: newest files, total bytes, bytes read from the end of each file |
| `insights.minRefreshMs` | `30000` | Minimum time between two scans |
| `insights.pricing` | `{}` | Optional per-model rates in USD per million tokens (`inputPerMillion`, `cachedInputPerMillion`, `outputPerMillion`, optional `cacheWritePerMillion`) for an API-equivalent estimate. Not a bill |

Settings made in the widget's ⚙ page (style, sidebar time, density, today's tokens, pace marker, language) are stored in the Codex page and take precedence over `style` and `timeDisplay`.

## Privacy

Summary (details in [PRIVACY.md](PRIVACY.md)):

- **Reads**: Codex's session logs in `~/.codex/sessions` (limit fallback and usage statistics: token counts, model names and times are extracted in memory; nothing is stored or uploaded); the Codex app's bundle information and icon; the process list (to find Codex, its debug port and running tasks); listening sockets on the debug port; your Dock settings only when you allow a Dock change or uninstall. It never reads `~/.codex/auth.json` or any other credential.
- **Writes**: `~/.sidequota/` (config, runtime copy, state, Dock backup), `~/Library/Logs/sidequota.log`, the launcher in `~/Applications`, the Dock if you agree, and a few `sidequota:` preference keys in the Codex page.
- **Network**: SideQuota itself talks only to 127.0.0.1 (Codex's debug port). Codex's own `codex app-server` contacts OpenAI as Codex normally does. The npm registry is contacted only when you run `update` or enable `updateCheck`. No telemetry, no crash reports.
- **Logs** contain no window or conversation titles, prompts or command arguments, and show your home folder as `~`. Turn off usage statistics with `"insights": { "enabled": false }`.

## Security

Please read this before installing. Details and how to report a vulnerability: [SECURITY.md](SECURITY.md).

**Threat model.** SideQuota needs Codex's Chromium remote debugging port. While the port is open, **any process on this Mac, including processes of other user accounts, can connect to it, run scripts in Codex windows and act as you in Codex** (read conversations, use your signed-in session, start tasks). Web pages are generally rejected by Chromium's origin check on the debugger connection, but that does not stop local programs. The port is open only when Codex was started from the launcher (or by `sidequota start`/`relaunch`) and stays open until Codex quits, even if the helper stops or you uninstall.

**Mitigations.**

- Codex is started with `--remote-debugging-address=127.0.0.1`, and the helper checks the actual listening address with `lsof`: if the port listens on anything other than loopback, it refuses to inject (`[sidequota] port-nonloopback`).
- The port is random (20000–39999) to avoid conflicts with tools that use 9222. **This is not a security measure**: local processes can scan ports.
- The helper injects only if the port belongs to Codex (it serves an `app://-/index.html` page), and connects only to literal loopback addresses on that port.
- The helper keeps no listening port of its own (it binds a port on 127.0.0.1 only for a moment, to test that it is free). Its link to `codex app-server` uses pipes.
- The page can ask the helper for only two things, "refresh" and "open usage", with no arguments. Calls identified as coming from other frames are ignored, and refresh is limited to once per 10 seconds.
- The Codex app bundle is never modified. The launcher is a separate app in `~/Applications`.

**Recommendations.** Do not use SideQuota on shared or managed Macs. To turn it off for a while, open the original app from `/Applications`; no debug port is opened then. Quit Codex to close the port. `sidequota doctor` shows the port, whether it is open, and which address and process listen on it; you can also check with:

```bash
lsof -nP -iTCP:"$(node -p 'require(process.env.HOME + "/.sidequota/config.json").debugPort')" -sTCP:LISTEN
```

Only `127.0.0.1` or `[::1]` should appear. Install only from the [official channels](#official-channels): a modified copy could control Codex.

## Upgrading from chatgpt-usage-visualizer

SideQuota is the renamed continuation of `chatgpt-usage-visualizer` (and the earlier `codex-usage-countdown`). Run the new installer; Codex does not have to be closed:

```bash
npx -y sidequota@latest install
```

| | Before (0.7.x and earlier) | SideQuota 1.0 |
|---|---|---|
| Command | `node bin/chatgpt-usage.js <command>` inside the clone | `sidequota <command>` (or `npx -y sidequota@latest <command>`) |
| Install / uninstall script | `~/chatgpt-usage-visualizer/install.sh`, `uninstall.sh` | `sidequota install` / `sidequota uninstall` (`./install.sh` and `./uninstall.sh` in a new clone) |
| Code location | the git clone, fixed at `~/chatgpt-usage-visualizer` | a copy in `~/.sidequota/runtime/` |
| Config | `~/.chatgpt-usage-visualizer/config.json` | `~/.sidequota/config.json` |
| State | `~/.chatgpt-usage-visualizer/run.pid`, `dock-backup.plist` | `~/.sidequota/state/run.pid`, `dock-backup.plist`, `install.json` |
| Log | `~/Library/Logs/chatgpt-usage-visualizer.log` | `~/Library/Logs/sidequota.log` (rotated at 5 MiB) |
| Debug port | fixed `9222` | random free port in 20000–39999, saved in the config |
| Launcher bundle id | `local.chatgpt-usage-visualizer.launcher` (earlier `local.codex-usage-countdown.launcher`) | `io.github.hh-sunny.sidequota.launcher` |
| Launcher name | same as the app, e.g. `~/Applications/ChatGPT.app` | new installs `<App> · SideQuota`; upgrades keep the existing name and path |
| Page preferences | `chatgpt-usage-visualizer:style`, `:time` | `sidequota:style`, `:time`, `:density`, `:today`, `:pace`, `:lang` |

**What the automatic migration does** (safe to run twice; every step that changes something prints a `[sidequota] migrate` line in the install output):

- Stops the old background process, identified by its lock file and verified command line (`node …/bin/chatgpt-usage.js start` or `codex-usage.js start`). It does not quit Codex.
- **Copies** the old config to `~/.sidequota/config.json` if there is no new one. An explicitly set `debugPort` is kept; otherwise a new random port is chosen.
- Copies the old Dock backup, so uninstall can still restore the Dock as it was before any version was installed.
- Replaces the old launcher (found by bundle id) with the new one at the same path and name, so your Dock icon keeps working. Anything whose bundle id cannot be verified, or that is a symbolic link, is left alone.
- Removes the old menu bar app and its LaunchAgent (exact identifiers only).
- If Codex is running with the old port (for example 9222), the new helper takes over in this session without a restart; the new port is used the next time you open Codex from the launcher.
- In the page, the old widget is removed before the new one mounts, and the old style and time preferences are copied to the new keys.

**What it does not do**: it does not delete the old config folder, the old log or the old clone. `install` lists them; delete them once the new version works, or run `sidequota uninstall --purge` (see the guard rules above). There is no `chatgpt-usage` compatibility command, and the old clone's scripts should not be used any more.

## FAQ

**The widget does not appear.** Make sure Codex was opened from the launcher, then run `sidequota doctor` and look at the log:

```bash
tail -n 50 ~/Library/Logs/sidequota.log
```

Lines start with a timestamp; key events carry a stable `[sidequota]` marker:

| Marker | Meaning and what to do |
|---|---|
| `[sidequota] started` / `running` | The helper started and is serving Codex on the given port. |
| `[sidequota] injected` | The widget was injected into a Codex window. |
| `[sidequota] inject-failed` | Injection into one window failed (often while the page reloads). If it persists, run `sidequota doctor`. |
| `[sidequota] mount-missing` | The sidebar anchor (the Usage button) was not found: Codex probably changed its interface. Run `sidequota update`; if that does not help, open an issue or adjust `mount.anchorSelectors`. `mount-found` means it is back. |
| `[sidequota] app-server-connected` / `app-server-unavailable` | Whether `codex app-server` could be started. When unavailable, limits come from session logs (`[sidequota] fallback-sessions`) and may lag. Set `codexBin` if your codex executable lives elsewhere. |
| `[sidequota] sync-failed` / `sync-recovered` | Reading the limits failed (for example offline) and later worked again. Existing data is kept meanwhile. |
| `[sidequota] port-foreign` / `port-switched` | Another program answered on the configured port, so SideQuota did not use it and saved a new port (`port-switched` also appears on the very first start). Usually nothing to do; if the widget is missing, quit Codex and reopen it from the launcher. |
| `[sidequota] port-nonloopback` | The debug port listened on a non-loopback address. Injection was refused. Quit Codex, check that nothing else starts it with debugging flags, and reopen it from the launcher. |
| `[sidequota] takeover` | Codex was already running with another debug port (for example 9222 from an old version) and was taken over without a restart. |
| `[sidequota] waiting-debugger` / `wake` | The debugger was briefly unreachable (often after sleep); the helper keeps the widget and waits. `wake` means it noticed the Mac woke up and refreshed. |
| `[sidequota] stopped reason=…` | The helper stopped: `quit` (Codex quit), `reopened` (Codex was reopened without the launcher), `signal`, `error`. |
| `[sidequota] fatal` | Unexpected error. Please open an issue with this line. |
| `[sidequota] update-available` | A newer version exists (only with `updateCheck` enabled). |

**The widget says "Sync helper stopped".** The background helper is no longer running. Quit Codex and reopen it from the launcher.

**"SideQuota launcher needs repair" when I open the launcher.** Node.js 22+ or `~/.sidequota/runtime` was not found; Codex still opens normally. Run `npx -y sidequota@latest install` again. The launcher looks for Node at every start (the recorded path, Homebrew, then your login shell), so upgrading Node through Homebrew is fine.

**I see two Codex icons in the Dock or in Spotlight.** While Codex runs, the Dock shows the launcher you pinned and the running app; that is normal. In Spotlight, choose `Codex · SideQuota` (the launcher, with the small badge).

**`--app` asks for a name.** Find the app name with `ls /Applications | grep -i -E "codex|chatgpt"` and pass it, for example `sidequota install --app Codex`.

**`install` says the launcher path exists and was not created by this tool.** Choose another name with `--launcher-name`.

**`EPERM: process.cwd failed`.** The terminal's current folder was deleted or is not accessible. Run `cd ~` and try again.

**How do I change the port?** Put a new `"debugPort"` (1024–65535) in `~/.sidequota/config.json`, quit Codex and reopen it from the launcher. No reinstall is needed.

**How do I turn the widget off for a while?** Open the original app from `/Applications`. Use the launcher again when you want the widget back.

## Official channels

SideQuota is distributed **only** through:

- GitHub: [github.com/hh-Sunny/sidequota](https://github.com/hh-Sunny/sidequota) (source; release pages carry the npm tarball and its SHA-256)
- npm: [`sidequota`](https://www.npmjs.com/package/sidequota)

The live demo at [hh-sunny.github.io/sidequota/demo](https://hh-sunny.github.io/sidequota/demo/) is a web page only. Version 1.0 has no Homebrew formula and no `.app`, `.dmg` or `.pkg` download. Anything else using the name is not from this project: because SideQuota can control Codex, a modified copy would be dangerous.

## Contributing

Issues and pull requests are welcome, especially selector updates after Codex changes its interface and translation fixes. See [CONTRIBUTING.md](CONTRIBUTING.md). Report security problems privately as described in [SECURITY.md](SECURITY.md).

## Acknowledgements

SideQuota is an **independent fork** of [ZGSQ-QIANG/chatgpt-usage-visualizer](https://github.com/ZGSQ-QIANG/chatgpt-usage-visualizer) (formerly codex-usage-countdown), which created the sidebar widget, the app-server sync, the session-log fallback, the restart protection and the icon styles. Thank you! The full git history and original authorship are preserved. SideQuota is maintained separately; please report SideQuota issues here, not upstream.

"Codex", "ChatGPT" and "OpenAI" are trademarks of their respective owner and are used here only to describe what this tool works with. SideQuota does not include or distribute any OpenAI logo or icon; the launcher icon is generated on your Mac from the app you have installed.

## License

[MIT](LICENSE). The license keeps the original copyright line of the upstream project alongside the fork's.
