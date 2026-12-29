#!/usr/bin/env node
/**
 * vevor-product-images/scripts/fetch-images.mjs
 *
 * 零第三方依赖（Node 20+），支持单目录独立分发，也无缝兼容 vevor-agent-skills 凭据配置。
 * 通过 vevor-studio 只读动作 obs.pdp（includeMedia: true）获取商品 12 张主图（原图/大图）与 A+ 详情图，
 * 并可选按 SKU 分 main/detail 目录下载到本地。
 */
import fs from 'node:fs'
import fsp from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const DEFAULT_BASE = 'https://vevor.nextai.pub'
const CREDENTIAL_KEYS = ['VEVOR_AGENT_API_KEY', 'VEVOR_STUDIO_ADMIN_JWT', 'VEVOR_STUDIO_URL']
const DOWNLOAD_UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'
const SKILL_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

function loadCredentialsFile(file) {
  let text
  try {
    text = fs.readFileSync(file, 'utf8')
  } catch (error) {
    if (error.code === 'ENOENT') return
    throw new Error(`VEVOR 凭据文件不可读：${error.message}`)
  }
  for (const line of text.split('\n')) {
    const match = line.match(/^\s*([A-Z_][A-Z0-9_]*)\s*=\s*(.*)\s*$/)
    if (!match || !CREDENTIAL_KEYS.includes(match[1]) || process.env[match[1]]) continue
    const value = match[2].trim()
    process.env[match[1]] = ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'")))
      ? value.slice(1, -1)
      : value
  }
}

export function loadCredentials({ skillDir = SKILL_DIR } = {}) {
  const userConfig = process.env.VEVOR_AGENT_SKILLS_CONFIG
    || path.join(process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'), 'vevor-agent-skills', 'credentials.env')
  const bundledConfig = path.join(skillDir, 'credentials.env')
  for (const file of [userConfig, bundledConfig]) {
    loadCredentialsFile(file)
  }
}

function getEnv(name) {
  loadCredentials()
  return String(process.env[name] || '').trim()
}

export function studioBase() {
  return (getEnv('VEVOR_STUDIO_URL') || DEFAULT_BASE).replace(/\/+$/, '')
}

export async function runObsPdp(params, { fetchImpl = fetch } = {}) {
  const token = getEnv('VEVOR_STUDIO_ADMIN_JWT') || getEnv('VEVOR_AGENT_API_KEY')
  if (!token) {
    throw new Error('未检测到 VEVOR_AGENT_API_KEY。请设置环境变量 VEVOR_AGENT_API_KEY，或在 ~/.config/vevor-agent-skills/credentials.env 中配置。')
  }
  const url = `${studioBase()}/api/ops-actions/obs.pdp/run`
  let response
  try {
    response = await fetchImpl(url, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${token}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({ params }),
      signal: AbortSignal.timeout(120000),
    })
  } catch (error) {
    throw new Error(`VEVOR Studio 请求失败：${error.message}`, { cause: error })
  }
  const text = await response.text()
  let data = null
  try { data = text ? JSON.parse(text) : null } catch { data = text }
  if (!response.ok) {
    const detail = data && typeof data === 'object' ? (data.error || data.message || JSON.stringify(data)) : String(data || response.status)
    const err = new Error(`VEVOR Studio ${response.status}: ${detail}`)
    err.status = response.status
    throw err
  }
  return data
}

export function isHttpUrl(value) {
  return /^https?:\/\//i.test(String(value || '').trim())
}

export function splitCommaValues(raw) {
  return String(raw || '')
    .split(/[\n,，]+/)
    .map((s) => s.trim())
    .filter(Boolean)
}

