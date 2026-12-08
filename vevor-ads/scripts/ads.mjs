import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { studioRequest, studioDownload, runAction } from '../../shared/vevor-api.mjs'
import { resolveAccount } from './launch.mjs'

function qs(params) {
  const query = new URLSearchParams()
  for (const [key, value] of Object.entries(params || {})) {
    if (value === undefined || value === null || value === '') continue
    query.set(key, Array.isArray(value) ? value.join(',') : String(value))
  }
  const text = query.toString()
  return text ? `?${text}` : ''
}

async function accountIdOf(reference, request) {
  if (Number.isInteger(Number(reference)) && Number(reference) > 0) return Number(reference)
  return (await resolveAccount(reference, { request })).id
}

function requiredYes(yes) {
  if (yes !== true) throw new Error('这是写操作：核对对象和当前状态后必须显式传 --yes')
}

export async function getStructure(input, { request = studioRequest } = {}) {
  const id = await accountIdOf(input.account, request)
  return request(`/api/ads/accounts/${id}/structure${qs({ q: input.q, status: input.status, campaignLimit: input.limit, campaignOffset: input.offset })}`)
}

export async function getCampaign(externalId, { request = studioRequest } = {}) {
  if (!/^\d+$/.test(String(externalId || ''))) throw new Error('campaign externalId 必须是 Meta 数字 id')
  return request(`/api/ads/campaign/${externalId}`)
}

export async function getPublishJob(jobId, { request = studioRequest } = {}) {
  if (!Number.isInteger(Number(jobId)) || Number(jobId) <= 0) throw new Error('publish job id 非法')
  return request(`/api/ads/publish-jobs/${Number(jobId)}`)
}

export async function getReview(input, { request = studioRequest } = {}) {
  const id = await accountIdOf(input.account, request)
  return request(`/api/ads/accounts/${id}/review/summary`)
}

export async function treeAction(input, { request = studioRequest } = {}) {
  requiredYes(input.yes)
  const level = String(input.level || '')
  if (!['campaign', 'adset', 'ad'].includes(level)) throw new Error('level 只支持 campaign/adset/ad')
  const externalId = String(input.externalId || '')
  if (!/^\d+$/.test(externalId)) throw new Error('externalId 必须是 Meta 数字 id')
  const action = String(input.action || '')
  if (!['pause', 'resume', 'budget'].includes(action)) throw new Error('action 只支持 pause/resume/budget')
  if (action === 'budget' && level === 'ad') throw new Error('广告对象没有预算字段：CBO 改 campaign，ABO 改 adset')
  const body = { level, externalId, action }
  if (action === 'budget') {
    const minor = Math.round(Number(input.dailyBudgetUsd) * 100)
    if (!Number.isFinite(minor) || minor <= 0) throw new Error('dailyBudgetUsd 必须为正数')
    body.dailyBudgetMinor = minor
  }
  const id = await accountIdOf(input.account, request)
  return request(`/api/ads/accounts/${id}/tree-action`, { method: 'POST', body })
}

export async function treeActionBudgetVerified(input, {
  request = studioRequest,
  sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  timeoutMs = 60000,
  pollMs = 2000,
} = {}) {
  requiredYes(input.yes)
  const level = String(input.level || '')
  if (!['campaign', 'adset'].includes(level)) throw new Error('预算修正只支持 campaign/adset')
  const externalId = String(input.externalId || '')
  if (!/^\d+$/.test(externalId)) throw new Error('externalId 必须是 Meta 数字 id')
  const expectedMinor = Math.round(Number(input.dailyBudgetUsd) * 100)
  if (!Number.isFinite(expectedMinor) || expectedMinor <= 0) throw new Error('dailyBudgetUsd 必须为正数')

  const readEntity = async () => {
    try {
      const data = await request(`/api/ads/${level}/${externalId}`)
      const row = data[level] || {}
      const minor = Number(row.daily_budget_minor ?? row.daily_budget)
      return { row, minor: Number.isFinite(minor) ? minor : null }
    } catch (error) {
      if (error.status === 404) return null
      throw error
    }
  }
  const waitEntity = async (predicate) => {
    const deadline = Date.now() + timeoutMs
    for (;;) {
      const current = await readEntity()
      if (current && predicate(current)) return current
      if (Date.now() >= deadline) return null
      await sleep(pollMs)
    }
  }

  let before = await readEntity()
  if (!before) {
    await syncAccount({ account: input.account, resources: ['structure'] }, { request })
    before = await waitEntity(() => true)
  }
  if (!before) throw new Error(`${level} ${externalId} 结构同步后仍不在镜像，不能安全修正预算；请稍后重试原命令，不得绕过镜像直接写 Graph`)

  const out = await treeAction({ ...input, action: 'budget' }, { request })
  if (out.ok !== true || out.publishJob?.state !== 'succeeded') {
    throw new Error(`预算发布未成功：${out.publishJob?.state || out.error || '未知状态'}，请查看 publish job 后处理，不重复建批`)
  }

  let after = await readEntity()
  if (!after || after.minor !== expectedMinor) {
    await syncAccount({ account: input.account, resources: ['structure'] }, { request })
    after = await waitEntity((current) => current.minor === expectedMinor)
  }
  if (!after || after.minor !== expectedMinor) {
    const actual = after ? after.minor : '镜像未同步'
    throw new Error(`预算发布任务已成功，但读回不一致：目标 ${expectedMinor}，实际 ${actual}；不得宣称修正完成`)
  }
  return {
    ...out,
    verification: { ok: true, level, externalId, expectedMinor, actualMinor: after.minor },
  }
}

