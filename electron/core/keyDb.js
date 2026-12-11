'use strict'
/**
 * depot 密钥库（Sudama 库）
 *
 * 数据源：https://api.993499094.xyz/depotkeys.json
 * 结构：{ "<depotId>": "<64位 hex 密钥>", ... }，约 24 万条
 *
 * 用途：当清单仓库还没收录某个新游时，用公开的 depot/清单 GID（steamcmd）
 * 加上这里的密钥，自己拼出完整可用的入库脚本。
 *
 * 文件约 18 MB，本地缓存 24 小时；更新失败时回退到旧缓存。
 */
const fs = require('node:fs')
const path = require('node:path')
const zlib = require('node:zlib')
const { dataDir, log } = require('./util')
const { getText } = require('./net')

const URL = 'https://api.993499094.xyz/depotkeys.json'
const MAX_AGE = 24 * 60 * 60 * 1000

let cache = null
let loadedAt = 0

function cachePath() {
  return path.join(dataDir(), 'depotkeys.json.gz')
}

function readCache() {
  try {
    const p = cachePath()
    const st = fs.statSync(p)
    // gzip 存储：同样的数据只占原来约 1/4 的空间
    const raw = zlib.gunzipSync(fs.readFileSync(p)).toString('utf8')
    const data = JSON.parse(raw)
    if (!data || typeof data !== 'object') return null
    return { data, mtime: st.mtimeMs }
  } catch (_) {
    // 兼容旧版未压缩的缓存
    try {
      const legacy = path.join(dataDir(), 'depotkeys.json')
      const st = fs.statSync(legacy)
      const data = JSON.parse(fs.readFileSync(legacy, 'utf8'))
      return { data, mtime: st.mtimeMs }
    } catch (_) {
      return null
    }
  }
}

/**
 * @param {{force?:boolean}} [opts]
 * @returns {Promise<{data:object, from:'memory'|'cache'|'network'|'stale', count:number}>}
 */
async function load(opts = {}) {
  const force = !!opts.force
  if (!force && cache && Date.now() - loadedAt < MAX_AGE) {
    return { data: cache, from: 'memory', count: Object.keys(cache).length }
  }
  const c = readCache()
  if (!force && c && Date.now() - c.mtime < MAX_AGE) {
    cache = c.data
    loadedAt = Date.now()
    return { data: cache, from: 'cache', count: Object.keys(cache).length }
  }

  try {
    const res = await getText(URL, { timeout: 300000 })
    if (res.status !== 200) throw new Error('HTTP ' + res.status)
    const data = JSON.parse(res.text)
    if (!data || typeof data !== 'object') throw new Error('返回结构异常')
    // gzip 落盘：17.8 MB → 约 4 MB
    const tmp = cachePath() + '.tmp'
    fs.writeFileSync(tmp, zlib.gzipSync(Buffer.from(res.text, 'utf8'), { level: 6 }))
    fs.renameSync(tmp, cachePath())
    // 清理旧版未压缩文件
    try {
      fs.unlinkSync(path.join(dataDir(), 'depotkeys.json'))
    } catch (_) {}
    cache = data
    loadedAt = Date.now()
    const count = Object.keys(data).length
    log('info', `密钥库已更新：${count} 条`)
    return { data, from: 'network', count }
  } catch (e) {
    if (c) {
      cache = c.data
      loadedAt = Date.now()
      log('warn', '密钥库更新失败，使用本地缓存：' + e.message)
      return { data: cache, from: 'stale', count: Object.keys(cache).length }
    }
    throw new Error('密钥库下载失败：' + e.message)
  }
}

/** 取某个 depot 的密钥（未加载时返回空串） */
function get(depotId) {
  if (!cache) return ''
  const v = cache[String(depotId)]
  return typeof v === 'string' && /^[0-9a-fA-F]{64}$/.test(v) ? v.toLowerCase() : ''
}

/**
 * 确保能拿到这些 depot 的密钥：
 *  - 先读本地缓存（秒级）
 *  - 缓存里缺 key 才去网上更新一次（18 MB，约 1-2 分钟），更新后回写缓存
 * 这样老游戏永远走缓存，新游首次才付一次下载成本。
 */
async function ensure(depotIds) {
  const ids = (depotIds || []).map(String).filter(Boolean)
  await load()
  if (!ids.length) return { from: 'cache', count: Object.keys(cache || {}).length, refreshed: false }
  const missing = ids.filter((id) => !get(id))
  if (!missing.length) return { from: 'cache', count: Object.keys(cache).length, refreshed: false }
  log('info', `密钥库缺少 ${missing.length} 个 depot 的密钥，更新密钥库…`)
  const r = await load({ force: true })
  const stillMissing = missing.filter((id) => !get(id))
  return { from: r.from, count: r.count, refreshed: true, missing: stillMissing }
}

function status() {
  const c = readCache()
  return {
    loaded: !!cache,
    count: cache ? Object.keys(cache).length : c ? Object.keys(c.data).length : 0,
    cachePath: cachePath(),
    cacheTime: c ? new Date(c.mtime).toISOString() : '',
    age: c ? Date.now() - c.mtime : -1,
    url: URL,
  }
}

module.exports = { load, get, ensure, status, cachePath, URL }
