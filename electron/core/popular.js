'use strict'
/**
 * 热门游戏推荐列表。
 *
 * 数据来源按优先级：
 *   ① Steam 商店的精选接口（能连通时是真实热门，且带图片）
 *   ② 内置精选清单（离线兜底，名称从本机 appinfo.vdf 名称库取，中文名准确）
 *   ③ 本机已入库的游戏（用户最可能想入库的）
 *
 * 内置清单只存 AppID：名称交给本机名称库解析，既准确又不占地方。
 */
const fs = require('node:fs')
const path = require('node:path')

const appinfo = require('./appinfo')
const { log } = require('./util')

/**
 * 内置精选清单（离线兜底）。
 * 带中文名 —— 这样断网时也能用中文名搜索到这些游戏。
 */
const CURATED = [
  { appId: '3240220', name: ' GTA V 增强版' },
  { appId: '1030300', name: '空洞骑士：丝之歌' },
  { appId: '261550', name: '骑马与砍杀2：霸主' },
  { appId: '108600', name: '僵尸毁灭工程' },
  { appId: '361420', name: '探索计划' },
  { appId: '3764200', name: '生化危机：安魂曲' },
  { appId: '1478500', name: '大步走' },
  { appId: '367520', name: '空洞骑士' },
  { appId: '2208920', name: '刺客信条：英灵殿' },
  { appId: '2399830', name: '方舟：生存飞升' },
  { appId: '4356430', name: 'NBA 2K27' },
  { appId: '2246340', name: '怪物猎人：荒野' },
  { appId: '534380', name: '消逝的光芒2：坚守人性' },
  { appId: '4150720', name: '酒鬼女神的痕迹' },
  { appId: '4115450', name: '影之刃零' },
  { appId: '1086940', name: '博德之门3' },
  { appId: '1794680', name: '吸血鬼幸存者' },
  { appId: '646570', name: '杀戮尖塔' },
  { appId: '413150', name: '星露谷物语' },
  { appId: '1174180', name: '泰拉瑞亚' },
  { appId: '287510', name: '武装突袭' },
  { appId: '252950', name: '战争框架' },
  { appId: '105600', name: '传送门' },
  { appId: '294100', name: '传送门2' },
  { appId: '431960', name: '壁纸引擎' },
  { appId: '850190', name: '山羊模拟器3' },
  { appId: '2050650', name: 'R.E.P.O.' },
  { appId: '1145360', name: '空洞骑士：勇气编织' },
  { appId: '1585570', name: '职场旋律' },
  { appId: '1737100', name: '娜迪丝的宝藏' },
]

const FEATURED_URL =
  'https://store.steampowered.com/api/featuredcategories/?cc=cn&l=schinese'

/** 关注的分区（按这个顺序取） */
const SECTIONS = ['cat_topsellers', 'cat_newreleases', 'cat_specials', 'cat_comingsoon']

let cached = null // { at, list }

/**
 * 拉 Steam 商店精选列表；失败返回空数组（不抛错，走兜底）
 *
 * 接口返回的是「数字键 → 分区」的对象，例如 {"0":{"id":"cat_topsellers","items":[...]} }
 * 每个 item 就是一个 app：{ id, type: 0, name, header_image, ... }
 */
async function fetchFeatured() {
  try {
    const ctrl = new AbortController()
    const timer = setTimeout(() => ctrl.abort(), 8000)
    const res = await fetch(FEATURED_URL, { signal: ctrl.signal })
    clearTimeout(timer)
    if (!res.ok) return []
    const json = await res.json()
    const sections = Array.isArray(json) ? json : Object.values(json)

    const byId = new Map()
    for (const sec of sections) {
      if (!sec || !sec.id) continue
      if (!SECTIONS.includes(sec.id)) continue
      for (const it of sec.items || []) {
        if (!it || !it.id) continue
        // type 是数字 0（app）或字符串 'app'/'package'
        const t = it.type
        const isApp = t === 0 || t === 'app' || t === 'package'
        if (!isApp) continue
        const id = String(it.id)
        if (!byId.has(id)) {
          byId.set(id, { appId: id, name: it.name || '', section: sec.id })
        }
      }
    }
    return Array.from(byId.values())
  } catch (_) {
    return []
  }
}

/** 用本机名称库补全中文名 */
function fillNames(list, steamPath) {
  const names = steamPath ? appinfo.getNames(steamPath) : {}
  return list.map((x) => ({
    appId: x.appId,
    name: x.name || names[x.appId] || '',
  }))
}

/**
 * 取热门推荐列表
 * @param {{steamPath?: string, limit?: number, extraAppIds?: string[]}} opts
 */
async function popular(opts = {}) {
  const limit = Math.min(60, Math.max(1, opts.limit || 30))
  const steamPath = opts.steamPath || ''

  // 3 分钟内复用
  if (cached && Date.now() - cached.at < 3 * 60 * 1000 && cached.steamPath === steamPath) {
    return cached.list.slice(0, limit)
  }

  let list = await fetchFeatured()
  let source = 'store'

  if (!list.length) {
    // 离线兜底：只用内置精选清单（保持「热门推荐」语义纯粹，不混入已入库的）
    const seen = new Set()
    list = CURATED.filter((x) => {
      if (seen.has(x.appId)) return false
      seen.add(x.appId)
      return true
    }).map((x) => ({ appId: x.appId, name: x.name }))
    source = 'curated'
  }

  list = fillNames(list, steamPath)
  cached = { at: Date.now(), steamPath, list, source }
  log('info', `热门推荐：${list.length} 条（来源 ${source}）`)
  return list.slice(0, limit)
}

module.exports = { popular, CURATED }