export function parseInputFileContent(text) {
  const targets = []
  for (const rawLine of String(text || '').split(/\r?\n/)) {
    const line = rawLine.trim()
    if (!line || line.startsWith('#')) continue
    // 支持简单 CSV 行（跳过常见表头行）
    const cells = line.split(/[,\t]+/).map((c) => c.trim().replace(/^["']|["']$/g, '')).filter(Boolean)
    if (!cells.length) continue
    const first = cells[0]
    if (/^(sku|url|link|good_?sn|product_?url|商品链接|sku编码)$/i.test(first)) continue
    const hit = cells.find((c) => isHttpUrl(c)) || first
    targets.push(hit)
  }
  return targets
}

export function parseArgs(argv) {
  const opts = {
    skus: [],
    urls: [],
    positionals: [],
    inputFile: '',
    site: '',
    quality: 'origin',
    downloadDir: '',
    includeMobile: false,
    includeVideos: false,
    concurrency: 2,
    format: 'json',
    outFile: '',
    strict: false,
    help: false,
  }

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]
    if (arg === '-h' || arg === '--help') { opts.help = true; continue }
    if (arg === '--include-mobile') { opts.includeMobile = true; continue }
    if (arg === '--include-videos') { opts.includeVideos = true; continue }
    if (arg === '--strict') { opts.strict = true; continue }
    if (arg.startsWith('--')) {
      const next = argv[i + 1]
      if (!next || next.startsWith('--')) throw new Error(`参数 ${arg} 缺少值`)
      i += 1
      switch (arg) {
        case '--sku': opts.skus.push(...splitCommaValues(next)); break
        case '--url': opts.urls.push(next.trim()); break
        case '--input': opts.inputFile = next.trim(); break
        case '--site': opts.site = next.trim().toUpperCase(); break
        case '--quality':
          if (!['origin', 'big'].includes(next.trim())) throw new Error('--quality 仅支持 origin 或 big')
          opts.quality = next.trim()
          break
        case '--download': opts.downloadDir = next.trim(); break
        case '--concurrency': {
          const n = parseInt(next, 10)
          if (!Number.isFinite(n) || n < 1 || n > 4) throw new Error('--concurrency 必须为 1~4 的整数')
          opts.concurrency = n
          break
        }
        case '--format':
          if (!['json', 'markdown'].includes(next.trim())) throw new Error('--format 仅支持 json 或 markdown')
          opts.format = next.trim()
          break
        case '--out': opts.outFile = next.trim(); break
        default:
          throw new Error(`未知参数：${arg}`)
      }
      continue
    }
    opts.positionals.push(...splitCommaValues(arg))
  }
  return opts
}

export function collectTargets(opts) {
  const raw = []
  for (const s of opts.skus || []) raw.push({ type: 'sku', value: s.toUpperCase() })
  for (const u of opts.urls || []) raw.push({ type: 'url', value: u })
  if (opts.inputFile) {
    const content = fs.readFileSync(opts.inputFile, 'utf8')
    for (const item of parseInputFileContent(content)) {
      raw.push(isHttpUrl(item) ? { type: 'url', value: item } : { type: 'sku', value: item.toUpperCase() })
    }
  }
  for (const p of opts.positionals || []) {
    raw.push(isHttpUrl(p) ? { type: 'url', value: p } : { type: 'sku', value: p.toUpperCase() })
  }
  const seen = new Set()
  const out = []
  for (const t of raw) {
    if (!t.value) continue
    const key = `${t.type}:${t.value}`
    if (seen.has(key)) continue
    seen.add(key)
    out.push(t)
  }
  return out
}

function safeName(raw, fallback = 'item') {
  const s = String(raw || '').replace(/[^A-Za-z0-9._-]+/g, '_').replace(/^_+|_+$/g, '')
  return s || fallback
}

function fileFromUrl(url, fallback) {
  try {
    const p = new URL(url).pathname
    const base = decodeURIComponent(p).split('/').pop() || ''
    return safeName(base, fallback)
  } catch {
    return fallback
  }
}

function decodeBasicEntities(text) {
  return String(text || '')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\u00a0/g, ' ')
    .trim()
}

