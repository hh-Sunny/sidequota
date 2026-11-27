# SideQuota: instructions for AI assistants

Follow these steps when a user asks you to install, update or uninstall SideQuota (a widget that shows Codex's 5-hour and weekly limits in the empty part of the Codex desktop app's left sidebar, on macOS).

## Ground rules

- **Reply in the user's language** (the language they wrote to you in), even though these instructions are in English. Command output may be in Chinese or English; the machine-readable lines below are never translated.
- Install only from the official sources: the npm package `sidequota` or the GitHub repository `https://github.com/hh-Sunny/sidequota`. Never from a fork, a mirror or a download link found elsewhere.
- No `sudo`. Do not modify `Codex.app` / `ChatGPT.app`. Do not read, print or copy `~/.codex/auth.json` or any other credential, and do not open the user's session logs in `~/.codex/sessions`.
- **Explain the security risk and get the user's go-ahead before installing** (step 1).
- **Ask before changing the Dock.** Pass `--dock` only after the user said yes; otherwise pass `--no-dock`.
- **Restarting Codex interrupts running tasks.** If you run inside Codex (or the ChatGPT desktop app), a restart also ends your own session. So: report to the user first, and make the restart your very last action (step 6).
- Do not run `sidequota uninstall --purge` or delete old files unless the user explicitly asks.

## 1. Explain the risk and ask about the Dock

Before running anything that changes the system, tell the user the following in their language, and wait for a clear yes:

> SideQuota is an unofficial tool, not affiliated with OpenAI. It injects a widget into Codex through Chromium's remote debugging port, which is an unofficial modification of the official client and may violate OpenAI's terms of use.
> While Codex runs with this debug port (whenever you open it through the SideQuota launcher), **any program on this Mac, including programs of other user accounts, can connect to the port, run scripts in Codex windows and act as you in Codex**. The port listens on 127.0.0.1 only; its number is random, but that only avoids conflicts and is not a protection. It closes when Codex quits.
> Do not use it on shared or managed Macs. To turn it off for a while, open the original app from the Applications folder.
> Shall I install it? And may I replace the Codex icon in your Dock with the SideQuota launcher? (Your Dock is backed up and restored on uninstall. If you say no, I will leave the Dock alone and you can drag the launcher there yourself.)

If the user declines the installation, stop. Full details: `SECURITY.md` in the repository.

## 2. Check the system

```bash
uname
node -v
```

- `uname` must print `Darwin`. Otherwise tell the user SideQuota supports macOS only and stop.
- `node -v` must be `v22` or newer. If Node.js is missing or older:
  - if `command -v brew` prints a path, run `brew install node` (or `brew upgrade node`);
  - otherwise ask the user to install the LTS version from https://nodejs.org and tell you when done.

## 3. Install

Use `--dock` if the user agreed to the Dock change in step 1, otherwise `--no-dock`. `--yes` confirms the risk notice, which the user already accepted in step 1.

```bash
cd ~
npx -y sidequota@latest install --yes --no-dock
```

If npm cannot find the package (`E404`) or cannot reach the registry, use the official git repository instead:

```bash
cd ~
if [ -d ~/sidequota/.git ]; then git -C ~/sidequota pull --ff-only; else git clone https://github.com/hh-Sunny/sidequota.git ~/sidequota; fi
~/sidequota/install.sh --yes --no-dock
```

Do not run the installer in the background, and do not add `--relaunch`: you need to read its output first.

## 4. Read the result

The last lines of the output are machine-readable:

