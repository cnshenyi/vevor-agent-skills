# VEVOR Agent Skills

六个可直接安装的 Agent Skill，复用 vevor-studio 的统一动作层，不需要同事另写 API、Graph、爬虫或数据库代码。

- `vevor-ads`：Meta + AppLovin/AXON 投手完整工作台（钉钉扫码会话）：Meta batch-v2 发布、预算、暂停恢复、订单归因和素材链；AXON 账户/结构/素材/报表、同步、建单发布、独立开投暂停、批量素材组和 unknown 对账。
- `vevor-marketing-image`：营销图3.0 草稿、提交、版式、折扣码、批次状态与 zip 下载。
- `vevor-obs`：PDP、库存、折扣码、专题、订单、运费、OBS API/SOA。
- `vevor-sem`：爆品、销售、流量、社交广告、sem_dw/QuickBI/Semrush 情报。
- `vevor-product-scraper`：官网链接或 SKU 一键获取标题、变体、价格、主图、卖点、库存和分类。
- `vevor-product-images`：按 SKU 编码或官网 PDP 链接（单条/批量）获取 12 张主图（1600px 原图/1000px 大图）与 A+ 详情图，支持按 SKU 分 `main/` 与 `detail/` 目录下载；零第三方依赖，也支持单目录独立分发给其他智能体。

## 安装

需要 macOS/Linux（Windows 可用 WSL）、Bash 和 Node.js 20+（推荐 22）。解压后执行：

```bash
cd vevor-agent-skills
./install.sh
```

默认安装到 `~/.agents/skills`，会替换这六个 Skill 和 shared 的旧版本，不影响其他 Skill。也可指定其他目录：

```bash
./install.sh /path/to/skills
```

## 认证

向 vevor-studio 管理员申请只读智能体 key（对应服务端 `AGENT_API_KEY`），通过安全渠道分发；不要把管理员 JWT 作为团队公共凭据。

首次运行 `./install.sh` 时会自动询问 Agent key，粘贴一次即可完成安装和配置，输入不会回显；同事不需要执行其他配置命令。

凭据保存为 `${XDG_CONFIG_HOME:-~/.config}/vevor-agent-skills/credentials.env`，文件权限为 600，所有 Skill 自动加载；升级安装不会删除该文件。也可用 `VEVOR_AGENT_SKILLS_CONFIG` 指定其他凭据文件。

仍可只用环境变量，不写文件：

```bash
export VEVOR_AGENT_API_KEY='<只读智能体 key>'
# 只有确需管理员写操作时追加：
export VEVOR_STUDIO_ADMIN_JWT='<管理员 JWT>'
# 可选，默认 https://vevor.nextai.pub
export VEVOR_STUDIO_URL='https://vevor.nextai.pub'
```

智能体 key 只允许 mode: read。Meta 投手命令使用本人钉钉会话并以 `--yes` 确认；通用 ops-actions 管理员写仍需管理员 JWT + `confirm=true`。AppLovin 命令使用本人 Studio 会话与模块授权，同步和渠道写要求本人是目标账户 owner/supervisor 或 admin，不要求全局 admin，不接受共享令牌或换路径绕过。

## 使用

以下命令默认在技能安装根目录执行：

