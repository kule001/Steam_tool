'use strict'
/**
 * 自动更新：基于 electron-updater + GitHub Releases。
 *
 * 流程：应用启动后静默检查 → 有新版本就提示 → 用户确认后下载 → 进度回传 → 下载完提示重启安装。
 * 未签名 exe：不做签名校验（publish.verifyUpdateCodeSignature: false），
 * 否则自更新会被自己的包拒掉；但 Windows SmartScreen 仍可能弹警告。
 */
// electron-updater 对 --win dir 产物不友好（缺 app-update.yml），
// 默认不用它；需要自更新时设 STEAMVAULT_UPDATER=1
let autoUpdater = null
try {
  autoUpdater = require('electron-updater').autoUpdater
} catch (_) {
  autoUpdater = {}
}
const { app } = require('electron')
const { log } = require('./util')

const updater = autoUpdater

/** 更新源：api.github.com 是本机唯一能稳定访问的 GitHub 域名 */
const REPO_API = 'https://api.github.com/repos/kule001/Steam_tool'
const REPO_URL = 'https://github.com/kule001/Steam_tool'
/** 需要 electron-updater 的「下载后自更新」时设 STEAMVAULT_UPDATER=1 */
const UPDATER_ENABLED = String(process.env.STEAMVAULT_UPDATER || '').trim() === '1'

// 私有仓库需要 token 才能读取 Release 元信息（公开仓库不需要）
const token = String(process.env.STEAMVAULT_UPDATE_TOKEN || '').trim()
if (token) {
  updater.privateKey = token
  log('info', '自动更新：已配置私有仓库访问令牌')
}

let current = null
const listeners = new Set()

function emit(evt) {
  current = { ...(current || {}), ...evt }
  for (const fn of listeners) {
    try {
      fn(current)
    } catch (_) {}
  }
}

function snapshot() {
  return {
    ...(current || {}),
    version: app.getVersion(),
    checking: false,
    downloading: false,
    percent: 0,
  }
}

