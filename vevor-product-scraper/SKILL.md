---
name: vevor-product-scraper
description: 抓取并整理 VEVOR 官网商品信息。用户给出 vevor.com 或各国家站商品链接、要求抓取 PDP、提取商品标题、SKU、变体、价格、主图、卖点、库存或分类时，必须使用本 Skill。只读执行，支持官网链接和内部 SKU，禁止编造缺失字段或把 OBS 价格说成实时促销价。
---

# VEVOR 官网商品抓取

组合 `obs.pdp` 的官网实时 PDP 解析与 `obs.goods_list` 的官方商品资料，一次返回结构化 JSON。无需写爬虫、处理 WAF、连接数据库或生成营销图。

## 认证与执行

- 只读：`VEVOR_AGENT_API_KEY`，两个底层动作均为 `mode: read`。
- 可选：`VEVOR_STUDIO_URL`，默认 `https://vevor.nextai.pub`。
- 不需要管理员 JWT，不执行 `confirm=true`，也没有任何外部写操作。

以下命令在技能安装根目录执行（默认 `~/.agents/skills`）：

```bash
# 官网商品链接：解析变体并补齐各站点商品资料
node vevor-product-scraper/scripts/scrape.mjs --url 'https://www.vevor.com/...-p_010553713955'

# 内部 SKU：直接查商品资料；多站点商品建议指定站点
node vevor-product-scraper/scripts/scrape.mjs --sku 'WSDDSYJGJJCXI0U1ZV1' --site US
```

参数和返回字段详见 [references/api.md](references/api.md)。

## 结果使用

1. `selected` 是与输入链接的 web SKU 和域名匹配的商品行；无法唯一匹配时为 `null`，不要自行猜一个变体。
2. `products` 保留各变体、站点商品行，可按 `site`、`sku`、`url` 过滤。
3. `pdp.variants` 是官网变体名称到内部 SKU 的映射，`pdp.breadcrumb` 是官网实时面包屑。
4. 标题、价格、主图、卖点、库存等来自 OBS 官方商品资料；`sellingPoints` 和 `features` 已解析为结构化数据。
5. `mainImage` 保留 OBS 返回的图片路径，不编造 CDN 域名；本 Skill 不承诺完整图库或实时促销挂件价格。

## 数据纪律

- 价格字段保留 `shopPrice`、`marketPrice`、`discountPrice` 原始口径，不自行计算折扣或猜币种。
- 缺标题、图片、卖点或选中变体时如实返回空值，并说明来源缺数。
- 非 VEVOR 官网链接会被服务端拒绝，不绕过域名限制。
- 批量抓取应控制并发；一个链接已经能补齐该页所有变体，不要对每个变体重复抓整页。
