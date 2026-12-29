// shared/update.mjs — 自动更新（各智能体共用）
// 用法：
//   node vevor-agent-skills/shared/update.mjs            # 手动检查并更新
//   node vevor-agent-skills/shared/update.mjs --check    # 只检查，有新版本就退出码 1（供脚本静默探测）
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import crypto from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const REPO = 'cnshenyi/vevor-agent-skills'
const RAW = `https://raw.githubusercontent.com/${REPO}/main`
// 公司内网入口镜像优先（运营网络访问 GitHub 不稳）；失败再回退 GitHub
const MIRROR = 'https://vevor.nextai.pub/skills'
// 安装根目录 = shared/ 的上一级（skills 包根，含 version.json）
const INSTALL_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const SKILL_DIRS = ['shared', 'vevor-ads', 'vevor-marketing-image', 'vevor-obs', 'vevor-sem', 'vevor-product-scraper', 'vevor-product-images']

function localVersion() {
  try {
    return JSON.parse(fs.readFileSync(path.join(INSTALL_DIR, 'version.json'), 'utf8')).version || '0.0.0'
  } catch {
    return '0.0.0'
  }
}

function cmpVer(a, b) {
  const pa = String(a).split('.').map((n) => parseInt(n, 10) || 0)
  const pb = String(b).split('.').map((n) => parseInt(n, 10) || 0)
  for (let i = 0; i < 3; i++) {
    const d = pa[i] - pb[i]
    if (d) return d
  }
  return 0
}

function sha256(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex')
}

async function fetchLatest() {
  // 先走公司内网入口镜像，再回退 GitHub raw（外网环境）
  for (const base of [MIRROR, RAW]) {
    try {
      const res = await fetch(`${base}/latest.json`, { redirect: 'follow' })
      if (res.ok) return res.json()
    } catch { /* 换下一个源 */ }
  }
  throw new Error('获取版本信息失败（镜像与 GitHub 均不可达）')
}

async function downloadBuf(url) {
  const res = await fetch(url, { redirect: 'follow' })
  if (!res.ok) throw new Error(`下载失败 HTTP ${res.status}`)
  return Buffer.from(await res.arrayBuffer())
}

function run(cmd, args) {
  const r = spawnSync(cmd, args, { encoding: 'utf8' })
  if (r.status !== 0) throw new Error(`${cmd} 失败：${(r.stderr || r.stdout || '').trim().slice(0, 300)}`)
}

function cpDir(src, dst) {
  fs.rmSync(dst, { recursive: true, force: true })
  fs.cpSync(src, dst, { recursive: true, force: true })
}

async function update() {
  const local = localVersion()
  const meta = await fetchLatest()
  if (cmpVer(meta.version, local) <= 0) {
    if (process.argv.includes('--check')) process.exit(0)
    console.log(`已是最新版本 v${local}`)
    return { updated: false, from: local, to: meta.version }
  }

  console.log(`发现新版本 v${meta.version}（当前 v${local}）${meta.notes ? `：${meta.notes}` : ''}，开始更新…`)
  const buf = await downloadBuf(meta.download)
  const got = sha256(buf)
  if (got !== meta.sha256) throw new Error(`下载包 SHA256 校验失败（期望 ${meta.sha256.slice(0, 12)}…，实际 ${got.slice(0, 12)}…），已中止防篡改`)

  const tmpTar = path.join(os.tmpdir(), `vevor-agent-skills-${meta.version}.tar.gz`)
  const extractDir = path.join(os.tmpdir(), `vevor-agent-skills-${meta.version}-x`)
  fs.writeFileSync(tmpTar, buf)
  fs.rmSync(extractDir, { recursive: true, force: true })
  fs.mkdirSync(extractDir, { recursive: true })
  run('tar', ['-xzf', tmpTar, '-C', extractDir])

  // tar 解压后顶层是一个目录（包根），找到它
  const entries = fs.readdirSync(extractDir).filter((n) => !n.startsWith('.'))
  const pkgRoot = entries.length === 1 && fs.statSync(path.join(extractDir, entries[0])).isDirectory()
    ? path.join(extractDir, entries[0])
    : extractDir

  // 只覆盖 vevor 自己的目录，不碰其它 skill；凭据在 ~/.config，天然不受影响
  for (const dir of SKILL_DIRS) {
    const src = path.join(pkgRoot, dir)
    const dst = path.join(INSTALL_DIR, dir)
    if (fs.existsSync(src)) cpDir(src, dst)
  }
  if (fs.existsSync(path.join(pkgRoot, 'version.json'))) {
    fs.copyFileSync(path.join(pkgRoot, 'version.json'), path.join(INSTALL_DIR, 'version.json'))
  }

  fs.rmSync(tmpTar, { force: true })
  fs.rmSync(extractDir, { recursive: true, force: true })
  console.log(`✅ 已更新到 v${meta.version}`)
  return { updated: true, from: local, to: meta.version }
}

const isMain = process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href
if (isMain) {
  update().catch((e) => {
    console.error(`更新失败：${e.message}`)
    process.exit(1)
  })
}

export { update, localVersion, fetchLatest }