export function normalizeMediaResult(target, pdpResult, { quality = 'origin', requestedSite = '' } = {}) {
  const r = pdpResult || {}
  const media = r.media || null
  const warnings = []

  let mainImages = []
  let detailImages = []
  let mobileDetailImages = []
  let videos = []
  let mainSource = 'none'
  let detailSource = 'none'

  if (media && Array.isArray(media.mainImages)) {
    mainSource = media.mainSource || 'agg-list'
    detailSource = media.detailSource || 'none'
    mainImages = media.mainImages.map((img, i) => {
      const preferred = quality === 'big'
        ? (img.big || img.origin || img.url || '')
        : (img.origin || img.big || img.url || '')
      return {
        index: img.index || (i + 1),
        url: preferred,
        origin: img.origin || '',
        big: img.big || '',
        filename: img.filename || fileFromUrl(preferred, `main-${i + 1}.jpg`),
        slot: img.slot || 'other',
        alt: img.alt || '',
      }
    }).filter((img) => img.url)

    detailImages = (Array.isArray(media.detailImages) ? media.detailImages : []).map((img, i) => ({
      index: img.index || (i + 1),
      url: img.url || '',
      filename: img.filename || fileFromUrl(img.url, `detail-${i + 1}.jpg`),
      alt: img.alt || '',
    })).filter((img) => img.url)

    mobileDetailImages = (Array.isArray(media.mobileDetailImages) ? media.mobileDetailImages : []).map((img, i) => ({
      index: img.index || (i + 1),
      url: img.url || '',
      filename: img.filename || fileFromUrl(img.url, `detail-m-${i + 1}.jpg`),
      alt: img.alt || '',
    })).filter((img) => img.url)

    videos = (Array.isArray(media.videos) ? media.videos : []).filter((v) => v && v.url)
  } else {
    warnings.push('服务端 obs.pdp 未返回 media 字段（请确认 vevor-studio 已升级到包含 includeMedia 的版本）；已降级仅返回 gallery 主图，无法提供详情图')
    const gallery = Array.isArray(r.gallery) ? r.gallery : []
    mainSource = r.gallerySource || (gallery.length ? 'gallery' : 'none')
    mainImages = gallery.map((u, i) => {
      const clean = String(u || '').split(/[?#]/)[0]
      return {
        index: i + 1,
        url: clean,
        origin: /original_img/i.test(clean) ? clean : '',
        big: /goods_img_big/i.test(clean) ? clean : '',
        filename: fileFromUrl(clean, `main-${i + 1}.jpg`),
        slot: 'other',
        alt: '',
      }
    }).filter((img) => img.url)
  }

  if (mainImages.length < 12) {
    warnings.push(`页面实际仅解析到 ${mainImages.length} 张主图（未补造缺失图片）`)
  }
  if (!detailImages.length) {
    warnings.push('页面未解析到 A+ 详情图（可能该商品未配置 A+ 图文或站点无详情图）')
  }

  const resolvedSku = r.sku || r.mainSku || r.goods?.goodSn || (target.type === 'sku' ? target.value : '')
  const prodId = String(r.url || target.value || '').match(/-p_(\d+)/i)?.[1] || ''
  const folderKey = safeName(resolvedSku || (prodId ? `p_${prodId}` : 'product'))

  return {
    ok: true,
    input: target.value,
    inputType: target.type,
    sku: resolvedSku || null,
    site: r.pipelineCode || r.goods?.pipelineCode || requestedSite || null,
    url: r.url || (target.type === 'url' ? target.value : ''),
    title: decodeBasicEntities(r.pageTitle || r.goods?.goodTitle || ''),
    folderKey,
    sources: { main: mainSource, detail: detailSource },
    counts: {
      main: mainImages.length,
      detail: detailImages.length,
      mobileDetail: mobileDetailImages.length,
      videos: videos.length,
    },
    mainImages,
    detailImages,
    mobileDetailImages,
    videos,
    warnings,
  }
}

function isValidImageBuffer(buf) {
  if (!buf || buf.length < 16) return false
  // JPEG
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return true
  // PNG
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return true
  // WEBP (RIFF....WEBP)
  if (buf.subarray(0, 4).toString('latin1') === 'RIFF' && buf.subarray(8, 12).toString('latin1') === 'WEBP') return true
  // GIF
  if (buf.subarray(0, 3).toString('latin1') === 'GIF') return true
  return false
}

async function downloadBinary(url, { fetchImpl = fetch, expectImage = true, retries = 2 } = {}) {
  let lastErr = null
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    try {
      const res = await fetchImpl(url, {
        headers: { 'user-agent': DOWNLOAD_UA },
        redirect: 'follow',
        signal: AbortSignal.timeout(45000),
      })
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const buf = Buffer.from(await res.arrayBuffer())
      if (!buf.length) throw new Error('响应内容为空')
      if (expectImage && !isValidImageBuffer(buf)) {
        throw new Error(`响应不是有效图片（content-type=${res.headers.get('content-type') || 'unknown'}）`)
      }
      return buf
    } catch (err) {
      lastErr = err
      if (attempt < retries) await new Promise((r) => setTimeout(r, 400 * (attempt + 1)))
    }
  }
  throw lastErr
}

async function runPool(items, concurrency, worker) {
  const results = new Array(items.length)
  let cursor = 0
  async function next() {
    while (cursor < items.length) {
      const idx = cursor
      cursor += 1
      results[idx] = await worker(items[idx], idx)
    }
  }
  const runners = Array.from({ length: Math.min(concurrency, Math.max(items.length, 1)) }, () => next())
  await Promise.all(runners)
  return results
}

export async function downloadProductMedia(item, baseDir, { includeMobile = false, includeVideos = false, fetchImpl = fetch } = {}) {
  const productDir = path.resolve(baseDir, item.folderKey)
  const mainDir = path.join(productDir, 'main')
  const detailDir = path.join(productDir, 'detail')
  await fsp.mkdir(mainDir, { recursive: true })
  await fsp.mkdir(detailDir, { recursive: true })

  const failures = []
  const pad = (n) => String(n).padStart(2, '0')

  const downloadList = async (list, dir, expectImage = true) => {
    await runPool(list, 3, async (entry, idx) => {
      const file = `${pad(entry.index || idx + 1)}_${safeName(entry.filename || fileFromUrl(entry.url, `file-${idx + 1}.jpg`))}`
      const dest = path.join(dir, file)
      try {
        const buf = await downloadBinary(entry.url, { fetchImpl, expectImage })
        await fsp.writeFile(dest, buf)
        entry.localPath = dest
        entry.bytes = buf.length
      } catch (err) {
        failures.push({ url: entry.url, file, error: err.message })
      }
    })
  }

  await downloadList(item.mainImages, mainDir, true)
  await downloadList(item.detailImages, detailDir, true)

  if (includeMobile && item.mobileDetailImages.length) {
    const mobileDir = path.join(productDir, 'detail-mobile')
    await fsp.mkdir(mobileDir, { recursive: true })
    await downloadList(item.mobileDetailImages, mobileDir, true)
  }

  if (includeVideos && item.videos.length) {
    const videoDir = path.join(productDir, 'videos')
    await fsp.mkdir(videoDir, { recursive: true })
    await runPool(item.videos, 2, async (vid, idx) => {
      const file = `${pad(idx + 1)}_${fileFromUrl(vid.url, `video-${idx + 1}.mp4`)}`
      const dest = path.join(videoDir, file)
      try {
        const buf = await downloadBinary(vid.url, { fetchImpl, expectImage: false })
        await fsp.writeFile(dest, buf)
        vid.localPath = dest
        vid.bytes = buf.length
      } catch (err) {
        failures.push({ url: vid.url, file, error: err.message })
      }
    })
  }

  item.downloadDir = productDir
  item.downloadFailures = failures
  await fsp.writeFile(path.join(productDir, 'manifest.json'), JSON.stringify(item, null, 2))
  return item
}

export function formatMarkdown(report) {
  const lines = [
    `# VEVOR 商品图获取结果（${report.succeeded}/${report.total} 成功）`,
    '',
  ]
  for (const item of report.items) {
    if (!item.ok) {
      lines.push(`## ❌ ${item.input}`, '', `- 错误：${item.error}`, '')
      continue
    }
    lines.push(`## ${item.sku || item.input}${item.site ? ` (${item.site})` : ''}`)
    if (item.title) lines.push(`- 标题：${item.title}`)
    if (item.url) lines.push(`- 链接：${item.url}`)
    lines.push(`- 数量：主图 **${item.counts.main}** 张（来源 \`${item.sources.main}\`），详情图 **${item.counts.detail}** 张（来源 \`${item.sources.detail}\`）${item.counts.videos ? `，视频 ${item.counts.videos} 个` : ''}`)
    if (item.downloadDir) lines.push(`- 本地目录：\`${item.downloadDir}\``)
    if (item.warnings?.length) lines.push(`- 提示：${item.warnings.join('；')}`)
    if (item.downloadFailures?.length) lines.push(`- 下载失败：${item.downloadFailures.length} 张`)
    lines.push('', '### 主图', '')
    for (const img of item.mainImages) {
      lines.push(`${img.index}. [${img.filename}](${img.url}) \`${img.slot}\`${img.localPath ? ` → \`${img.localPath}\`` : ''}`)
    }
    lines.push('', '### 详情图', '')
    if (!item.detailImages.length) {
      lines.push('（无）')
    } else {
      for (const img of item.detailImages) {
        lines.push(`${img.index}. [${img.filename}](${img.url})${img.localPath ? ` → \`${img.localPath}\`` : ''}`)
      }
    }
    lines.push('')
  }
  return lines.join('\n')
}

export async function fetchProductImages(opts, { runPdp = runObsPdp, fetchImpl = fetch } = {}) {
  const targets = collectTargets(opts)
  if (!targets.length) {
    throw new Error('请至少提供一个 --sku、--url 或 --input 文件')
  }

  const items = await runPool(targets, opts.concurrency || 2, async (target) => {
    try {
      const params = {
        ...(target.type === 'sku' ? { sku: target.value } : { url: target.value }),
        ...(opts.site ? { site: opts.site } : {}),
        includeMedia: true,
      }
      const out = await runPdp(params, { fetchImpl })
      const item = normalizeMediaResult(target, out?.result ?? out, {
        quality: opts.quality || 'origin',
        requestedSite: opts.site || '',
      })
      if (opts.downloadDir) {
        await downloadProductMedia(item, opts.downloadDir, {
          includeMobile: !!opts.includeMobile,
          includeVideos: !!opts.includeVideos,
          fetchImpl,
        })
      }
      return item
    } catch (error) {
      return {
        ok: false,
        input: target.value,
        inputType: target.type,
        error: error.message || String(error),
      }
    }
  })

  const succeeded = items.filter((x) => x.ok).length
  const failed = items.length - succeeded
  const report = {
    fetchedAt: new Date().toISOString(),
    studioUrl: studioBase(),
    quality: opts.quality || 'origin',
    total: items.length,
    succeeded,
    failed,
    items,
  }

  if (opts.downloadDir) {
    const absDir = path.resolve(opts.downloadDir)
    await fsp.mkdir(absDir, { recursive: true })
    await fsp.writeFile(path.join(absDir, 'summary.json'), JSON.stringify(report, null, 2))
  }

  return report
}

const HELP_TEXT = `用法：
  node vevor-product-images/scripts/fetch-images.mjs --sku <SKU> [--site US] [--download <目录>]
  node vevor-product-images/scripts/fetch-images.mjs --url <PDP链接> [--download <目录>]
  node vevor-product-images/scripts/fetch-images.mjs --input <skus.txt|csv> [--site US] [--download <目录>]

选项：
  --sku <SKU>          内部 SKU（支持逗号分隔或重复传入）
  --url <URL>          VEVOR 官网商品 PDP 链接（可重复传入）
  --input <路径>       批量输入文件（每行一个 SKU 或 PDP 链接）
  --site <站点>        目标站点（US/CA/DE/UK/FR/ES/IT/AU/MX/EU 等）
  --quality <档位>     主图清晰度：origin（默认，1600px 原图）或 big（1000px 大图）
  --download <目录>    按 SKU 分 main/ 与 detail/ 目录下载图片并写 manifest.json
  --include-mobile     下载时同时保存移动端详情图（-m）到 detail-mobile/
  --include-videos     下载时同时保存主图视频到 videos/
  --concurrency <1-4>  批量商品抓取并发数（默认 2）
  --format <格式>      输出格式：json（默认）或 markdown
  --out <路径>         同时将输出写入文件
  --strict             任一商品失败时退出码非 0
`

function isMainModule() {
  if (!process.argv[1]) return false
  try {
    return import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href
  } catch {
    return import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href
  }
}

if (isMainModule()) {
  try {
    const opts = parseArgs(process.argv.slice(2))
    if (opts.help) {
      console.log(HELP_TEXT)
      process.exit(0)
    }
    const report = await fetchProductImages(opts)
    const rendered = opts.format === 'markdown' ? formatMarkdown(report) : JSON.stringify(report, null, 2)
    if (opts.outFile) {
      await fsp.mkdir(path.dirname(path.resolve(opts.outFile)), { recursive: true })
      await fsp.writeFile(opts.outFile, rendered)
    }
    console.log(rendered)
    if ((opts.strict && report.failed > 0) || report.succeeded === 0) {
      process.exit(1)
    }
  } catch (error) {
    console.error(error.message)
    process.exit(1)
  }
}
