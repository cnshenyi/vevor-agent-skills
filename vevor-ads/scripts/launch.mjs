import { pathToFileURL } from 'node:url'
import { studioRequest } from '../../shared/vevor-api.mjs'

const sleepDefault = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const MATERIAL_STATUSES = new Set(['pending', 'approved', 'live'])

export async function resolveAccount(reference, { request = studioRequest } = {}) {
  const q = String(reference || '').trim()
  if (!q) throw new Error('account 必填（账户名称或 act_ id）')
  const out = await request('/api/ads/accounts')
  const rows = out.accounts || []
  const lower = q.toLowerCase()
  const exact = rows.filter((row) => String(row.id) === q || String(row.external_id) === q || String(row.name || '').toLowerCase() === lower)
  const candidates = exact.length ? exact : rows.filter((row) => String(row.name || '').toLowerCase().includes(lower))
  if (!candidates.length) throw new Error(`找不到广告账户「${q}」`)
  if (candidates.length > 1) throw new Error(`账户「${q}」匹配到 ${candidates.length} 个，请输入完整账户名或 act_ id`)
  return candidates[0]
}

function skuCodesOf(batch) {
  return (batch.skus || []).map((row) => String(row.sku || row.sku_code || '').trim().toUpperCase()).filter(Boolean)
}

function inputSkus(input) {
  const raw = input.skus ?? input.sku
  const list = (Array.isArray(raw) ? raw : String(raw || '').split(','))
    .map((sku) => String(sku || '').trim().toUpperCase()).filter(Boolean)
  const unique = [...new Set(list)]
  if (!unique.length) throw new Error('sku 必填；多个 SKU 用逗号分隔')
  if (unique.length > 10) throw new Error('一次最多 10 个 SKU，避免大批量误操作')
  return unique
}

function expectedStatusOf(batch, account) {
  return account.ceilings?.allow_unpause === true && batch.settings?.launchPaused !== true ? 'ACTIVE' : 'PAUSED'
}

function describeBudget(settings = {}) {
  const mode = settings.mode === 'CBO' ? 'CBO' : 'ABO'
  const materialCount = Number(settings.perSku) || 1
  const perMaterialMinor = mode === 'ABO' && settings.budgetPerAdsetMinor != null
    ? Number(settings.budgetPerAdsetMinor) : null
  const expectedMinor = mode === 'ABO'
    ? (perMaterialMinor == null ? null : perMaterialMinor * materialCount)
    : (settings.campaignBudgetMinor == null ? null : Number(settings.campaignBudgetMinor))
  const requestedMinor = settings.budgetPerSkuTotalMinor == null
    ? expectedMinor : Number(settings.budgetPerSkuTotalMinor)
  return {
    mode, materialCount, requestedMinor, perMaterialMinor, expectedMinor,
    roundingMinor: expectedMinor == null || requestedMinor == null ? null : expectedMinor - requestedMinor,
  }
}

function settingsFor(input, kind, mode, perSku) {
  const minor = Math.round(Number(input.budgetUsd ?? 40) * 100)
  if (!Number.isFinite(minor) || minor <= 0) throw new Error('budget 必须为正数（美元/日）')
  const perMaterialMinor = mode === 'ABO' ? Math.round(minor / perSku) : null
  if (mode === 'ABO' && perMaterialMinor < 1) throw new Error('每 SKU 总预算折算到单素材后不足 1 美分，请提高预算或减少素材数')
  return {
    mode,
    objectiveShape: 'sales',
    adsetStructure: 'single',
    targeting: { genders: [], customAudiences: [], customerSegment: 'MIX', excludedAudiences: [] },
    skuTargeting: {},
    landingBases: {},
    skuProjects: {},
    promotionTag: false,
    creativeTranslation: false,
    headlineCoupon: true,
    allowOutOfStock: false,
    launchPaused: false,
    materialTreeSegment: kind === 'image' ? 'sy/ai图片' : 'ttvid',
    perSku,
    budgetPerSkuTotalMinor: minor,
    budgetSemantics: 'per_sku_total',
    ...(mode === 'ABO' ? { budgetPerAdsetMinor: perMaterialMinor } : { campaignBudgetMinor: minor }),
  }
}

