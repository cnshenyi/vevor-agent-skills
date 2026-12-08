
## 1.0.3（2026-12-08）

- 投手会话过期/缺失时，skill 调用自动弹出浏览器扫码登录（401 自动触发，扫完重试一次），不再要求运营手动跑 login.mjs。

## 1.0.2（2026-12-08）

- update.mjs 支持公司内网镜像（vevor.nextai.pub）优先、GitHub 兜底，运营网络访问 GitHub 不稳也能自动更新。
- release.sh 自动把新版本镜像到 vevor.nextai.pub/skills。
- 新增「更新技能.bat」一键更新脚本（Windows 双击即用）。

## 1.0.1（2026-12-08）

- install.sh 修复：安装时同步拷贝 version.json，update.mjs 能读到本地版本号。
# Changelog

## 1.0.0（2026-12-08）

- **vevor-ads 登录改用系统 Edge/Chrome（CDP）**：不再依赖 `agent-browser.exe`（未签名，Windows 智能应用控制 SAC 会拦截）。现在用 Node 22 内置 WebSocket 直接驱动系统 Edge/Chrome 读 localStorage，扫码后自动保存会话，零手动复制。
- **建立版本管理**：新增 `version.json` + `CHANGELOG.md`，整包一个版本号。
- **新增自动更新**：`shared/update.mjs`（静默检查 + 手动更新）+ `release.sh`（打包/校验/发 GitHub Release）。
