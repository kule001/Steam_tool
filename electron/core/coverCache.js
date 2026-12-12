'use strict'
/**
 * 封面临时缓存 —— 下载到本地临时目录，**退出软件时清空**。
 *
 * 为什么需要：
 *   · Steam 的封面 CDN 在国内时通时不通，每次打开都要重新下载，翻页就一片占位；
 *   · 图片按需下载到本地后，Electron 用自定义协议读文件，浏览器自带缓存，翻回来秒开；
 *   · 用户要求「临时加载到本地、退出清空」——所以目录挂在 Cache/cover-tmp 下，
 *     启动先清一次（上次异常退出的残留），退出时再清一次（正常路径）。
 *
 * 只缓存真正能用的图（<4KB 的当作 Steam 塞的占位图丢掉）。
 */
const fs = require('node:fs')
const path = require('node:path')

const { dataDir, log } = require('./util')
const coverSource = require('./coverSource')

const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'

/**
 * 允许缓存的最小字节数。
 * 注意不能定太高：蒸汽平台的 120×120 小图只有约 3.4KB，用 4KB 会把新游的图全丢掉。
 * 真正的占位灰图通常只有几百字节，1KB 就足够区分。
 */
const MIN_BYTES = 1024

function dir() {
  const d = path.join(dataDir(), 'Cache', 'cover-tmp')
  try {
    fs.mkdirSync(d, { recursive: true })
  } catch (_) {}
  return d
}

function fileOf(appId) {
  const id = String(appId || '').replace(/[^\d]/g, '')
  if (!id) return ''
  return path.join(dir(), `${id}.img`)
}

/** 是否已有缓存 */
function has(appId) {
  const p = fileOf(appId)
  if (!p) return false
  try {
    return fs.statSync(p).size >= MIN_BYTES
  } catch (_) {
    return false
  }
}

/** 已缓存的本地绝对路径（没有就返回空串） */
function pathOf(appId) {
  return has(appId) ? fileOf(appId) : ''
}

/** 每个 appId 的下载请求去重（同一张图可能被多个卡片同时要） */
const inflight = new Map()

/**
 * 全局下载并发上限。
 * 一页 40 张卡片会同时来要图，不限并发的话后面的请求全卡在 12 秒超时上
 * （实测 40 并发时有 8 张失败，限到 8 后基本都能成）。
 */
const MAX_CONCURRENT = 8
let activeDownloads = 0
const waiting = []

async function acquire() {
  if (activeDownloads < MAX_CONCURRENT) {
    activeDownloads += 1
    return
  }
  await new Promise((resolve) => waiting.push(resolve))
  activeDownloads += 1
}

function release() {
  activeDownloads -= 1
  const next = waiting.shift()
  if (next) next()
}

/**
 * 确保某个 AppID 的封面在本地
 * @param {string} appId
 * @param {string[]} urls 候选地址，按优先级依次尝试
 * @returns {Promise<{file:string, url:string, cached:boolean}|null>}
 */
async function ensure(appId, urls) {
  const id = String(appId || '').replace(/[^\d]/g, '')
  if (!id) return null

  const existing = pathOf(id)
  if (existing) return { file: existing, url: '', cached: true }

  if (inflight.has(id)) return inflight.get(id)

  const task = (async () => {
    await acquire()
    try {
      // 优先用商店页解析出来的**高清**候选（header 460×215 约 70KB），
      // 调用方传进来的多半是搜索接口的 120×120 小图（约 3.4KB），放卡片上会糊。
      let hiRes = []
      try {
        hiRes = await coverSource.hiRes(id)
      } catch (_) {}
      const all = [...hiRes, ...(urls || [])].filter((u, i, arr) => u && arr.indexOf(u) === i)

      for (const raw of all) {
      const url = String(raw || '').trim()
      if (!url) continue
      const ctrl = new AbortController()
      const timer = setTimeout(() => ctrl.abort(), 12000)
      try {
        // Referer 要跟域名对得上：蒸汽平台的图拿 steampowered 的 referer 反而可能被拒，
        // 干脆按域名给对应的站，未知域名就不带（很多 CDN 允许空 referer）。
        const referer = /steamchina|queniuam|eccdnx/i.test(url)
          ? 'https://store.steamchina.com/'
          : /steampowered/i.test(url)
            ? 'https://store.steampowered.com/'
            : ''
        const headers = {
          'User-Agent': BROWSER_UA,
          'Accept-Language': 'zh-CN,zh;q=0.9',
          Accept: 'image/avif,image/webp,image/jpeg,image/*,*/*',
        }
        if (referer) headers.Referer = referer
        const res = await fetch(url, { signal: ctrl.signal, headers })
        if (!res.ok) continue
        const buf = Buffer.from(await res.arrayBuffer())
        if (buf.length < MIN_BYTES) continue
        const p = fileOf(id)
        fs.writeFileSync(p, buf)
        return { file: p, url, cached: false }
      } catch (_) {
        // 换下一个候选
      } finally {
        clearTimeout(timer)
      }
    }
    return null
    } finally {
      release()
    }
  })()

  inflight.set(id, task)
  try {
    return await task
  } finally {
    inflight.delete(id)
  }
}

/** 批量预取（不阻塞，失败就算了） */
function prefetch(pairs, concurrency = 6) {
  const list = (pairs || []).filter((x) => x && x.appId && Array.isArray(x.urls) && x.urls.length)
  const queue = list.slice()
  let ok = 0
  const workers = Array.from({ length: Math.min(concurrency, queue.length) }, async () => {
    while (queue.length) {
      const it = queue.shift()
      const r = await ensure(it.appId, it.urls).catch(() => null)
      if (r) ok += 1
    }
  })
  Promise.all(workers).then(() => {
    if (ok) log('info', `封面预取完成：${ok}/${list.length} 张（临时缓存）`)
  })
  return Promise.all(workers)
}

let cleared = false

/**
 * 清空缓存目录（启动时清上次残留、退出时清本次）
 * @param {boolean} force 退出时忽略 cleared 标记
 */
function clear(force = false) {
  if (cleared && !force) return { removed: 0 }
  cleared = true
  let removed = 0
  const d = dir()
  let names = []
  try {
    names = fs.readdirSync(d)
  } catch (_) {
    return { removed: 0 }
  }
  for (const n of names) {
    const p = path.join(d, n)
    try {
      fs.unlinkSync(p)
      removed += 1
    } catch (_) {}
  }
  return { removed }
}

/** 当前缓存占用（张数 + 字节） */
function stats() {
  let count = 0
  let bytes = 0
  const d = dir()
  try {
    for (const n of fs.readdirSync(d)) {
      try {
        const st = fs.statSync(path.join(d, n))
        if (st.isFile()) {
          count += 1
          bytes += st.size
        }
      } catch (_) {}
    }
  } catch (_) {}
  return { count, bytes, dir: d }
}

module.exports = { ensure, prefetch, clear, stats, has, pathOf, fileOf, dir, MIN_BYTES }