async function getBatch(batchId, request) {
  return request(`/api/ads/batch-v2/batches/${Number(batchId)}`)
}

async function selectVideoMaterials(batch, perSku, { request }) {
  const out = await request(`/api/ads/batch-v2/batches/${batch.id}/videos`)
  const bySku = {}
  const pendingCandidateIds = []
  const candidateIds = []
  const adoptedBySku = {}
  for (const sku of skuCodesOf(batch)) {
    const seen = new Set()
    const rows = (out.bySku?.[sku] || []).filter((row) => {
      const id = Number(row.candidate_id)
      return Number.isInteger(id) && id > 0 && MATERIAL_STATUSES.has(row.candidate_status) && !seen.has(id) && seen.add(id)
    })
    const picked = rows.slice(0, perSku)
    bySku[sku] = { required: perSku, count: picked.length, rows: picked }
    for (const row of picked) {
      const id = Number(row.candidate_id)
      candidateIds.push(id)
      adoptedBySku[id] = [sku]
      if (row.candidate_status === 'pending') pendingCandidateIds.push(id)
    }
  }
  return { bySku, candidateIds, adoptedBySku, pendingCandidateIds, ready: Object.values(bySku).every((row) => row.count >= row.required) }
}

async function selectImageMaterials(batch, perSku, { request }) {
  const out = await request(`/api/ads/batch-v2/batches/${batch.id}/images`)
  const assets = (out.batches || []).flatMap((row) => row.jobs || [])
    .filter((job) => job.asset_id != null && job.sku && job.status === 'done')
  const selected = {}
  const bySku = {}
  for (const sku of skuCodesOf(batch)) {
    const ids = [...new Set(assets.filter((job) => String(job.sku).toUpperCase() === sku).map((job) => Number(job.asset_id)))].slice(0, perSku)
    if (ids.length) selected[sku] = ids
    bySku[sku] = { required: perSku, count: ids.length, assetIds: ids }
  }
  return { selected, bySku, pendingCandidateIds: [], ready: Object.values(bySku).every((row) => row.count >= row.required) }
}

async function syncMaterials(batch, perSku, options) {
  const current = await getBatch(batch.id, options.request)
  const selected = current.kind === 'image'
    ? await selectImageMaterials(current, perSku, options)
    : await selectVideoMaterials(current, perSku, options)
  const materials = current.kind === 'image'
    ? { selected: selected.selected }
    : { candidateIds: selected.candidateIds, adoptedBySku: selected.adoptedBySku }
  const patched = await options.request(`/api/ads/batch-v2/batches/${current.id}`, { method: 'PATCH', body: { materials } })
  return { ...selected, batch: patched }
}

export async function waitForMaterials(batchId, perSku, { request = studioRequest, sleep = sleepDefault, timeoutMs = 45 * 60 * 1000 } = {}) {
  const started = Date.now()
  for (;;) {
    const batch = await getBatch(batchId, request)
    const out = await syncMaterials(batch, perSku, { request })
    if (out.ready) return out
    if (Date.now() - started >= timeoutMs) {
      const shortage = Object.entries(out.bySku).filter(([, row]) => row.count < row.required)
        .map(([sku, row]) => `${sku} ${row.count}/${row.required}`).join('、')
      throw new Error(`素材尚未齐：${shortage}。不要重复建批，稍后执行 brief/status 继续原批次`)
    }
    await sleep(20000)
  }
}

