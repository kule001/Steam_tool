'use strict'
/**
 * 游戏分类（genre）—— 实时从云端查询，不落盘。
 *
 * 数据源：`api.steamcmd.net/v1/info/{appid}` → `common.genres`
 *   返回 Steam 的 genre ID 数组（不是文字），例如 Terraria = [1,25,23,3]
 *   → 1 动作 / 25 冒险 / 23 独立 / 3 角色扮演 ✓ 实测完全准确
 *
 * 架构：
 *   · 查询结果只存在内存（appId → genreIds），进程退出即消失，不写任何文件
 *   · 分类浏览时先在内存索引里筛；索引不足用内置精选清单兜底
 *   · 后台持续增量查询（每批 20 个、间隔 1.2s），索引越用越全
 */
const appSearch = require('./appSearch')
const popular = require('./popular')
const library = require('./library')
const { log } = require('./util')
const { normName, isDlcOrDerivative } = require('./names')

/** Steam genre ID → 分类（只保留游戏类，排除动画/音频/教育等工具类） */
const GENRE_ID_MAP = {
  1: 'action',
  25: 'adventure',
  2: 'strategy',
  3: 'rpg',
  4: 'casual',
  9: 'racing',
  18: 'sports',
  23: 'indie',
  28: 'sim',
  37: 'free',
  70: 'early',
}

/** 分类展示顺序与中文名 */
const GENRES = [
  { id: 'all', name: '全部' },
  { id: 'action', name: '动作' },
  { id: 'adventure', name: '冒险' },
  { id: 'rpg', name: '角色扮演' },
  { id: 'strategy', name: '策略' },
  { id: 'indie', name: '独立' },
  { id: 'sim', name: '模拟' },
  { id: 'casual', name: '休闲' },
  { id: 'racing', name: '竞速' },
  { id: 'sports', name: '体育' },
  { id: 'early', name: '抢先体验' },
  { id: 'free', name: '免费' },
]

const API = (id) => `https://api.steamcmd.net/v1/info/${id}`

/** 内存索引：appId → genreIds:number[] */
const genreMem = new Map()
/** 内存：appId → 游戏名（查 genres 时顺带记下） */
const nameMem = new Map()
/** 已尝试过但失败/无分类的，避免反复重试 */
const tried = new Set()

/**
 * 内置兜底清单：[中文名, 官方英文名关键词]
 * AppID 由本地名称索引反查，绝不写死。
 */
const BUILTIN = {
  action: [
    ['GTA V 增强版', 'Grand Theft Auto V'],
    ['黑神话：悟空', 'Black Myth: Wukong'],
    ['艾尔登法环', 'Elden Ring'],
    ['只狼：影逝二度', 'Sekiro'],
    ['赛博朋克 2077', 'Cyberpunk 2077'],
    ['鬼泣 5', 'Devil May Cry 5'],
    ['战锤 3', 'Total War: WARHAMMER III'],
    ['DOOM', 'DOOM Eternal'],
    ['光环：无限', 'Halo Infinite'],
  ],
  adventure: [
    ['GTA V 增强版', 'Grand Theft Auto V'],
    ['博德之门3', "Baldur's Gate 3"],
    ['艾尔登法环', 'Elden Ring'],
    ['只狼：影逝二度', 'Sekiro'],
    ['空洞骑士：丝之歌', 'Hollow Knight: Silksong'],
    ['极限竞速：地平线5', 'Forza Horizon 5'],
  ],
  rpg: [
    ['博德之门3', "Baldur's Gate 3"],
    ['巫师3：狂猎', 'The Witcher 3'],
    ['辐射4', 'Fallout 4'],
    ['上古卷轴5：特别版', 'Skyrim Special Edition'],
    ['暗黑破坏神4', 'Diablo IV'],
    ['永恒之柱', 'Pillars of Eternity'],
    ['星球大战 绝地：陨落的武士团', 'STAR WARS Jedi: Fallen Order'],
    ['骑马与砍杀2：霸主', 'Mount & Blade II: Bannerlord'],
  ],
  strategy: [
    ['异星工厂', 'Factorio'],
    ['三国群英传VII', 'Three Kingdoms The Last Warlord'],
    ['缺氧', 'Oxygen Not Included'],
    ['文明5', "Sid Meier's Civilization V"],
  ],
  indie: [
    ['空洞骑士', 'Hollow Knight'],
    ['蔚蓝', 'Celeste'],
    ['哈迪斯', 'Hades'],
    ['死亡细胞', 'Dead Cells'],
    ['星露谷物语', 'Stardew Valley'],
    ['Undertale', 'Undertale'],
    ['杯之爱', 'Cuphead'],
    ['杀戮尖塔', 'Slay the Spire'],
    ['奥日与精灵意志', 'Ori and the Will of the Wisps'],
    ['风之旅人', 'Journey'],
    ['INSIDE', 'INSIDE'],
    ['GRIS', 'GRIS'],
  ],
  sim: [
    ['模拟城市', 'SimCity'],
    ['缺氧', 'Oxygen Not Included'],
    ['双点医院', 'Two Point Hospital'],
    ['城市：天际线', 'Cities: Skylines'],
    ['异星工厂', 'Factorio'],
    ['侏罗纪世界：进化', 'Jurassic World Evolution'],
  ],
  casual: [
    ['植物大战僵尸', 'Plants vs. Zombies'],
    ['愤怒的小鸟', 'Angry Birds'],
    ['节奏光剑', 'Beat Saber'],
    ['糖豆人', 'Fall Guys'],
    ['纪念碑谷', 'Monument Valley'],
  ],
  racing: [
    ['极限竞速：地平线5', 'Forza Horizon 5'],
    ['极品飞车', 'Need for Speed'],
    ['极品飞车：热度', 'Need for Speed Heat'],
    ['F1 2023', 'F1 23'],
  ],
  sports: [
    ['NBA 2K24', 'NBA 2K24'],
    ['FIFA 22', 'FIFA 22'],
    ['足球经理2024', 'Football Manager 2024'],
  ],
  early: [
    ['博德之门3', "Baldur's Gate 3"],
    ['泰拉瑞亚', 'Terraria'],
    ['星露谷物语', 'Stardew Valley'],
  ],
  free: [
    ['Dota 2', 'Dota 2'],
    ['CS2', 'Counter-Strike 2'],
    ['Apex英雄', 'Apex Legends'],
  ],
}

