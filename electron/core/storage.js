'use strict'
/**
 * 本地存储治理：统计 C 盘（%APPDATA%\SteamVault）占用并清理。
 *
 * 占用来源与对策：
 *   - depotkeys.json / appnames-index.json  → 改成 gzip 存储（省 70%+）
 *   - Cache / Code Cache / GPUCache / Dawn*  → Chromium 缓存，定期清
 *   - steamvault.log / *.bak                 → 日志轮转，保留一份
 *   - backups/*.zip                          → 只保留最近 N 份
 */
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { dataDir, log } = require('./util')
const paths = require('./paths')

const CACHE_DIRS = [
  'Cache',
  'Code Cache',
  'GPUCache',
  'DawnCache',
  'DawnGraphiteCache',
  'DawnWebGPUCache',
  'GrShaderCache',
  'ShaderCache',
  'GraphiteDawnCache',
  'blob_storage',
  'Service Worker/CacheStorage',
  'Service Worker/ScriptCache',
]

const TARGET = 150 * 1024 * 1024 // 超过这个体积就自动清理

function dirSize(dir) {
  let total = 0
  let files = 0
  const walk = (d) => {
    let names = []
    try {
      names = fs.readdirSync(d)
    } catch (_) {
      return
    }
    for (const n of names) {
      const full = path.join(d, n)
      let st
      try {
        st = fs.lstatSync(full)
      } catch (_) {
        continue
      }
      if (st.isDirectory()) walk(full)
      else {
        total += st.size
        files += 1
      }
    }
  }
  walk(dir)
  return { total, files }
}

function rmrf(target) {
  try {
    fs.rmSync(target, { recursive: true, force: true })
    return true
  } catch (_) {
    return false
  }
}

/** 各项占用明细 */
function usage() {
  const root = dataDir()
  const items = []
  let total = 0

  let names = []
  try {
    names = fs.readdirSync(root)
  } catch (_) {}

  for (const name of names) {
    const full = path.join(root, name)
    let st
    try {
      st = fs.lstatSync(full)
    } catch (_) {
      continue
    }
    const size = st.isDirectory() ? dirSize(full).total : st.size
    total += size
    items.push({ name, size, dir: st.isDirectory() })
  }

  items.sort((a, b) => b.size - a.size)
  return { root, total, items, target: TARGET, cacheDirs: CACHE_DIRS }
}

/**
 * 清理
 * @param {{keepBackups?:number, keepLogs?:number}} [opts]
 */
/**
 * 安全校验：只允许清理「当前正在使用的数据目录」，
 * 且该目录不能是磁盘根、系统目录或用户目录本身。
 */
function isSafeDataDir(dir) {
  const d = path.resolve(String(dir || ''))
  if (!d || d === path.parse(d).root) return false

  const forbidden = [
    process.env.SystemRoot,
    process.env.SystemRoot && path.join(process.env.SystemRoot, 'System32'),
    'C:\\Program Files',
    'C:\\Program Files (x86)',
    'C:\\ProgramData',
    process.env.APPDATA,
    process.env.LOCALAPPDATA,
    os.homedir(),
    os.homedir() && path.join(os.homedir(), 'AppData'),
  ]
  for (const f of forbidden) {
    if (!f) continue
    if (d.toLowerCase() === path.resolve(f).toLowerCase()) return false
  }

  // 必须就是当前解析出来的数据目录
  try {
    return d.toLowerCase() === path.resolve(paths.currentDataDir()).toLowerCase()
  } catch (_) {
    return false
  }
}

function cleanup(opts = {}) {
  const keepBackups = opts.keepBackups == null ? 3 : Math.max(0, opts.keepBackups)
  const keepLogs = opts.keepLogs == null ? 1 : Math.max(0, opts.keepLogs)
  const root = dataDir()

  // 安全闸：只允许在当前数据目录里动手，绝不碰系统目录
  if (!isSafeDataDir(root)) {
    throw new Error(`数据目录异常（${root}），已放弃清理以免误删`)
  }

  const before = usage().total
  const removed = []

  // 1) Chromium 缓存
  for (const d of CACHE_DIRS) {
    const full = path.join(root, d)
    if (!fs.existsSync(full)) continue
    const { total } = dirSize(full)
    if (total <= 0) continue
    if (rmrf(full)) removed.push({ name: d, size: total })
  }

  // 2) 日志：保留一份 .bak，其余删
  try {
    for (const name of fs.readdirSync(root)) {
      if (!/^steamvault\.log(\.\d+)?(\.bak)?$/i.test(name)) continue
      if (name === 'steamvault.log') continue
      const full = path.join(root, name)
      const st = fs.statSync(full)
      rmrf(full)
      removed.push({ name, size: st.size })
    }
  } catch (_) {}

  // 3) 备份：只留最近 N 份
  const bdir = path.join(root, 'backups')
  try {
    const list = fs
      .readdirSync(bdir)
      .map((n) => {
        const full = path.join(bdir, n)
        let st
        try {
          st = fs.statSync(full)
        } catch (_) {
          return null
        }
        return { name: n, full, mtime: st.mtimeMs, size: st.size }
      })
      .filter(Boolean)
      .sort((a, b) => b.mtime - a.mtime)
    list.slice(keepBackups).forEach((f) => {
      rmrf(f.full)
      removed.push({ name: 'backups/' + f.name, size: f.size })
    })
  } catch (_) {}

  const after = usage().total
  log('info', `存储清理完成：释放 ${Math.round((before - after) / 1024)} KB（${removed.length} 项）`)
  return { before, after, freed: before - after, removed }
}

/** 是否超过阈值（启动时用来决定要不要自动清） */
function needCleanup() {
  try {
    return usage().total > TARGET
  } catch (_) {
    return false
  }
}

module.exports = { usage, cleanup, needCleanup, dirSize, isSafeDataDir, CACHE_DIRS, TARGET }
