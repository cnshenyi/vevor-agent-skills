---
name: vevor-ads
description: VEVOR Meta 与 AppLovin/AXON 广告完整投手工作台。用户要求 Meta 发布/批量上新、查结构、改预算、暂停恢复、订单归因、补片审片，或 AppLovin/AXON 查账户/结构/素材/报表、同步、建单、发布、开投暂停、批量素材组操作与 unknown 对账时，必须使用本 Skill。全程走 vevor-studio 正式 API，不直接写渠道或数据库。
---

# VEVOR 广告投手工作台（Meta / AppLovin AXON）

投手直接用自然语言提出任务，例如「在 US-05 用这两个 SKU 发 CBO/$30」「暂停广告 120...」「查 wsy 近 7 天订单 ROAS」「给这个 SKU 补 6 条素材」「查 AXON 昨天各 SKU 花费」「预览这批 AXON 建单」。本 Skill 负责选择下面的正式命令并解释结果。

## 身份与会话

- 发布和调整：使用投手本人 `VEVOR_STUDIO_USER_JWT`，账户归属由服务端强制校验。
- Meta 只读分析可用 `VEVOR_AGENT_API_KEY`，只允许 `mode: read`；AppLovin 命令使用本人 Studio 会话和模块授权。
- 不使用共享管理员 JWT，不直接调用 Meta Graph 或 AXON API，不修改数据库。AppLovin 同步和渠道写要求本人是目标 AXON 账户的 owner/supervisor 或 admin，不要求全局 admin；403 时停止并检查模块授权与账户归属，不能换令牌绕过。
- 凭据文件：`${XDG_CONFIG_HOME:-~/.config}/vevor-agent-skills/credentials.env`（600），跨 Codex 会话复用。

```bash
node vevor-ads/scripts/login.mjs          # 首次或 JWT 过期/401 时扫码
node vevor-ads/scripts/login.mjs status   # 查登录人、有效期和凭据路径，不显示令牌
```

Studio JWT 默认有期限（当前服务端通常 7 天），不要每次使用前都扫码；只有 `status` 显示失效或接口 401 时才重新登录。

## 一、发布广告：只允许 batch-v2 正式链

**禁止**手工构造广告 payload，**禁止**直接调用通用 drafts、quick-draft、无批次 wizard、auto-launch 或 Graph。单 SKU 与多 SKU 都必须使用下面的 `launch.mjs`，否则会出现命名缺段和 PAUSED 兜底。

### 1. 创建/准备批次

```bash
node vevor-ads/scripts/launch.mjs prepare \
  --account 'GIMC-Vevor-US-05' \
  --sku 'SKU1,SKU2' --kind video --mode CBO --budget 30 --perSku 6 --wait
```

- 支持完整账户名、唯一名称片段、内部 id 或 `act_...`。
- `kind=video|image`；`mode=ABO|CBO`；**预算是每 SKU 每日总预算**，不是单素材预算。
- batch-v2 普通批次的 ABO 会按素材数放大 `budgetPerAdsetMinor`，所以脚本先折算：每素材预算 = 每 SKU 总预算 ÷ 素材数。比如 $40×6 素材时保存约 $6.67/素材，最终是约 $40/日，绝不能直接保存 $40/素材而变成 $240/日。
- 视频每 SKU 1–15 条，图片每 SKU 1–2 张；一次最多 10 个 SKU。
- `--wait` 等素材齐并写回原批次。失败继续原批次，不重新建批。

### 2. 核对，不发布

```bash
node vevor-ads/scripts/launch.mjs brief --batch 6001
```

必须向投手展示：`expectedStatus`、服务端命名预览、`budget`、SKU/素材数量、落地页配置和 `consistency`。`consistency.ok=false` 时停止。预期 ACTIVE 与 PAUSED 不可混淆。