let builtinResolved = null

/** 内置兜底：从本地名称索引反查 AppID */
async function resolveBuiltin() {
  if (builtinResolved) return builtinResolved
  let idx = {}
  try {
    idx = await appSearch.ensureIndex()
  } catch (e) {
    log('warn', '名称索引不可用：' + e.message)
  }
  const entries = Object.entries(idx || {})
    .map(([id, name]) => ({ id: String(id), name: String(name), n: normName(name) }))
    .filter((x) => x.n && !isDlcOrDerivative(x.name))

  const pick = (k, used) => {
    const free = entries.filter((x) => !used.has(x.name))
    const byLen = (a, b) => a.name.length - b.name.length
    const exact = free.filter((x) => x.n === k)
    if (exact.length) return exact.sort(byLen)[0]
    const prefix = free.filter((x) => x.n.startsWith(k))
    if (prefix.length) return prefix.sort(byLen)[0]
    const contains = free.filter((x) => x.n.includes(k))
    if (contains.length) {
      return contains.sort((a, b) => a.n.indexOf(k) - b.n.indexOf(k) || a.name.length - b.name.length)[0]
    }
    return null
  }

  const out = {}
  for (const [gid, list] of Object.entries(BUILTIN)) {
    const res = []
    const used = new Set()
    for (const [cname, keyword] of list) {
      const hit = pick(normName(keyword), used)
      if (!hit) continue
      used.add(hit.name)
      res.push({ appId: hit.id, name: cname })
    }
    out[gid] = res
  }
  builtinResolved = out
  return out
}

/** 内置清单里各分类的 AppID（兜底 + 候选池来源） */
async function builtinAppIds() {
  await resolveBuiltin()
  const set = new Set()
  for (const list of Object.values(builtinResolved || {})) {
    for (const it of list) set.add(it.appId)
  }
  return [...set]
}

/** 实时查一个游戏的 genres（只进内存，不落盘） */
async function fetchGenres(appId) {
  const id = String(appId || '').trim()
  if (!/^\d{1,20}$/.test(id)) return null
  if (genreMem.has(id)) return genreMem.get(id)
  if (tried.has(id)) return null

  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), 10000)
  try {
    const res = await fetch(API(id), {
      signal: ctrl.signal,
      headers: { 'User-Agent': 'SteamVault/1.0', Accept: 'application/json' },
    })
    if (!res.ok) {
      tried.add(id)
      return null
    }
    const json = await res.json()
    const node = json && json.data && json.data[id]
    if (!node) {
      tried.add(id)
      return null
    }
    const common = node.common || {}
    if (common.name && !nameMem.has(id)) nameMem.set(id, String(common.name))

    const raw = common.genres
    let ids = []
    if (raw && typeof raw === 'object') {
      ids = Object.values(raw)
        .map((v) => Number(v))
        .filter((n) => Number.isFinite(n))
    } else if (typeof raw === 'string') {
      ids = raw
        .split(',')
        .map((v) => Number(v.trim()))
        .filter((n) => Number.isFinite(n))
    }

    const cats = []
    for (const gid of ids) {
      const cat = GENRE_ID_MAP[gid]
      if (cat && !cats.includes(cat)) cats.push(cat)
    }
    genreMem.set(id, cats)
    return cats
  } catch (_) {
    tried.add(id)
    return null
  } finally {
    clearTimeout(timer)
  }
}

