import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { studioRequest } from '../../shared/vevor-api.mjs'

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

function qs(params) {
  const query = new URLSearchParams()
  for (const [key, value] of Object.entries(params || {})) {
    if (value === undefined || value === null || value === '') continue
    query.set(key, Array.isArray(value) ? value.join(',') : String(value))
  }
  const text = query.toString()
  return text ? `?${text}` : ''
}

function positiveId(value, name) {
  const id = Number(value)
  if (!Number.isInteger(id) || id <= 0) throw new Error(`${name} 必须是正整数`)
  return id
}

function externalId(value, name = 'externalId') {
  const id = String(value || '').trim()
  if (!/^\d+$/.test(id)) throw new Error(`${name} 必须是 AXON 数字 ID`)
  return id
}

function listOf(value, { numeric = false } = {}) {
  const rows = (Array.isArray(value) ? value : String(value || '').split(','))
    .map((item) => String(item).trim()).filter(Boolean)
  const ids = [...new Set(rows)]
  if (!ids.length) throw new Error('清单不能为空')
  if (numeric) ids.forEach((id) => externalId(id, '清单 ID'))
  return ids
}

function requiredYes(yes) {
  if (yes !== true) throw new Error('这是写操作：核对对象、dry-run/live 和影响面后必须显式传 --yes')
}

async function accountIdOf(reference, request) {
  if (reference === undefined || reference === null || reference === '') throw new Error('--account 必填：取 accounts 返回的本地 id，或输入唯一账户名')
  if (Number.isInteger(Number(reference)) && Number(reference) > 0) return Number(reference)
  const data = await request('/api/applovin-ads/accounts')
  const rows = (data?.accounts || []).map((row) => row.account || row)
  const needle = String(reference).trim().toLowerCase()
  const exact = rows.filter((row) => [row.name, row.external_id].some((value) => String(value || '').toLowerCase() === needle))
  const matches = exact.length ? exact : rows.filter((row) => String(row.name || '').toLowerCase().includes(needle))
  if (matches.length !== 1) throw new Error(`账户 ${reference} 匹配到 ${matches.length} 个结果；请使用 accounts 返回的本地 id`)
  return positiveId(matches[0].id, 'account')
}

async function accountScoped(args, request) {
  return accountIdOf(args.account ?? args.accountId ?? args.account_id, request)
}

function noteOf(args) {
  const note = String(args.note || '').trim()
  if (note.length < 10) throw new Error('--note 至少 10 个字：写清谁批准、依据或读回结果')
  return note
}

function idempotencyBody(args) {
  return args['idempotency-key'] ? { idempotencyKey: String(args['idempotency-key']).trim() } : {}
}

async function draftWrite(command, args, request) {
  requiredYes(args.yes)
  const id = positiveId(args.draft, 'draft')
  if (command === 'approve') {
    const expectedHash = String(args.hash || '').trim()
    if (!expectedHash) throw new Error('approve 必须传 --hash，值取 draft 返回的 draftHash')
    return request(`/api/applovin-ads/launch/drafts/${id}/approve`, { method: 'POST', body: { expectedHash } })
  }
  if (command === 'activate' || command === 'pause') {
    return request(`/api/applovin-ads/launch/drafts/${id}/${command}`, {
      method: 'POST', body: { confirm: true, note: noteOf(args), ...idempotencyBody(args) },
    })
  }
  return request(`/api/applovin-ads/launch/drafts/${id}/publish`, {
    method: 'POST', body: { ...idempotencyBody(args) },
  })
}

function bulkSpecOf(args) {
  const pause = args['pause-ids'] ? listOf(args['pause-ids'], { numeric: true }) : []
  const unpause = args['unpause-ids'] ? listOf(args['unpause-ids'], { numeric: true }) : []
  const overlap = pause.filter((id) => unpause.includes(id))
  if (overlap.length) throw new Error(`同一素材组不能同时 pause/unpause：${overlap.join(',')}`)
  const spec = { pause, unpause }
  const campaignId = args['attach-campaign']
  const attachIds = args['attach-ids']
  if (campaignId || attachIds) {
    if (!campaignId || !attachIds) throw new Error('挂载必须同时传 --attach-campaign 和 --attach-ids')
    spec.attach = { campaignId: externalId(campaignId, 'attach-campaign'), ids: listOf(attachIds, { numeric: true }) }
  }
  if (!pause.length && !unpause.length && !spec.attach) throw new Error('至少提供 pause-ids、unpause-ids 或一组 attach 参数')
  return spec
}

