'use strict'
/**
 * 游戏搜索：按中文名 / 英文名 / AppID 找游戏，直接入库。
 *
 * 名称来源（按可用性排序）：
 *   1. 用户别名表   dataDir/appnames.json —— 用户自己记的中文名，最高优先级
 *   2. 全量名册     Fxrlorn/Steam-Games-DB 的 games_minified.json（约 18.5 万条，
 *                   走 jsDelivr，国内可用；其中约 7000 条本身就是中文名）
 *   3. 本机 appinfo Steam 客户端 appcache/appinfo.vdf 里的官方名（秒级，离线）
 *
 * 商店接口（store.steampowered.com）在本机不可达，所以不做在线中文名兜底；
 * 若将来可达，可用 onlineName() 补官方中文名。
 */
const fs = require('node:fs')
const path = require('node:path')
const zlib = require('node:zlib')
const { dataDir, readJson, writeJson, log } = require('./util')
const { getText } = require('./net')
const appinfo = require('./appinfo')
const popular = require('./popular')

const DATASET_URLS = [
  'https://gcore.jsdelivr.net/gh/Fxrlorn/Steam-Games-DB@main/data/games_minified.json',
  'https://cdn.jsdelivr.net/gh/Fxrlorn/Steam-Games-DB@main/data/games_minified.json',
  'https://gh-proxy.org/https://raw.githubusercontent.com/Fxrlorn/Steam-Games-DB/main/data/games_minified.json',
]
const TTL = 24 * 60 * 60 * 1000

let index = null // { appid: name }
let indexAt = 0
let loading = null

function indexPath() {
  return path.join(dataDir(), 'appnames-index.json.gz')
}

function aliasPath() {
  return path.join(dataDir(), 'appnames.json')
}

/* --------------------------- 名称索引 --------------------------- */

function readIndexFile() {
  try {
    const p = indexPath()
    const st = fs.statSync(p)
    // gzip 存储：6.7 MB → 约 2 MB
    const data = JSON.parse(zlib.gunzipSync(fs.readFileSync(p)).toString('utf8'))
    if (!data || typeof data !== 'object') return null
    return { data, mtime: st.mtimeMs }
  } catch (_) {
    return null
  }
}

async function ensureIndex(opts = {}) {
  if (index && !opts.force && Date.now() - indexAt < TTL) return index
  if (loading) return loading

  loading = (async () => {
    const cached = readIndexFile()
    if (!opts.force && cached && Date.now() - cached.mtime < TTL) {
      index = cached.data
      indexAt = Date.now()
      loading = null
      return index
    }
    const tried = []
    for (const url of DATASET_URLS) {
      try {
        const res = await getText(url, { timeout: 180000 })
        if (res.status !== 200) throw new Error('HTTP ' + res.status)
        const json = JSON.parse(res.text)
        const arr = Array.isArray(json)
          ? json
          : json.applist && json.applist.apps
            ? json.applist.apps
            : Object.entries(json).map(([k, v]) => ({ appid: k, name: v }))
        const map = {}
        for (const a of arr) {
          const id = String(a.appid || '')
          const nm = String(a.name || '').trim()
          if (id && nm) map[id] = nm
        }
        const tmp = indexPath() + '.tmp'
        fs.writeFileSync(tmp, zlib.gzipSync(Buffer.from(JSON.stringify(map), 'utf8'), { level: 6 }))
        fs.renameSync(tmp, indexPath())
        index = map
        indexAt = Date.now()
        log('info', `名称索引已更新：${Object.keys(map).length} 条`)
        loading = null
        return index
      } catch (e) {
        tried.push(`${url.split('/')[2]} → ${e.message}`)
      }
    }
    if (cached) {
      index = cached.data
      indexAt = Date.now()
      log('warn', '名称索引更新失败，使用本地缓存')
      loading = null
      return index
    }
    loading = null
    throw new Error('名称索引下载失败：\n' + tried.join('\n'))
  })()

  return loading
}

/* --------------------------- 别名表 --------------------------- */

function readAliases() {
  const d = readJson(aliasPath(), {})
  const out = {}
  if (d && typeof d === 'object') {
    for (const [k, v] of Object.entries(d)) {
      if (typeof v === 'string' && v.trim()) out[String(k)] = v.trim()
    }
  }
  return out
}

