/** 格式化工具 */

export function formatBytes(n: number): string {
  const v = Number(n) || 0
  if (v < 1024) return `${v} B`
  if (v < 1024 * 1024) return `${(v / 1024).toFixed(1)} KB`
  if (v < 1024 * 1024 * 1024) return `${(v / 1024 / 1024).toFixed(1)} MB`
  return `${(v / 1024 / 1024 / 1024).toFixed(2)} GB`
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
