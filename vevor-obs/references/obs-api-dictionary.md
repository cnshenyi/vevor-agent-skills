# OBS API 字典（速查）

> 查「哪个 OBS 操作走哪个 path、什么参数」，用 obs.api_query（读）/ obs.api_write（写，confirm 铁闸）透传调。别猜参数。

## 透传铁律（先读，90% 坑在这）
1. path 以 `/` 开头（`/admin/special/list` 不是 `admin/special/list`）。
2. 写操作 POST + form；只读 GET + query。
3. 分页键名不统一：订单/退款/商品用 `pageNo/pageSize`；seo/aigc 用 `page/page_size`；special 用 `page/size`。数组参数带 `[]`（`goodSnList[]`）。
4. 返回字段 ≠ 可用 query 过滤：create_user/create_time 在返回行里有，但 API 不支持当 query——拉大页本地筛。

## 高频 API（path 省略前导 `/`）
**专题**：`admin/special/list`(GET, pipeline_code/name/special_id/page/size，行=语种行，返回含 create_user/update_user) · `admin/special/detail`(GET, special_id) · `admin/special/add`(POST, name/pipeline_code/is_publish=0) · `admin/special/toggle-publish`(POST, id/is_publish，最高危) · `admin/special-position/lists`(GET, special_id/platform) · `admin/special-position/edit`(POST form, special_id/position_id/position_index/pipelineCode/platform/type/order/is_show/name/nav_name/lang/content_text) · `admin/special-position/copy-to-special`(POST, target_special_id/source_lang/target_lang必填/position_id/special_id)
**商品**：`goods/goods/query-goods-list`(GET, goodSnList[]数组/pageNo/pageSize) · `goods/goods/edit`(POST) · `goods/price/batch-update-goods-price`(POST)
**订单**：`order/index/list`(GET, pageNo/pageSize/orderStatus/pipelineCode/goodsSn/country；按 SKU 过滤用 goodsSn) · `order/refund/list`(GET, pageNo/pageSize/orderSn/pipelineCode) · `order/index/detail`(GET, orderSn)
**促销**：`promotion/new-activity/list`(POST form 不是 GET, pageNo/pageSize) · `promotion/time-limit/list`(GET, pageNo/pageSize/goodSn/pipelineCode) · `promotion/coupon/add-coupon`(POST)
**库存**：`stock/warehouse/query-stock-detail-list`(GET, goodSnList[]数组/pageNo/pageSize)
**SEO**：`seo/aigc/list`(GET, page/page_size) · `seo/aigc/options`(GET)
**通用**：`admin/public/languages`(GET, 语言列表) · `admin/public/pipelines`(GET, 站点列表) · `base/admin/switch-middle-interface`(POST, soaService/soaMethod 走 obs.soa_query/write)

## 关键坑
- goodSnList[] 是数组不是逗号串（写错报「远程 soa 服务错误」）。
- create_user/update_user 是返回字段，按创建人查 = special_list 传 create_user 参数（工具已本地过滤）。
- new-activity/list 是 POST（写成 GET 报「Page No不能为空」）。
- goods_component_config 是 JSON 字符串；rich_text 改完立即生效，goods_component_config 缓存约 48 分钟。
- 未发布专题预览 URL 加 `?preview=1`。

## 兜底
1. 先查本字典 → 有就用列出的 path+参数。2. 字典没有的：最小参数拉一页看返回结构反推，别盲目试。3. 报「远程 soa 服务错误」= 参数名/格式错（数组写成串、GET 写成 POST、分页键名错），不是网络。4. 调不通就诚实说 + 给替代，别编数据。