function writeAliases(obj) {
  try {
    writeJson(aliasPath(), obj)
    return true
  } catch (e) {
    log('warn', '保存别名表失败：' + e.message)
    return false
  }
}

/** 记一个中文别名（用户搜不到时自己补） */
function setAlias(appId, name) {
  const id = String(appId || '').trim()
  const nm = String(name || '').trim()
  if (!/^\d{1,20}$/.test(id)) throw new Error('AppID 必须是纯数字')
  if (!nm) throw new Error('别名不能为空')
  const all = readAliases()
  all[id] = nm
  writeAliases(all)
  return { appId: id, name: nm, total: Object.keys(all).length }
}

function removeAlias(appId) {
  const all = readAliases()
  const id = String(appId)
  const had = all[id]
  delete all[id]
  writeAliases(all)
  return { appId: id, removed: !!had }
}

/* --------------------------- 搜索 --------------------------- */

/**
 * @param {string} term 名称或 AppID
 * @param {{limit?:number, steamPath?:string}} [opts]
 */
async function search(term, opts = {}) {
  const q = String(term || '').trim()
  if (!q) return []
  const limit = Math.min(100, Math.max(1, opts.limit || 30))

  const aliases = readAliases()
  let idx = {}
  try {
    idx = await ensureIndex()
  } catch (e) {
    log('warn', '名称索引不可用：' + e.message)
  }

  // 本机官方名（离线、秒级）
  const local = opts.steamPath ? appinfo.getNames(opts.steamPath) : {}

  const lower = q.toLowerCase()
  const hits = []

  const push = (appId, name, kind) => {
    if (!/^\d{1,20}$/.test(appId)) return
    hits.push({ appId, name, kind, alias: aliases[appId] || '' })
  }

  // 1) 纯数字 → AppID 精确
  if (/^\d{1,20}$/.test(q)) {
    const name = aliases[q] || local[q] || idx[q] || ''
    push(q, name, 'appid')
  }

  // 2) 别名表命中
  for (const [id, nm] of Object.entries(aliases)) {
    if (nm.toLowerCase().includes(lower)) push(id, nm, 'alias')
  }

  // 3) 名称命中（索引 + 本机）
  const scan = (map, kind) => {
    for (const [id, nm] of Object.entries(map)) {
      const s = String(nm).toLowerCase()
      if (!s) continue
      if (s.startsWith(lower)) push(id, nm, kind === 'local' ? 'local' : 'name')
      else if (s.includes(lower)) push(id, nm, 'name')
    }
  }
  scan(idx, 'name')
  scan(local, 'local')

  // 3.5) 内置精选清单的中文名（断网时也能用中文名搜到热门游戏）
  for (const c of popular.CURATED) {
    if (!c.name) continue
    const s2 = c.name.toLowerCase()
    if (s2.startsWith(lower) || s2.includes(lower)) push(c.appId, c.name, 'curated')
  }

  // 去重 + 排序（精确 > 别名 > 前缀 > 包含；本地名优先）
  const seen = new Map()
  const weight = { appid: 0, alias: 1, curated: 2, local: 3, name: 4 }
  for (const h of hits) {
    const prev = seen.get(h.appId)
    if (!prev) {
      seen.set(h.appId, h)
      continue
    }
    const better =
      (weight[h.kind] < weight[prev.kind]) ||
      (weight[h.kind] === weight[prev.kind] && h.name && !prev.name)
    if (better) seen.set(h.appId, h)
  }

  const list = [...seen.values()].sort((a, b) => {
    if (weight[a.kind] !== weight[b.kind]) return weight[a.kind] - weight[b.kind]
    return String(a.name).localeCompare(String(b.name))
  })

  return list.slice(0, limit)
}

function status() {
  const cached = readIndexFile()
  const aliases = readAliases()
  return {
    indexCount: index ? Object.keys(index).length : cached ? Object.keys(cached.data).length : 0,
    indexTime: cached ? new Date(cached.mtime).toISOString() : '',
    aliasCount: Object.keys(aliases).length,
    indexPath: indexPath(),
    aliasPath: aliasPath(),
  }
}

module.exports = { search, ensureIndex, setAlias, removeAlias, readAliases, status }
