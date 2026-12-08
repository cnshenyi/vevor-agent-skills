import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import http from 'node:http'
import { spawn, spawnSync } from 'node:child_process'
import { pathToFileURL } from 'node:url'
import { studioBase } from '../../shared/vevor-api.mjs'

// 2026-12-08 起改用系统 Edge/Chrome 走 CDP 登录，替代 agent-browser：
// Windows 智能应用控制（SAC）会拦截未签名的 agent-browser.exe，导致登录流程整个断掉。

function credentialsFile() {
  return process.env.VEVOR_AGENT_SKILLS_CONFIG
    || path.join(process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'), 'vevor-agent-skills', 'credentials.env')
}

function savedUserJwt(file = credentialsFile()) {
  try {
    const line = fs.readFileSync(file, 'utf8').split('\n').find((row) => row.startsWith('VEVOR_STUDIO_USER_JWT='))
    return line ? line.slice('VEVOR_STUDIO_USER_JWT='.length).trim() : ''
  } catch (error) {
    if (error.code === 'ENOENT') return ''
    throw error
  }
}

export function sessionInfo({ file = credentialsFile(), now = Date.now() } = {}) {
  const token = savedUserJwt(file)
  if (!token) return { loggedIn: false, file }
  try {
    const payload = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8'))
    const expiresAt = payload.exp ? new Date(payload.exp * 1000).toISOString() : null
    return {
      loggedIn: true,
      username: payload.username || '',
      role: payload.role || '',
      expiresAt,
      valid: !payload.exp || payload.exp * 1000 > now,
      file,
    }
  } catch {
    return { loggedIn: false, invalid: true, file }
  }
}

export function saveUserJwt(token, { file = credentialsFile() } = {}) {
  const value = String(token || '').trim()
  if (!/^[^\s]+\.[^\s]+\.[^\s]+$/.test(value)) throw new Error('读取到的 Studio 会话令牌格式不正确')
  let lines = []
  try { lines = fs.readFileSync(file, 'utf8').split('\n') } catch (error) {
    if (error.code !== 'ENOENT') throw error
  }
  lines = lines.filter((line) => !line.startsWith('VEVOR_STUDIO_USER_JWT='))
  lines.push(`VEVOR_STUDIO_USER_JWT=${value}`)
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 })
  fs.writeFileSync(file, `${lines.filter((line) => line.trim()).join('\n')}\n`, { mode: 0o600 })
  fs.chmodSync(file, 0o600)
  return file
}

// ─────────────────────────────────────────────────────────────────────────────
// 浏览器驱动：系统 Edge / Chrome（微软/谷歌官方签名的可执行文件，SAC 放行）
// 通过 CDP（Chrome DevTools Protocol）自动读 localStorage，无需 agent-browser.exe。
// ─────────────────────────────────────────────────────────────────────────────
const DEBUG_PORT = 9333

function findBrowserExecutable() {
  const candidates = [
    process.env.EDGE_PATH,
    process.env.CHROME_PATH,
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  ].filter(Boolean)
  for (const p of candidates) if (fs.existsSync(p)) return p
  for (const name of ['msedge', 'chrome', 'msedge.exe', 'chrome.exe']) {
    const r = spawnSync('where', [name], { encoding: 'utf8' })
    if (r.status === 0) {
      const first = String(r.stdout || '').split(/\r?\n/).map((s) => s.trim()).find(Boolean)
      if (first) return first
    }
  }
  throw new Error('未找到 Microsoft Edge / Google Chrome，请确认已安装')
}

function httpJson(url) {
  return new Promise((resolve, reject) => {
    const req = http.get(url, (res) => {
      let body = ''
      res.on('data', (c) => (body += c))
      res.on('end', () => { try { resolve(JSON.parse(body)) } catch (e) { reject(e) } })
    })
    req.on('error', reject)
    req.setTimeout(3000, () => req.destroy(new Error('HTTP 超时')))
  })
}

async function getWebSocketClass() {
  if (globalThis.WebSocket) return globalThis.WebSocket
  try {
    const mod = await import('ws')
    return mod.default || mod.WebSocket
  } catch {
    throw new Error('当前 Node 版本过低（无内置 WebSocket）。请执行 npm i -g ws 后重试')
  }
}

