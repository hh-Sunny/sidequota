# SideQuota v1.0 发布清单（需要维护者本人完成）

本清单列出发布前后只能由仓库和 npm 账号所有者本人完成的操作。`docs/` 不进 npm 包。按顺序勾选即可；标注"需决定"的项请先拍板。

## 0. 尽早：占住 npm 包名 `sidequota`

**为什么急**：下面这些都直接按名字安装或访问 `sidequota`，名字一旦被别人抢注，用户会装上别人的代码，而这份代码能通过调试端口控制 Codex。

- README、AGENTS.md、演示页的安装命令：`npx -y sidequota@latest install`、`npm i -g sidequota`
- 启动器找不到 Node 或运行文件时的修复提示：`npx -y sidequota@latest install`（写在每个用户本机的启动器脚本里，见 `src/launcher.js`）
- `sidequota update` 和 `updateCheck`：请求 `https://registry.npmjs.org/sidequota/latest`，下载 `npm pack sidequota@<版本>`（`src/update.js`、`src/paths.js`）

- [x] **已占住（2026-11-28）**：`sidequota@0.0.1` 已发布到公共 npm，`latest` 指向它，校验和与本地打包一致。npm 的分阶段发布另外生成了一个 `0.0.0-stage` 版本（同样不含代码，不在任何 dist-tag 上），不影响安装和 `update`。
- [x] 再查一次名字是否可用（返回 404 即可用）：

  ```bash
  npm view sidequota name --registry https://registry.npmjs.org
  gh search repos sidequota --limit 5
  ```

- [x] **已定（2026-11-28）**：npm 没有"预留名字"的功能，只能靠发布一个版本占住。可选的做法有三种：
  - A. 现在就发布 `1.0.0-rc.1`。代价：在仓库公开前就公开了代码。
  - B. 仓库公开当天再发布 `1.0.0`，承担在此之前被抢注的风险。
  - C. **（采用）** 发布 `0.0.1` 占位版：只有 README 和 `package.json`，不含代码，也不安装任何东西。
- 采用 C 的代价和对应做法：
  - npm 不鼓励长期只占名字，所以正式版要在几周内发布。
  - 占位期间 `npx -y sidequota@latest install` 会报"找不到可执行文件"，不会运行任何代码。私有测试者照第 2 节用本地 tgz 安装，不受影响。
  - `update` 会把 `0.0.1` 当成旧版本，不会降级。发布 `1.0.0` 后 `latest` 自动指向新版本；之后可以用 `npm deprecate sidequota@0.0.1 "placeholder"` 标记占位版。

## 1. npm 账号

- [x] 登录 npmjs.com，开启双重验证，模式选 "Authorization and writes"（`npm profile enable-2fa auth-and-writes`）。2026-11-28 已开启；npm 现在不允许未开 2FA 的账号发布（报 403）。
- [x] 本机确认登录的是正确账号：`npm whoami --registry https://registry.npmjs.org/`。
- [x] 包发布后，在包的 Settings → Publishing access 选择 "Require two-factor authentication and disallow tokens"（2026-11-28 已设置；只禁用令牌，不影响 Trusted Publisher）。
- [x] **CI 自动发布已加入 `release.yml`（2026-11-28）**：推送 `v*` tag 后，依次做版本检查、测试、仓库检查、打包，然后用 npm Trusted Publishing（OIDC，不保存任何 npm 令牌）执行 `npm publish <tgz> --provenance --access public`（rc 版本发到 `next` 标签），发布成功后再创建 GitHub Release（附同一个 tgz 和 SHA-256）。发布失败就不会创建 Release。provenance 要求仓库公开，所以**必须先公开仓库再推 tag**。
- [x] **npm 端配置 Trusted Publisher**（2026-11-28 已配置，1.0.0 由它发布；推 tag 之前完成）：打开 https://www.npmjs.com/package/sidequota → Settings → Trusted Publisher → GitHub Actions，填 owner `hh-Sunny`、repository `sidequota`、workflow filename `release.yml`（environment 留空；大小写必须一致，保存后不能修改），Allowed actions **勾选 "Allow npm publish"**（`release.yml` 用的是 `npm publish`；2026-09 之后新建的配置默认只允许 `npm stage publish`，不勾会发布失败），"Allow npm dist-tag" 不用勾，保存。

## 2. GitHub 仓库（私有期间即可完成）