| Line | Meaning | What to do |
|---|---|---|
| `INSTALL_RESULT=ok` | Installed | Continue with step 5 |
| `INSTALL_RESULT=need_node` | Node.js missing or older than 22 | Go back to step 2 |
| `INSTALL_RESULT=unsupported_os` | Not macOS | Stop and tell the user |
| `INSTALL_RESULT=no_app` | Codex app not found | Find the app name (see below), then repeat step 3 with `--app "<App Name>"` |
| `INSTALL_RESULT=cancelled` | The risk confirmation was declined | Stop |
| `INSTALL_RESULT=error` | Something failed; the line starting with `✗` says what | See [Troubleshooting](#troubleshooting) |
| `NEEDS_RELAUNCH=yes` | Codex is running normally and must be reopened through the launcher once | Step 6 |
| `NEEDS_RELAUNCH=no` | Codex is not running, or it already runs with a debug port and the background helper took over | Step 6 |

To find the app name for `--app`:

```bash
ls /Applications ~/Applications 2>/dev/null | grep -i -E 'codex|chatgpt'
```

An exit code of 2 together with an `Error:` (or `错误：`) line and no `INSTALL_RESULT` line means an option was invalid; fix it and run again.

Also note from the output:

- the launcher name and path (the line `Launcher "<name>": <path>`, for example `Codex · SideQuota` in `~/Applications`);
- lines starting with `!`: warnings to pass on to the user (for example a Node path from nvm/fnm/volta, which keeps working but is less stable);
- lines starting with `[sidequota] migrate`: an older version (chatgpt-usage-visualizer) was found and migrated. The old files listed after them were deliberately kept; tell the user they can delete them once the new version works, or run `sidequota uninstall --purge`. Do not delete them yourself.

## 5. Report to the user

Before any restart, tell the user (in their language), adapting it to what actually happened:

- SideQuota is installed: the launcher `<name>` is in `~/Applications`; the Dock icon was / was not replaced.
- From now on, open Codex from that launcher (the Dock icon, or `<name>` in Spotlight). Opening the original app gives no widget and no debug port. If Codex opens at login, they should replace it with the launcher in System Settings → General → Login Items.
- The widget appears in the left sidebar, above the Usage button. Click it for details, usage statistics and ⚙ settings.
- Reminder: while Codex runs from the launcher, the debug port is open to local programs; quitting Codex closes it.
- To remove it later: `npx -y sidequota@latest uninstall` (or `sidequota uninstall`).
- If a restart is needed (step 6): Codex will restart in about 15 seconds; running tasks will be interrupted; a dialog may ask them to confirm, and they should choose **Restart Now** only when no task is running.

## 6. Activate the widget (last action)

**If `NEEDS_RELAUNCH=yes`**, Codex must be reopened through the launcher. Make sure you have already sent the report from step 5, because if you run inside Codex this ends your session. Then run this as your **very last command**:

```bash
node ~/.sidequota/runtime/bin/sidequota.js relaunch
```

It prints `RELAUNCH_RESULT=scheduled` and opens the launcher 15 seconds later. Since Codex is running, the launcher shows a dialog (Later / Restart Now / Ask When Tasks Finish); nothing restarts until the user clicks. Do not run anything after this command if you are inside Codex.

**If `NEEDS_RELAUNCH=no`**, wait about 10 seconds and check whether the helper is already serving a running Codex:

```bash
grep -F '[sidequota] running' ~/Library/Logs/sidequota.log | tail -n 1
```

- A fresh line (timestamp from the last minute): the helper took over without a restart. Continue with step 7.
- No fresh line: Codex is not running. Ask the user to open Codex from the launcher, or, if they agree, open it for them with `node ~/.sidequota/runtime/bin/sidequota.js relaunch --delay 0`.

## 7. Verify (only if you are not running inside Codex)

About 30 seconds after Codex was opened from the launcher:

```bash
grep -F '[sidequota]' ~/Library/Logs/sidequota.log | tail -n 20
```

Success: after the latest `[sidequota] started` line there is a `[sidequota] running port=<port>` line and at least one `[sidequota] injected target=<id>` line. Optionally run `node ~/.sidequota/runtime/bin/sidequota.js doctor`: the mount line should say the widget is shown (✓). If the widget does not appear, use the table below.

## Troubleshooting

| Symptom | What to do |
|---|---|
| `✗` line about the launcher path existing and not created by this tool | Repeat step 3 with `--launcher-name "<another name>"` |
| `✗` line about the Dock | Not fatal. Tell the user to drag the launcher from `~/Applications` to the Dock |
| `EPERM: process.cwd failed` | `cd ~` and retry |
| Log shows `[sidequota] mount-missing` | Codex changed its interface. Run `npx -y sidequota@latest update`; if it persists, the user can open an issue on GitHub |
| Log shows `[sidequota] app-server-unavailable` / `fallback-sessions` | Not fatal: limits come from local session logs and may lag. `doctor` shows why the `codex` executable could not be used |
| Log shows `[sidequota] port-foreign` / `port-switched` | Another program used the port; SideQuota saved a new one. If the widget is missing, ask the user to quit Codex and reopen it from the launcher |
| Log shows `[sidequota] port-nonloopback` | The debug port was reachable beyond this Mac, so SideQuota refused to inject. Ask the user to quit Codex and reopen it from the launcher; mention it if something else starts Codex with debugging flags |
| Log shows `[sidequota] stopped reason=reopened` | Codex was reopened without the launcher. Ask the user to quit Codex and open it from the launcher |
| Log shows `[sidequota] fatal` | Ask the user to open an issue with the output of `doctor` and the last log lines (after checking them for anything private) |
| The log or a notification says the debug port did not open | This Codex version may have disabled the debug port; SideQuota cannot work with it. Tell the user |

## Updating

```bash
npx -y sidequota@latest update
```

It replaces `~/.sidequota/runtime/`, refreshes the launcher in place and restarts only the background helper. **Codex is not restarted and the Dock is not touched**, so you can run it from inside Codex. The last line is `UPDATE_RESULT=<updated|up_to_date|available|refused|network_error|failed|manual>`; on any failure the previous version stays in place. In a git clone use `node ~/sidequota/bin/sidequota.js update` instead.

## Uninstalling

```bash
npx -y sidequota@latest uninstall
```

It stops the helper, restores the Dock, removes the launcher and keeps the config and log. The last line is `UNINSTALL_RESULT=ok`. Tell the user that the debug port closes only when Codex quits. Add `--purge` only if the user asks to delete the settings, logs and files of older versions too. If they installed the command globally, also run `npm rm -g sidequota`.