export async function prepareLaunch(input, { request = studioRequest, wait = false, sleep = sleepDefault } = {}) {
  const kind = input.kind || 'video'
  if (!['video', 'image'].includes(kind)) throw new Error('kind 只支持 video/image')
  const mode = input.mode || 'ABO'
  if (!['ABO', 'CBO'].includes(mode)) throw new Error('mode 只支持 ABO/CBO')
  const perSku = Number(input.perSku ?? (kind === 'image' ? 2 : 6))
  if (!Number.isInteger(perSku) || perSku < 1 || (kind === 'image' ? perSku > 2 : perSku > 15)) {
    throw new Error(kind === 'image' ? '图片批次 perSku 只接受 1-2（现有生成接口每次出两张）' : '视频批次 perSku 只接受 1-15')
  }
  const account = await resolveAccount(input.account, { request })
  const readiness = await request(`/api/ads/accounts/${account.id}/publish-readiness`)
  if (readiness.ready !== true) {
    const reasons = (readiness.items || []).filter((item) => !item.ok).map((item) => item.detail).join('；')
    throw new Error(`账户暂不可发布：${reasons || 'publish-readiness 未通过'}`)
  }
  const skus = inputSkus(input)
  const validated = await request('/api/ads/batch-v2/skus/validate', { method: 'POST', body: { accountId: account.id, skus } })
  const items = skus.map((sku) => validated.items?.find((row) => String(row.sku).toUpperCase() === sku))
  const problems = items.map((row, index) => {
    const sku = skus[index]
    if (!row?.found) return `${sku} 不在本账户选品池`
    if (row.blocked) return `${sku} 已被人工排除：${row.blocked}`
    if (row.stock?.salesStock === 0) return `${sku} 缺货`
    return null
  }).filter(Boolean)
  if (problems.length) throw new Error(`SKU 校验未通过：${problems.join('；')}`)

  const created = await request('/api/ads/batch-v2/batches', {
    method: 'POST',
    body: { accountId: account.id, kind, statMonth: validated.month, category: null, skus: items },
  })
  const settings = settingsFor(input, kind, mode, perSku)
  await request(`/api/ads/batch-v2/batches/${created.id}`, { method: 'PATCH', body: { settings } })
  let intake
  if (kind === 'video') {
    intake = await request('/api/ads/batch-v2/intake', {
      method: 'POST', body: { skus, perSku, batchId: created.id, excludeDelivered: true },
    })
  } else {
    intake = await request(`/api/ads/batch-v2/batches/${created.id}/images/generate`, { method: 'POST', body: {} })
  }
  let material = null
  if (wait) material = await waitForMaterials(created.id, perSku, { request, sleep })
  const batch = await getBatch(created.id, request)
  return { batch, account, intake, material }
}

