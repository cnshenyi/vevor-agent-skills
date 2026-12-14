# AppLovin / AXON 广告操作

所有命令在 Skill 安装根目录执行（默认 `~/.agents/skills`），入口为 `node vevor-ads/scripts/applovin.mjs <command>`。只调用 vevor-studio 的 `/api/applovin-ads/*` 正式路由，不直接访问 AXON、不写数据库、不构造渠道原始写请求。

## 1. 身份、账户与对象模型

- 使用投手本人 `VEVOR_STUDIO_USER_JWT`；会话失效时按 `login.mjs` 的既有规则重新扫码。
- 读取要求本人拥有 `applovin-ads` 模块权限。同步和渠道写要求本人是目标账户的 owner/supervisor 或 admin；普通投手不需要全局 admin。403 时停止并检查模块授权与账户归属，不换用共享管理员令牌。
- `--account` 接受 `accounts` 返回的本地 `account.id`、完整账户名或唯一名称片段。建单和写操作最终都解析成明确的本地 id；渠道 `external_id` 不是本地主键。
- AXON 是 `campaign → creative_set → asset` 的两层投放树加共享素材池，没有 Meta 的 adset，也没有本 Skill 的 CBO/ABO 预算修改命令。定向在 campaign，creative_set 可挂到多个 campaign。
- 所有写命令都要求 `--yes`。`--yes` 只是操作者确认，不会替代模块授权、目标账户归属、能力位、额度、dry-run/live 或幂等闸门。

## 2. 账户、结构、素材与同步

```bash
# 账户和单账户镜像快照
node vevor-ads/scripts/applovin.mjs accounts
node vevor-ads/scripts/applovin.mjs account --account 1

# 广告、素材组、素材、渠道操作日志
node vevor-ads/scripts/applovin.mjs campaigns --account 1 --status LIVE --q wushuyun --limit 50
node vevor-ads/scripts/applovin.mjs campaign --account 1 --id 700630201
node vevor-ads/scripts/applovin.mjs creative-sets --account 1 --q 'SKU1' --limit 50
node vevor-ads/scripts/applovin.mjs assets --account 1 --asset-type video --status ACTIVE
node vevor-ads/scripts/applovin.mjs operations --account 1 --operation-type campaign.create --campaign-id 700630201

# 策略、错误预算和同步台账
node vevor-ads/scripts/applovin.mjs policy --account 1
node vevor-ads/scripts/applovin.mjs operator-codes
node vevor-ads/scripts/applovin.mjs budget
node vevor-ads/scripts/applovin.mjs budget-errors --account 1 --limit 50
node vevor-ads/scripts/applovin.mjs sync-runs --account 1 --limit 50

# 归属投手/主管或 admin 触发同步；只入队，不代表数据已经刷新
node vevor-ads/scripts/applovin.mjs sync --account 1 --targets structure,facts --yes
```

`campaigns` 支持 `--order-by remote_created_at|name|start_date`；分页参数为 `--limit --offset`。`assets` 的 `--asset-type` 和 `--status` 按镜像原值筛选。同步返回 `created=false` 表示已有同类在途作业，不是失败。

结构、素材和报表查询只读本地镜像，不会因刷新页面而打渠道。必须同时看 `synced_at`、各资源最近成功时间和 `is_final`；缺数据时先检查同步，不把空镜像当成渠道没有对象。

## 3. 表现报表

```bash
# 区间汇总与日趋势；window 可选 1d/3d/7d/30d，默认 7d
node vevor-ads/scripts/applovin.mjs summary --account 1 --from 2026-12-01 --to 2026-12-14 --window 7d

# 广告排行；可按真人、SKU、国家聚合
node vevor-ads/scripts/applovin.mjs performance --account 1 --from 2026-12-01 --to 2026-12-14 --group-by operator --order-by cost --limit 200
node vevor-ads/scripts/applovin.mjs performance --account 1 --group-by sku

# 指定日期 campaign 与 creative_set 两个粒度的花费核对
node vevor-ads/scripts/applovin.mjs acceptance --account 1 --day 2026-12-14 --level campaign
node vevor-ads/scripts/applovin.mjs acceptance --account 1 --day 2026-12-14 --level creative_set
```