/** 批量并发查询（默认 8 并发，避免被限流） */
async function enrichBatch(appIds, concurrency = 8) {
  const todo = appIds.filter((id) => !genreMem.has(id) && !tried.has(id))
  if (!todo.length) return 0
  const queue = todo.slice()
  let done = 0
  const workers = Array.from({ length: Math.min(concurrency, queue.length) }, async () => {
    while (queue.length) {
      const id = queue.shift()
      await fetchGenres(id)
      done += 1
    }
  })
  await Promise.all(workers)
  return done
}

/** 候选池：内置清单 + 热门推荐 + 已入库（去重）；缓存 60 秒，避免每次翻页都重算 */
let poolCache = null // { at, ids }
async function candidatePool() {
  if (poolCache && Date.now() - poolCache.at < 60 * 1000) return poolCache.ids
  const ids = new Set()
  try {
    for (const id of await builtinAppIds()) ids.add(id)
  } catch (_) {}
  try {
    const hot = await popular.popular({ limit: 52 })
    for (const it of hot) ids.add(String(it.appId))
  } catch (_) {}
  try {
    const idx = library.readIndex()
    for (const id of Object.keys((idx && idx.items) || {})) ids.add(String(id))
  } catch (_) {}
  const out = [...ids]
  poolCache = { at: Date.now(), ids: out }
  return out
}

let bgRunning = false

/** 后台持续增量查询（每批 20 个，间隔 1.2 秒） */
async function startBackgroundEnrich() {
  if (bgRunning) return
  bgRunning = true
  try {
    const pool = await candidatePool()
    const rest = pool.filter((id) => !genreMem.has(id) && !tried.has(id))
    if (!rest.length) return
    log('info', `开始实时获取分类：待查 ${rest.length} 个游戏`)
    for (let i = 0; i < rest.length; i += 20) {
      await enrichBatch(rest.slice(i, i + 20), 8)
      await new Promise((r) => setTimeout(r, 1200))
    }
    log('info', `分类索引就绪：${genreMem.size} 个游戏（仅内存）`)
  } finally {
    bgRunning = false
  }
}

/** 分类列表（数量 = 内存索引计数，至少不低于内置清单） */
async function list() {
  await resolveBuiltin()
  const counts = {}
  for (const cats of genreMem.values()) {
    for (const c of cats) counts[c] = (counts[c] || 0) + 1
  }
  return GENRES.map((g) => {
    if (g.id === 'all') return { id: g.id, name: g.name, count: genreMem.size }
    const builtin = (builtinResolved && builtinResolved[g.id]) || []
    return { id: g.id, name: g.name, count: Math.max(counts[g.id] || 0, builtin.length) }
  })
}

/**
 * 按分类分页浏览
 * 首次会同步补一批 genres（其余交给后台），再按分类筛选；不足用内置清单补。
 */
async function browse(opts = {}) {
  const id = String(opts.genre || 'all')
  const limit = Math.min(60, Math.max(1, Number(opts.limit) || 30))
  const offset = Math.max(0, Number(opts.offset) || 0)

  if (id === 'all') {
    return { items: [], total: 0, offset, limit, hasMore: false, source: 'none', indexed: genreMem.size }
  }

  // 首次点分类：候选池里没查过的补上（前 60 个同步等，其余后台跑）
  const pool = await candidatePool()
  const unknown = pool.filter((x) => !genreMem.has(x) && !tried.has(x))
  if (unknown.length) {
    await enrichBatch(unknown.slice(0, 60), 10)
    if (unknown.length > 60) {
      const rest = unknown.slice(60)
      setTimeout(() => {
        enrichBatch(rest, 6).catch(() => {})
      }, 800)
    }
  }

  // 从内存索引筛选
  const hits = []
  for (const [appId, cats] of genreMem) {
    if (!cats.includes(id)) continue
    hits.push({ appId, name: nameMem.get(appId) || '' })
  }

  // 补上内置清单里该分类的（中文名更好认，也保证认识的游戏排在前面）
  await resolveBuiltin()
  const builtinList = (builtinResolved && builtinResolved[id]) || []
  const builtinIds = new Set(builtinList.map((x) => x.appId))
  const seen = new Set(hits.map((h) => h.appId))
  for (const it of builtinList) {
    if (seen.has(it.appId)) continue
    seen.add(it.appId)
    hits.push({ appId: it.appId, name: it.name })
  }

  // 排序：精选清单里的优先（用户认识），其余按名字
  hits.sort((a, b) => {
    const ba = builtinIds.has(a.appId) ? 0 : 1
    const bb = builtinIds.has(b.appId) ? 0 : 1
    if (ba !== bb) return ba - bb
    return String(a.name).localeCompare(String(b.name))
  })
  const page = hits.slice(offset, offset + limit)

  return {
    items: page,
    total: hits.length,
    offset,
    limit,
    hasMore: offset + page.length < hits.length,
    source: 'cloud',
    indexed: genreMem.size,
  }
}

/** 清空内存索引（调试用） */
function clearCache() {
  genreMem.clear()
  nameMem.clear()
  tried.clear()
}

module.exports = {
  GENRES,
  list,
  browse,
  clearCache,
  resolveBuiltin,
  fetchGenres,
  enrichBatch,
  startBackgroundEnrich,
}