export async function briefLaunch(batchId, { request = studioRequest } = {}) {
  const batch = await getBatch(batchId, request)
  if (!batch.id) throw new Error(`批次 ${batchId} 不存在`)
  const account = await resolveAccount(batch.account_id, { request })
  const perSku = Number(batch.settings?.perSku || (batch.kind === 'image' ? 2 : 6))
  let material
  if (batch.kind === 'image') {
    const selected = batch.materials?.selected || {}
    const bySku = Object.fromEntries(skuCodesOf(batch).map((sku) => {
      const ids = Array.isArray(selected[sku]) ? selected[sku] : (selected[sku] ? [selected[sku]] : [])
      return [sku, { required: perSku, count: ids.length, assetIds: ids }]
    }))
    material = { bySku, pendingCandidateIds: [], ready: Object.values(bySku).every((row) => row.count >= row.required) }
  } else {
    const out = await request(`/api/ads/batch-v2/batches/${batch.id}/videos`)
    const ids = new Set((batch.materials?.candidateIds || []).map(Number))
    const bySku = {}
    const pendingCandidateIds = []
    for (const sku of skuCodesOf(batch)) {
      const rows = (out.bySku?.[sku] || []).filter((row) => ids.has(Number(row.candidate_id)))
      bySku[sku] = { required: perSku, count: rows.length, rows }
      for (const row of rows) if (row.candidate_status === 'pending') pendingCandidateIds.push(Number(row.candidate_id))
    }
    material = { bySku, pendingCandidateIds, ready: Object.values(bySku).every((row) => row.count >= row.required) }
  }
  const naming = await request(`/api/ads/batch-v2/batches/${batch.id}/naming-preview`, { method: 'POST', body: {} })
  const namingProblems = (naming.rows || []).filter((row) => {
    const pendingCanBeApproved = row.noCandidates && (material.bySku[row.sku]?.rows || [])
      .some((candidate) => candidate.candidate_status === 'pending')
    return row.missing || (row.noCandidates && !pendingCanBeApproved) || !row.campaignName
  })
  const expectedStatus = expectedStatusOf(batch, account)
  const consistency = {
    ok: material.ready && namingProblems.length === 0 && (naming.rows || []).length === skuCodesOf(batch).length,
    text: material.ready
      ? (namingProblems.length ? `命名/素材预览未通过：${JSON.stringify(namingProblems)}` : '素材与命名预览一致')
      : `素材未齐：${Object.entries(material.bySku).filter(([, row]) => row.count < row.required).map(([sku, row]) => `${sku} ${row.count}/${row.required}`).join('、')}`,
  }
  return {
    batchId: batch.id,
    batch,
    account,
    skus: skuCodesOf(batch),
    material,
    pendingCandidateIds: material.pendingCandidateIds,
    naming,
    expectedStatus,
    budget: describeBudget(batch.settings),
    budgetMinor: describeBudget(batch.settings).expectedMinor,
    consistency,
  }
}

async function waitDraftBuild(batchId, { request, sleep }) {
  let idle = 0
  for (;;) {
    const state = await request(`/api/ads/batch-v2/batches/${batchId}/draft-build`)
    if (state.phase === 'done') return state.result
    if (state.phase === 'error') throw new Error(`建树建档失败：${state.error || '未知错误'}`)
    if (state.phase === 'idle') {
      idle += 1
      if (idle >= 2) {
        const status = await request(`/api/ads/batch-v2/batches/${batchId}/status`)
        if ((status.drafts || []).some((row) => row.status !== 'rejected')) return status
        throw new Error('建档没有留下结果，禁止重复点击；请先检查原批次')
      }
    } else idle = 0
    await sleep(3000)
  }
}