async function bulkInput(args, request) {
  const accountId = await accountScoped(args, request)
  return { accountId, spec: bulkSpecOf(args) }
}

async function prepare(args, request) {
  if (!args.input) throw new Error('prepare 必须传 --input <plan.json>；plan 只含 SKU/素材引用和编译设置，不是渠道原始 payload')
  const plan = JSON.parse(fs.readFileSync(path.resolve(args.input), 'utf8'))
  if (!plan || typeof plan !== 'object' || Array.isArray(plan)) throw new Error('plan.json 必须是对象')
  const allowed = new Set(['accountId', 'kind', 'statMonth', 'settings', 'skus'])
  const unknown = Object.keys(plan).filter((key) => !allowed.has(key))
  if (unknown.length) throw new Error(`plan.json 含未知顶层字段：${unknown.join(',')}`)
  if (!Array.isArray(plan.skus) || !plan.skus.length) throw new Error('plan.skus 必须是非空数组')
  for (const entry of plan.skus) {
    if (!entry || !String(entry.sku || '').trim() || !Array.isArray(entry.materials) || !entry.materials.length) {
      throw new Error('plan.skus 每项都必须含 sku 和非空 materials 数组')
    }
  }
  const accountId = await accountIdOf(args.account ?? plan.accountId, request)
  return request('/api/applovin-ads/launch/batches', {
    method: 'POST',
    body: {
      accountId,
      ...(plan.kind !== undefined ? { kind: plan.kind } : {}),
      ...(plan.statMonth !== undefined ? { statMonth: plan.statMonth } : {}),
      ...(plan.settings !== undefined ? { settings: plan.settings } : {}),
      skus: plan.skus,
    },
  })
}