- [x] **Secrets**（2026-11-28 已设置，用 `gh secret set SENSITIVE_WORDS --repo hh-Sunny/sidequota < .sensitive-words` 从本地词表上传；词表有变化时重新执行这条命令）：Settings → Secrets and variables → Actions → New repository secret，名称 `SENSITIVE_WORDS`，内容与本地 `.sensitive-words` 的词表一致（逗号或换行分隔）。CI 的 `npm run check` 会用它扫描，命中时只报文件和行号，不回显词本身。来自 fork 的 PR 拿不到这个 secret，只会做路径扫描。
- [ ] **分支保护**（发布 1.0.0 之后再开，免得发布当天的改动也要走 PR；Settings → Branches 或 Rules → Rulesets，目标 `main`）：
  - 合并必须通过 PR；
  - 必须通过的检查：`macOS / Node 22`、`macOS / Node 24`；
  - 禁止强制推送和删除分支。
- [ ] **Tag 保护**（发布 1.0.0 之后再开；Rules → Rulesets，目标 tag `v*`）：只允许维护者创建，防止别人推 tag 触发发布流程。
- [x] **私下报告漏洞**（2026-11-28 已开启）：Settings → Code security → Private vulnerability reporting → Enable。SECURITY.md、Issue 模板里的 `security/advisories/new` 链接依赖这一项。
- [x] **Issue 标签**（2026-11-28 已建）：`install`、`widget`、`data` 三个标签（`.github/ISSUE_TEMPLATE/` 里的模板会自动打上）。
- [x] Settings → Code security：开启 Dependabot alerts（2026-11-28 已开启；`.github/dependabot.yml` 只更新 GitHub Actions）。

## 3. 公开前的最后检查

- [x] `npm run check` 和 `HOME="$(mktemp -d)" npm test` 全部通过（2026-11-28 在合并后的 `main` 上：418 项测试全部通过）。
- [x] 扫描**完整 git 历史**里的敏感词和绝对路径（只输出命中次数，不回显内容；结果应为 0）：

  ```bash
  git log -p --all | grep -c -i -F -f <(grep -v -e '^#' -e '^[[:space:]]*$' .sensitive-words)
  git log -p --all | grep -c -E '/(Users|home)/[A-Za-z0-9._-]+/'
  ```

  如有命中，公开前需要重写历史，或改为只推送干净的历史。

  **2026-11-28 扫描结果：已核实，不需要改写历史。**
  - **私有词命中 8 次**：都是词表第 3 个词作为普通技术词（一个数据单位）的用法，出现在 2026-11-05 至 11-07 早期提交的中文 README 和 `src/sessions.js` 注释里，句意是"读入的数据可能包含对话"。这些提交本来就在公开的上游仓库里，当前版本中已经没有这个词。
  - **路径命中 2 次**：测试里的虚构路径（`/synthetic/home/...`），仓库自带的扫描脚本本来就不把它算作问题。
- [x] **旧图片已删除（2026-11-28）**：`docs/preview-dark.png`、`docs/preview-light.png`、`docs/styles.gif`、`docs/usage-models.gif`、`docs/usage-sidebar.gif`、`docs/usage-tools.gif` 是旧设计、旧名称，README 和演示页都已不再引用（`demo/index.html` 的 `og:image` 已改为 `docs/images/sidebar-en-light.png`）。它们仍在 git 历史里，属于公开内容，不含敏感信息。
- [ ] 通读 README 首屏（中英各一遍），确认能说出"这是什么、装在哪、有什么风险"；PRD M7 要求找 3 个人走查。**1.0.0 未做**：维护者本机实测后放行，列为已接受的风险（见 `docs/qa/REPORT.md` 的发布结论）。
- [ ] 3 位外部测试者用"发给 AI 助手"的方式安装成功（PRD 阶段 1 退出条件）。**1.0.0 未做**，理由同上。私有期间可以先 `npm pack`，再在测试账户上安装：

  ```bash
  npm pack
  npx -y --package=./sidequota-1.0.0.tgz sidequota install
  ```

## 4. 仓库改为公开（D 日）

- [x] Settings → General → Change visibility → Public（2026-11-28）。
- [x] About（仓库首页右上角齿轮，2026-11-28 已填）：
  - Description：`Your Codex limits, right in the sidebar's empty space. 5-hour and weekly limits, reset countdowns and today's tokens, inside Codex on macOS. Unofficial · local-only · zero dependencies.`
  - Website：`https://hh-sunny.github.io/sidequota/demo/`
  - Topics：`codex`、`openai-codex`、`macos`、`usage-limits`、`rate-limit`、`quota`、`sidebar`、`developer-tools`、`chrome-devtools-protocol`、`electron`、`vibe-coding`
