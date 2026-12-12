'use strict'
/**
 * 本地封面库：直接用 Steam 客户端下载好的封面缓存，不依赖外网。
 *
 * 为什么需要：
 *   ① Steam 商店头图（store_item_assets/.../header.jpg）要等官方爬虫抓取，
 *      新上架的游戏往往还没有 → 界面上只剩色块占位；
 *   ② 国内访问 steamstatic.com 常常超时，网络一断连新图也加载不出来。
 *
 * 而 Steam 客户端本地已经缓存了封面：
 *   <Steam>/appcache/librarycache/<appid>/header_schinese.jpg   ← 横版头图（最适合卡片）
 *   <Steam>/appcache/librarycache/<appid>/library_600x900_schinese.jpg ← 竖版库封面
 *   <Steam>/appcache/librarycache/<appid>/<hash>.jpg            ← 无语义名的竖版图
 *
 * 本模块扫描这些目录建立「appid → 图片路径」映射，按需读取并返回 data URL。
 */
const fs = require('node:fs')
const path = require('node:path')

const { log } = require('./util')

/**
 * 优先顺序（先顶层目录，再子目录）：
 *   header_schinese.jpg        顶层，横版商店头图（最贴卡片）
 *   library_header.jpg         子目录，横版头图（新游戏常放这）
 *   library_600x900_schinese.jpg 顶层，竖版库封面
 *   library_capsule.jpg        子目录，胶囊图
 *   library_hero.jpg           子目录，大图
 *   header.jpg / logo.png      兜底
 */
const PREFERRED = [
  'header_schinese.jpg',
  'library_header.jpg',
  'library_600x900_schinese.jpg',
  'library_capsule.jpg',
  'library_hero.jpg',
  'header.jpg',
  'library_600x900.jpg',
  'logo_schinese.png',
  'logo.png',
]

/** 小于这个字节数的当作占位图丢弃（Steam 给没封面的游戏塞的灰图） */
const MIN_SIZE = 4 * 1024

let cache = null // { dir, mtime, map: Map<appid, file> }

function libraryCacheDir(steamPath) {
  if (!steamPath) return ''
  return path.join(steamPath, 'appcache', 'librarycache')
}

function fileSize(file) {
  try {
    return fs.statSync(file).size
  } catch (_) {
    return 0
  }
}

/** 在一个目录（含其子目录）里挑出最合适的封面文件 */
function pickCover(subDir) {
  let files = []
  try {
    files = fs.readdirSync(subDir, { withFileTypes: true })
  } catch (_) {
    return ''
  }

  // 收集顶层 + 所有子目录里的候选文件（顶层优先，同名时顶层优先）
  const candidates = []
  for (const f of files) {
    if (f.isFile()) candidates.push(path.join(subDir, f.name))
  }
  const subDirs = files.filter((f) => f.isDirectory()).map((f) => path.join(subDir, f.name))
  for (const d of subDirs) {
    let subNames = []
    try {
      subNames = fs.readdirSync(d)
    } catch (_) {
      continue
    }
    for (const n of subNames) {
      if (!/\.(jpe?g|png|webp)$/i.test(n)) continue
      candidates.push(path.join(d, n))
    }
  }

  // 按全局优先顺序挑：所有候选里先找 header_schinese，再 library_header，再 capsule…
  for (const want of PREFERRED) {
    for (const full of candidates) {
      if (path.basename(full).toLowerCase() !== want) continue
      if (fileSize(full) >= MIN_SIZE) return full
    }
  }

  // 兜底：任意一张够大的图片（横版 > 竖版 > 其它，按文件名里有没有 header/capsule 粗排）
  const rest = candidates.filter((f) => fileSize(f) >= MIN_SIZE)
  if (!rest.length) return ''
  const score = (f) => {
    const n = path.basename(f).toLowerCase()
    if (n.includes('header')) return 0
    if (n.includes('capsule')) return 1
    if (n.includes('600x900')) return 2
    if (n.includes('hero')) return 3
    if (n.includes('logo')) return 5
    return 4
  }
  rest.sort((a, b) => score(a) - score(b))
  return rest[0]
}

/** 扫描 librarycache，建立 appid → 图片文件 的映射 */
function buildMap(dir) {
  const map = new Map()
  let entries = []
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true })
  } catch (_) {
    return map
  }
  for (const e of entries) {
    if (!e.isDirectory()) continue
    const appId = e.name
    if (!/^\d+$/.test(appId)) continue
    const picked = pickCover(path.join(dir, appId))
    if (picked) map.set(appId, picked)
  }
  return map
}

function getMap(steamPath) {
  const dir = libraryCacheDir(steamPath)
  if (!dir) return new Map()
  let mtime = 0
  try {
    mtime = fs.statSync(dir).mtimeMs
  } catch (_) {
    return new Map()
  }
  if (cache && cache.dir === dir && cache.mtime === mtime) return cache.map
  const map = buildMap(dir)
  cache = { dir, mtime, map }
  log('info', `本地封面库：${map.size} 个 AppID 有缓存封面（${dir}）`)
  return map
}

/** 取某个 AppID 的本地封面文件路径（没有则空串） */
function localCoverPath(steamPath, appId) {
  const id = String(appId || '').trim()
  if (!/^\d{1,20}$/.test(id)) return ''
  const map = getMap(steamPath)
  return map.get(id) || ''
}

/** 取本地封面并转成 data URL（渲染进程直接塞进 <img src>） */
function localCoverDataUrl(steamPath, appId) {
  const file = localCoverPath(steamPath, appId)
  if (!file) return ''
  try {
    const buf = fs.readFileSync(file)
    if (!buf || !buf.length) return ''
    const ext = path.extname(file).toLowerCase()
    const mime = ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : 'image/jpeg'
    return `data:${mime};base64,${buf.toString('base64')}`
  } catch (_) {
    return ''
  }
}

module.exports = { localCoverPath, localCoverDataUrl, getMap, libraryCacheDir }
