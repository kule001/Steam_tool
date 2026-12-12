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
const { rawRequest } = require('./net')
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
/** 当前进行中的下载请求（用于取消） */
let activeDownloadReq = null
/** 用户是否已经取消，下载循环里检查它来决定是否继续 */
let cancelFlag = false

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
    asset: pkg
      ? { name: pkg.name, size: pkg.size, url: pkg.browser_download_url, browserDownload: pkg.browser_download_url, id: pkg.id }
      : null,
  }
  const hasUpdate = cmpVersion(latest, cur) > 0
  return { hasUpdate, ...lastRelease }
}

/** 取消当前下载 */
function cancel() {
  cancelFlag = true
  if (activeDownloadReq) {
    try {
      activeDownloadReq.destroy(new Error('已取消下载'))
    } catch (_) {}
    activeDownloadReq = null
  }
  emit({ downloading: false, percent: 0, message: '已取消下载' })
  log('info', '用户取消了更新下载')
  return { ok: true }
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
        // version 一律表示「当前运行版本」，latest 才是线上最新版本。
        // 之前这里写成 version: r.latest，又被 ...snapshot() 里的 version 覆盖回当前版本，
        // 结果弹窗把当前版本当新版本显示（1.14 的用户看到「发现新版本 1.14」）。
        version: r.current,
        latest: r.latest,
        url: r.url,
        notes: r.notes,
        message: `发现新版本 ${r.latest}`,
      })
    } else {
      log('info', `已是最新版本：${r.current}（线上 ${r.latest}）`)
      emit({ checking: false, available: false, version: r.current, message: '当前已是最新版本' })
    }
    const snap = snapshot()
    return {
      ...snap,
      ok: true,
      via: 'api',
      version: r.current, // 当前运行版本
      latest: r.latest, // 线上最新版本
      url: r.url,
      notes: r.notes,
      // 有没有新版本由 hasUpdate 决定，不能硬编码 true
      available: !!r.hasUpdate,
      asset: r.asset,
      message: r.hasUpdate ? `发现新版本 ${r.latest}` : '当前已是最新版本',
    }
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

/** 更新包暂存目录（下载解压后的新版本放这里，下次启动时覆盖自身） */
function updateDir() {
  const path = require('node:path')
  const dir = path.join(require('./util').dataDir(), 'Cache', 'update')
  try {
    require('node:fs').mkdirSync(dir, { recursive: true })
  } catch (_) {}
  return dir
}

/**
 * 带进度回调的下载（net.rawRequest 没有进度）。
 * 走 api.github.com 的 asset 端点，github.com 直链被墙。
 */
function downloadWithProgress(url, dest, onProgress) {
  const http = require('node:http')
  const https = require('node:https')
  const fs = require('node:fs')
  const path = require('node:path')
  return new Promise((resolve, reject) => {
    const mod = url.startsWith('http:') ? http : https
    const req = mod.get(
      url,
      { headers: { Accept: 'application/octet-stream', 'User-Agent': 'SteamVault' } },
      (res) => {
        if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location) {
          res.resume()
          return resolve(downloadWithProgress(res.headers.location, dest, onProgress))
        }
        if (res.statusCode !== 200) {
          res.resume()
          return reject(new Error('下载失败，HTTP ' + res.statusCode))
        }
        const total = parseInt(res.headers['content-length'] || '0', 10) || 0
        let got = 0
        // 网速按「每 400ms 采样一次」算，避免每个 chunk 都算导致数字乱跳
        let lastT = Date.now()
        let lastGot = 0
        let speed = 0
        fs.mkdirSync(path.dirname(dest), { recursive: true })
        const out = fs.createWriteStream(dest)
        res.on('data', (c) => {
          got += c.length
          const now = Date.now()
          const dt = now - lastT
          if (dt >= 400) {
            speed = Math.round(((got - lastGot) / dt) * 1000)
            lastT = now
            lastGot = got
          }
          if (typeof onProgress === 'function') onProgress(got, total, speed)
        })
        res.pipe(out)
        out.on('finish', () => {
          activeDownloadReq = null
          out.close(() => resolve({ path: dest, size: got }))
        })
        out.on('error', (e) => {
          activeDownloadReq = null
          reject(e)
        })
      }
    )
    activeDownloadReq = req
    if (cancelFlag) { try { req.destroy(new Error('已取消下载')) } catch (_) {} }
    req.setTimeout(30 * 60 * 1000, () => req.destroy(new Error('下载超时')))
    req.on('error', reject)
  })
}

/**
 * 下载更新包并解压到暂存目录。
 * 下完不立刻覆盖自己（Windows 锁着正在运行的 exe），而是下次启动时应用。
 */
