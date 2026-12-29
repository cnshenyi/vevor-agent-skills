---
name: vevor-product-images
description: 获取 VEVOR 商品的 12 张主图（原图 1600px / 大图 1000px）与全部 A+ 详情图，支持输入内部 SKU 编码、VEVOR 官网商品 PDP 链接，以及单个或批量获取并按 SKU 分目录下载到本地。只要用户或上游流程提到抓取/下载/提取 VEVOR 商品主图、12 张主图、轮播图、白底图、场景图、详情图、A+ 图、商品素材图，或给了 SKU/vevor 链接要求拿图，必须使用本 Skill。只读执行，复用 vevor-studio 服务端过 WAF 与 OBS 精确 SKU 映射，禁止自己写爬虫直连 vevor.com 或编造图片 URL。
---

# VEVOR 商品主图与详情图获取

根据给定的 **SKU 编码** 或 **VEVOR 官网 PDP 链接**（支持单条与批量），一次获取每个商品的 **12 张主图**（按官网轮播顺序，默认 1600×1600 `original_img` 原图并附带 1000×1000 `goods_img_big` 大图与 `alt` 描述）及 **PC 端 A+ 详情图**（已过滤站级横幅/导航图标与移动端 `-m` 重复图），并支持直接下载到本地按 `main/` 与 `detail/` 分目录归档。

## 为什么必须走本 Skill 脚本

- 直接 `curl www.vevor.com` 会被 AWS WAF 拦截（返回 `HTTP 202 / 0B`），官网 `/s/<SKU>` 搜索页也会被流量分级导致冷门 SKU 搜不到。
- 本脚本调用 `vevor-studio` 只读动作 `obs.pdp`（`includeMedia: true`），由服务端完成 OBS 精确 SKU→PDP 映射与 WAF 抓取，再由本机直连 `img.vevorstatic.com` / `vevor-goods.vevor.net` CDN 高速下载原图。
- 脚本零第三方依赖（Node.js 20+ 即可运行），既可放在 `vevor-agent-skills` 目录内使用，也可把 `vevor-product-images/` 单目录直接拷给其他智能体独立使用。

## 认证前提（只读）

- 需要 `VEVOR_AGENT_API_KEY`（只读智能体 key），脚本按以下优先级自动读取：
  1. 环境变量：`export VEVOR_AGENT_API_KEY='<key>'`（可选 `VEVOR_STUDIO_URL`，默认 `https://vevor.nextai.pub`）
  2. 用户凭据文件：`${XDG_CONFIG_HOME:-~/.config}/vevor-agent-skills/credentials.env`（可用 `VEVOR_AGENT_SKILLS_CONFIG` 指定路径）
  3. 随内部安装包预置的同目录 `vevor-product-images/credentials.env`（开箱即用，无需手动配置）
- 仅调用只读动作，不需要管理员 JWT，不执行任何写操作。

## 常用命令

以下示例假设当前在技能安装目录（或把路径替换为本 Skill 所在目录）：

```bash
# 1. 按 SKU 获取 12 张主图 + 详情图（输出 JSON 清单）
node vevor-product-images/scripts/fetch-images.mjs --sku 'DDYJGJYYZTSJVWXGI001V1' --site US

# 2. 按官网商品链接获取
node vevor-product-images/scripts/fetch-images.mjs --url 'https://www.vevor.com/...-p_010287747233'

# 3. 批量获取并按 SKU 分目录下载到本地（main/ + detail/ + manifest.json）
node vevor-product-images/scripts/fetch-images.mjs \
  --sku 'DDYJGJYYZTSJVWXGI001V1,TBXGZ2CMSYGBWFU0TV0' \
  --site US \
  --download ./product-images

# 4. 从文本/CSV 文件批量导入（每行一个 SKU 或 PDP 链接，支持混合）
node vevor-product-images/scripts/fetch-images.mjs \
  --input ./skus.txt \
  --site US \
  --download ./product-images \
  --format markdown
```

完整参数、批量文件格式、返回字段与排错说明见 [references/api.md](references/api.md)。

## 下载目录结构

指定 `--download <输出目录>` 后，每个商品会自动归档到独立子目录，文件名保留官网展示序号前缀：

```text
<输出目录>/
├── summary.json
└── <SKU或商品号>/
    ├── manifest.json
    ├── main/
    │   ├── 01_xxx-m100-1.2.jpg      # 白底主图（slot: main）
    │   ├── 02_xxx-f1.jpg            # 场景/卖点图（slot: scene）
    │   ...
    │   └── 12_xxx-m100-12.jpg       # 多角度图（slot: angle）
    └── detail/
        ├── 01_xxx-a100-1.4-pt.jpg   # A+ 详情图（PC 原图，已去重）
        └── ...
```

需要同时下载移动端详情图（`-m.jpg`）或主图视频（`.mp4`）时，追加 `--include-mobile`、`--include-videos`。

## 执行纪律

1. **如实报告数量**：主图通常为 12 张，详情图因商品运营配置而异（实测常见 2~13 张，也可能为 0）。页面实际返回几张就交付几张，禁止编造、拼接或猜测不存在的图片 URL。
2. **多站点明确传 `--site`**：给内部 SKU 时，不同国家站的主图语言/详情图版本可能不同；非美站务必传 `--site DE/CA/UK/FR/ES/IT/AU/EU` 等。
3. **批量控制并发**：默认并发为 2（上限 4），避免触发服务端与图床限频；单品失败不会中断整批，最终按 `summary.json` / `items[].ok` 如实汇报成功与失败项。
4. **交付前核验**：若使用了 `--download`，汇报时给出每个 SKU 的本地目录路径、主图实得张数、详情图实得张数以及 `downloadFailures`（如有）。