function makeCdp(ws) {
  let seq = 0
  const pending = new Map()
  const onMessage = (data) => {
    const msg = JSON.parse(String(data))
    const cb = pending.get(msg.id)
    if (cb) { pending.delete(msg.id); cb(msg) }
  }
  if (ws.addEventListener) ws.addEventListener('message', (ev) => onMessage(ev.data))
  else ws.on('message', onMessage)

  return {
    send(method, params = {}) {
      return new Promise((resolve) => {
        const id = ++seq
        pending.set(id, resolve)
        ws.send(JSON.stringify({ id, method, params }))
      })
    },
    async evalExpr(expression) {
      const r = await this.send('Runtime.evaluate', { expression, returnByValue: true })
      return r?.result?.result?.value
    },
    close() { try { ws.close() } catch { /* ignore */ } },
  }
}

async function cdpSession(wsUrl) {
  const WS = await getWebSocketClass()
  const ws = new WS(wsUrl)
  await new Promise((resolve, reject) => {
    const open = () => resolve()
    const err = (e) => reject(new Error(`WebSocket 连接失败: ${e?.message || e}`))
    if (ws.addEventListener) {
      ws.addEventListener('open', open, { once: true })
      ws.addEventListener('error', err, { once: true })
    } else {
      ws.once('open', open)
      ws.once('error', err)
    }
  })
  return makeCdp(ws)
}

export async function loginWithBrowser({ timeoutMs = 600000 } = {}) {
  const exe = findBrowserExecutable()
  const userDataDir = path.join(os.tmpdir(), `vevor-ads-login-${process.pid}-${Date.now()}`)
  const loginUrl = `${studioBase()}/login`

  const child = spawn(exe, [
    `--remote-debugging-port=${DEBUG_PORT}`,
    `--user-data-dir=${userDataDir}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-features=Translate',
    '--new-window',
    loginUrl,
  ], { stdio: 'ignore', detached: true, windowsHide: false })
  child.unref()

  const kill = () => { try { process.kill(-child.pid, 'SIGKILL') } catch { /* ignore */ } }

  console.log('正在启动浏览器（Edge/Chrome）……请在打开的页面中用钉钉扫码登录。')

  let cdp = null
  const started = Date.now()
  try {
    let wsUrl = null
    while (Date.now() - started < 30000) {
      try {
        const targets = await httpJson(`http://127.0.0.1:${DEBUG_PORT}/json`)
        const page = (targets || []).find((t) => t.type === 'page')
        if (page) { wsUrl = page.webSocketDebuggerUrl; break }
      } catch { /* 端口还没就绪，继续等 */ }
      await new Promise((r) => setTimeout(r, 1000))
    }
    if (!wsUrl) throw new Error('未能连上浏览器调试端口，登录失败')

    cdp = await cdpSession(wsUrl)

    while (Date.now() - started < timeoutMs) {
      const raw = await cdp.evalExpr('localStorage.getItem("vevor_token") || ""')
      const token = String(raw || '').replace(/^['"]|['"]$/g, '')
      if (/^[^\s]+\.[^\s]+\.[^\s]+$/.test(token)) {
        const file = saveUserJwt(token)
        const info = sessionInfo({ file })
        console.log(`Studio 会话已保存到 ${file}（权限 600），登录人 ${info.username || '未知'}，有效期至 ${info.expiresAt || '未知'}。`)
        return file
      }
      await new Promise((r) => setTimeout(r, 3000))
    }
    throw new Error('等待钉钉扫码超时，请重新运行本命令')
  } finally {
    if (cdp) cdp.close()
    kill()
    try { fs.rmSync(userDataDir, { recursive: true, force: true }) } catch { /* ignore */ }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    if (process.argv[2] === 'status') console.log(JSON.stringify(sessionInfo(), null, 2))
    else if (process.argv.length === 2) await loginWithBrowser()
    else throw new Error('用法：node vevor-ads/scripts/login.mjs [status]')
  } catch (error) {
    console.error(error.message)
    process.exit(1)
  }
}
