/** 格式化工具 */

export function formatBytes(n: number): string {
  const v = Number(n) || 0
  if (v < 1024) return `${v} B`
  if (v < 1024 * 1024) return `${(v / 1024).toFixed(1)} KB`
  if (v < 1024 * 1024 * 1024) return `${(v / 1024 / 1024).toFixed(1)} MB`
  return `${(v / 1024 / 1024 / 1024).toFixed(2)} GB`
}

/** 网速：字节/秒 → 「1.2 MB/s」 */
export function formatSpeed(bytesPerSec: number): string {
  const v = Number(bytesPerSec) || 0
  if (v < 1024) return `${v.toFixed(0)} B/s`
  if (v < 1024 * 1024) return `${(v / 1024).toFixed(1)} KB/s`
  return `${(v / 1024 / 1024).toFixed(2)} MB/s`
}

/** 剩余时间：剩余字节 / 速度 → 「3 分 12 秒」 */
export function formatEta(remainBytes: number, bytesPerSec: number): string {
  if (!bytesPerSec || bytesPerSec <= 0) return '—'
  const sec = Math.max(0, Math.round(remainBytes / bytesPerSec))
  if (sec < 60) return sec + ' 秒'
  const m = Math.floor(sec / 60)
  const s2 = sec % 60
  if (m < 60) return m + ' 分 ' + s2 + ' 秒'
  const h = Math.floor(m / 60)
  return h + ' 时 ' + (m % 60) + ' 分'
}

const pad = (n: number) => String(n).padStart(2, '0')

export function formatTime(ms: number): string {
  if (!ms) return '—'
  const d = new Date(ms)
  return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

export function formatDateTime(ms: number): string {
  if (!ms) return '—'
  const d = new Date(ms)
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`
}

export function relativeTime(ms: number): string {
  if (!ms) return '—'
  const diff = Date.now() - ms
  const min = Math.floor(diff / 60000)
  if (min < 1) return '刚刚'
  if (min < 60) return `${min} 分钟前`
  const hour = Math.floor(min / 60)
  if (hour < 24) return `${hour} 小时前`
  const day = Math.floor(hour / 24)
  if (day < 30) return `${day} 天前`
  return formatTime(ms)
}

/** 封面地址：模板里 {appid} 会被替换 */
export function coverUrl(appId: string, mirror?: string): string {
  const base = (mirror || '').trim()
  if (!base) return ''
  if (base.includes('{appid}')) return base.replace(/\{appid\}/gi, appId)
  return `${base.replace(/\/$/, '')}/${appId}/header.jpg`
}

/**
 * 封面候选地址（按顺序回退）。
 *
 * 为什么要有多个：
 *   · 商店头图（store_item_assets）要等官方爬虫，新游戏没有；
 *   · 库资源（steam/apps/…/header.jpg、library_600x900.jpg）覆盖已发售的老游戏，实测国内可通；
 *   · 本地 Steam 客户端缓存（covers.local）覆盖用户装过的游戏，最优先。
 * 前端在 onError 里换下一个候选，全挂了才显示占位色块。
 */
export function coverUrls(appId: string, mirror?: string): string[] {
  const out: string[] = []
  const first = coverUrl(appId, mirror)
  if (first) out.push(first)
  // 库资源兜底：横版没有就退竖版（裁切显示）
  const lib = `https://media.steampowered.com/steam/apps/${appId}/`
  out.push(lib + 'header.jpg')
  out.push(lib + 'library_600x900.jpg')
  out.push(lib + 'capsule_184x184.jpg')
  return out.filter((v, i) => out.indexOf(v) === i)
}

/** 由字符串生成稳定的色相，用于封面占位渐变 */
export function hueOf(text: string): number {
  let h = 0
  for (let i = 0; i < text.length; i += 1) h = (h * 31 + text.charCodeAt(i)) % 360
  return h
}

export function maskKey(key: string): string {
  if (!key) return ''
  if (key.length <= 12) return '••••'
  return `${key.slice(0, 6)}••••••${key.slice(-4)}`
}

export function maskToken(token: string): string {
  if (!token) return ''
  if (token.length <= 8) return '••••'
  return `${token.slice(0, 4)}••••${token.slice(-3)}`
}
