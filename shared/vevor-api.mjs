import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const DEFAULT_BASE = 'https://vevor.nextai.pub'
const CREDENTIAL_KEYS = ['VEVOR_AGENT_API_KEY', 'VEVOR_STUDIO_ADMIN_JWT', 'VEVOR_STUDIO_USER_JWT', 'VEVOR_STUDIO_URL']

function loadCredentials() {
  const file = process.env.VEVOR_AGENT_SKILLS_CONFIG
    || path.join(process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'), 'vevor-agent-skills', 'credentials.env')
  let text
  try { text = fs.readFileSync(file, 'utf8') } catch (error) {
    if (error.code === 'ENOENT') return
    throw new Error(`VEVOR 凭据文件不可读：${error.message}`)
  }
  for (const line of text.split('\n')) {
    const match = line.match(/^\s*([A-Z_][A-Z0-9_]*)\s*=\s*(.*)\s*$/)
    if (!match || !CREDENTIAL_KEYS.includes(match[1]) || process.env[match[1]]) continue
    const value = match[2].trim()
    process.env[match[1]] = ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'")))
      ? value.slice(1, -1) : value
  }
}

function env(name) { loadCredentials(); return String(process.env[name] || '').trim() }
export function studioBase() { return (env('VEVOR_STUDIO_URL') || DEFAULT_BASE).replace(/\/+$/, '') }

// 投手会话（user:true）过期/缺失时自动触发扫码登录，扫完重试一次。避免循环只重试一次。
let loginInFlight = null
async function ensureUserLogin() {
  if (loginInFlight) return loginInFlight
  loginInFlight = (async () => {
    console.log('投手 Studio 会话已过期/缺失，正在打开浏览器扫码登录……')
    // 懒加载避免 shared ↔ vevor-ads 的模块循环依赖（运行时才 import）
    const { loginWithBrowser } = await import('../vevor-ads/scripts/login.mjs')
    await loginWithBrowser()
  })().finally(() => { loginInFlight = null })
  return loginInFlight
}

async function request(path, { method = 'GET', body, admin = false, user = false, _retriedLogin = false } = {}) {
  const agentKey = env('VEVOR_AGENT_API_KEY')
  const adminJwt = env('VEVOR_STUDIO_ADMIN_JWT')
  const userJwt = user ? env('VEVOR_STUDIO_USER_JWT') : ''
  const token = user ? userJwt : (admin ? adminJwt : (adminJwt || agentKey))
  if (!token) {
    if (user && !_retriedLogin) {
      await ensureUserLogin()
      return request(path, { method, body, admin, user, _retriedLogin: true })
    }
    throw new Error(user
      ? '未检测到投手 Studio 会话。请先执行 node vevor-ads/scripts/login.mjs 完成钉钉扫码登录。'
      : admin
        ? '写操作需要 VEVOR_STUDIO_ADMIN_JWT（管理员 JWT）；VEVOR_AGENT_API_KEY 只允许只读动作'
        : '未检测到 VEVOR Agent key。请在技能安装根目录执行 bash shared/configure.sh 安全配置，或设置 VEVOR_AGENT_API_KEY。')
  }
  const headers = { authorization: `Bearer ${token}` }
  if (body !== undefined) headers['content-type'] = 'application/json'
  let response
  try {
    response = await fetch(`${studioBase()}${path}`, {
      method, headers, body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(120000),
    })
  } catch (error) {
    throw new Error(`VEVOR Studio 请求失败：${error.message}`, { cause: error })
  }
  const text = await response.text()
  let data = null
  try { data = text ? JSON.parse(text) : null } catch { data = text }
  if (!response.ok) {
    if (user && response.status === 401 && !_retriedLogin) {
      await ensureUserLogin()
      return request(path, { method, body, admin, user, _retriedLogin: true })
    }
    const detail = data && typeof data === 'object' ? JSON.stringify(data) : String(data || response.status)
    const error = new Error(`VEVOR Studio ${response.status}: ${detail}`)
    error.status = response.status
    throw error
  }
  return data
}

export async function studioRequest(path, options = {}) {
  return request(path, { ...options, user: true })
}

export async function studioDownload(path) {
  const token = env('VEVOR_STUDIO_USER_JWT')
  if (!token) throw new Error('未检测到投手 Studio 会话。请先执行 node vevor-ads/scripts/login.mjs 完成钉钉扫码登录。')
  const response = await fetch(`${studioBase()}${path}`, {
    headers: { authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(120000),
  })
  if (!response.ok) {
    const detail = await response.text()
    throw new Error(`VEVOR Studio ${response.status}: ${detail}`)
  }
  return {
    data: Buffer.from(await response.arrayBuffer()),
    contentType: response.headers.get('content-type') || 'application/octet-stream',
  }
}

export async function listActions(domain = '') {
  const data = await request('/api/ops-actions')
  const prefix = String(domain).replace(/\.$/, '')
  const actions = (data && data.actions) || []
  return prefix ? actions.filter((a) => String(a.id).startsWith(`${prefix}.`)) : actions
}

export async function runAction(id, params = {}, { confirm = false } = {}) {
  if (!/^[a-z][a-z0-9_]*\.[a-z][a-z0-9_.-]*$/i.test(String(id))) throw new Error(`非法 action id：${id}`)
  if (confirm && !env('VEVOR_STUDIO_ADMIN_JWT')) {
    throw new Error('confirm=true 只允许管理员 JWT；智能体 key 不能执行写动作')
  }
  return request(`/api/ops-actions/${id}/run`, {
    method: 'POST', admin: confirm,
    body: { params, ...(confirm ? { confirm: true } : {}) },
  })
}
