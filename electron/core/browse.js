'use strict'
/**
 * 分页浏览全部游戏。
 *
 * 数据来源（合并去重，新游在上）：
 *   ① Steam 蒸汽平台搜索前 1000 个（含 2025-2026 的新游，本地索引里没有）
 *   ② 本地名称索引 appnames-index.json.gz（18.5 万条，AppID 覆盖到 273 万）
 *
 * 排序：按 AppID 降序（新游在前，和同类工具一致）；垃圾名字（`_dive` 之类）排最后。
 */
const fs = require('node:fs')
const path = require('node:path')

const appSearch = require('./appSearch')
const { dataDir, log } = require('./util')
const { isDlcOrDerivative, isJunkName, nameKey } = require('./names')

const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'
const STEAMCHINA = 'https://store.steamchina.com'

let sorted = null // { key, at, list: [{appId, name}] }
let sorting = null
let latestCache = null // { at, items }
const LATEST_TTL = 10 * 60 * 1000

function indexKey() {
  try {
    const st = fs.statSync(path.join(dataDir(), 'appnames-index.json.gz'))
    return String(st.mtimeMs)
  } catch (_) {
    return ''
  }
}

/**
 * 从蒸汽平台搜索抓最新的游戏（含本地索引里没有的新 AppID）
 * Steam 搜索最多翻到 1000 条（start < 1000）。
 */