async function download() {
  if (!app.isPackaged) return { ok: false, error: '开发模式下不下载更新' }
  // 每次开始都清掉上一次的取消标记
  cancelFlag = false

  // 先看能不能走增量：只下载变化的文件（实测 271MB 产物 → 3.6MB）
  try {
    emit({ downloading: true, percent: 0, message: '检查增量更新…' })
    const tryPatchRoute = require('./patchRoute').createPatchRoute({
      repoApi: REPO_API,
      rawRequest,
      downloadWithProgress,
      updateDir,
      emit,
      log,
      version: app.getVersion(),
    })
    const inc = await tryPatchRoute()
    if (inc) return inc
  } catch (e) {
    log('warn', '增量更新失败，回退全量：' + (e && e.message))
  }

  try {
    if (!lastRelease || !lastRelease.asset) {
      const r = await checkViaApi()
      if (!r || !r.asset) throw new Error('没有找到可下载的更新包')
    }
    const asset = lastRelease.asset
    const dir = updateDir()
    const zipPath = require('node:path').join(dir, asset.name)

    emit({ downloading: true, percent: 0, message: '开始下载更新…（国内网络较慢，也可以改用浏览器下载）' })
    log('info', `下载更新包 ${asset.name}（${(asset.size / 1048576).toFixed(1)} MB）`)

    // 走 API asset 端点：把 browser_download_url 换成 asset id 的 API 地址
    const m = /\/releases\/assets\/(\d+)$/.exec(asset.url || '')
    const apiUrl = m
      ? `${REPO_API}/releases/assets/${m[1]}`
      : `${REPO_API}/releases/assets/${asset.id || ''}`
    await downloadWithProgress(apiUrl, zipPath, (got, total, speed) => {
      const pct = total ? Math.round((got / total) * 100) : 0
      emit({
        downloading: true,
        percent: pct,
        transferred: got,
        total,
        speed: speed || 0,
        message: `正在下载 ${(got / 1048576).toFixed(1)} / ${(total / 1048576).toFixed(1)} MB`,
      })
    })

    // 解压到暂存目录
    const AdmZip = require('adm-zip')
    const target = require('node:path').join(dir, 'staged')
    try {
      require('node:fs').rmSync(target, { recursive: true, force: true })
    } catch (_) {}
    require('node:fs').mkdirSync(target, { recursive: true })
    new AdmZip(zipPath).extractAllTo(target, true)

    // 标记待应用
    require('node:fs').writeFileSync(
      require('node:path').join(dir, 'pending.json'),
      JSON.stringify({ version: lastRelease.latest, staged: target, zip: zipPath, at: Date.now() })
    )

    emit({
      downloading: false,
      downloaded: true,
      percent: 100,
      version: lastRelease.latest,
      message: '更新已下载，重启后自动应用',
    })
    log('info', `更新包已下载并解压：${lastRelease.latest}`)
    return { ok: true, version: lastRelease.latest, staged: target, via: 'api' }
  } catch (e) {
    const msg = e && e.message ? e.message : String(e)
    log('warn', '下载更新失败：' + msg)
    emit({ downloading: false, error: msg, message: '下载失败：' + msg })
    return { ok: false, error: msg }
  }
}

/**
 * 应用已下载的更新并重启。
 * 不在当前进程里覆盖 exe（Windows 锁着），而是重启后由新进程在启动早期替换。
 */
function quitAndInstall() {
  try {
    emit({ message: '正在重启以应用更新…' })
    setTimeout(() => {
      app.relaunch()
      app.exit(0)
    }, 300)
    return { ok: true }
  } catch (e) {
    return { ok: false, error: e.message }
  }
}

/** 用浏览器下载更新包（软件内下载受国内带宽限制，浏览器往往更快） */
function openBrowser() {
  try {
    const url =
      (lastRelease && lastRelease.asset && lastRelease.asset.browserDownload) ||
      (lastRelease && lastRelease.url) ||
      REPO_URL + '/releases/latest'
    const { shell } = require('electron')
    shell.openExternal(url)
    log('info', '已在浏览器打开下载页：' + url)
    return { ok: true, url }
  } catch (e) {
    return { ok: false, error: e.message }
  }
}

/** 应用已下载的更新（逻辑在 updateApply.js，便于单测） */
function applyPendingUpdate(appDirOverride) {
  const path = require('node:path')
  const appDir = appDirOverride || path.dirname(app.getPath('exe'))
  return require('./updateApply').applyPendingUpdate(appDir, updateDir(), (m) => log('info', m))
}

module.exports = { check, download, cancel, quitAndInstall, applyPendingUpdate, openBrowser, onChange, snapshot }
