---
name: vevor-obs
description: VEVOR OBS 商品、库存、折扣码、专题页、订单、运费和 OBS API 能力。用户提到 OBS、PDP、SKU 库存、折扣码、专题、置顶、订单、退款、运费、SOA、switch-middle-interface 或 OBS 写操作时，必须使用本 Skill。只读优先，写操作必须管理员审批并 confirm=true。
---

# VEVOR OBS

复用 OBS 域动作和凭据，不代登录、不猜接口。先读 [references/api.md](references/api.md) 和 [references/obs-api-dictionary.md](references/obs-api-dictionary.md)。

## 认证与执行

以下命令在技能安装根目录执行（默认 `~/.agents/skills`；自定义安装目录则进入该目录）。

- 只读：`VEVOR_AGENT_API_KEY`，仅允许 `mode: read` 动作。
- 管理写：`VEVOR_STUDIO_ADMIN_JWT` + `confirm=true`。
- 动作：`node shared/run.mjs list obs`、`node shared/run.mjs run <action-id> '<params>'`。

## 常用流程

### 商品与折扣

- PDP 用 `obs.pdp` 解析链接；库存用 `obs.sales_stock`。
- 折扣先用 `obs.coupon_by_sku`；按码反查用 `obs.coupon_by_code`；按渠道用 `obs.coupon_by_channel`。
- 核对 channel、site、pipeline_code、有效期和 SKU 绑定关系，不把别国/别渠道码当成 US/FB 可用码。

### 专题与订单

- 专题列表/详情用 `obs.special_list/detail`，按 pipeline_code/name/special_id 过滤。
- 订单用 `obs.order_list`，退款用 `obs.refund_list`，库存明细用 `obs.stock_detail`。
- 运费用 `obs.freight`，支持 country/province/zipcode 或 address。

### 通用 API

- `obs.api_query` 只读透传；`obs.api_write` 管理写透传。
- `obs.soa_query` / `obs.soa_write` 走 `base/admin/switch-middle-interface` 的 soaService/soaMethod。
- path 必须以 `/` 开头，参数名、数组形式、分页键和 GET/POST 必须按字典，别猜。

## 写操作纪律

- 只在用户明确批准后执行，并使用管理员 JWT + `confirm=true`。
- 写前备份/读取现状，写后读回验证；高风险 toggle-publish、价格、置顶等必须单独说明影响。
- 不返回或记录 cookie、密码、token，不把凭据写进产物。
