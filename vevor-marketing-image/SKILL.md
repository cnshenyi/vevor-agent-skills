---
name: vevor-marketing-image
description: VEVOR 营销图3.0 生成、折扣码、版式、任务跟进与打包下载。用户提到营销图、广告图、主图、场景图、A/B版、Google/Meta/TikTok 素材、折扣码、价格文案、提示词预览或生成失败时，必须使用本 Skill。未经用户确认不得提交收费生图，也不得编造价格、折扣或素材结果。
---

# VEVOR 营销图

复用营销图3.0 的 PDP 解析、提示词、折扣、版式、QC 和批次链。不要程序化把商品抠图贴进场景，也不要把未验收图片直接发布到广告。

## 认证与入口

- 只读：`VEVOR_AGENT_API_KEY`，仅允许 `mode: read` 动作。
- 提交生成属于受控写：需要管理员 JWT + `confirm=true`。
- 草稿 `marketing.generate_draft` 不直接收费生成；批次状态和打包只读。

以下命令在技能安装根目录执行（默认 `~/.agents/skills`；自定义安装目录则进入该目录）。

命令：

- 查动作：`node shared/run.mjs list marketing`
- 执行：`node shared/run.mjs run <action-id> '<params JSON>'`
- 提交：`node shared/run.mjs run marketing.generate_submit '<params>' --confirm`

参数详见 [references/api.md](references/api.md)。

## 推荐流程

1. 明确 SKU/PDP、站点、渠道、尺寸、张数、是否审核后提交。
2. 需要折扣时先用 `obs.coupon_by_sku` 或 `obs.coupon_by_code` 核实真实码、渠道、有效期和价格，禁止猜码。
3. 用户要预览或修改参数时走 `marketing.generate_draft`，返回 draftId 与确认页。
4. 用户明确直接生成时才走 `marketing.generate_submit`。
5. 用 `marketing.batch_status` 跟进 jobs 和产物，用 `marketing.batch_pack` 获取 zip 下载。
6. 人工检查产品一致性、版式差异、价格/折扣码、文字、裁切和产品完整性；未验收不得用于投放。

## 质量纪律

- 保留真实商品外形、接口、配件和使用方式；场景必须符合商品用途。
- 每个版式保留明确产品位，横版不能截掉产品主体。
- 图上价格、headline 和 PDP 实价一致；折后价重新计算并校验。
- 多版式是构图和信息层级差异，不是同一张近重复图。
- 不把「任务创建成功」说成「图片已生成」，只有 job done 且产物可验收才算完成。
