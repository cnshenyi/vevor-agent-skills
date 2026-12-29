# VEVOR 商品主图与详情图接口说明

## 命令格式

```bash
node vevor-product-images/scripts/fetch-images.mjs [选项] [SKU或链接...]
```

支持位置参数与命名参数混用，自动识别 `https://...` 为链接、其余为 SKU 编码，自动去重保序。

### 参数清单

| 参数 | 说明 | 默认值 |
| --- | --- | --- |
| `--sku <SKU>` | 内部 SKU 编码，支持逗号分隔或重复传入 | — |
| `--url <URL>` | VEVOR 官网 PDP 商品链接，支持重复传入 | — |
| `--input <路径>` | 批量输入文件（`.txt` / `.csv`，每行一条 SKU 或链接，忽略空行与 `#` 注释；CSV 默认取首列含 SKU/URL 的单元格） | — |
| `--site <站点>` | 目标站点编码（如 `US/CA/DE/UK/FR/ES/IT/AU/MX/EU`）；传 SKU 时按该站点解析商品行 | 空（美站优先） |
| `--quality <档位>` | 主图优先清晰度：`origin`（1600×1600 原图优先，缺失时回落大图）或 `big`（1000×1000 大图优先） | `origin` |
| `--download <目录>` | 将主图与详情图下载到指定本地目录（按 SKU 分 `main/` 与 `detail/` 子目录） | 不下载 |
| `--include-mobile` | 配合 `--download` 同时下载移动端详情图（`-m.jpg`）到 `detail-mobile/` | `false` |
| `--include-videos` | 配合 `--download` 同时下载主图视频（`.mp4`）到 `videos/` | `false` |
| `--concurrency <N>` | 批量商品抓取并发数（1~4） | `2` |
| `--format <格式>` | 终端输出格式：`json` 或 `markdown` | `json` |
| `--out <路径>` | 同时将输出结果写入文件 | 不写文件 |
| `--strict` | 批量执行中只要有任意商品失败即返回非 0 退出码 | `false` |

## 底层服务端动作

只调用一个只读动作：

- `POST /api/ops-actions/obs.pdp/run`
- 请求体：
  ```json
  {
    "params": {
      "sku": "DDYJGJYYZTSJVWXGI001V1",
      "site": "US",
      "includeMedia": true
    }
  }
  ```
  或传 `url` 替代 `sku`。

## 输出 JSON 结构

```json
{
  "fetchedAt": "2026-12-29T04:00:00.000Z",
  "studioUrl": "https://vevor.nextai.pub",
  "quality": "origin",
  "total": 1,
  "succeeded": 1,
  "failed": 0,
  "items": [
    {
      "ok": true,
      "input": "DDYJGJYYZTSJVWXGI001V1",
      "inputType": "sku",
      "sku": "DDYJGJYYZTSJVWXGI001V1",
      "site": "US",
      "url": "https://www.vevor.com/...",
      "title": "VEVOR ...",
      "sources": {
        "main": "agg-list",
        "detail": "vevor-goods-product"
      },
      "counts": {
        "main": 12,
        "detail": 6,
        "mobileDetail": 0,
        "videos": 0
      },
      "mainImages": [
        {
          "index": 1,
          "url": "https://img.vevorstatic.com/us%2F...%2Foriginal_img-v5%2F...-m100-1.2.jpg",
          "origin": "https://img.vevorstatic.com/us%2F...%2Foriginal_img-v5%2F...-m100-1.2.jpg",
          "big": "https://img.vevorstatic.com/us%2F...%2Fgoods_img_big-v5%2F...-m100-1.2.jpg",
          "filename": "...-m100-1.2.jpg",
          "slot": "main",
          "alt": "...",
          "localPath": "/abs/path/.../main/01_...-m100-1.2.jpg"
        }
      ],
      "detailImages": [
        {
          "index": 1,
          "url": "https://vevor-goods.vevor.net/product/.../...-a100-1.4-pt.jpg",
          "filename": "...-a100-1.4-pt.jpg",
          "alt": "...",
          "localPath": "/abs/path/.../detail/01_...-a100-1.4-pt.jpg"
        }
      ],
      "mobileDetailImages": [],
      "videos": [],
      "warnings": [],
      "downloadDir": "/abs/path/...",
      "downloadFailures": []
    }
  ]
}
```

## 常见异常与处理

- **未配置凭据**：设置 `VEVOR_AGENT_API_KEY` 环境变量，或写入 `~/.config/vevor-agent-skills/credentials.env`。
- **OBS 未找到 SKU / 目标站点无商品行**：核对 SKU 编码与 `--site`（错误信息会列出该 SKU 在 OBS 中实际存在的站点），或改传官网商品 PDP 链接。
- **单张图片下载失败**：脚本会自动重试 2 次并校验文件头魔数（防止把错误 HTML 存成 `.jpg`）；若仍失败会记入 `downloadFailures`，不中断其余图片。
- **主图不足 12 张或详情图为 0**：部分老品或特定小站商品在官网上本身配置不足 12 张或未上 A+ 图，属于页面真实数据，以 `sources` 与 `warnings` 为准。
