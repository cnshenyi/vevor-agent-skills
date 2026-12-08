# OBS 动作速查

## 商品/库存/折扣

- `obs.pdp`：`{url}`，解析变体 SKU、面包屑、分类 ID。
- `obs.sales_stock`：`{skus:['SKU1','SKU2'], site:'US'}`，≤100 个。
- `obs.coupon_by_sku`：`{sku, channel?, active?}`，查 SKU 可用码。
- `obs.coupon_by_code`：`{code}`，按码反查详情与 SKU 列表。
- `obs.coupon_by_channel`：`{channel:'FB', site?'US'?}`，只含「全部商品」渠道码；SKU 绑定/运营促销码改用 `coupon_by_sku`。
- `obs.goods_list`、`obs.goods_edit`、`obs.price_batch_update`、`obs.stock_detail`。

## 专题/订单/运费

- `obs.special_list`：`{pipeline_code?, name?, special_id?, page?, size?}`。
- `obs.special_detail`：`{special_id}`。
- `obs.order_list`：`{pageNo,pageSize,orderStatus?,pipelineCode?,goodsSn?,country?}`。
- `obs.refund_list`：`{pageNo,pageSize,orderSn?,pipelineCode?}`。
- `obs.freight`：`{country, province?, zipcode?}` 或 `{address}`。

## 通用接口

- `obs.api_query`：`{path:'/...', method:'GET'|'POST', query?, form?, json?}`。
- `obs.api_write`：同形，管理员 + `confirm=true`。
- `obs.soa_query`：`{soaService, soaMethod, body}`；`obs.soa_write` 管理写。
- `obs.sku_top_landing`：`{pdpUrl, order, pipelineCode?}`，管理写。

## 提醒

- path 以 `/` 开头；数组参数按接口要求写 `goodSnList[]`，不是逗号串。
- special 用 `page/size`；订单/退款/商品用 `pageNo/pageSize`；seo/aigc 用 `page/page_size`。
- 新活动列表 `promotion/new-activity/list` 用 POST form，不是 GET。
