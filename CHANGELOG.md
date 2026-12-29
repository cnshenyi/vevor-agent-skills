
## 1.2.0（2026-12-29）

- 新增 `vevor-product-images` Skill：支持按内部 SKU 编码、VEVOR 官网 PDP 链接或批量 `.txt`/`.csv` 文件，一次获取商品的 12 张主图（1600×1600 `original_img` 原图 / 1000×1000 `goods_img_big` 大图 + `alt` + `slot`）与 PC 端 A+ 详情图（过滤站级横幅与 `-m` 移动端重复图），并支持 `--download` 按 SKU 分 `main/` 与 `detail/` 目录下载归档及可选移动端图/主图视频。
- 脚本零第三方依赖（Node 20+），除随 `vevor-agent-skills` 安装外，也支持把 `vevor-product-images/` 单目录独立拷贝给其他智能体使用。

## 1.1.1（2026-12-14）

- AppLovin 同步、批准、发布、开投暂停、批量提交和对账由“仅 admin”调整为“目标 AXON 账户 owner/supervisor 或 admin”。
- 吴思远等普通投手可使用本人 Studio 会话操作其归属的共享账户，不需要全局 admin；无归属用户仍 403，凭据与全局配置仍归 admin。

## 1.1.0（2026-12-14）

- `vevor-ads` 新增 AppLovin/AXON 独立命令入口，覆盖账户、结构、素材、报表、同步、建单、发布、独立开投/暂停、批量素材组和 unknown 对账。
- 新增 `references/applovin.md` 与 plan.json 示例；严格区分 AXON 与 Meta 的对象模型、数据口径和权限边界。
- AXON 使用本人 Studio 会话与模块授权；同步和渠道写仍需服务端 admin，dry-run/live 只由服务端决定，所有写命令必须显式 `--yes`。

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