export async function execute(command, args, { request = studioRequest } = {}) {
  if (command === 'accounts') return request('/api/applovin-ads/accounts')
  if (command === 'operator-codes') return request('/api/applovin-ads/operator-codes')
  if (command === 'budget') return request('/api/applovin-ads/budget')
  if (command === 'launch-status') {
    const accountId = args.account !== undefined ? await accountScoped(args, request) : null
    return request(`/api/applovin-ads/launch/status${qs({ account_id: accountId })}`)
  }
  if (command === 'unknown') {
    return request(`/api/applovin-ads/launch/unknown${qs({ batch_id: args.batch, limit: args.limit })}`)
  }
  if (command === 'batch') {
    return request(`/api/applovin-ads/launch/batches/${positiveId(args.id, 'batch')}`)
  }
  if (command === 'draft') {
    return request(`/api/applovin-ads/launch/drafts/${positiveId(args.id, 'draft')}`)
  }
  if (command === 'job') {
    return request(`/api/applovin-ads/launch/jobs/${positiveId(args.id, 'job')}`)
  }
  if (command === 'bulk-batch') {
    return request(`/api/applovin-ads/bulk-creative-sets/${positiveId(args.id, 'batch')}`)
  }
  if (['approve', 'publish', 'activate', 'pause'].includes(command)) return draftWrite(command, args, request)

  if (command === 'account') {
    const id = await accountScoped(args, request)
    return request(`/api/applovin-ads/accounts/${id}`)
  }
  if (command === 'policy') {
    const id = await accountScoped(args, request)
    return request(`/api/applovin-ads/accounts/${id}/policy`)
  }
  if (command === 'sync-runs') {
    const id = await accountScoped(args, request)
    return request(`/api/applovin-ads/accounts/${id}/sync-runs${qs({ limit: args.limit })}`)
  }
  if (command === 'sync') {
    requiredYes(args.yes)
    const id = await accountScoped(args, request)
    const targets = args.targets ? listOf(args.targets) : ['structure', 'facts']
    if (targets.some((target) => !['structure', 'facts'].includes(target))) throw new Error('targets 只支持 structure,facts')
    return request(`/api/applovin-ads/accounts/${id}/sync`, { method: 'POST', body: { targets } })
  }
  if (command === 'budget-errors') {
    const id = await accountScoped(args, request)
    return request(`/api/applovin-ads/budget/errors${qs({ account_id: id, limit: args.limit })}`)
  }
  if (command === 'campaigns') {
    const id = await accountScoped(args, request)
    return request(`/api/applovin-ads/campaigns${qs({ account_id: id, q: args.q, status: args.status, order_by: args['order-by'], limit: args.limit, offset: args.offset })}`)
  }
  if (command === 'campaign') {
    const id = await accountScoped(args, request)
    return request(`/api/applovin-ads/campaigns/${externalId(args.id)}${qs({ account_id: id })}`)
  }
  if (command === 'creative-sets') {
    const id = await accountScoped(args, request)
    return request(`/api/applovin-ads/creative-sets${qs({ account_id: id, q: args.q, limit: args.limit, offset: args.offset })}`)
  }
  if (command === 'assets') {
    const id = await accountScoped(args, request)
    return request(`/api/applovin-ads/assets${qs({ account_id: id, q: args.q, status: args.status, asset_type: args['asset-type'], limit: args.limit, offset: args.offset })}`)
  }
  if (command === 'operations') {
    const id = await accountScoped(args, request)
    return request(`/api/applovin-ads/operation-logs${qs({ account_id: id, operation_type: args['operation-type'], campaign_id: args['campaign-id'], limit: args.limit, offset: args.offset })}`)
  }
  if (command === 'summary') {
    const id = await accountScoped(args, request)
    return request(`/api/applovin-ads/insights/summary${qs({ account_id: id, from: args.from, to: args.to, window: args.window })}`)
  }
  if (command === 'performance') {
    const id = await accountScoped(args, request)
    return request(`/api/applovin-ads/insights/campaigns${qs({ account_id: id, from: args.from, to: args.to, window: args.window, group_by: args['group-by'], order_by: args['order-by'], limit: args.limit })}`)
  }
  if (command === 'acceptance') {
    const id = await accountScoped(args, request)
    if (!args.day) throw new Error('acceptance 必须传 --day YYYY-MM-DD')
    return request(`/api/applovin-ads/insights/acceptance${qs({ account_id: id, day: args.day, level: args.level })}`)
  }
  if (command === 'templates') {
    const id = await accountScoped(args, request)
    return request(`/api/applovin-ads/launch/templates${qs({ account_id: id, limit: args.limit })}`)
  }
  if (command === 'materials') {
    const skus = listOf(args.skus || args.sku)
    return request(`/api/applovin-ads/launch/materials${qs({ skus })}`)
  }
  if (command === 'fingerprint') {
    const localAssetIds = listOf(args['asset-ids'], { numeric: true }).map(Number)
    return request('/api/applovin-ads/launch/materials/fingerprint', { method: 'POST', body: { localAssetIds } })
  }
  if (command === 'batches') {
    const accountId = args.account !== undefined ? await accountScoped(args, request) : null
    return request(`/api/applovin-ads/launch/batches${qs({ account_id: accountId, limit: args.limit, offset: args.offset })}`)
  }
  if (command === 'bulk-batches') {
    const accountId = args.account !== undefined ? await accountScoped(args, request) : null
    return request(`/api/applovin-ads/bulk-creative-sets${qs({ account_id: accountId, limit: args.limit, offset: args.offset })}`)
  }
  if (command === 'prepare') return prepare(args, request)
  if (command === 'preview') {
    const id = positiveId(args.draft, 'draft')
    if (!['build', 'activate', 'pause'].includes(args.stage || 'build')) throw new Error('stage 只支持 build/activate/pause')
    return request(`/api/applovin-ads/launch/drafts/${id}/preview`, {
      method: 'POST',
      body: { ...(args.stage === 'activate' ? { activateOnly: true } : {}), ...(args.stage === 'pause' ? { pauseOnly: true } : {}), ...idempotencyBody(args) },
    })
  }
  if (command === 'bulk-preview') {
    return request('/api/applovin-ads/bulk-creative-sets/preview', { method: 'POST', body: await bulkInput(args, request) })
  }
  if (command === 'bulk-submit') {
    requiredYes(args.yes)
    const input = await bulkInput(args, request)
    return request('/api/applovin-ads/bulk-creative-sets', {
      method: 'POST', body: { ...input, confirm: true, note: noteOf(args), ...idempotencyBody(args) },
    })
  }
  if (command === 'reconcile') {
    requiredYes(args.yes)
    const id = positiveId(args.job, 'job')
    if (!['succeeded', 'failed'].includes(args.state)) throw new Error('reconcile 必须传 --state succeeded|failed')
    return request(`/api/applovin-ads/launch/jobs/${id}/reconcile`, {
      method: 'POST', body: { confirm: true, state: args.state, note: noteOf(args) },
    })
  }
  throw new Error('未知命令；用法见 vevor-ads/references/applovin.md')
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const [command, ...rest] = process.argv.slice(2)
    if (!command) throw new Error('用法见 vevor-ads/references/applovin.md')
    const out = await execute(command, flags(rest))
    console.log(JSON.stringify(out, null, 2))
  } catch (error) {
    console.error(error.message)
    process.exit(1)
  }
}