/** 订阅更新状态（渲染进程用） */
function onChange(fn) {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

/** 比较两个版本号，返回 >0 表示 a 比 b 新 */
function cmpVersion(a, b) {
  const pa = String(a || '0').replace(/^v/i, '').split('.').map((n) => parseInt(n, 10) || 0)
  const pb = String(b || '0').replace(/^v/i, '').split('.').map((n) => parseInt(n, 10) || 0)
  for (let i = 0; i < Math.max(pa.length, pb.length); i += 1) {
    const d = (pa[i] || 0) - (pb[i] || 0)
    if (d) return d
  }
  return 0
}

/** 最近一次 API 查到的 release 信息（下载/打开页面要用） */
let lastRelease = null

/**
 * 直接用 GitHub API 检查更新。
 *
 * 为什么不用 electron-updater 的 checkForUpdates：
 *   ① 它硬依赖 `resources/app-update.yml`，而 `--win dir` 这种纯目录打包**不会生成**该文件
 *      → 报 `ENOENT: ... app-update.yml`
 *   ② 它的 GitHub provider 请求的是 `github.com/...`，本机该域名 443 不通
 *   ③ `api.github.com` 是通的，直接查 releases/latest 更快也更可靠
 */
async function checkViaApi() {
  const res = await fetch(`${REPO_API}/releases/latest`, {
    headers: { 'User-Agent': 'SteamVault', Accept: 'application/vnd.github+json' },
    signal: AbortSignal.timeout ? AbortSignal.timeout(20000) : undefined,
  })
  if (!res.ok) throw new Error(`GitHub API 返回 ${res.status}`)
  const rel = await res.json()
  const latest = String(rel.tag_name || '').replace(/^v/i, '')
  const cur = app.getVersion()
  const assets = Array.isArray(rel.assets) ? rel.assets : []
  const pkg = assets.find((a) => /\.(zip|exe)$/i.test(a.name)) || null
  lastRelease = {
    latest,
    current: cur,
    url: rel.html_url || '',
    notes: rel.body || '',
    publishedAt: rel.published_at || '',
    asset: pkg ? { name: pkg.name, size: pkg.size, url: pkg.browser_download_url } : null,
  }
  const hasUpdate = cmpVersion(latest, cur) > 0
  return { hasUpdate, ...lastRelease }
}

/** 只检查，不下载 */
async function check({ silent = false } = {}) {
  if (!app.isPackaged) {
    const info = { dev: true, checking: false, message: '开发模式下不检查更新' }
    emit(info)
    return info
  }
  if (current && current.downloading) return snapshot()

  emit({ checking: true, message: '正在检查更新…' })

  // ① 先用 API 查（不依赖 app-update.yml，也不走 github.com）
  try {
    const r = await checkViaApi()
    if (r.hasUpdate) {
      log('info', `发现新版本：${r.latest}（当前 ${r.current}）`)
      emit({
        checking: false,
        available: true,
        version: r.latest,
        current: r.current,
        url: r.url,
        notes: r.notes,
        message: `发现新版本 ${r.latest}`,
      })
    } else {
      log('info', `已是最新版本：${r.current}（线上 ${r.latest}）`)
      emit({ checking: false, available: false, version: r.current, message: '当前已是最新版本' })
    }
    return { ok: true, via: 'api', ...r, ...snapshot() }
  } catch (e) {
    log('warn', 'API 检查更新失败，改试 electron-updater：' + (e && e.message))
  }

  // ② 退路：electron-updater（只有打了带 publish 的安装包才可用）
  if (!current || !current.downloading) {
    emit({ checking: true, message: '正在检查更新…' })
  }
  try {
    updater.autoDownload = false
    updater.autoInstallOnAppQuit = true
    updater.allowDowngrade = false
    updater.logger = {
      log: (...a) => log('info', '[updater] ' + a.map(String).join(' ')),
      warn: (...a) => log('warn', '[updater] ' + a.map(String).join(' ')),
      error: (...a) => log('warn', '[updater] ' + a.map(String).join(' ')),
      info: (...a) => log('info', '[updater] ' + a.map(String).join(' ')),
      debug: () => {},
    }
    updater.on('checking-for-update', () => emit({ checking: true, message: '正在检查更新…' }))
    updater.on('update-available', (info) => {
      log('info', `发现新版本：${info.version}`)
      emit({ available: true, version: info.version, checking: false, message: `发现新版本 ${info.version}` })
    })
    updater.on('update-not-available', (info) => {
      log('info', '已是最新版本：' + (info && info.version))
      emit({ available: false, checking: false, message: '当前已是最新版本' })
    })
    updater.on('error', (e) => {
      const msg = e && e.message ? e.message : String(e)
      log('warn', '更新检查失败：' + msg)
      emit({ checking: false, downloading: false, error: msg, message: '检查更新失败：' + msg })
    })
    updater.on('download-progress', (p) => {
      emit({ downloading: true, percent: Math.round(p.percent || 0), transferred: p.transferred, total: p.total })
    })
    updater.on('update-downloaded', (info) => {
      log('info', '更新包已下载完成：' + (info && info.version))
      emit({ downloading: false, downloaded: true, percent: 100, version: info && info.version, message: '更新已下载，重启后生效' })
    })

    const result = await updater.checkForUpdates()
    return { ...snapshot(), result: result ? result.updateInfo : null }
  } catch (e) {
    const msg = e && e.message ? e.message : String(e)
    log('warn', '检查更新异常：' + msg)
    emit({ checking: false, error: msg, message: '检查更新失败：' + msg })
    return snapshot()
  }
}

/**
 * 下载更新。
 * 默认策略是**打开下载页**：electron-updater 的自更新需要 resources/app-update.yml，
 * 而 --win dir 产物里没有这个文件；再加上它走 github.com（本机不通），
 * 所以直接让用户从 Release 页面拿包更稳。
 * 设了 STEAMVAULT_UPDATER=1 且确实打好安装包时，才走原来的自更新流程。
 */
async function download() {
  if (!app.isPackaged) return { ok: false, error: '开发模式下不下载更新' }

  if (!UPDATER_ENABLED) {
    const url = (lastRelease && lastRelease.url) || REPO_URL + '/releases/latest'
    try {
      const { shell } = require('electron')
      await shell.openExternal(url)
      log('info', '已打开下载页：' + url)
      emit({ downloading: false, message: '已打开下载页，下载后覆盖即可', openUrl: url })
      return { ok: true, openUrl: url, via: 'browser' }
    } catch (e) {
      return { ok: false, error: e.message, openUrl: url }
    }
  }
  try {
    emit({ downloading: true, percent: 0, message: '开始下载更新…' })
    await updater.downloadUpdate()
    return { ok: true }
  } catch (e) {
    const msg = e && e.message ? e.message : String(e)
    log('warn', '下载更新失败：' + msg)
    emit({ downloading: false, error: msg, message: '下载失败：' + msg })
    return { ok: false, error: msg }
  }
}

/** 退出并安装 */
function quitAndInstall() {
  try {
    setImmediate(() => updater.quitAndInstall(false, true))
    return { ok: true }
  } catch (e) {
    return { ok: false, error: e.message }
  }
}

module.exports = { check, download, quitAndInstall, onChange, snapshot }