async function fetchLatest() {
  if (latestCache && Date.now() - latestCache.at < LATEST_TTL) return latestCache.items
  const items = []
  const seen = new Set()
  for (let start = 0; start < 1000; start += 25) {
    const ctrl = new AbortController()
    const timer = setTimeout(() => ctrl.abort(), 12000)
    try {
      const res = await fetch(
        `${STEAMCHINA}/search/results/?json=1&cc=cn&l=schinese&start=${start}&count=25`,
        {
          signal: ctrl.signal,
          headers: {
            'User-Agent': BROWSER_UA,
            'Accept-Language': 'zh-CN,zh;q=0.9',
            Referer: STEAMCHINA + '/',
          },
        }
      )
      if (!res.ok) break
      const json = await res.json()
      const batch = json.items || []
      if (!batch.length) break
      for (const it of batch) {
        const m = String(it.logo || '').match(/\/apps\/(\d+)\//)
        if (!m) continue
        if (seen.has(m[1])) continue
        seen.add(m[1])
        const rawLogo = String(it.logo || '')
        // 把 120 小图换成横版头图（URL 必须带 ?t= 参数才有效，保留原参数）
        const cover = rawLogo
          .replace(/\/capsule_sm_120[^?]*/, '/header.jpg')
          .replace(/\/capsule_231x87[^?]*/, '/header.jpg')
        items.push({ appId: m[1], name: String(it.name || ''), cover, coverSmall: rawLogo })
      }
    } catch (_) {
      break
    } finally {
      clearTimeout(timer)
    }
  }
  // 抓到才更新缓存 —— 蒸汽平台会限流（实测抓一次成功、下一次就返回空），
  // 用空结果覆盖会把已经拿到的封面 URL 全丢掉，首页就整片变成占位色块。
  if (items.length) {
    latestCache = { at: Date.now(), items }
    log('info', `最新游戏：抓到 ${items.length} 个（蒸汽平台）`)
    return items
  }
  if (latestCache && latestCache.items.length) {
    // 抓不到就继续用上一次的，并把时间戳往后推一点，避免 10 分钟后又白试一轮
    latestCache = { at: Date.now(), items: latestCache.items }
    log('warn', `最新游戏抓取失败（可能限流），沿用上次的 ${latestCache.items.length} 个`)
    return latestCache.items
  }
  latestCache = { at: Date.now(), items: [] }
  return items
}

/** 取完整列表：最新游戏 + 本地索引，按 AppID 降序 */
async function allSorted() {
  const key = indexKey()
  if (sorted && sorted.key === key && Date.now() - sorted.at < LATEST_TTL) return sorted.list
  if (sorting) return sorting

  sorting = (async () => {
    try {
      let latest = []
      try {
        latest = await fetchLatest()
      } catch (_) {}

      const idx = await appSearch.ensureIndex()
      const map = new Map()
      for (const [appId, name] of Object.entries(idx || {})) {
        if (!/^\d{1,20}$/.test(appId) || !name) continue
        map.set(appId, String(name))
      }
      const coverOf = new Map()
      const coverSmallOf = new Map()
      for (const it of latest) {
        if (it.cover) coverOf.set(it.appId, it.cover)
        if (it.coverSmall) coverSmallOf.set(it.appId, it.coverSmall)
        if (!map.has(it.appId) && it.name) map.set(it.appId, it.name)
      }

      const entries = [...map.entries()]
      // 18.5 万条 → 每条跑正则 + localeCompare 排序，同步做要 1~2 分钟，
      // 期间主进程主线程被占死、所有 IPC 响应发不出去（前端一直转圈）。
      // 这里分批 yield 给事件循环，让热门推荐这类轻量请求能穿插返回。
      const yieldToLoop = () => new Promise((r) => setImmediate(r))
      const CHUNK = 20000

      const list = []
      for (let i = 0; i < entries.length; i += CHUNK) {
        const part = entries.slice(i, i + CHUNK)
        for (const [appId, name] of part) {
          if (!name) continue
          if (isDlcOrDerivative(name) || isJunkName(name)) continue
          list.push({
            appId,
            name,
            cover: coverOf.get(appId) || '',
            coverSmall: coverSmallOf.get(appId) || '',
          })
        }
        if (i + CHUNK < entries.length) await yieldToLoop()
      }

      // 排序本身也重（13 万条 localeCompare），改成先按数字键排、再让一次，
      // 有封面的用稳定分区处理，避免 comparator 里反复 localeCompare
      const withCover = []
      const noCover = []
      for (const x of list) (x.cover ? withCover : noCover).push(x)
      const byId = (a, b) => {
        const na = Number(a.appId)
        const nb = Number(b.appId)
        if (Number.isFinite(na) && Number.isFinite(nb) && na !== nb) return nb - na
        return a.name.localeCompare(b.name, 'en')
      }
      withCover.sort(byId)
      await yieldToLoop()
      noCover.sort(byId)
      const sortedList = withCover.concat(noCover)

      sorted = { key, at: Date.now(), list: sortedList }
      log('info', `浏览索引：${sortedList.length} 个游戏（新游 ${latest.length} + 本地索引）`)
      return sortedList
    } catch (e) {
      log('warn', '浏览索引不可用：' + e.message)
      return []
    } finally {
      sorting = null
    }
  })()

  return sorting
}

/** 字母分组的起始偏移（按索引 mtime 缓存，翻页时不重复遍历十几万条） */
let lettersCache = null // { key, data }
async function letterMap() {
  const list = await allSorted()
  const key = indexKey()
  if (lettersCache && lettersCache.key === key) return lettersCache.data
  const offsets = {}
  for (let i = 0; i < list.length; i += 1) {
    const k = nameKey(list[i].name)
    if (offsets[k] === undefined) offsets[k] = i
  }
  const data = { offsets, total: list.length }
  lettersCache = { key, data }
  return data
}

/**
 * 分页浏览
 * @param {{offset?:number, limit?:number, letter?:string}} opts
 */
async function browse(opts = {}) {
  const list = await allSorted()
  const limit = Math.min(120, Math.max(1, Number(opts.limit) || 30))
  const letter = String(opts.letter || '').trim().toUpperCase()

  let pool = list
  if (letter && letter !== '全部') {
    pool = list.filter((item) => nameKey(item.name) === letter)
  }

  const offset = Math.max(0, Number(opts.offset) || 0)
  const page = pool.slice(offset, offset + limit)
  return {
    items: page,
    total: pool.length,
    offset,
    limit,
    hasMore: offset + page.length < pool.length,
    pageCount: Math.max(1, Math.ceil(pool.length / limit)),
    letters: await letterMap(),
  }
}

module.exports = { browse, allSorted, letterMap }
