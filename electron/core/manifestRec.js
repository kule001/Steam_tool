'use strict'
/**
 * manifest 跟踪：记录 AppID 对应的 manifest 文件名，删库时一并清理 depotcache。
 *
 * 名字来源有两条：
 *   1. 从 lua 的 setManifestid(depot, gid) 推导 → `<depot>_<gid>.manifest`（Steam 的命名规则）
 *   2. 实际扫描 depotcache 命中的文件，记到 manifest_records.json（防止版本变化后找不到）
 */
const fs = require('node:fs')
const path = require('node:path')
const { dataDir, readJson, writeJson, log } = require('./util')
const luaCore = require('./lua')

const DIRS = ['depotcache', path.join('config', 'depotcache')]

function recFile() {
  return path.join(dataDir(), 'manifest_records.json')
}

function loadRecords() {
  const data = readJson(recFile(), {})
  const out = {}
  if (data && typeof data === 'object') {
    for (const [k, v] of Object.entries(data)) {
      if (Array.isArray(v)) out[String(k)] = v.filter((x) => typeof x === 'string')
    }
  }
  return out
}

function saveRecords(records) {
  try {
    writeJson(recFile(), records)
  } catch (e) {
    log('warn', '保存 manifest_records.json 失败：' + e.message)
  }
}

function manifestNamesOf(steamPath) {
  const dirs = DIRS.map((d) => path.join(steamPath, d))
  const set = new Set()
  for (const dir of dirs) {
    try {
      for (const name of fs.readdirSync(dir)) {
        if (/\.manifest$/i.test(name)) set.add(name)
      }
    } catch (_) {}
  }
  return { dirs, names: set }
}

/** 从 lua 推导应该存在的 manifest 文件名 */
function expectedFromLua(steamPath, appId) {
  const file = path.join(steamPath, 'config', 'lua', `${appId}.lua`)
  const out = []
  try {
    const text = fs.readFileSync(file, 'utf8')
    const parsed = luaCore.parseLua(text, `${appId}.lua`)
    for (const d of parsed.depots || []) {
      if (d.manifestGid) out.push(`${d.id}_${d.manifestGid}.manifest`)
    }
  } catch (_) {}
  return out
}

/** 扫描 depotcache，把属于该 AppID 的 manifest 记进 records */
function record(appId, steamPath) {
  const id = String(appId)
  const expected = new Set(expectedFromLua(steamPath, id))
  const { names } = manifestNamesOf(steamPath)
  const hit = [...names].filter((n) => expected.has(n))
  if (!hit.length) return 0

  const records = loadRecords()
  const merged = new Set(records[id] || [])
  hit.forEach((n) => merged.add(n))
  records[id] = [...merged].sort()
  saveRecords(records)
  log('info', `记录 ${id} 的 ${hit.length} 个 manifest 文件`)
  return hit.length
}

/** 清理该 AppID 的 manifest（推导 + 记录，两边取并集） */
function cleanup(appId, steamPath) {
  const id = String(appId)
  const records = loadRecords()
  const targets = new Set([...expectedFromLua(steamPath, id), ...(records[id] || [])])
  if (!targets.size) return { removed: 0, files: [] }

  const { dirs } = manifestNamesOf(steamPath)
  const removed = []
  for (const name of targets) {
    for (const dir of dirs) {
      const full = path.join(dir, name)
      try {
        if (fs.existsSync(full) && fs.statSync(full).isFile()) {
          fs.unlinkSync(full)
          removed.push(name)
        }
      } catch (e) {
        log('warn', `删除 manifest 失败 ${name}：${e.message}`)
      }
    }
  }
  if (records[id]) {
    delete records[id]
    saveRecords(records)
  }
  if (removed.length) log('info', `已清理 ${id} 的 ${removed.length} 个 manifest 文件`)
  return { removed: removed.length, files: [...new Set(removed)] }
}

/** 记录全库（同步后调用），返回记录总数 */
function recordAll(steamPath, appIds) {
  let total = 0
  for (const id of appIds) total += record(id, steamPath)
  return total
}

function list(appId) {
  const records = loadRecords()
  return appId ? records[String(appId)] || [] : records
}

module.exports = { record, recordAll, cleanup, list, expectedFromLua, manifestNamesOf, recFile }
