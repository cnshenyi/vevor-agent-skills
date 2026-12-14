# VEVOR Ads 投手 API 与命令

所有命令在 Skill 安装根目录执行（默认 `~/.agents/skills`）。业务调用使用投手本人用户 JWT；统计动作也支持只读 Agent key。禁止手写 Graph、数据库和通用 draft payload。

## 会话

- `node vevor-ads/scripts/login.mjs`：扫码并保存会话。
- `node vevor-ads/scripts/login.mjs status`：返回 loggedIn/username/role/expiresAt/valid/file，不返回 JWT。
- JWT 过期或接口 401 才重新扫码；凭据文件权限 600。

## 发布 `launch.mjs`

- `accounts`：账户清单。
- `prepare --account <账户> --sku <SKU1,SKU2> [--kind video|image] [--mode ABO|CBO] [--budget 40] [--perSku 6] [--wait]`
  - 调 `/skus/validate`、`/batches`、`/intake`（图片为 `/images/generate`）、批次 PATCH。
  - `--budget` 是每 SKU 每日总预算。ABO 保存 `budgetPerSkuTotalMinor`（请求总额）和折算后的 `budgetPerAdsetMinor`（每素材预算），避免服务端按素材数重复放大。
  - 保存 `objectiveShape=sales`、`launchPaused=false` 和实际预算；最终状态由账户 `allow_unpause` 与批次设置决定。
- `brief --batch <id>`：批次、素材、待审候选、服务端 `naming-preview`、expectedStatus、budget、consistency。`requestedMinor` 为请求总额，`expectedMinor` 为折算后实际总额，`roundingMinor` 为几分钱舍入差。
- `confirm --batch <id> --yes`：候选批准 → media → drafts → submit → local/remote preflight → approve → publish。已发布批次拒绝重复确认。
- `status --batch <id>`：批次状态、publish jobs、campaign/adset Graph 审计、预算与结构镜像一致性。`budgetChecks` 分别给出 expectedMinor/graphMinor/mirrorMinor；镜像未同步或金额不一致时 consistency.ok=false。

## 查询与调整 `ads.mjs`

| 命令 | 必需参数 | 可选参数/说明 |
|---|---|---|
| `structure` | `--account` | `--q --status --limit --offset` |
| `campaign` | `--id` | Meta campaign 数字 ID |
| `review` | `--account` | 审核汇总与新鲜度 |
| `job` | `--id` | publish job 与全部 Graph 审计 |
| `budget` | `--account --level campaign|adset --id --usd --yes` | CBO=campaign，ABO=adset；镜像缺失先同步，成功后读回，返回 verification 才算完成 |
| `pause` / `resume` | `--account --level campaign|adset|ad --id --yes` | tree-action 受控写 |
| `sync` | `--account` | `--resources structure,insights` |

## 统计

- `realtime --account <名称> [--campaign <系列>] [--topN 10]`：`ads.insights_realtime`，今日 Meta 直查。
- `orders --account <名称> [--campaign <系列>] [--date YYYY-MM-DD | --start ... --end ... | --days N] [--topN 10]`：`ads.order_roas`，窗口三选一。
- `insights --account <账户> --level <层级> --from <日期> --to <日期> [--externalId <id>] [--breakdownKey <key>]`。
- `creative-board --from <日期> --to <日期> [--accountId <id>] [--assetType image|video] [--q <关键词>]`。
- `export-creative-board --from <日期> --to <日期> [--accountId <id>] --out <本地.xlsx>`：同步导出直接写二进制；异步返回 job 信息。
- `creative-board-job --id <jobId>`：异步导出状态。

## 素材

- `videos --batch <id>`：批次素材台账。
- `intake --batch <id> --sku <SKU1,SKU2> [--perSku 6] --yes`：自动补片，排除本账户已投放。
- `intake-picks --batch <id> --accountId <id> --picks '[{"sku":"SKU1","videoId":"123"}]' --yes`：指定视频导入。
- `push-media --account <账户> --assetId <id> --yes`：已有素材推 Meta，命中去重返回 reused。
- `media-job --account <账户> --jobId <id>`：上传/转码状态。
- `candidates [--status pending] [--limit 50] [--offset 0]`：候选列表。
- `approve-candidates --ids <id,id> --yes`：批准。
- `reject-candidates --ids <id,id> --note <原因> --yes`：驳回，原因必填。
- `resubmit-candidates --ids <id,id> --yes`：重新送审。
- `asset-creatives --assetId <id>`：素材被哪些 Meta 创意使用。

所有写命令都必须 `--yes`。失败先看原任务与原批次，不盲目重试。

## AppLovin / AXON

使用独立入口 `vevor-ads/scripts/applovin.mjs`，不要把 AXON 数字 ID 传给上述 Meta 命令。账户、结构、素材、报表、同步、建单、发布、开投暂停、批量素材组和 unknown 对账见 [applovin.md](applovin.md)。
