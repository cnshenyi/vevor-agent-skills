import { listActions, runAction } from './vevor-api.mjs'
import { localVersion, fetchLatest } from './update.mjs'

// 静默检查更新（后台，不阻塞主命令；有新版本才提示一行）
function cmpVer(a, b) {
  const pa = String(a).split('.').map((n) => parseInt(n, 10) || 0)
  const pb = String(b).split('.').map((n) => parseInt(n, 10) || 0)
  for (let i = 0; i < 3; i++) { const d = pa[i] - pb[i]; if (d) return d }
  return 0
}
const __checkUpdate = (async () => {
  try {
    const local = localVersion()
    const meta = await fetchLatest()
    if (cmpVer(meta.version, local) > 0) {
      console.warn(`[vevor-skills] 有新版本 v${meta.version}（当前 v${local}）${meta.notes ? `：${meta.notes}` : ''}。运行 node shared/update.mjs 更新。`)
    }
  } catch { /* 静默，不因网络问题打扰主命令 */ }
})()

const [command, ...rest] = process.argv.slice(2)
try {
  if (command === 'list') {
    const domain = rest[0] || ''
    const actions = await listActions(domain)
    console.log(JSON.stringify(actions.map((a) => ({ id: a.id, tier: a.tier, mode: a.mode, name: a.name, params: a.params })), null, 2))
  } else if (command === 'run') {
    const [id, json = '{}', ...flags] = rest
    if (!id) throw new Error('用法：node shared/run.mjs run <action-id> [params JSON] [--confirm]')
    const params = JSON.parse(json)
    const confirm = flags.includes('--confirm')
    const out = await runAction(id, params, { confirm })
    console.log(JSON.stringify(out, null, 2))
  } else {
    throw new Error('用法：list [domain] 或 run <action-id> [params JSON] [--confirm]')
  }
} catch (error) {
  console.error(error.message)
  process.exit(1)
}

await __checkUpdate
