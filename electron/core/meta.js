'use strict'
/**
 * Steam 商店元数据（名称 / 封面 / 简介 / DLC），带本地缓存
 */
const path = require('node:path')
const { dataDir, readJson, writeJson, log } = require('./util')
const { getJson } = require('./net')

const TTL = 7 * 24 * 3600 * 1000

function cachePath() {
  return path.join(dataDir(), 'meta-cache.json')
}

function readCache() {
  return readJson(cachePath(), {})
}

function writeCache(c) {
  writeJson(cachePath(), c)
}

function normalize(appId, d) {
  return {
    appId: String(appId),
    name: d.name || '',
    type: d.type || 'game',
    headerImage: d.header_image || '',
    capsuleImage: (d.capsule_image_v5 || d.capsule_image || '').trim(),
    shortDescription: d.short_description || '',
    developers: d.developers || [],
    publishers: d.publishers || [],
    releaseDate: (d.release_date && d.release_date.date) || '',
    comingSoon: !!(d.release_date && d.release_date.coming_soon),
    isFree: !!d.is_free,
    genres: (d.genres || []).map((g) => g.description),
    dlc: d.dlc || [],
    fetchedAt: Date.now(),
  }
}

async function fetchApp(appId) {
  const id = String(appId)
  const cache = readCache()
  const hit = cache[id]
  if (hit && Date.now() - hit.fetchedAt < TTL) return { data: hit, cached: true }

  const url = `https://store.steampowered.com/api/appdetails?appids=${id}&l=schinese&cc=cn`
  const res = await getJson(url, {
    timeout: 12000,
    headers: { 'Accept-Language': 'zh-CN,zh;q=0.9' },
  })
  if (res.status !== 200 || !res.json) throw new Error('商店接口返回 HTTP ' + res.status)
  const node = res.json[id]
  if (!node || !node.success || !node.data) throw new Error('商店无此 AppID 的数据（可能已下架或区域限制）')

  const data = normalize(id, node.data)
  cache[id] = data
  writeCache(cache)
  return { data, cached: false }
}

async function fetchBatch(appIds) {
  const ids = Array.from(new Set((appIds || []).map(String).filter((x) => /^\d+$/.test(x))))
  const out = {}
  const cache = readCache()
  const todo = []
  for (const id of ids) {
    const hit = cache[id]
    if (hit && Date.now() - hit.fetchedAt < TTL) out[id] = hit
    else todo.push(id)
  }

  for (let i = 0; i < todo.length; i += 8) {
    const chunk = todo.slice(i, i + 8)
    const url = `https://store.steampowered.com/api/appdetails?appids=${chunk.join(',')}&l=schinese&cc=cn&filters=basic,developers,publishers,genres,release_date,dlc`
    try {
      const res = await getJson(url, { timeout: 15000, headers: { 'Accept-Language': 'zh-CN,zh;q=0.9' } })
      if (res.status !== 200 || !res.json) throw new Error('HTTP ' + res.status)
      for (const id of chunk) {
        const node = res.json[id]
        if (node && node.success && node.data) {
          const data = normalize(id, node.data)
          out[id] = data
          cache[id] = data
        }
      }
    } catch (e) {
      log('warn', `批量获取元数据失败（${chunk.length} 个）：${e.message}`)
    }
  }
  writeCache(cache)
  return out
}

module.exports = { fetchApp, fetchBatch, readCache }
