'use strict'
/**
 * 通用工具：数据目录、JSON 读写、日志总线、路径校验
 */
const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')

let electronApp = null
try {
  const electron = require('electron')
  // 注意：是 electron.app.getPath，不是 electron.getPath
  if (electron && electron.app && typeof electron.app.getPath === 'function') {
    electronApp = electron.app
  }
} catch (_) {
  // 纯 Node 环境（单元自测）下忽略
}

function ensureDir(dir) {
  try {
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true })
  } catch (_) {}
  return dir
}

/** 探测目录是否真的可写（杀软 / 受控文件夹访问会拦 AppData 写入） */
function writableDir(dir) {
  try {
    fs.mkdirSync(dir, { recursive: true })
    const probe = path.join(dir, `.wtest-${process.pid}-${Date.now()}`)
    fs.writeFileSync(probe, 'ok')
    fs.unlinkSync(probe)
    return true
  } catch (_) {
    return false
  }
}

let cachedDataDir = null

function dataDir() {
  if (cachedDataDir) return cachedDataDir

  const candidates = []
  // 首选：注册表里配置的「数据目录」——单一数据源，
  // 之前只靠 Electron 的 userData + 环境变量兜底，模块加载顺序一变就会跑到 exe 旁边去。
  try {
    const p = require('./paths').currentDataDir()
    if (p) candidates.push(p)
  } catch (_) {}
  if (electronApp) {
    try {
      candidates.push(electronApp.getPath('userData'))
    } catch (_) {}
  }
  if (process.env.APPDATA) candidates.push(path.join(process.env.APPDATA, 'SteamVault'))
  if (process.env.LOCALAPPDATA) candidates.push(path.join(process.env.LOCALAPPDATA, 'SteamVault'))
  try {
    if (process.execPath) candidates.push(path.join(path.dirname(process.execPath), 'SteamVault-data'))
  } catch (_) {}
  try {
    candidates.push(path.join(require('node:os').tmpdir(), 'SteamVault'))
  } catch (_) {}

  const list = []
  for (const d of candidates) {
    if (d && !list.includes(d)) list.push(d)
  }
  const diag = []
  for (const dir of list) {
    const ok = writableDir(dir)
    diag.push(`${dir}=${ok ? 'ok' : 'no'}`)
    if (ok) {
      cachedDataDir = dir
      // 只在「不是第一候选」时才留诊断（说明发生了兜底）
      if (diag.length && dir !== list[0]) {
        try {
          fs.writeFileSync(
            path.join(dir, 'datadir-diag.log'),
            `${new Date().toISOString()} 选中 ${dir}\n候选：${diag.join(' | ')}\n`,
            'utf8'
          )
        } catch (_) {}
      }
      return dir
    }
  }
  // 全都不行时退回第一个，至少不抛异常
  cachedDataDir = list[0] || path.join(process.cwd(), 'SteamVault')
  return cachedDataDir
}

function subDir(...parts) {
  return ensureDir(path.join(dataDir(), ...parts))
}

function readJson(file, fallback) {
  try {
    const txt = fs.readFileSync(file, 'utf8')
    return JSON.parse(txt)
  } catch (_) {
    return fallback
  }
}

function writeJson(file, value) {
  ensureDir(path.dirname(file))
  const text = JSON.stringify(value, null, 2)
  const dir = path.dirname(file)
  const rand = Math.random().toString(16).slice(2, 8)

  // 唯一临时名：多个实例同时写时不会互相抢同一个 .tmp 文件（Windows 上会 EPERM）
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const tmp = path.join(dir, `${path.basename(file)}.${process.pid}.${rand}.${attempt}.tmp`)
    try {
      fs.writeFileSync(tmp, text, 'utf8')
      fs.renameSync(tmp, file)
      return file
    } catch (e) {
      try {
        fs.unlinkSync(tmp)
      } catch (_) {}
      if (e && (e.code === 'EPERM' || e.code === 'EBUSY' || e.code === 'EACCES')) {
        // 稍等再试（杀软扫描 / 另一个实例正在 rename）
        const wait = Date.now() + 30 + attempt * 40
        while (Date.now() < wait) {}
        continue
      }
      break
    }
  }

  // 兜底：直接覆盖写，牺牲原子性换成功率
  try {
    fs.writeFileSync(file, text, 'utf8')
    return file
  } catch (e) {
    throw new Error(`写入 ${path.basename(file)} 失败：${e.code || ''} ${e.message}`)
  }
}

/* ------------------------------ 日志总线 ------------------------------ */
const logListeners = new Set()
const logBuffer = []
const LOG_MAX = 1.5 * 1024 * 1024