- 营收是渠道自报，不是订单归因。`revenue_Nd_usd = cost × roas_Nd / 100`；响应里的 `roas_Nd` 已转成比值，`3.00` 表示 3 倍。
- `performance` 固定展示 7 日窗口指标；`summary --window` 才切换汇总窗口。
- `group_by` 只支持 `operator|sku|country`；不传则只返回广告排行。
- 近 31 天的长窗 ROAS 可能继续变化。保留 `is_final`、`finalThrough` 和 `notFinalDays`，不得把未定档值当最终结论。

## 4. 建单、发布与开投

### 4.1 先确认服务端模式与人工模板

```bash
node vevor-ads/scripts/applovin.mjs launch-status --account 1
node vevor-ads/scripts/applovin.mjs templates --account 1 --limit 5
node vevor-ads/scripts/applovin.mjs materials --skus 'SKU1,SKU2'
```

`launch-status` 的 `flags` 是唯一可信模式来源：客户端不能指定 dry-run 或 live。路由返回 404 可能表示 `APPLOVIN_LAUNCH_ENABLED=false`，此时不要改 API 路径重试。

素材必须满足 AXON 的竖版、时长和文件约束；Meta 已通过的横版素材不能直接当成 AXON 合格素材。素材若缺 `localHash`，先计算指纹：

```bash
node vevor-ads/scripts/applovin.mjs fingerprint --asset-ids '101,102'
```

指纹计算只读取素材字节并写本地缓存，不发渠道写请求。

### 4.2 准备 plan.json 并编译草稿

`prepare` 只把 SKU、素材引用和编译设置交给服务端，由服务端拉主数据、库存、人工模板并编译，不接受渠道原始 campaign body。

```json
{
  "accountId": 1,
  "kind": "dpa",
  "settings": {
    "dailyBudgetMinor": 3000,
    "assetsPerSet": 5,
    "startDateOffsetDays": 1,
    "requireStock": true,
    "templateOperationId": "可选：templates 返回的 operationId",
    "catalogId": "账户存在多个 catalog 时必填",
    "variantSetId": "需要指定子集时填写"
  },
  "skus": [
    {
      "sku": "SKU1",
      "materials": [
        {
          "localAssetId": 101,
          "localHash": "fingerprint 返回的 sha256",
          "fileName": "SKU1-01.mp4",
          "assetType": "video"
        }
      ]
    }
  ]
}
```

- `dailyBudgetMinor` 是每日预算的美元次单位，$30 应写 `3000`。
- 可用编译设置还包括 `project`、`campaignLandingBase`、`roasDay`、`roasTarget`、`budgetCountry`、`targeting`、`shape`、`materialType`、`materialSource`、`withIdMacros`、`minorBudgetFloor` 和 `extraAssets`。不确定时不要猜，先看模板和服务端错误。
- 每个 SKU 的 `materials` 还可带 `sourceRef`、`source`、`qc`；每项可单独设置 `project`、`landingBase`、`extraAssets`。
- 单批最多 20 个 SKU、每 SKU 最多 30 个素材。服务端会先完成外部依赖检查再占序号和建草稿。

```bash
node vevor-ads/scripts/applovin.mjs prepare --input ./plan.json
node vevor-ads/scripts/applovin.mjs batches --account 1
node vevor-ads/scripts/applovin.mjs batch --id 88
node vevor-ads/scripts/applovin.mjs draft --id 301
```

`207 PARTIAL_BUILD` 不是全成功；必须逐条展示失败 SKU。批次已建或序号已占时不重新建一批来掩盖问题。

### 4.3 预览、批准、发布、验收

