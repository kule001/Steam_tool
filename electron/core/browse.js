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
const { isDlcOrDerivative, isChildOfKnownGame, isJunkName, nameKey, normName } = require('./names')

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

      const list = [...map.entries()]
        .map(([appId, name]) => ({
          appId,
          name,
          cover: coverOf.get(appId) || '',
          coverSmall: coverSmallOf.get(appId) || '',
        }))
        // 过滤掉 DLC / 皮肤包 / 礼包 / 工具这类，否则按 AppID 倒序时满屏皮肤
        .filter((x) => x.name && !isDlcOrDerivative(x.name) && !isJunkName(x.name))
        .sort((a, b) => {
          // 有封面 URL 的排前面（steamchina 抓到的，图一定在）
          const ca = a.cover ? 0 : 1
          const cb = b.cover ? 0 : 1
          if (ca !== cb) return ca - cb
          const na = Number(a.appId)
          const nb = Number(b.appId)
          if (Number.isFinite(na) && Number.isFinite(nb) && na !== nb) return nb - na
          return a.name.localeCompare(b.name, 'en')
        })

      sorted = { key, at: Date.now(), list }
      log('info', `浏览索引：${list.length} 个游戏（新游 ${latest.length} + 本地索引）`)
      return list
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
/**
 * 造一个「是不是该隐藏的 DLC」判断函数。
 *
 * 关键词命中的（皮肤包 / 礼包 / 原声…）在 allSorted 里已经滤掉了；这里补两类漏网的：
 *
 *  ① 同前缀成组：「月圆之夜 - 红爪套」「月圆之夜 - 命定的猎手」「月圆之夜 - 花匠」
 *     —— 本体名在 Steam 索引里是英文（Night of the Full Moon），跟 DLC 的中文前缀对不上，
 *     所以没法靠「父名存在」判断。但**同一前缀出现 ≥2 次**这一族基本都是 DLC / 衍生条目。
 *  ② 单个带分隔符的（「魔法工艺-机械之城」）无法靠名字确定，宁可留着也不误删本体。
 */
function makeDlcFilter(list, hideDlc) {
  if (!hideDlc) return () => false

  /** 取出「A - B / A：B」里的 A（规范化后），没有分隔符返回 '' */
  const prefixOf = (name) => {
    const m = /^(.{2,40}?)\s*[-—–:：]\s*(.{1,60})$/.exec(String(name || ''))
    return m ? normName(m[1]) : ''
  }

  const prefixCount = new Map()
  for (const it of list) {
    const p = prefixOf(it.name)
    if (p) prefixCount.set(p, (prefixCount.get(p) || 0) + 1)
  }

  return (name) => {
    if (isDlcOrDerivative(name)) return true
    const p = prefixOf(name)
    // 同一前缀成组出现 → 这一族是 DLC / 衍生作，整组隐藏
    if (p && (prefixCount.get(p) || 0) >= 2) return true
    return false
  }
}

async function browse(opts = {}) {
  const list = await allSorted()
  // 勾了「隐藏 DLC 内容」：只留本体游戏
  const hideDlc = !!opts.hideDlc
  const limit = Math.min(120, Math.max(1, Number(opts.limit) || 30))
  const letter = String(opts.letter || '').trim().toUpperCase()

  let pool = list
  if (hideDlc) {
    const isDlc = makeDlcFilter(list, true)
    const kept = []
    for (const it of pool) if (!isDlc(it.name)) kept.push(it)
    log('info', '隐藏 DLC：' + pool.length + ' → ' + kept.length)
    pool = kept
  }
  if (letter && letter !== '全部') {
    pool = pool.filter((item) => nameKey(item.name) === letter)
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

module.exports = { browse, allSorted, letterMap, makeDlcFilter }
