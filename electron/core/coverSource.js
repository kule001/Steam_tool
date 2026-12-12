'use strict'
/**
 * 从 Steam 商店页 HTML 里捞出**高清封面**地址。
 *
 * 为什么需要：
 *   搜索接口只给 `capsule_sm_120`（120×120，约 3.4KB），放到卡片上是糊的。
 *   商店页 HTML 里才有 `header_sc_schinese.jpg`（460×215，约 70KB）、
 *   `capsule_616x353`（约 130KB）、`page_bg_raw`（约 440KB）这些真高清图。
 *
 * 只抓 HTML（约 100KB），不下载图片本身 —— 图片交给 coverCache。
 * 同一 AppID 的解析结果记在内存里，翻回来不重复抓。
 */
const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'

const HOSTS = ['https://store.steamchina.com', 'https://store.steampowered.com']

/** 内存缓存：appId → string[]（已解析的高清候选，空数组表示解析过但没有） */
const resolved = new Map()
/** 正在解析中的请求 */
const inflight = new Map()

/**
 * 从一段商店页 HTML 里按优先级提取图片地址
 * @param {string} html
 * @param {string} appId
 */
function extract(html, appId) {
  const text = String(html || '')
  // 注意：路径里可能有 hash 子目录（新游 `apps/123/abc123.../header.jpg`），
  // 也可能直接 `apps/123/capsule_616x353.jpg`（老游），所以 hash 目录要可选。
  const urlRe = new RegExp(
    `https://[^"'\\s]*?/store_item_assets/steam/apps/${appId}/(?:[a-f0-9]+/)?[^"'\\s]*?\\.(?:jpg|jpeg|png)`,
    'gi'
  )
  const all = Object.fromEntries(
    [...new Set((text.match(urlRe) || []).map((u) => u.replace(/&amp;/g, '&')))].map((u) => [u, true])
  )
  const found = Object.keys(all)

  /** 按「越适合卡片、越大」排序 */
  const priority = [
    /header_sc_schinese|header_schinese/i, // 460×215 中文头图，最合适
    /header(_sc)?\./i, // 英文头图
    /library_600x900/i, // 竖版库封面
    /capsule_616x353/i, // 大胶囊
    /library_hero/i, // 英雄图
    /page_bg_raw/i, // 页面背景（最大，兜底）
    /capsule_231x87/i, // 中胶囊
  ]
  const out = []
  for (const re of priority) {
    for (const u of found) {
      if (re.test(u) && !out.includes(u)) out.push(u)
    }
  }
  // 剩下的（含 capsule_sm_120 这种小图）放最后
  for (const u of found) {
    if (!out.includes(u)) out.push(u)
  }
  return out
}

/**
 * 解析某个 AppID 的高清封面候选（按优先级）
 * @returns {Promise<string[]>} 拿不到就返回空数组
 */
async function hiRes(appId) {
  const id = String(appId || '').replace(/\D/g, '')
  if (!id) return []
  if (resolved.has(id)) return resolved.get(id)
  if (inflight.has(id)) return inflight.get(id)

  const task = (async () => {
    for (const host of HOSTS) {
      const ctrl = new AbortController()
      const timer = setTimeout(() => ctrl.abort(), 12000)
      try {
        const res = await fetch(`${host}/app/${id}/?l=schinese`, {
          signal: ctrl.signal,
          headers: {
            'User-Agent': BROWSER_UA,
            'Accept-Language': 'zh-CN,zh;q=0.9',
            Accept: 'text/html,application/xhtml+xml',
            Referer: host + '/',
          },
        })
        if (!res.ok) continue
        const html = await res.text()
        const urls = extract(html, id)
        // 只留真正像封面的（排除 tiny 图标之类）
        const good = urls.filter((u) => !/icon|logo|avatar|achievement/i.test(u))
        // 注意：蒸汽平台不卖的游戏会返回 200 + 「站点错误」页（约 22KB），
        // 这种必须当成失败继续试下一个站点，否则会把空结果缓存住。
        if (good.length) {
          resolved.set(id, good)
          return good
        }
      } catch (_) {
        // 换下一个站点
      } finally {
        clearTimeout(timer)
      }
    }
    // 蒸汽平台不卖老游戏（商店页返回「站点错误」），但这些游戏在 media 域名上有大图
    const fb = mediaFallback(id)
    resolved.set(id, fb)
    return fb
  })()

  inflight.set(id, task)
  try {
    return await task
  } finally {
    inflight.delete(id)
  }
}

/**
 * 老游戏的兜底大图（media.steampowered.com 的 460×215 头图 / 竖版库封面）。
 * 这些地址对已发售的老游戏基本都有，比 120 小图清晰得多。
 */
function mediaFallback(appId) {
  const base = `https://media.steampowered.com/steam/apps/${appId}/`
  return [
    base + 'header.jpg',
    base + 'library_600x900.jpg',
    base + 'capsule_616x353.jpg',
    base + 'library_hero.jpg',
  ]
}

/** 清空解析缓存 */
function clear() {
  resolved.clear()
}

/** 已解析数量（调试用） */
function stats() {
  return { resolved: resolved.size }
}

module.exports = { hiRes, extract, clear, stats }
