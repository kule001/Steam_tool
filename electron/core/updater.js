'use strict'
/**
 * 自动更新：基于 electron-updater + GitHub Releases。
 *
 * 流程：应用启动后静默检查 → 有新版本就提示 → 用户确认后下载 → 进度回传 → 下载完提示重启安装。
 * 未签名 exe：不做签名校验（publish.verifyUpdateCodeSignature: false），
 * 否则自更新会被自己的包拒掉；但 Windows SmartScreen 仍可能弹警告。
 */
const { autoUpdater } = require('electron-updater')
const { app } = require('electron')
const { log } = require('./util')

const updater = autoUpdater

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

/** 只检查，不下载 */
async function check({ silent = false } = {}) {
  if (!app.isPackaged) {
    const info = { dev: true, message: '开发模式下不检查更新' }
    emit(info)
    return info
  }
  if (current && current.downloading) return snapshot()

  emit({ checking: true, message: '正在检查更新…' })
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

/** 下载更新 */
async function download() {
  if (!app.isPackaged) return { ok: false, error: '开发模式下不下载更新' }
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
