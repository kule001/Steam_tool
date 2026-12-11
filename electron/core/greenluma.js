'use strict'
/**
 * GreenLuma 支持：写 <Steam>\AppList\<序号>.txt
 * 只清理我们自己写进去的条目（记录在 greenluma_records.json），绝不动别人的文件。
 */
const fs = require('node:fs')
const path = require('node:path')
const { dataDir, readJson, writeJson, log } = require('./util')

function appListDir(steamPath) {
  return path.join(steamPath, 'AppList')
}

function recFile() {
  return path.join(dataDir(), 'greenluma_records.json')
}

function backupDir() {
  return path.join(dataDir(), 'backup', 'AppList')
}

function loadRecords() {
  const d = readJson(recFile(), { added: {} })
  return d && typeof d === 'object' && d.added ? d : { added: {} }
}

function saveRecords(rec) {
  try {
    writeJson(recFile(), rec)
  } catch (e) {
    log('warn', '保存 greenluma_records.json 失败：' + e.message)
  }
}

function readAppList(steamPath) {
  const dir = appListDir(steamPath)
  const map = {}
  let files = []
  try {
    files = fs.readdirSync(dir)
  } catch (_) {
    return { dir, exists: false, map, files }
  }
  for (const name of files) {
    const m = /^(\d+)\.txt$/i.exec(name)
    if (!m) continue
    try {
      const id = fs.readFileSync(path.join(dir, name), 'utf8').trim()
      if (/^\d+$/.test(id)) map[m[1]] = id
    } catch (_) {}
  }
  return { dir, exists: true, map, files }
}

/** 当前状态：已写入的 AppID、是否装了 GreenLuma、备份数量 */
function status(steamPath) {
  const { exists, map, files, dir } = readAppList(steamPath)
  const rec = loadRecords()
  let backupCount = 0
  try {
    backupCount = fs.readdirSync(backupDir()).filter((n) => /\.txt$/i.test(n)).length
  } catch (_) {}
  return {
    steamPath: steamPath || '',
    dir,
    exists,
    installed: exists && files.some((n) => /^GreenLuma.*\.dll$/i.test(n)),
    total: Object.keys(map).length,
    ids: Object.values(map),
    ours: Object.values(rec.added || {}),
    backupCount,
  }
}

/** 添加一批 AppID / DepotID（已存在的不重复写） */
function add(steamPath, ids) {
  const dir = appListDir(steamPath)
  fs.mkdirSync(dir, { recursive: true })
  const { map } = readAppList(steamPath)
  const values = new Set(Object.values(map))
  let next = Math.max(-1, ...Object.keys(map).map(Number).filter(Number.isFinite)) + 1

  const rec = loadRecords()
  rec.added = rec.added || {}
  const added = []
  const skipped = []

  for (const raw of ids || []) {
    const id = String(raw == null ? '' : raw).trim()
    if (!/^\d{1,20}$/.test(id)) continue
    if (values.has(id)) {
      skipped.push(id)
      continue
    }
    const name = `${next}.txt`
    fs.writeFileSync(path.join(dir, name), id, 'utf8')
    rec.added[String(next)] = id
    values.add(id)
    added.push(id)
    next += 1
  }
  saveRecords(rec)

  // 同步备份，Steam 更新后不会丢
  try {
    const bdir = backupDir()
    fs.mkdirSync(bdir, { recursive: true })
    for (const name of fs.readdirSync(dir)) {
      if (/\.txt$/i.test(name)) fs.copyFileSync(path.join(dir, name), path.join(bdir, name))
    }
  } catch (e) {
    log('warn', '备份 AppList 失败：' + e.message)
  }

  log('info', `GreenLuma：新增 ${added.length} 个 ID（跳过已存在 ${skipped.length} 个）`)
  return { added, skipped, total: values.size }
}

/** 只删除我们写进去的条目 */
function clearOurs(steamPath) {
  const dir = appListDir(steamPath)
  const rec = loadRecords()
  const mine = rec.added || {}
  let removed = 0
  for (const [idx, id] of Object.entries(mine)) {
    const full = path.join(dir, `${idx}.txt`)
    try {
      if (fs.existsSync(full) && fs.readFileSync(full, 'utf8').trim() === String(id)) {
        fs.unlinkSync(full)
        removed += 1
      }
    } catch (_) {}
  }
  rec.added = {}
  saveRecords(rec)
  log('info', `GreenLuma：清理了 ${removed} 个自建条目`)
  return { removed }
}

/** 用备份恢复 AppList（Steam 更新后常用） */
function restoreBackup(steamPath) {
  const dir = appListDir(steamPath)
  const bdir = backupDir()
  let restored = 0
  try {
    fs.mkdirSync(dir, { recursive: true })
    for (const name of fs.readdirSync(bdir)) {
      if (!/\.txt$/i.test(name)) continue
      fs.copyFileSync(path.join(bdir, name), path.join(dir, name))
      restored += 1
    }
  } catch (e) {
    throw new Error('恢复 AppList 失败：' + e.message)
  }
  log('info', `GreenLuma：从备份恢复 ${restored} 个文件`)
  return { restored }
}

module.exports = { status, add, clearOurs, restoreBackup, appListDir, backupDir }