```bash
cd ~/.agents/skills

# 查动作目录（实时事实源）
node shared/run.mjs list ads
node shared/run.mjs list marketing
node shared/run.mjs list obs
node shared/run.mjs list sem

# 官网商品抓取：标题、变体、价格、主图、卖点、库存、分类
node vevor-product-scraper/scripts/scrape.mjs --url 'https://www.vevor.com/...-p_010553713955'
node vevor-product-scraper/scripts/scrape.mjs --sku 'WSDDSYJGJJCXI0U1ZV1' --site US

# 商品 12 张主图 + A+ 详情图获取与批量下载（也支持单目录独立分发）
node vevor-product-images/scripts/fetch-images.mjs --sku 'DDYJGJYYZTSJVWXGI001V1' --site US
node vevor-product-images/scripts/fetch-images.mjs --sku 'DDYJGJYYZTSJVWXGI001V1,TBXGZ2CMSYGBWFU0TV0' --site US --download ./product-images

# 账户查询
node shared/run.mjs run ads.account_lookup '{"name":"GIMC-Vevor-US-03"}'

# 投手发布广告：首次或会话过期时钉钉扫码，之后全程正式API，不操作页面
node vevor-ads/scripts/login.mjs
node vevor-ads/scripts/login.mjs status
node vevor-ads/scripts/launch.mjs accounts
node vevor-ads/scripts/launch.mjs prepare --account 'GIMC-Vevor-US-03' --sku 'SKU1,SKU2' --kind video --mode ABO --budget 40 --perSku 6 --wait
node vevor-ads/scripts/launch.mjs brief --batch <批次ID>
# 核对命名、素材、预算和 ACTIVE/PAUSED，明确确认后才执行：
node vevor-ads/scripts/launch.mjs confirm --batch <批次ID> --yes
node vevor-ads/scripts/launch.mjs status --batch <批次ID>
# --budget 是每 SKU 每日总预算；ABO 自动按素材数折算，brief/status 同时核对请求额和实际额。
# 预算修正只有返回 verification.ok=true 才算完成；镜像未同步或读回不符会明确报未完成。

# 广告结构、预算、暂停/恢复、统计和素材
node vevor-ads/scripts/ads.mjs structure --account 'GIMC-Vevor-US-03' --status ACTIVE
node vevor-ads/scripts/ads.mjs budget --account 'GIMC-Vevor-US-03' --level campaign --id <Meta-ID> --usd 50 --yes
node vevor-ads/scripts/ads.mjs pause --account 'GIMC-Vevor-US-03' --level ad --id <Meta-ID> --yes
node vevor-ads/scripts/ads.mjs realtime --account 'GIMC-Vevor-US-03' --topN 5
node vevor-ads/scripts/ads.mjs orders --account 'GIMC-Vevor-US-03' --date 2026-11-30
node vevor-ads/scripts/ads.mjs creative-board --accountId 15 --from 2026-11-01 --to 2026-11-30 --assetType video

# AppLovin / AXON：独立入口，不把 AXON ID 传给 Meta 命令
node vevor-ads/scripts/applovin.mjs accounts
node vevor-ads/scripts/applovin.mjs campaigns --account <AXON本地账户ID> --status LIVE
node vevor-ads/scripts/applovin.mjs summary --account <AXON本地账户ID> --window 7d
node vevor-ads/scripts/applovin.mjs prepare --input ./plan.json
node vevor-ads/scripts/applovin.mjs preview --draft <草稿ID> --stage build
node vevor-ads/scripts/applovin.mjs publish --draft <草稿ID> --yes
node vevor-ads/scripts/applovin.mjs job --id <作业ID>
# 开投永远单独审批；完整 plan 示例、暂停、批量操作和对账见 vevor-ads/references/applovin.md。

# 爆品趋势
node shared/run.mjs run sem.hot_goods '{"limit":3}'

# 运费
node shared/run.mjs run obs.freight '{"country":"US","zipcode":"90001"}'

# 营销图草稿（不直接收费生成）
node shared/run.mjs run marketing.generate_draft '{"sku":"WSDDSYJGJJCXI0U1ZV1","site":"US","presets":["meta_feed"],"copies":2,"wantHero":true}'

# 管理员写操作示例（请先读动作参数与风险，再显式确认）
node shared/run.mjs run <action-id> '<params>' --confirm
```

每个 Skill 的 `references/` 都有常用动作与参数说明；完整能力以 `/api/ops-actions` 实时目录为准。

## 验收

```bash
# 全部 CLI 做 Node 语法检查
for file in shared/*.mjs vevor-*/scripts/*.mjs; do node --check "$file"; done

# 本人会话有效时做真实只读烟测；不得用发布/开投命令做烟测
node vevor-ads/scripts/applovin.mjs accounts
node vevor-ads/scripts/applovin.mjs campaigns --account <AXON本地账户ID> --limit 1
```

`prepare`、预览和发布链路使用 mock 请求核对接口形状；真实渠道写必须另行明确授权。`release.sh` 负责整包打包、SHA256、GitHub Release 与内网镜像。
