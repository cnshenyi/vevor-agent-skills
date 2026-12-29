import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import {
  loadCredentials,
  parseArgs,
  collectTargets,
  parseInputFileContent,
  normalizeMediaResult,
  fetchProductImages,
  formatMarkdown,
} from './fetch-images.mjs'

const FAKE_JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01, 0xff, 0xd9])

test('loadCredentials 支持同目录 credentials.env 兜底且不覆盖已有环境变量', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vevor-cred-test-'))
  const prevKey = process.env.VEVOR_AGENT_API_KEY
  const prevCfg = process.env.VEVOR_AGENT_SKILLS_CONFIG
  try {
    delete process.env.VEVOR_AGENT_API_KEY
    process.env.VEVOR_AGENT_SKILLS_CONFIG = path.join(dir, 'nonexistent.env')
    fs.writeFileSync(path.join(dir, 'credentials.env'), 'VEVOR_AGENT_API_KEY=bundled-demo-key\n')
    loadCredentials({ skillDir: dir })
    assert.equal(process.env.VEVOR_AGENT_API_KEY, 'bundled-demo-key')

    process.env.VEVOR_AGENT_API_KEY = 'explicit-env-key'
    loadCredentials({ skillDir: dir })
    assert.equal(process.env.VEVOR_AGENT_API_KEY, 'explicit-env-key')
  } finally {
    if (prevKey === undefined) delete process.env.VEVOR_AGENT_API_KEY
    else process.env.VEVOR_AGENT_API_KEY = prevKey
    if (prevCfg === undefined) delete process.env.VEVOR_AGENT_SKILLS_CONFIG
    else process.env.VEVOR_AGENT_SKILLS_CONFIG = prevCfg
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('parseArgs & collectTargets 支持 SKU、URL、逗号分隔、文件混合与去重', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vevor-img-skill-'))
  const listFile = path.join(dir, 'batch.csv')
  fs.writeFileSync(listFile, [
    'sku,note',
    '# 注释行',
    'sku_a,first',
    'https://www.vevor.com/a-c_1/b-p_123456,link',
    'SKU_A,dup',
  ].join('\n'))

  const opts = parseArgs(['--sku', 'sku_a,sku_b', '--url', 'https://www.vevor.com/a-c_1/b-p_123456', '--input', listFile, '--site', 'de', '--quality', 'big'])
  assert.equal(opts.site, 'DE')
  assert.equal(opts.quality, 'big')

  const targets = collectTargets(opts)
  assert.deepEqual(targets, [
    { type: 'sku', value: 'SKU_A' },
    { type: 'sku', value: 'SKU_B' },
    { type: 'url', value: 'https://www.vevor.com/a-c_1/b-p_123456' },
  ])
  fs.rmSync(dir, { recursive: true, force: true })
})

test('parseInputFileContent 自动跳过表头与注释并识别 URL 列', () => {
  const items = parseInputFileContent('SKU编码,商品链接\nABC123,https://www.vevor.com/x-c_1/y-p_1\nDEF456,\n')
  assert.deepEqual(items, ['https://www.vevor.com/x-c_1/y-p_1', 'DEF456'])
})

test('normalizeMediaResult 按 quality 选择 origin 或 big，并保留详情图与告警', () => {
  const sample = {
    sku: 'SKU1',
    pipelineCode: 'US',
    url: 'https://www.vevor.com/a-c_1/b-p_1',
    pageTitle: 'VEVOR Demo',
    media: {
      mainSource: 'agg-list',
      detailSource: 'vevor-goods-product',
      mainImages: Array.from({ length: 12 }, (_, i) => ({
        index: i + 1,
        url: `https://img.vevorstatic.com/us%2FSKU1%2Foriginal_img-v1%2Fp-${i + 1}.jpg`,
        origin: `https://img.vevorstatic.com/us%2FSKU1%2Foriginal_img-v1%2Fp-${i + 1}.jpg`,
        big: `https://img.vevorstatic.com/us%2FSKU1%2Fgoods_img_big-v1%2Fp-${i + 1}.jpg`,
        filename: `p-${i + 1}.jpg`,
        slot: i === 0 ? 'main' : 'scene',
        alt: `img ${i + 1}`,
      })),
      detailImages: [
        { index: 1, url: 'https://vevor-goods.vevor.net/product/SKU1/a100-1.jpg', filename: 'a100-1.jpg', alt: 'detail 1' },
      ],
      mobileDetailImages: [
        { index: 1, url: 'https://vevor-goods.vevor.net/product/SKU1/a100-1-m.jpg', filename: 'a100-1-m.jpg', alt: 'detail 1 m' },
      ],
      videos: [{ url: 'https://vevor-bmp-prm.vevor.com/product/SKU1/v.mp4', cover: 'https://img.vevorstatic.com/c.jpg' }],
    },
  }

  const orig = normalizeMediaResult({ type: 'sku', value: 'SKU1' }, sample, { quality: 'origin' })
  assert.equal(orig.counts.main, 12)
  assert.equal(orig.counts.detail, 1)
  assert.equal(orig.warnings.length, 0)
  assert.ok(orig.mainImages[0].url.includes('original_img-v1'))

  const big = normalizeMediaResult({ type: 'sku', value: 'SKU1' }, sample, { quality: 'big' })
  assert.ok(big.mainImages[0].url.includes('goods_img_big-v1'))
})

test('fetchProductImages 批量下载分 main/detail 目录，单品失败不中断整批', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vevor-img-dl-'))
  try {
    const mockPdp = async (params) => {
      assert.equal(params.includeMedia, true)
      if (params.sku === 'BAD_SKU') throw new Error('OBS 未找到 SKU BAD_SKU')
      return {
        result: {
          sku: params.sku,
          pipelineCode: 'US',
          url: 'https://www.vevor.com/a-c_1/b-p_100',
          pageTitle: 'Demo Product',
          media: {
            mainSource: 'agg-list',
            detailSource: 'vevor-goods-product',
            mainImages: [
              { index: 1, url: 'https://img.vevorstatic.com/main1.jpg', origin: 'https://img.vevorstatic.com/main1.jpg', big: '', filename: 'demo-m100-1.2.jpg', slot: 'main', alt: '' },
              { index: 2, url: 'https://img.vevorstatic.com/f1.jpg', origin: 'https://img.vevorstatic.com/f1.jpg', big: '', filename: 'demo-f1.jpg', slot: 'scene', alt: '' },
            ],
            detailImages: [
              { index: 1, url: 'https://vevor-goods.vevor.net/product/GOOD/a100-1.jpg', filename: 'demo-a100-1.jpg', alt: 'detail' },
            ],
            mobileDetailImages: [],
            videos: [],
          },
        },
      }
    }

    const mockFetch = async () => ({
      ok: true,
      status: 200,
      headers: new Map([['content-type', 'image/jpeg']]),
      arrayBuffer: async () => FAKE_JPEG,
    })

    const report = await fetchProductImages(
      { skus: ['GOOD_SKU', 'BAD_SKU'], downloadDir: dir, concurrency: 2, quality: 'origin' },
      { runPdp: mockPdp, fetchImpl: mockFetch },
    )

    assert.equal(report.total, 2)
    assert.equal(report.succeeded, 1)
    assert.equal(report.failed, 1)
    assert.ok(fs.existsSync(path.join(dir, 'summary.json')))
    assert.ok(fs.existsSync(path.join(dir, 'GOOD_SKU', 'manifest.json')))
    assert.ok(fs.existsSync(path.join(dir, 'GOOD_SKU', 'main', '01_demo-m100-1.2.jpg')))
    assert.ok(fs.existsSync(path.join(dir, 'GOOD_SKU', 'main', '02_demo-f1.jpg')))
    assert.ok(fs.existsSync(path.join(dir, 'GOOD_SKU', 'detail', '01_demo-a100-1.jpg')))

    const md = formatMarkdown(report)
    assert.match(md, /GOOD_SKU/)
    assert.match(md, /BAD_SKU/)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})