export async function metricsRealtime(input, { run = runAction } = {}) {
  return run('ads.insights_realtime', {
    account: input.account,
    ...(input.campaign ? { campaign: input.campaign } : {}),
    date: 'today',
    topN: Number(input.topN || 10),
  })
}

export async function metricsOrders(input, { run = runAction } = {}) {
  const windows = [input.date, input.start || input.end, input.days].filter((value) => value !== undefined && value !== null && value !== '')
  if (windows.length !== 1) throw new Error('订单统计窗口三选一：date / start+end / days')
  if ((input.start && !input.end) || (!input.start && input.end)) throw new Error('start 和 end 必须成对')
  return run('ads.order_roas', {
    account: input.account,
    ...(input.campaign ? { campaign: input.campaign } : {}),
    ...(input.date ? { date: input.date } : input.start ? { start: input.start, end: input.end } : { days: Number(input.days) }),
    topN: Number(input.topN || 10),
  })
}

export async function getInsightsDaily(input, { request = studioRequest } = {}) {
  const id = await accountIdOf(input.account, request)
  if (!input.level || !input.from || !input.to) throw new Error('level/from/to 必填')
  return request(`/api/ads/accounts/${id}/insights/daily${qs({ level: input.level, from: input.from, to: input.to, externalId: input.externalId, breakdownKey: input.breakdownKey })}`)
}

export async function getCreativeBoard(input, { request = studioRequest } = {}) {
  if (!input.from || !input.to) throw new Error('素材看板 from/to 必填')
  return request(`/api/ads/creative-board${qs(input)}`)
}

export async function exportCreativeBoard(input, { request = studioRequest, download = studioDownload } = {}) {
  if (!input.from || !input.to) throw new Error('素材导出 from/to 必填')
  const { out: localFile, ...serverParams } = input
  const out = await download(`/api/ads/creative-board/export${qs(serverParams)}`)
  if (out.contentType.includes('json')) {
    const text = out.data.toString('utf8')
    try { return JSON.parse(text) } catch { return { async: true, response: text } }
  }
  const file = path.resolve(localFile || `vevor-creative-board-${input.from}-${input.to}.xlsx`)
  fs.writeFileSync(file, out.data)
  return { async: false, file, bytes: out.data.length, contentType: out.contentType }
}

export async function getCreativeBoardJob(jobId, { request = studioRequest } = {}) {
  return request(`/api/ads/creative-board/jobs/${Number(jobId)}`)
}

export async function listCreativeCandidates(input = {}, { request = studioRequest } = {}) {
  return request(`/api/ads/creative-candidates${qs({ status: input.status, limit: input.limit || 50, offset: input.offset })}`)
}

export async function reviewCreativeCandidates(input, { request = studioRequest } = {}) {
  requiredYes(input.yes)
  const action = String(input.action || '')
  if (!['approve', 'reject', 'resubmit'].includes(action)) throw new Error('候选审核只支持 approve/reject/resubmit')
  const ids = (Array.isArray(input.ids) ? input.ids : String(input.ids || '').split(',')).map(Number).filter((id) => Number.isInteger(id) && id > 0)
  if (!ids.length) throw new Error('候选 ids 必填')
  if (action === 'reject' && !String(input.note || '').trim()) throw new Error('驳回必须填写原因（note）')
  return request('/api/ads/creative-candidates/review', {
    method: 'POST',
    body: { ids, action, ...(input.note ? { note: String(input.note).trim() } : {}), partial: true },
  })
}

export async function listBatchVideos(batchId, { request = studioRequest } = {}) {
  return request(`/api/ads/batch-v2/batches/${Number(batchId)}/videos`)
}

export async function intakeSkus(input, { request = studioRequest } = {}) {
  requiredYes(input.yes)
  const skus = (Array.isArray(input.skus) ? input.skus : String(input.skus || '').split(',')).map((s) => String(s).trim().toUpperCase()).filter(Boolean)
  if (!input.batchId || !skus.length) throw new Error('batchId 和 skus 必填')
  return request('/api/ads/batch-v2/intake', {
    method: 'POST',
    body: { batchId: Number(input.batchId), skus, perSku: Number(input.perSku || 6), excludeDelivered: true },
  })
}

