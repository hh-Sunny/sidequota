# SideQuota v1.0 发布清单（需要维护者本人完成）

本清单列出发布前后只能由仓库和 npm 账号所有者本人完成的操作。`docs/` 不进 npm 包。按顺序勾选即可；标注"需决定"的项请先拍板。

## 0. 尽早：占住 npm 包名 `sidequota`

**为什么急**：下面这些都直接按名字安装或访问 `sidequota`，名字一旦被别人抢注，用户会装上别人的代码，而这份代码能通过调试端口控制 Codex。

- README、AGENTS.md、演示页的安装命令：`npx -y sidequota@latest install`、`npm i -g sidequota`
- 启动器找不到 Node 或运行文件时的修复提示：`npx -y sidequota@latest install`（写在每个用户本机的启动器脚本里，见 `src/launcher.js`）
- `sidequota update` 和 `updateCheck`：请求 `https://registry.npmjs.org/sidequota/latest`，下载 `npm pack sidequota@<版本>`（`src/update.js`、`src/paths.js`）

- [ ] 再查一次名字是否可用（返回 404 即可用）：

  ```bash
  npm view sidequota name --registry https://registry.npmjs.org
  gh search repos sidequota --limit 5
  ```

- [ ] **需决定**：npm 没有"预留名字"的功能，只能靠发布一个版本占住。两种做法：
  - A. 现在就发布 `1.0.0-rc.1`（见第 5 节的发布步骤，加 `--tag next`）。代价：npm 上的包内容是公开的，等于在仓库公开前就公开了代码。第一次发布时 registry 可能同时把它设成 `latest`，发布后用 `npm dist-tag ls sidequota` 检查。
  - B. 仓库公开当天第一时间发布 `1.0.0`，承担在此之前被抢注的风险；发布前一天再查一次名字（PRD 4.2）。
- [ ] 不论选哪种，都不要发布空的占位包（npm 的规则不鼓励占位包，也会让 `npx -y sidequota@latest` 装到无效代码）。

## 1. npm 账号

- [ ] 登录 npmjs.com，开启双重验证，模式选 "Authorization and writes"（`npm profile enable-2fa auth-and-writes`）。
- [ ] 本机确认登录的是正确账号：`npm whoami`。
- [ ] 包发布后，在包的 Settings → Publishing access 选择 "Require two-factor authentication and disallow tokens"。
- [ ] **需决定：Trusted Publishing 与 provenance**。现状和 PRD M11 不一致：
  - 现在的 `.github/workflows/release.yml` 只生成 GitHub Release **草稿**（附 npm 包文件和 SHA-256），**不会**执行 `npm publish`；`test/static.test.js` 也断言工作流里没有 `npm publish`。所以目前是维护者手动发布，npm 上不会有 provenance。
  - 想按 PRD 用 Trusted Publishing（OIDC，不存长期 token）并带 provenance，需要研发在 `release.yml` 里加一个带 `id-token: write` 权限、执行 `npm publish --provenance --access public` 的步骤（rc 版本加 `--tag next`），并同步修改那条静态测试。provenance 要求仓库是公开的。
  - npm 端配置：包已存在后，在包的 Settings → Trusted Publisher 选 GitHub Actions，填 owner `hh-Sunny`、repository `sidequota`、workflow `release.yml`。也就是说，第一个版本仍需手动发布。

## 2. GitHub 仓库（私有期间即可完成）

- [ ] **Secrets**：Settings → Secrets and variables → Actions → New repository secret，名称 `SENSITIVE_WORDS`，内容与本地 `.sensitive-words` 的词表一致（逗号或换行分隔）。CI 的 `npm run check` 会用它扫描，命中时只报文件和行号，不回显词本身。来自 fork 的 PR 拿不到这个 secret，只会做路径扫描。
- [ ] **分支保护**（Settings → Branches 或 Rules → Rulesets，目标 `main`）：
  - 合并必须通过 PR；
  - 必须通过的检查：`macOS / Node 22`、`macOS / Node 24`；
  - 禁止强制推送和删除分支。
- [ ] **Tag 保护**（Rules → Rulesets，目标 tag `v*`）：只允许维护者创建，防止别人推 tag 触发发布流程。
- [ ] **私下报告漏洞**：Settings → Code security → Private vulnerability reporting → Enable。SECURITY.md、Issue 模板里的 `security/advisories/new` 链接依赖这一项。
- [ ] **Issue 标签**：新建 `install`、`widget`、`data` 三个标签（`.github/ISSUE_TEMPLATE/` 里的模板会自动打上）。
- [ ] Settings → Code security：开启 Dependabot alerts（`.github/dependabot.yml` 只更新 GitHub Actions）。

## 3. 公开前的最后检查

- [ ] `npm run check` 和 `HOME="$(mktemp -d)" npm test` 全部通过。
- [ ] 扫描**完整 git 历史**里的敏感词和绝对路径（只输出命中次数，不回显内容；结果应为 0）：

  ```bash
  git log -p --all | grep -c -i -F -f <(grep -v -e '^#' -e '^[[:space:]]*$' .sensitive-words)
  git log -p --all | grep -c -E '/(Users|home)/[A-Za-z0-9._-]+/'
  ```

  如有命中，公开前需要重写历史，或改为只推送干净的历史。
