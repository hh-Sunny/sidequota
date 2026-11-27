# Contributing to SideQuota

Thank you for helping! Issues and pull requests are welcome in English or Chinese (欢迎用中文或英文提交 Issue 和 PR).

## Ground rules

- **Security problems** go to a [private advisory](https://github.com/hh-Sunny/sidequota/security/advisories/new), never to a public issue. See [SECURITY.md](SECURITY.md).
- SideQuota has **no runtime dependencies** and needs Node.js 22+. Please keep it that way.
- Keep the promises in [PRIVACY.md](PRIVACY.md): no telemetry, no new network access, no credential reading, no window or conversation titles in logs. If a change affects what is read, written or sent, update PRIVACY.md (and SECURITY.md for the debug port) in the same pull request.
- Use "SideQuota" or "SideQuota for Codex". Do not add OpenAI logos or icons, and do not make the widget look like a built-in Codex feature.
- Documentation and screenshots use `~` and repository-relative paths only, never absolute paths or real personal data. Screenshots come from the demo page (`demo/index.html`) with sample data.

## Development

```bash
git clone https://github.com/hh-Sunny/sidequota.git
cd sidequota
HOME="$(mktemp -d)" npm test     # tests run with a throwaway HOME and never touch the Dock
npm run check                    # syntax, single version source, npm package contents and size, sensitive content
node bin/sidequota.js start --debug   # run the widget in the foreground against your own Codex
```

Layout: `bin/sidequota.js` (entry), `src/commands.js` (start, relaunch, doctor), `src/install.js` (install, uninstall), `src/update.js`, `src/legacy.js` (migration from older names), `src/cdp.js` and `src/port.js` (debug port), `src/lifecycle.js` (background loop), `src/sync.js` and `src/appServer.js` (limits), `src/sessions.js` and `src/insights.js` (session logs), `src/widget.js`, `src/insightsView.js` and `src/widgetStrings.js` (the page side), `src/i18n.js` (command-line strings), `config/default.json` (defaults). The demo page `demo/index.html` loads the real widget code with sample data.

- The version lives only in `package.json`; `npm run check` rejects version literals in `src/` and `bin/`.
- Both string tables must have the same keys in `zh-CN` and `en`.
- Log lines that support or docs rely on start with a `MARK` from `src/log.js`; do not rename the markers.
- Add a bilingual entry to `CHANGELOG.md` for user-visible changes.

## When Codex changes its sidebar

If the log shows `[sidequota] mount-missing`, the widget's anchor (the Usage button) was not found. To find a new, stable selector:

1. Open Codex from the launcher and look up the port: `node -p 'require(process.env.HOME + "/.sidequota/config.json").debugPort'`.
2. In Chrome, open `chrome://inspect/#devices`, click **Configure…** and add `localhost:<port>`.
3. Click **inspect** under the `app://-/index.html` target and pick the Usage button with the element picker.
4. Prefer stable attributes such as `aria-label`; avoid generated class names like `Button-q1uiwE`, which change with every Codex release.
5. Try it locally with `mount.anchorSelectors` in `~/.sidequota/config.json`, then propose the change to `config/default.json` (and the fallback list in `src/widget.js`) with a test fixture.

While the inspector is attached it can control Codex, just like SideQuota; close it when you are done.
