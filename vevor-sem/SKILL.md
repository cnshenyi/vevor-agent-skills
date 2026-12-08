---
name: vevor-sem
description: VEVOR SEM 数仓、QuickBI、销售、爆品、流量、社交广告和 Semrush 情报能力。用户提到 SEM、sem_dw、数仓、QuickBI、爆品榜、销售趋势、流量、订单归因、社交广告、AI 曝光、竞品分析或 ETL 未就绪时，必须使用本 Skill。只读优先，数仓查询必须走白名单和日期范围，禁止扫全库或编造指标。
---

# VEVOR SEM 与经营情报

复用 sem_dw、QuickBI、SEM gateway 和 Semrush 动作。数据源优先级、口径和 ETL 就绪态必须与生产一致。

## 认证与执行

以下命令在技能安装根目录执行（默认 `~/.agents/skills`；自定义安装目录则进入该目录）。

- 只读：`VEVOR_AGENT_API_KEY`，仅允许 `mode: read` 动作。
- 管理写：`VEVOR_STUDIO_ADMIN_JWT` + `confirm=true`。
- 查动作：`node shared/run.mjs list sem`
- 执行：`node shared/run.mjs run <action-id> '<params>'`

先读 [references/api.md](references/api.md) 查动作、白名单表和常见口径。

## 常用流程

1. 先明确日期、市场/站点、账户、SKU 和指标口径。
2. 昨日/T+1 先用 `sem.etl_status` 排除未产出；未 full 时不把 0 当真实 0。
3. 爆品用 `sem.hot_goods`，销售用 `sem.sales_daily` / `sem.sales_history`，流量用 `sem.traffic_trend`。
4. 社交广告用 `sem.social_ads_90d`，区分 selfRev 与 realRev；订单归因不要与 Meta 自报混用。
5. 自定义数仓查询只用 `sem.dw_query` 白名单表与日期范围；gateway 用 `sem.gateway_query`，写接口需审批。
6. 竞品/AI 曝光用 `semrush.vevor_report` 等 Semrush 动作。

## 输出要求

- 返回真实表/动作来源、日期窗口、币种、readiness 和口径。
- 缺数、镜像过期、同步失败或跨口径不可比时明确标注，不把异常值当事实。
- 不编造表名、字段、GMV、ROAS、订单或趋势；查不到就查不到。