export async function confirmLaunch(batchId, { yes = false, request = studioRequest, sleep = sleepDefault } = {}) {
  if (yes !== true) throw new Error('发布会真实消耗预算：核对 brief 后必须显式传 --yes')
  const current = await getBatch(batchId, request)
  if (current.status === 'published') throw new Error('批次已发布，禁止重复确认；请执行 status 查看原发布结果')
  const brief = await briefLaunch(batchId, { request })
  if (brief.consistency.ok !== true) throw new Error(`批次素材/命名/配置一致性未通过：${brief.consistency.text}`)
  if (brief.pendingCandidateIds.length) {
    const reviewed = await request('/api/ads/creative-candidates/review', {
      method: 'POST', body: { ids: brief.pendingCandidateIds, action: 'approve', note: '投手已在智能体 brief 中确认本批素材', partial: true },
    })
    if ((reviewed.failed || []).length) throw new Error(`部分素材批准失败：${JSON.stringify(reviewed.failed)}`)
  }
  const media = await request(`/api/ads/batch-v2/batches/${batchId}/media`, { method: 'POST', body: {} })
  if ((media.issues || []).length) throw new Error(`素材上传预检失败：${media.issues.join('；')}`)
  const accepted = await request(`/api/ads/batch-v2/batches/${batchId}/drafts`, { method: 'POST', body: {} })
  if (accepted?.error) throw new Error(`建树建档失败：${accepted.error}`)
  if (accepted?.building) await waitDraftBuild(batchId, { request, sleep })
  const status = await request(`/api/ads/batch-v2/batches/${batchId}/status`)
  const results = []
  for (const draft of (status.drafts || []).filter((row) => !['published', 'rejected'].includes(row.status))) {
    const id = Number(draft.draftId)
    let hash = draft.draft_hash
    if (draft.status === 'editing') {
      const submitted = await request(`/api/ads/drafts/${id}/submit`, { method: 'POST', body: {} })
      hash = submitted.draft?.draft_hash || hash
    }
    for (const scope of ['local', 'remote']) {
      const preflight = await request(`/api/ads/drafts/${id}/preflight`, { method: 'POST', body: { scope } })
      if (preflight.result?.verdict === 'fail') throw new Error(`草稿 #${id} ${scope} 预检失败，后续草稿不再继续；请先处理原批次`)
    }
    const approved = await request(`/api/ads/drafts/${id}/approve`, { method: 'POST', body: { expectedHash: hash } })
    hash = approved.draft?.draft_hash || hash
    const published = await request(`/api/ads/drafts/${id}/publish`, { method: 'POST', body: { expectedHash: hash } })
    results.push({ draftId: id, sku: draft.sku, publishJobId: published.jobId ?? published.job_id, state: 'queued' })
  }
  if (!results.length && !(status.drafts || []).some((row) => row.status === 'published')) throw new Error('没有可发布草稿，禁止重复建批')
  return { batchId: brief.batchId, expectedStatus: brief.expectedStatus, media, results }
}

export async function statusLaunch(batchId, { request = studioRequest } = {}) {
  const batch = await getBatch(batchId, request)
  const account = await resolveAccount(batch.account_id, { request })
  const expectedStatus = expectedStatusOf(batch, account)
  const status = await request(`/api/ads/batch-v2/batches/${batchId}/status`)
  const budget = describeBudget((status.batch || batch).settings)
  const publishJobs = []
  const metaMirror = []
  const budgetChecks = []
  const issues = []
  const seen = new Set()
  for (const draft of status.drafts || []) {
    const id = draft.publishJob?.id
    if (!id || seen.has(id)) continue
    seen.add(id)
    const detail = await request(`/api/ads/publish-jobs/${id}`)
    publishJobs.push(detail)
    if (detail.job?.state !== 'succeeded') issues.push(`job #${id} 状态 ${detail.job?.state || '未知'}`)
    for (const audit of detail.audits || []) {
      if (audit.action !== 'create' || !audit.external_id) continue
      if (audit.level === 'campaign') {
        const actualStatus = audit.request_body?.status || audit.after_state?.status || null
        if (actualStatus && actualStatus !== expectedStatus) issues.push(`campaign ${audit.external_id} 预期 ${expectedStatus}，Graph 实际 ${actualStatus}`)
        try {
          const mirror = await request(`/api/ads/campaign/${audit.external_id}`)
          metaMirror.push(mirror)
          const current = mirror.campaign?.status || mirror.campaign?.effective_status
          if (current && current !== expectedStatus) issues.push(`campaign ${audit.external_id} 预期 ${expectedStatus}，Meta 当前 ${current}`)
        } catch (error) {
          metaMirror.push({ externalId: audit.external_id, error: error.message })
          issues.push(`campaign ${audit.external_id} 结构镜像尚未同步，不能完成状态验收：${error.message}`)
        }
      }
      if (audit.level === 'adset') {
        const graphMinor = Number(audit.request_body?.daily_budget ?? audit.after_state?.daily_budget)
        const actualStatus = audit.request_body?.status || audit.after_state?.status || null
        const check = { externalId: audit.external_id, expectedMinor: budget.expectedMinor, graphMinor: Number.isFinite(graphMinor) ? graphMinor : null, mirrorMinor: null }
        budgetChecks.push(check)
        if (budget.expectedMinor == null || graphMinor !== budget.expectedMinor) {
          issues.push(`adset ${audit.external_id} 预算不一致：预期 ${budget.expectedMinor}，Graph 实际 ${Number.isFinite(graphMinor) ? graphMinor : '缺失'}`)
        }
        if (actualStatus && actualStatus !== expectedStatus) issues.push(`adset ${audit.external_id} 预期 ${expectedStatus}，Graph 实际 ${actualStatus}`)
        try {
          const mirror = await request(`/api/ads/adset/${audit.external_id}`)
          metaMirror.push(mirror)
          const mirrorMinor = Number(mirror.adset?.daily_budget_minor ?? mirror.adset?.daily_budget)
          check.mirrorMinor = Number.isFinite(mirrorMinor) ? mirrorMinor : null
          if (!Number.isFinite(mirrorMinor) || mirrorMinor !== budget.expectedMinor) {
            issues.push(`adset ${audit.external_id} 预算读回不一致：预期 ${budget.expectedMinor}，镜像实际 ${Number.isFinite(mirrorMinor) ? mirrorMinor : '缺失'}`)
          }
          const current = mirror.adset?.status || mirror.adset?.effective_status
          if (current && current !== expectedStatus) issues.push(`adset ${audit.external_id} 预期 ${expectedStatus}，Meta 当前 ${current}`)
        } catch (error) {
          metaMirror.push({ externalId: audit.external_id, error: error.message })
          issues.push(`adset ${audit.external_id} 结构镜像尚未同步，不能完成预算验收：${error.message}`)
        }
      }
    }
  }
  if (!publishJobs.length) issues.push('尚无发布任务')
  return {
    batchId: batch.id,
    batch: status.batch || batch,
    expectedStatus,
    budget,
    budgetChecks,
    drafts: status.drafts || [],
    publishJobs,
    metaMirror,
    consistency: { ok: issues.length === 0, text: issues.length ? issues.join('；') : '发布、预算与 Meta 状态一致' },
  }
}