- [x] **社交预览图**（2026-11-28 已上传）：Settings → General → Social preview，上传 1280×640 的 PNG。可以用 `docs/images/sidebar-en-light.png` 加标题文字和"Unofficial · macOS"字样制作；**不能出现 OpenAI 标志**，也不要用仿官方的配色或徽章。
- [x] **GitHub Pages**（2026-11-28 已开启）：Settings → Pages → Build and deployment → Deploy from a branch → `main` / `/ (root)`（仓库根目录已有 `.nojekyll`）。上线后打开 `https://hh-sunny.github.io/sidequota/demo/`，确认组件能加载（演示页从 `../src/` 加载真实组件代码），中英切换和深浅色正常。私有仓库开 Pages 需要付费方案，所以放在公开之后做。

## 5. 发布 v1.0.0

前提：仓库已公开（第 4 节），npm 端已配置 Trusted Publisher（第 1 节）。

- [x] `package.json` 的 `version` 已改为 `1.0.0`（发布准备 PR）。
- [x] 发布当天：把 `CHANGELOG.md` 的 `## [1.0.0] - Unreleased` 改成当天日期（2026-11-28），合并到 `main` 后检查：

  ```bash
  node scripts/check-version.js --tag v1.0.0
  node scripts/check-version.js --notes
  ```

- [x] 推送 tag，触发 `release.yml`（测试、检查、打包、发布 npm、创建 Release）。2026-11-28 已推送 `v1.0.0`（指向 PR #1 的合并提交）：

  ```bash
  git tag v1.0.0
  git push origin v1.0.0
  ```

- [x] 在 Actions 页面看 `release` 任务全部通过（2026-11-28 全部通过；`npm publish` 之后 npm 提示"正在处理"，约 2 分钟后 `latest` 才变成新版本）。失败时 Release 不会创建；修好后删除 tag 再推：`git push origin :refs/tags/v1.0.0 && git tag -d v1.0.0`。npm 不允许重复发布同一个版本号，所以如果失败发生在 `npm publish` 之后，改为发布 `1.0.1`。
- [x] 验证（2026-11-28 全部符合：`latest` 为 1.0.0，带 SLSA provenance；Release 附件校验通过，且与 npm 上的 tgz 完全相同（`cmp` 无差异）；`npx -y sidequota@latest version` 输出 1.0.0）：

  ```bash
  npm view sidequota dist-tags            # latest 应为 1.0.0
  npx -y sidequota@latest --version       # 输出 1.0.0
  ```

  npm 包页面应显示 "Provenance"（Built and signed on GitHub Actions）。Releases 页面的附件有 `sidequota-1.0.0.tgz` 和 `.sha256`，下载到同一目录后 `shasum -a 256 -c sidequota-1.0.0.tgz.sha256` 应通过。
- [ ] 标记占位版本（需要 2FA，在你自己的终端运行）：

  ```bash
  npm deprecate sidequota@0.0.1 "Name placeholder. Install sidequota@latest." --registry https://registry.npmjs.org/
  npm deprecate sidequota@0.0.0-stage "Name placeholder. Install sidequota@latest." --registry https://registry.npmjs.org/
  ```

## 6. 上游与推广

- [ ] **需决定：是否告知上游**（PRD 第 13 节第 5 条，由你在公开前决定）。如果告知，可在 ZGSQ-QIANG/chatgpt-usage-visualizer 开一个 Issue 或 Discussion，例如：

  > 你好！感谢你做的 chatgpt-usage-visualizer。我基于它做了一个独立 fork，改名为 SideQuota（https://github.com/hh-Sunny/sidequota），主要改动是中英双语、随机调试端口、npm 安装和 update 命令。README 和 LICENSE 都保留了原项目的致谢和版权声明。如果其中有适合回馈上游的通用修复，我很乐意提 PR。
  >
  > Hi! Thanks for chatgpt-usage-visualizer. I've made an independent fork called SideQuota (https://github.com/hh-Sunny/sidequota) with bilingual UI, a random debug port, npm install and an update command. The README and LICENSE keep the credit and copyright of your project. Happy to send PRs for fixes that make sense upstream.

- [ ] 按 `docs/ops/PROMO.md` 的顺序发帖；每篇都写明"非官方"和调试端口风险。
- [ ] 发布后两周内，Issue 在 48 小时内首次回复（PRD 第 11 节）。
- [ ] 之后每周看一次 Codex 新版本；挂载点失效时按 CONTRIBUTING.md 的步骤找新的选择器，发补丁版。