`budget.requestedMinor` 是投手要求的每 SKU 总额，`expectedMinor` 是服务端按素材折算后的实际总额。素材数不能整除美分时只存在几分钱舍入差（例如 $40/6 最终 $40.02），必须原样展示，不能隐藏。

### 3. 明确确认后发布

```bash
node vevor-ads/scripts/launch.mjs confirm --batch 6001 --yes
```

只有投手看过 brief 并明确同意才执行。命令会批准本批待审候选、上传素材、建草稿，并逐条完成 submit → local/remote preflight → approve → publish。已发布批次拒绝重复确认。

### 4. 验收

```bash
node vevor-ads/scripts/launch.mjs status --batch 6001
```

区分已建批、已入队、job succeeded 和 Meta 状态一致。验收同时检查 campaign/adset 的 Graph 创建审计、预算和结构镜像。`consistency.ok=false` 必须原样提示，尤其「预期 ACTIVE、实际 PAUSED」或预算不一致不能宣称开投成功；结构镜像未同步时也只能报「验收未完成」，不能报通过。

## 二、查广告与审核

```bash
node vevor-ads/scripts/ads.mjs structure --account 'GIMC-Vevor-US-05' --q wsy --status ACTIVE
node vevor-ads/scripts/ads.mjs campaign --id 120257205449760460
node vevor-ads/scripts/ads.mjs review --account 'GIMC-Vevor-US-05'
node vevor-ads/scripts/ads.mjs job --id 20463
```

结构与审核来自镜像，必须保留同步时间/新鲜度；发布排障同时看 Graph 审计，不能只看本地状态。

## 三、预算、暂停与恢复

```bash
node vevor-ads/scripts/ads.mjs budget --account 'GIMC-Vevor-US-05' --level campaign --id 1201 --usd 50 --yes
node vevor-ads/scripts/ads.mjs pause --account 'GIMC-Vevor-US-05' --level ad --id 1202 --yes
node vevor-ads/scripts/ads.mjs resume --account 'GIMC-Vevor-US-05' --level adset --id 1203 --yes
```

全部走 `tree-action`（草稿→预检→闸门→发布队列）。CBO 预算只改 campaign，ABO 只改 adset，广告层无预算。必须准确 ID，不猜对象；`resume` 仍受账户 `allow_unpause` 限制。不做直接删除、无审计改名或在线换素材。底层 ops-actions 管理写使用 `confirm=true`，投手 CLI 统一显示为 `--yes`，两者都不能省略。

预算命令会先检查结构镜像，缺失时自动触发一次结构同步并等待；发布成功后再次读回目标金额。只有返回 `verification.ok=true` 且 `actualMinor=expectedMinor` 才算修正完成。同步或读回失败要明确报未完成，不得绕过镜像直接写 Graph，也不得把 job succeeded 当作金额已经正确。

## 四、统计与素材效果

```bash
node vevor-ads/scripts/ads.mjs realtime --account 'GIMC-Vevor-US-05' --campaign wsy --topN 5
node vevor-ads/scripts/ads.mjs orders --account 'GIMC-Vevor-US-05' --campaign wsy --date 2026-11-30
node vevor-ads/scripts/ads.mjs insights --account 'GIMC-Vevor-US-05' --level campaign --from 2026-11-01 --to 2026-11-30
node vevor-ads/scripts/ads.mjs creative-board --accountId 13 --from 2026-11-01 --to 2026-11-30 --assetType video
node vevor-ads/scripts/ads.mjs export-creative-board --accountId 13 --from 2026-11-01 --to 2026-11-30 --out ./素材.xlsx
```

- 今日实时：Meta 自报；订单归因：订单侧口径；insights/镜像：另带同步和结算状态，三者不能混用。
- 查询某系列必须传 `campaign`，不能把全账户当系列。非 `full` 或 `stale` 必须显著说明。
- 大导出返回异步 job 时用 `creative-board-job --id <id>` 继续查看。

## 五、素材处理