- [ ] **需决定：旧图片**。`docs/preview-dark.png`、`docs/preview-light.png`、`docs/styles.gif`、`docs/usage-models.gif`、`docs/usage-sidebar.gif`、`docs/usage-tools.gif` 是旧设计、旧名称，README 已不再引用。可以删除，但注意 `demo/index.html` 的 `og:image` 仍指向 `docs/preview-light.png`，删除前请让研发把它改成 `docs/images/sidebar-en-light.png` 或新的社交预览图。
- [ ] 通读 README 首屏（中英各一遍），确认能说出"这是什么、装在哪、有什么风险"；PRD M7 要求找 3 个人走查。
- [ ] 3 位外部测试者用"发给 AI 助手"的方式安装成功（PRD 阶段 1 退出条件）。私有期间可以先 `npm pack`，再在测试账户上安装：

  ```bash
  npm pack
  npx -y --package=./sidequota-1.0.0-rc.1.tgz sidequota install
  ```

## 4. 仓库改为公开（D 日）

- [ ] Settings → General → Change visibility → Public。
- [ ] About（仓库首页右上角齿轮）：
  - Description：`SideQuota for Codex: your Codex 5-hour and weekly limits in the sidebar's empty space (unofficial, macOS). Independent fork of ZGSQ-QIANG/chatgpt-usage-visualizer.`
  - Website：`https://hh-sunny.github.io/sidequota/demo/`
  - Topics：`codex`、`macos`、`quota`、`usage`、`electron`（可再加 `rate-limit`、`sidebar`）
- [ ] **社交预览图**：Settings → General → Social preview，上传 1280×640 的 PNG。可以用 `docs/images/sidebar-en-light.png` 加标题文字和"Unofficial · macOS"字样制作；**不能出现 OpenAI 标志**，也不要用仿官方的配色或徽章。
- [ ] **GitHub Pages**：Settings → Pages → Build and deployment → Deploy from a branch → `main` / `/ (root)`（仓库根目录已有 `.nojekyll`）。上线后打开 `https://hh-sunny.github.io/sidequota/demo/`，确认组件能加载（演示页从 `../src/` 加载真实组件代码），中英切换和深浅色正常。私有仓库开 Pages 需要付费方案，所以放在公开之后做。

## 5. 发布 v1.0.0

- [ ] 在发布 PR 中：把 `package.json` 的 `version` 改为 `1.0.0`，把 `CHANGELOG.md` 的 `## [1.0.0] - Unreleased` 改成发布日期（例如 `## [1.0.0] - 2026-12-10`）。
- [ ] 合并后在 `main` 上检查：

  ```bash
  node scripts/check-version.js --tag v1.0.0
  node scripts/check-version.js --notes
  ```

- [ ] 推送 tag，触发 `release.yml`（测试、检查、打包、生成 Release 草稿）：

  ```bash
  git tag v1.0.0
  git push origin v1.0.0
  ```

- [ ] 在 Releases 页面检查草稿：说明来自 CHANGELOG，附件有 `sidequota-1.0.0.tgz` 和 `sidequota-1.0.0.tgz.sha256`。下载两个文件到同一目录后校验：

  ```bash
  shasum -a 256 -c sidequota-1.0.0.tgz.sha256
  ```

- [ ] 在干净的测试账户上用这个文件试装一次：`npx -y --package=./sidequota-1.0.0.tgz sidequota install`。
- [ ] 发布到 npm（在第 1 节加入自动发布之前）：直接发布校验过的这个文件，保证 npm 上的包与 Release 附件一致。rc 版本加 `--tag next`。

  ```bash
  npm publish ./sidequota-1.0.0.tgz --access public
  ```

- [ ] 发布 GitHub Release 草稿（Publish release）。
- [ ] 验证：

  ```bash
  npm view sidequota dist-tags
  npx -y sidequota@latest --version
  ```

## 6. 上游与推广

- [ ] **需决定：是否告知上游**（PRD 第 13 节第 5 条，由你在公开前决定）。如果告知，可在 ZGSQ-QIANG/chatgpt-usage-visualizer 开一个 Issue 或 Discussion，例如：

  > 你好！感谢你做的 chatgpt-usage-visualizer。我基于它做了一个独立 fork，改名为 SideQuota（https://github.com/hh-Sunny/sidequota），主要改动是中英双语、随机调试端口、npm 安装和 update 命令。README 和 LICENSE 都保留了原项目的致谢和版权声明。如果其中有适合回馈上游的通用修复，我很乐意提 PR。
  >
  > Hi! Thanks for chatgpt-usage-visualizer. I've made an independent fork called SideQuota (https://github.com/hh-Sunny/sidequota) with bilingual UI, a random debug port, npm install and an update command. The README and LICENSE keep the credit and copyright of your project. Happy to send PRs for fixes that make sense upstream.

- [ ] 按 `docs/ops/PROMO.md` 的顺序发帖；每篇都写明"非官方"和调试端口风险。
- [ ] 发布后两周内，Issue 在 48 小时内首次回复（PRD 第 11 节）。
- [ ] 之后每周看一次 Codex 新版本；挂载点失效时按 CONTRIBUTING.md 的步骤找新的选择器，发补丁版。
