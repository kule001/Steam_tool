import { useEffect, useMemo, useState } from 'react'
import { coverUrls } from '../lib/format'
import { api } from '../lib/bridge'

/**
 * 封面图。
 *
 * 候选顺序：
 *   ① Steam 客户端本地缓存（装过的游戏，图最全）
 *   ② **`svcover://<appid>`** —— 主进程的临时缓存文件（退出软件时清空）。
 *      文件存在就秒开；不存在会立刻 onError 跳到下一档，所以可以无脑放第一个。
 *      真正的下载由列表页统一 `prefetch` 触发，下完刷新一次就全命中（见 export 的 prefetchCovers）。
 *   ③ 网络候选（各 CDN，逐个回退）
 *   ④ 游戏名首字占位
 */
export default function CoverImage({
  appId,
  name,
  mirror,
  alt,
  className,
  prefer,
}: {
  appId: string
  name?: string
  mirror?: string
  alt?: string
  className?: string
  /** 优先级最高的封面地址，可传数组（依次回退） */
  prefer?: string | string[]
}) {
  const [local, setLocal] = useState('')
  const [idx, setIdx] = useState(0)

  const urls = useMemo(() => {
    const list = coverUrls(appId, mirror)
    const front = (Array.isArray(prefer) ? prefer : prefer ? [prefer] : []).filter(Boolean)
    return [...front, ...list.filter((u) => !front.includes(u))]
  }, [appId, mirror, prefer])

  // Steam 客户端本地缓存（有就用它，最清晰）
  useEffect(() => {
    let alive = true
    setLocal('')
    setIdx(0)
    api.covers
      .local(appId)
      .then((r) => {
        if (alive && r && r.dataUrl) setLocal(r.dataUrl)
      })
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [appId])

  const candidates = local ? [local] : [`svcover://${appId}`, ...urls]
  const src = candidates[idx]
  const done = !src

  const initial = (() => {
    const n = (name || '').trim()
    if (!n) return appId
    return /[一-龥]/.test(n[0]) ? n[0] : n[0].toUpperCase()
  })()

  return done ? (
    <div className="sv-cover-ph sv-cover-ph-letter">{initial}</div>
  ) : (
    <img
      src={src}
      alt={alt ?? name ?? appId}
      loading="lazy"
      referrerPolicy={
        /steamchina|queniuam|eccdnx|^svcover/.test(src) ? 'no-referrer-when-downgrade' : 'no-referrer'
      }
      className={className}
      onError={() => setIdx((i) => i + 1)}
    />
  )
}

/**
 * 批量把当前页的封面下到临时缓存，返回成功张数。
 * 由列表页在 items 变化后调用，下完刷新一次，卡片就能全部命中 `svcover://`。
 */
export async function prefetchCovers(
  items: Array<{ appId: string; cover?: string; coverSmall?: string }>
): Promise<number> {
  const pairs = items
    .map((it) => {
      const urls = [it.cover, it.coverSmall].filter(Boolean) as string[]
      if (!urls.length) urls.push(`https://media.steampowered.com/steam/apps/${it.appId}/header.jpg`)
      return { appId: it.appId, urls }
    })
    .filter((x) => x.appId)
  if (!pairs.length) return 0

  let ok = 0
  const CONCURRENCY = 8
  const queue = pairs.slice()
  const workers = Array.from({ length: Math.min(CONCURRENCY, queue.length) }, async () => {
    while (queue.length) {
      const it = queue.shift()!
      try {
        const r = await api.covers.ensure(it.appId, it.urls)
        if (r && r.ok) ok += 1
      } catch (_) {
        // 单张失败不影响其他
      }
    }
  })
  await Promise.all(workers)
  return ok
}