```bash
node vevor-ads/scripts/ads.mjs videos --batch 6001
node vevor-ads/scripts/ads.mjs intake --batch 6001 --sku 'SKU1,SKU2' --perSku 6 --yes
node vevor-ads/scripts/ads.mjs intake-picks --batch 6001 --accountId 13 --picks '[{"sku":"SKU1","videoId":"123"}]' --yes
node vevor-ads/scripts/ads.mjs push-media --account 'GIMC-Vevor-US-05' --assetId 66 --yes
node vevor-ads/scripts/ads.mjs media-job --account 'GIMC-Vevor-US-05' --jobId 77
node vevor-ads/scripts/ads.mjs candidates --status pending --limit 20
node vevor-ads/scripts/ads.mjs approve-candidates --ids 11,12 --yes
node vevor-ads/scripts/ads.mjs reject-candidates --ids 13 --note '参数与 PDP 不一致' --yes
node vevor-ads/scripts/ads.mjs asset-creatives --assetId 66
```

素材复用正式补片、媒体上传和候选状态机；禁用素材不可选，驳回必须写原因，上传/转码未完成不能当作 READY。

## 六、同步

```bash
node vevor-ads/scripts/ads.mjs sync --account 'GIMC-Vevor-US-05' --resources structure,insights
```

同步只是入队，不代表最新数据已就绪；随后仍需复查镜像时间和指标。

参数详见 [references/api.md](references/api.md)。

## 七、AppLovin / AXON：使用独立入口

```bash
# 账户、结构、素材与渠道自报表现
node vevor-ads/scripts/applovin.mjs accounts
node vevor-ads/scripts/applovin.mjs campaigns --account 1 --status LIVE
node vevor-ads/scripts/applovin.mjs summary --account 1 --from 2026-12-01 --to 2026-12-14 --window 7d
node vevor-ads/scripts/applovin.mjs performance --account 1 --group-by sku

# 建单预览与发布
node vevor-ads/scripts/applovin.mjs launch-status --account 1
node vevor-ads/scripts/applovin.mjs templates --account 1
node vevor-ads/scripts/applovin.mjs materials --skus 'SKU1,SKU2'
node vevor-ads/scripts/applovin.mjs prepare --input ./plan.json
node vevor-ads/scripts/applovin.mjs preview --draft 301 --stage build
node vevor-ads/scripts/applovin.mjs approve --draft 301 --hash '<draftHash>' --yes
node vevor-ads/scripts/applovin.mjs publish --draft 301 --yes
node vevor-ads/scripts/applovin.mjs job --id 901

# 开投、暂停、批量素材组和 unknown 对账
node vevor-ads/scripts/applovin.mjs activate --draft 301 --note '投手核对预算素材后批准开投' --yes
node vevor-ads/scripts/applovin.mjs pause --draft 301 --note '投手因零单止损暂停该系列' --yes
node vevor-ads/scripts/applovin.mjs bulk-preview --account 1 --pause-ids '8001,8002'
node vevor-ads/scripts/applovin.mjs unknown
```

- AXON 没有 adset，也不沿用 Meta 的 CBO/ABO 命令；`--account` 优先取 `accounts` 返回的本地 id。
- 顺序为 `launch-status → templates/materials → prepare → draft/preview → approve → publish → job`。开投永远是独立预览和独立作业，不能把“已建 PAUSED 树”写成“已开投”。
- dry-run/live 只由服务端开关决定。写命令的 `--yes` 不替代模块授权、账户归属、能力位、额度或写闸门；403/404 均不得换路径绕过。
- 已发出但结果未知的请求只能读回并 `reconcile`，不得重新 publish；AXON 建出的对象没有 DELETE 收尾。
- 报表保留自报口径、ROAS 窗口和 `is_final`，不与 Meta 或数仓订单归因混用。

完整参数、plan.json 示例、同步、批量提交和对账流程见 [references/applovin.md](references/applovin.md)。
