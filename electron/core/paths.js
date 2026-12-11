'use strict'
/**
 * 数据目录管理：默认放在 D 盘，可在界面里改；改的时候把旧目录文件迁走，
 * 并保证旧目录**不留残留**（下次启动时删干净）。
 *
 * 存放位置：注册表 HKCU\Software\SteamVault
 *   DataDir       —— 当前使用的数据目录
 *   PendingCleanup—— 上次迁移的旧目录，下次启动时删除
 */
const fs = require('node:fs')
const path = require('node:path')
const { execFileSync } = require('node:child_process')

/** 延迟加载 util，避免 util ↔ paths 循环依赖 */
function logLine(msg) {
  try {
    require('./util').log('info', msg)
  } catch (_) {}
}

const REG_KEY = 'HKCU\\Software\\SteamVault'
const DEFAULT_DIR_NAME = 'SteamVaultData'

/* ----------------------------- 注册表 ----------------------------- */

function regQuery(key) {
  try {
    const out = execFileSync('reg', ['query', REG_KEY, '/v', key], {
      encoding: 'utf8',
      timeout: 5000,
      windowsHide: true,
    })
    const m = new RegExp(key + '\\s+REG_SZ\\s+(.+)').exec(out)
    return m ? m[1].trim() : ''
  } catch (_) {
    return ''
  }
}

function regSet(key, value) {
  // 先确保注册表键存在，否则 reg add 会报「系统找不到指定的注册表值或键」
  try {
    execFileSync('reg', ['add', REG_KEY, '/f'], { timeout: 5000, windowsHide: true })
  } catch (_) {}
  execFileSync('reg', ['add', REG_KEY, '/v', key, '/t', 'REG_SZ', '/d', value, '/f'], {
    timeout: 5000,
    windowsHide: true,
  })
}

function regDelete(key) {
  try {
    execFileSync('reg', ['delete', REG_KEY, '/v', key, '/f'], { timeout: 5000, windowsHide: true })
  } catch (_) {}
}

/* ----------------------------- 路径 ----------------------------- */

function defaultDataDir() {
  // 优先放在程序所在磁盘的根目录，避免占用系统盘
  let root = 'D:\\'
  try {
    root = path.parse(process.execPath).root || 'D:\\'
  } catch (_) {}
  // 程序装在系统盘时，优先用 D 盘（存在的话）
  if (/^c:\\/i.test(root)) {
    try {
      if (fs.existsSync('D:\\')) root = 'D:\\'
    } catch (_) {}
  }
  return path.join(root, DEFAULT_DIR_NAME)
}

function ensureDir(dir) {
  try {
    fs.mkdirSync(dir, { recursive: true })
    return true
  } catch (e) {
    logLine('创建目录失败 ' + dir + '：' + e.message)
    return false
  }
}

/** 解析最终要用的数据目录：环境变量 > 注册表 > 默认（D 盘） */
function resolveDataDir() {
  const fromEnv = String(process.env.STEAMVAULT_DATA_DIR || '').trim()
  const fromReg = regQuery('DataDir').trim()
  const picked = fromEnv || fromReg || defaultDataDir()
  ensureDir(picked)
  return picked
}

function currentDataDir() {
  return resolveDataDir()
}

/** 启动时清理上次迁移留下的旧目录（此时旧进程已退出，锁已释放） */
function cleanupPending() {
  const pending = regQuery('PendingCleanup').trim()
  if (!pending) return { removed: false }
  regDelete('PendingCleanup')
  for (let i = 0; i < 20; i++) {
    try {
      if (!fs.existsSync(pending)) break
      fs.rmSync(pending, { recursive: true, force: true })
    } catch (_) {}
    if (!fs.existsSync(pending)) break
    // 旧进程可能还在退出，稍等再试
    execFileSync(process.execPath ? 'ping' : 'ping', ['-n', '1', '127.0.0.1'], {
      timeout: 3000,
      windowsHide: true,
    })
  }
  const gone = !fs.existsSync(pending)
  logLine(gone ? '旧数据目录已清理干净：' + pending : '旧数据目录仍被占用，稍后重试清理：' + pending)
  return { removed: gone, path: pending }
}

/* ----------------------------- 迁移 ----------------------------- */

const SKIP_DIRS = new Set(['Cache', 'Code Cache', 'GPUCache', 'DawnCache', 'DawnGraphiteCache', 'DawnWebGPUCache', 'blob_storage'])

function dirSize(dir) {
  let total = 0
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
      else total += st.size
    }
  }
  walk(dir)
  return total
}

/**
 * 把旧目录的内容复制到新目录（缓存类目录跳过，那些是一次性的）
 */
function copyData(from, to) {
  const copied = []
  const skipped = []
  const walk = (src, rel = '') => {
    let names = []
    try {
      names = fs.readdirSync(src)
    } catch (_) {
      return
    }
    for (const n of names) {
      const s = path.join(src, n)
      const d = path.join(to, rel, n)
      let st
      try {
        st = fs.lstatSync(s)
      } catch (_) {
        continue
      }
      if (st.isDirectory()) {
        if (SKIP_DIRS.has(n) && !rel) {
          skipped.push(rel ? rel + '/' + n : n)
          continue
        }
        ensureDir(d)
        walk(s, path.join(rel, n))
      } else {
        try {
          ensureDir(path.dirname(d))
          fs.copyFileSync(s, d)
          copied.push(rel ? rel + '/' + n : n)
        } catch (e) {
          skipped.push(rel ? rel + '/' + n : n)
        }
      }
    }
  }
  walk(from)
  return { copied, skipped, bytes: dirSize(from) }
}

/**
 * 迁移到新目录：复制 → 写注册表 → 记录待清理的旧目录 → 返回需要重启
 */
function migrate(target) {
  const from = currentDataDir()
  const to = path.resolve(String(target || '').trim())
  if (!to) throw new Error('目标目录不能为空')
  if (to.toLowerCase() === from.toLowerCase()) throw new Error('目标目录与当前目录相同')
  if (to.toLowerCase().startsWith(from.toLowerCase() + path.sep)) {
    throw new Error('目标目录不能位于当前数据目录内部')
  }
  if (to === path.parse(to).root) throw new Error('目标目录不能是磁盘根目录')
  const sysDirs = [process.env.SystemRoot, 'C:\\Program Files', 'C:\\Program Files (x86)', 'C:\\ProgramData']
  for (const s of sysDirs) {
    if (!s) continue
    const p = path.resolve(s).toLowerCase()
    if (to.toLowerCase() === p || to.toLowerCase().startsWith(p + path.sep)) {
      throw new Error('目标目录不能位于系统目录内：' + s)
    }
  }
  ensureDir(to)

  const r = copyData(from, to)
  logLine(`数据已复制到 ${to}（${r.copied.length} 个文件，跳过 ${r.skipped.length} 个缓存文件）`)

  regSet('DataDir', to)
  regSet('PendingCleanup', from)
  return {
    from,
    to,
    copied: r.copied.length,
    skipped: r.skipped,
    bytes: r.bytes,
    needRestart: true,
  }
}

module.exports = {
  resolveDataDir,
  currentDataDir,
  defaultDataDir,
  migrate,
  cleanupPending,
  copyData,
  dirSize,
  REG_KEY,
}
