# 官网商品抓取接口说明

## 一键命令

```bash
node vevor-product-scraper/scripts/scrape.mjs --url '<VEVOR PDP URL>' [--site US]
node vevor-product-scraper/scripts/scrape.mjs --sku '<内部 SKU>' [--site US]
```

`--url` 与 `--sku` 二选一。`--site` 使用 OBS pipeline 编码，如 `US/CA/DE/FR/ES/IT`，用于过滤商品行。

## 底层只读动作

- `obs.pdp`：`{url}`，实时抓取官网 PDP，返回 `variants`、`breadcrumb`、`liveCategoryId`。
- `obs.goods_list`：`{skus:['SKU1','SKU2']}`，最多 100 个内部 SKU，返回标题、价格、主图、卖点、库存、站点链接等官方商品资料。

链接模式先执行 `obs.pdp`，将变体 SKU 去重后只调用一次 `obs.goods_list`。SKU 模式不重复抓 PDP。

## 输出结构

```json
{
  "source": { "type": "url", "value": "https://www.vevor.com/...-p_010553713955", "site": null },
  "fetchedAt": "2026-12-01T00:00:00.000Z",
  "pdp": {
    "url": "https://www.vevor.com/...",
    "variants": { "3 Jaws": "WSDDSYJGJJCXI0U1ZV1" },
    "breadcrumb": ["Home", "Tools"],
    "liveCategoryId": "41729"
  },
  "selected": {
    "sku": "WSDDSYJGJJCXI0U1ZV1",
    "webSku": "010553713955",
    "site": "US",
    "title": "VEVOR ...",
    "url": "https://www.vevor.com/...",
    "shopPrice": 619.9,
    "marketPrice": 596.99,
    "discountPrice": "",
    "salesStock": 1997,
    "sellingPoints": ["..."],
    "features": { "Feature1": "..." },
    "mainImage": { "imgUrl": "..." }
  },
  "products": [],
  "warnings": []
}
```

`products` 与 `selected` 的商品字段相同，另含中文标题、分类路径、语言和上下架状态。价格数值与图片路径保持数据源原样，避免隐式换算或拼接错误域名。

## 常用底层命令

在技能安装根目录执行：

```bash
node shared/run.mjs run obs.pdp '{"url":"https://www.vevor.com/...-p_010553713955"}'
node shared/run.mjs run obs.goods_list '{"skus":["WSDDSYJGJJCXI0U1ZV1"]}'
```