/** 日志文件：始终写入 userData/steamvault.log，便于排查启动失败 */
function logFile() {
  try {
    return path.join(dataDir(), 'steamvault.log')
  } catch (_) {
    return path.join(process.env.APPDATA || process.cwd(), 'steamvault.log')
  }
}

function appendFileLine(file, text) {
  try {
    const fsx = require('node:fs')
    let st = null
    try {
      st = fsx.statSync(file)
    } catch (_) {}
    if (st && st.size > LOG_MAX) {
      // 简单轮转：保留最近一次的内容
      const old = fsx.readFileSync(file, 'utf8')
      fsx.writeFileSync(file, old.slice(-Math.floor(LOG_MAX / 2)), 'utf8')
    }
    fsx.appendFileSync(file, text, 'utf8')
  } catch (_) {}
}

function log(level, msg, extra) {
  const line = {
    ts: Date.now(),
    level: String(level || 'info'),
    msg: String(msg == null ? '' : msg),
  }
  if (extra !== undefined) {
    try {
      line.extra = typeof extra === 'string' ? extra : JSON.stringify(extra)
    } catch (_) {
      line.extra = String(extra)
    }
  }
  logBuffer.push(line)
  if (logBuffer.length > 800) logBuffer.shift()
  for (const fn of logListeners) {
    try {
      fn(line)
    } catch (_) {}
  }
  if (process.env.STEAMVAULT_DEBUG) {
    console.log(`[${line.level}] ${line.msg}`)
  }
  appendFileLine(
    process.env.STEAMVAULT_LOG_FILE || logFile(),
    `[${new Date(line.ts).toISOString()}] [${line.level}] ${line.msg}${line.extra ? ' ' + line.extra : ''}\n`
  )
}

function onLog(fn) {
  logListeners.add(fn)
  return () => logListeners.delete(fn)
}

function logHistory() {
  return logBuffer.slice()
}

/* ------------------------------ 杂项 ------------------------------ */
function stamp(d = new Date()) {
  const p = (n, w = 2) => String(n).padStart(w, '0')
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`
}

function sha256(buf, len = 16) {
  return crypto.createHash('sha256').update(buf).digest('hex').slice(0, len)
}

function isInside(parent, child) {
  const p = path.resolve(parent).toLowerCase()
  const c = path.resolve(child).toLowerCase()
  return c === p ? false : c.startsWith(p.endsWith(path.sep) ? p : p + path.sep)
}

/**
 * 把文件写入失败翻译成人能看懂的提示。
 *
 * EPERM / EACCES 有两个常见来源，提示要分开说：
 *   ① 进程完整性级别太低（低完整性令牌写不了 Steam 目录）→ 现象是「能读不能写」
 *   ② 目录本身没有写权限 → 需要管理员
 * 两种都用同一句话兜住，并给出可执行的下一步。
 */
function writeErrorText(e, target) {
  const code = (e && e.code) || ''
  if (code === 'EPERM' || code === 'EACCES' || code === 'EROFS') {
    return `没有权限写入 ${target || '目标文件'}。` +
      '常见原因：① 本程序以管理员身份运行但 Steam 目录由普通权限进程占用；' +
      '② 当前进程的权限级别过低（受限/低完整性），读得到但写不了。' +
      '解决办法：关掉本程序，用「右键 → 以管理员身份运行」重新启动；' +
      '若仍不行，确认 Steam 已完全退出（任务管理器里结束 steam.exe 与 steamwebhelper.exe）后再试。'
  }
  if (code === 'ENOENT') return `目标目录不存在：${target || ''}`
  if (code === 'EBUSY') return `文件正被其他程序占用，稍后重试：${target || ''}`
  return (e && e.message) || String(e)
}

/** 写文件，失败时抛带人话的 Error */
function writeFileSafe(target, data, encoding) {
  try {
    fs.writeFileSync(target, data, encoding)
    return true
  } catch (e) {
    const err = new Error(writeErrorText(e, target))
    err.code = e.code
    err.cause = e
    throw err
  }
}

function humanSize(bytes) {
  const n = Number(bytes) || 0
  if (n < 1024) return n + ' B'
  if (n < 1024 * 1024) return (n / 1024).toFixed(1) + ' KB'
  if (n < 1024 * 1024 * 1024) return (n / 1024 / 1024).toFixed(1) + ' MB'
  return (n / 1024 / 1024 / 1024).toFixed(2) + ' GB'
}

module.exports = {
  dataDir,
  subDir,
  ensureDir,
  readJson,
  writeJson,
  log,
  logFile,
  appendFileLine,
  onLog,
  logHistory,
  stamp,
  sha256,
  isInside,
  humanSize,
  writableDir,
  writeErrorText,
  writeFileSafe,
}