function flags(argv) {
  const out = { _: [] }
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]
    if (['--wait', '--yes'].includes(arg)) out[arg.slice(2)] = true
    else if (arg.startsWith('--')) {
      const key = arg.slice(2)
      const value = argv[++i]
      if (!value || value.startsWith('--')) throw new Error(`${arg} 缺少值`)
      out[key] = value
    } else out._.push(arg)
  }
  return out
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const [command, ...rest] = process.argv.slice(2)
    const args = flags(rest)
    let out
    if (command === 'accounts') out = await studioRequest('/api/ads/accounts')
    else if (command === 'prepare') {
      if (!args.account || (!args.sku && !args.skus)) throw new Error('prepare 需要 --account 和 --sku（多个 SKU 逗号分隔）')
      out = await prepareLaunch({
        account: args.account, skus: args.skus || args.sku, kind: args.kind, mode: args.mode,
        budgetUsd: args.budget === undefined ? undefined : Number(args.budget),
        perSku: args.perSku === undefined ? undefined : Number(args.perSku),
      }, { wait: args.wait === true })
    } else if (command === 'brief' || command === 'status') {
      if (!args.batch) throw new Error(`${command} 需要 --batch`)
      out = command === 'status' ? await statusLaunch(args.batch) : await briefLaunch(args.batch)
    } else if (command === 'confirm') {
      if (!args.batch) throw new Error('confirm 需要 --batch')
      out = await confirmLaunch(args.batch, { yes: args.yes === true })
    } else {
      throw new Error('用法：accounts | prepare --account <账户> --sku <SKU1,SKU2> [--kind image|video] [--mode ABO|CBO] [--budget 40] [--perSku 6] [--wait] | brief/status --batch <id> | confirm --batch <id> --yes')
    }
    console.log(JSON.stringify(out, null, 2))
  } catch (error) {
    console.error(error.message)
    process.exit(1)
  }
}
