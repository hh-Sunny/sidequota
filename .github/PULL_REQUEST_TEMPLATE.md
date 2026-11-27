## What and why / 改了什么、为什么

<!-- One or two sentences. Link the issue if there is one. / 一两句话说明，有对应 Issue 请附链接。 -->

## Checklist / 自查

- [ ] `HOME="$(mktemp -d)" npm test` passes / 测试通过
- [ ] `npm run check` passes / 仓库检查通过
- [ ] User-visible change: an entry in `CHANGELOG.md` (English and Chinese) / 用户可见的改动已写入 CHANGELOG（中英对照）
- [ ] Docs updated in both `README.md` and `README.zh-CN.md`; `PRIVACY.md` / `SECURITY.md` if reads, writes, network or the debug port changed / 文档两种语言同步更新；涉及读写、网络或调试端口时同步更新 PRIVACY / SECURITY
- [ ] New strings added to both languages (`src/i18n.js`, `src/widgetStrings.js`) / 新文案两种语言都已添加
- [ ] No absolute paths, personal data, credentials or OpenAI logos in code, docs or screenshots / 代码、文档和截图中没有绝对路径、个人信息、凭证或 OpenAI 标志
