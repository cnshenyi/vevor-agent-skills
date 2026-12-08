# SEM 动作速查

## 经营与爆品

- `sem.hot_goods`：`{limit?}`，最近 N 天支付额/发货额/UV/件数。
- `sem.sales_daily`：`{}`，QuickBI 每日销售快报；只含销售，不含 CPM/CTR。
- `sem.sales_history`：`{limit?}`，销售快照历史。
- `sem.traffic_trend`：`{limit?}`，UV、订单、转化率。
- `sem.chargeback_trend`：`{limit?}`，拒付订单数与拒付率。
- `sem.etl_status`：`{}`，先查昨日报表是否产出完成。

## 社交广告与归因

- `sem.social_ads_90d`：`{days?, topN?, accountId?}`，账户+系列 cost/selfRev/realRev、roasSelf/roasReal。
- `ads.order_roas`：订单归因，详见 vevor-ads；不要与 social_ads_90d 的 realRoi 混叫。
- `sem.attribution_report`：`{days?}`，结算方式与账户双口径。
- `sem.operator_report`：`{days?}`，投手/操作人报表。
- `sem.category_roi`：`{days?}`，类目 ROI。

## 数仓与 gateway

- `sem.dw_query`：`{table, from?, to?, limit?}`。白名单表：
  - `fact_hot_goods_daily`
  - `fact_traffic_daily`
  - `fact_chargeback_fraud_overall_daily`
  - `fact_realtime_hourly`
  - `fact_social_ads_adlevel_daily`
  - `fact_channel_sales_daily`
  - `fact_core_domain_gmv_daily`
  - `fact_tiktok_sku_video_match`
- `sem.gateway_query`：按白名单 path 查询；`sem.gateway_write` 管理写 + confirm=true。
- `sem.qbi_report`：QuickBI 报表目录与参数，先读目录再选 pageId。

## TikTok 与竞品

- `sem.tiktok_sku_match`：`{sku?, topN?}`，视频×SKU 销量/GMV/达人。
- `semrush.vevor_report`：`{days?, limit?}`，vevor AI 曝光趋势和热门话题。
- `sem.gw.*`、`sem.*` 的完整实时动作用 `node shared/run.mjs list sem` 发现，不凭记忆猜参数。