```bash
# 预览建单；activate/pause 也必须分别预览
node vevor-ads/scripts/applovin.mjs preview --draft 301 --stage build

# 批准必须锚定 draft 返回的 draftHash
node vevor-ads/scripts/applovin.mjs approve --draft 301 --hash '<draftHash>' --yes

# 发布建单只入队；worker 才执行渠道写
node vevor-ads/scripts/applovin.mjs publish --draft 301 --yes
node vevor-ads/scripts/applovin.mjs job --id 901
node vevor-ads/scripts/applovin.mjs batch --id 88
```

先核对草稿里的命名、预算、库存、落地页、素材分组、模板、影响面和全部闸门。批准哈希变化说明内容已漂移，必须重新阅读和预览。`publish` 默认只建 PAUSED 树，不含开投步骤；`job` 返回入队或 dry-run 结果不等于渠道状态已经验收。

### 4.4 开投与暂停是两个独立作业

```bash
node vevor-ads/scripts/applovin.mjs preview --draft 301 --stage activate
node vevor-ads/scripts/applovin.mjs activate --draft 301 --note '投手张三核对预算与素材后批准开投' --yes

node vevor-ads/scripts/applovin.mjs preview --draft 301 --stage pause
node vevor-ads/scripts/applovin.mjs pause --draft 301 --note '投手张三因零单止损暂停该系列' --yes
```

- 开投会立即开始花钱，要求服务端 `allow_unpause=true`、预算上限和不少于 10 字的备注。
- 暂停不需要 `allow_unpause`，但仍需 `--yes` 和备注。渠道没有 DELETE，暂停是收场方式。
- 已存在 `remote_campaign_id` 的草稿不得再次 publish 建单。失败或超时后先看原 job，不盲目重试。
- 开投/暂停后用 `job` 看原作业，再通过正规同步和 `campaign` 读回状态；不能只凭“已入队”宣称 LIVE 或 PAUSED。

## 5. 批量暂停、恢复与挂载 creative_set

```bash
# 预览零台账、零渠道写
node vevor-ads/scripts/applovin.mjs bulk-preview --account 1 --pause-ids '8001,8002'
node vevor-ads/scripts/applovin.mjs bulk-preview --account 1 --unpause-ids '8003' --attach-campaign 700630201 --attach-ids '8003,8004'

# 预览确认后提交原清单；备注至少 10 字
node vevor-ads/scripts/applovin.mjs bulk-submit --account 1 --pause-ids '8001,8002' --note '投手张三确认两组素材停止投放' --yes
node vevor-ads/scripts/applovin.mjs bulk-batch --id 99
node vevor-ads/scripts/applovin.mjs bulk-batches --account 1
```

同一素材组不能同时出现在暂停和恢复清单。挂载必须同时给 `--attach-campaign` 与 `--attach-ids`。预览差异基于镜像，可能过期；服务端提交时会重新过闸。批量恢复和挂载 LIVE campaign 会开始花钱，不得只当普通状态修改。

## 6. unknown 与人工对账

```bash
node vevor-ads/scripts/applovin.mjs unknown
node vevor-ads/scripts/applovin.mjs unknown --batch 88
node vevor-ads/scripts/applovin.mjs job --id 901

# 只有人工在渠道后台读回后才能收口；此命令只改台账，不重发请求
node vevor-ads/scripts/applovin.mjs reconcile --job 901 --state succeeded --note '后台已读到 campaign 700630201 且状态一致' --yes
```

`unknown` 表示写请求已发出但结果未知。它可能已建出真实对象，而 AXON 没有 DELETE；此时禁止重新 publish。先读回对象 ID、状态和花费，再把 `reconcile --state succeeded|failed` 的结果与原 job、步骤台账一起验收。

## 7. 不在本入口做的事

凭据增删改、账户归属、ceilings、能力位、投手代号修改和错误预算冷却属于管理员配置面，不在投手日常命令里提供。也不要把 Meta 的 `ads.mjs budget/pause/resume` 用在 AXON 数字 ID 上；两条命令链的对象模型和权限模型不同。
