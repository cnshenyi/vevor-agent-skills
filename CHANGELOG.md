
## 1.0.1（2026-12-08）

- install.sh 修复：安装时同步拷贝 version.json，update.mjs 能读到本地版本号。
# Changelog

## 1.0.0（2026-12-08）

- **vevor-ads 登录改用系统 Edge/Chrome（CDP）**：不再依赖 `agent-browser.exe`（未签名，Windows 智能应用控制 SAC 会拦截）。现在用 Node 22 内置 WebSocket 直接驱动系统 Edge/Chrome 读 localStorage，扫码后自动保存会话，零手动复制。
- **建立版本管理**：新增 `version.json` + `CHANGELOG.md`，整包一个版本号。
- **新增自动更新**：`shared/update.mjs`（静默检查 + 手动更新）+ `release.sh`（打包/校验/发 GitHub Release）。
