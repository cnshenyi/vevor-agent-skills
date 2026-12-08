# 营销图3.0 动作速查

## 草稿与提交

- `marketing.generate_draft`：生成归一化参数草稿，不直接收费出图。用于先审核/修改。
- `marketing.generate_submit`：直接建生图任务，管理员 + `confirm=true`。

主要参数：

```json
{
  "url": "https://www.vevor.com/...p_010553713955",
  "site": "US",
  "lang": "en",
  "presets": ["meta_feed"],
  "copies": 2,
  "wantHero": true,
  "wantUsage": false,
  "tone": "dark",
  "styles": [],
  "scenePrompt": "真实使用场景与准确产品接触",
  "coupon": "FBUS8"
}
```

- `url` 与 `sku` 二选一；多商品用 `urls` 或 `skus`，一次 1–5 个。
- `presets` 支持 `meta_feed/meta_portrait/meta_story/meta_landscape/tiktok/pin_square/pin_portrait/gdn_square/gdn_portrait/gdn_landscape/gdn_900x1600/gdn_pmax_banner/criteo_square/criteo_portrait/criteo_landscape/reddit_square/reddit_landscape`。
- `bfBadge` 仅 Meta 尺寸：true/{} 或 `{ids:[...], corner:'top-left', discountInBadge:true}`。
- `coupon` 必须先查真实可用码，不得把未知码、过期码印到图上。

## 跟进与下载

- `marketing.batch_status`：`{batchId?}`，省略时列最近 8 个批次。查 job 状态、费用和预览。
- `marketing.batch_pack`：`{batchId}`，返回 zip 下载路径。指引用户点下载按钮，不要逐条贴路径。

## 验收清单

- 产品是否完整、接口/配件/使用动作是否一致；
- 版式是否真正不同，横版产品是否被裁；
- 价格、折扣码、CTA、语言是否准确；
- 所有 job 是否 done，预览是否可打开；
- 如用于广告，再核对 ABO 预算、pixel、PURCHASE、归因与 UTM。
