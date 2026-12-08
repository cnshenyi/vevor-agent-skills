import { pathToFileURL } from 'node:url'
import { runAction } from '../../shared/vevor-api.mjs'

function parsed(value, fallback) {
  if (value === null || value === undefined || value === '') return fallback
  if (typeof value !== 'string') return value
  try { return JSON.parse(value) } catch { return value }
}

function cleanUrl(value) {
  try {
    const url = new URL(value)
    url.hash = ''
    url.search = ''
    return url.href.replace(/\/$/, '')
  } catch { return '' }
}

export function normalizeProduct(row) {
  return {
    sku: row.goodSn || '',
    webSku: row.goodsWebSku || '',
    site: row.pipelineCode || '',
    lang: row.lang || '',
    title: row.goodTitle || '',
    cnTitle: row.goodsCnName || '',
    url: row.url || '',
    shopPrice: row.shopPrice ?? null,
    marketPrice: row.marketPrice ?? null,
    discountPrice: row.discountPrice ?? null,
    salesStock: row.salesStock ?? null,
    categoryPath: row.categoryPath || '',
    frontCategoryPath: row.frontCategoryPath || row.langFrontCategoryPath || '',
    sellingPoints: parsed(row.sellingPoint, []),
    features: parsed(row.features, {}),
    mainImage: row.mainImage || null,
    lifecycle: row.lifecycleText || row.lifecycle || '',
    pipelineStatus: row.pipelineStatus ?? null,
  }
}

export function selectProduct(products, input) {
  if (input.url) {
    const target = cleanUrl(input.url)
    const exact = products.find((row) => cleanUrl(row.url) === target)
    if (exact) return exact
    const source = new URL(input.url)
    const webSku = source.pathname.match(/[_-]p_(\d{6,})/)?.[1] || ''
    return products.find((row) => {
      if (webSku && row.webSku !== webSku) return false
      try { return new URL(row.url).hostname === source.hostname } catch { return false }
    }) || null
  }
  return products.length === 1 ? products[0] : null
}

export async function scrapeOfficialProduct(input, { run = runAction } = {}) {
  const url = String(input.url || '').trim()
  const sku = String(input.sku || '').trim().toUpperCase()
  const site = String(input.site || '').trim().toUpperCase()
  if ((url && sku) || (!url && !sku)) throw new Error('--url 与 --sku 必须二选一')
  if (url) new URL(url)

  let pdp = null
  let skus = [sku]
  if (url) {
    const out = await run('obs.pdp', { url })
    pdp = out.result
    skus = [...new Set(Object.values(pdp.variants || {}).map((value) => String(value).trim().toUpperCase()).filter(Boolean))]
    if (!skus.length) throw new Error('官网 PDP 未解析到内部变体 SKU')
  }

  const goods = await run('obs.goods_list', { skus })
  const rows = goods.result?.data?.goodsInfoList || []
  const products = rows
    .filter((row) => !site || String(row.pipelineCode || '').toUpperCase() === site)
    .map(normalizeProduct)
  const warnings = []
  if (!products.length) warnings.push('OBS 未返回匹配商品资料')
  const selected = selectProduct(products, { url, sku })
  if (!selected && products.length) warnings.push('无法唯一确定选中商品，请从 products 按站点和变体选择')

  return {
    source: { type: url ? 'url' : 'sku', value: url || sku, site: site || null },
    fetchedAt: new Date().toISOString(),
    pdp,
    selected,
    products,
    warnings,
  }
}

function parseArgs(argv) {
  const input = {}
  for (let index = 0; index < argv.length; index += 1) {
    const flag = argv[index]
    if (!['--url', '--sku', '--site'].includes(flag)) throw new Error(`未知参数 ${flag}`)
    const value = argv[index + 1]
    if (!value || value.startsWith('--')) throw new Error(`${flag} 缺少值`)
    input[flag.slice(2)] = value
    index += 1
  }
  return input
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const result = await scrapeOfficialProduct(parseArgs(process.argv.slice(2)))
    console.log(JSON.stringify(result, null, 2))
  } catch (error) {
    console.error(error.message)
    process.exit(1)
  }
}