export async function intakePicks(input, { request = studioRequest } = {}) {
  requiredYes(input.yes)
  if (!Array.isArray(input.picks) || !input.picks.length) throw new Error('picks 必填：[{sku,videoId}]')
  return request('/api/ads/batch-v2/intake-picks', {
    method: 'POST',
    body: { batchId: input.batchId ? Number(input.batchId) : undefined, accountId: input.accountId ? Number(input.accountId) : undefined, picks: input.picks },
  })
}

export async function pushMedia(input, { request = studioRequest } = {}) {
  requiredYes(input.yes)
  const id = await accountIdOf(input.account, request)
  if (!Number.isInteger(Number(input.assetId)) || Number(input.assetId) <= 0) throw new Error('assetId 非法')
  return request(`/api/ads/accounts/${id}/media/push`, { method: 'POST', body: { assetId: Number(input.assetId) } })
}

export async function getMediaJob(input, { request = studioRequest } = {}) {
  const id = await accountIdOf(input.account, request)
  return request(`/api/ads/accounts/${id}/media/jobs/${Number(input.jobId)}`)
}

export async function getAssetCreatives(assetId, { request = studioRequest } = {}) {
  if (!Number.isInteger(Number(assetId)) || Number(assetId) <= 0) throw new Error('assetId 非法')
  return request(`/api/ads/assets/${Number(assetId)}/creatives`)
}

export async function syncAccount(input, { request = studioRequest } = {}) {
  const id = await accountIdOf(input.account, request)
  const resources = input.resources || ['structure', 'insights']
  if (!Array.isArray(resources) || resources.some((item) => !['structure', 'insights'].includes(item))) {
    throw new Error('resources 只支持 structure/insights')
  }
  return request(`/api/ads/accounts/${id}/sync`, { method: 'POST', body: { resources } })
}

function flags(argv) {
  const out = { _: [] }
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]
    if (arg === '--yes') out.yes = true
    else if (arg.startsWith('--')) {
      const key = arg.slice(2)
      const value = argv[++i]
      if (!value || value.startsWith('--')) throw new Error(`${arg} 缺少值`)
      out[key] = value
    } else out._.push(arg)
  }
  return out
}

function jsonFlag(value, fallback) {
  return value === undefined ? fallback : JSON.parse(value)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const [command, ...rest] = process.argv.slice(2)
    const args = flags(rest)
    let out
    if (command === 'structure') out = await getStructure(args)
    else if (command === 'campaign') out = await getCampaign(args.id)
    else if (command === 'review') out = await getReview(args)
    else if (command === 'job') out = await getPublishJob(args.id)
    else if (command === 'budget') {
      out = await treeActionBudgetVerified({ ...args, externalId: args.id, dailyBudgetUsd: args.usd })
    } else if (['pause', 'resume'].includes(command)) {
      out = await treeAction({ ...args, action: command, externalId: args.id })
    } else if (command === 'realtime') out = await metricsRealtime(args)
    else if (command === 'orders') out = await metricsOrders(args)
    else if (command === 'insights') out = await getInsightsDaily(args)
    else if (command === 'creative-board') out = await getCreativeBoard(args)
    else if (command === 'export-creative-board') out = await exportCreativeBoard(args)
    else if (command === 'creative-board-job') out = await getCreativeBoardJob(args.id)
    else if (command === 'candidates') out = await listCreativeCandidates(args)
    else if (['approve-candidates', 'reject-candidates', 'resubmit-candidates'].includes(command)) {
      out = await reviewCreativeCandidates({ ...args, action: command.split('-')[0], ids: args.ids })
    } else if (command === 'videos') out = await listBatchVideos(args.batch)
    else if (command === 'intake') out = await intakeSkus({ ...args, batchId: args.batch, skus: args.skus || args.sku })
    else if (command === 'intake-picks') out = await intakePicks({ ...args, batchId: args.batch, picks: jsonFlag(args.picks, []) })
    else if (command === 'push-media') out = await pushMedia(args)
    else if (command === 'media-job') out = await getMediaJob(args)
    else if (command === 'asset-creatives') out = await getAssetCreatives(args.assetId)
    else if (command === 'sync') out = await syncAccount({ ...args, resources: args.resources ? args.resources.split(',') : undefined })
    else throw new Error('用法见 vevor-ads/references/api.md：structure/review/job/budget/pause/resume/realtime/orders/insights/creative-board/candidates/videos/intake/push-media/sync 等')
    console.log(JSON.stringify(out, null, 2))
  } catch (error) {
    console.error(error.message)
    process.exit(1)
  }
}
