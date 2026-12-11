'use strict'
/**
 * OpenSteamTool / SteamTools Lua 脚本的解析与生成
 *
 * 支持的真实语法（来自实际 lua 文件）：
 *   addappid(2399830)
 *   addappid(228989,0,"<64 位十六进制 depot key>")
 *   addappid(1601581, 1, "<64 hex>")
 *   addappid(1601581, 1, "2271835946225538630")     -- 旧版 SteamTools 清单写法
 *   setManifestid(1601581, "2271835946225538630")
 *   setManifestid(1601581, "2271835946225538630", 12345678)
 *   addtoken(1361510, "2764735786934684318")
 *   setAppTicket(1361510, "14000000…")
 *   setETicket(1361510, "…")
 *   setStat(1361510, "76561197960287930")
 */

const path = require('node:path')

const KEY_RE = /^[0-9a-fA-F]{64}$/
const GID_RE = /^\d{1,20}$/

/** 去掉 -- 行注释，但保留字符串字面量内容 */
function stripComments(src) {
  let out = ''
  let i = 0
  let quote = null
  while (i < src.length) {
    const ch = src[i]
    if (quote) {
      out += ch
      if (ch === '\\') {
        out += src[i + 1] || ''
        i += 2
        continue
      }
      if (ch === quote) quote = null
      i += 1
      continue
    }
    if (ch === '"' || ch === "'") {
      quote = ch
      out += ch
      i += 1
      continue
    }
    if (ch === '-' && src[i + 1] === '-') {
      while (i < src.length && src[i] !== '\n') i += 1
      continue
    }
    out += ch
    i += 1
  }
  return out
}

function toId(v) {
  const s = String(v == null ? '' : v).trim()
  return /^\d{1,20}$/.test(s) ? s : ''
}

function emptyEntry(appId = '') {
  return {
    appId: toId(appId),
    name: '',
    depots: [],
    tokens: [],
    tickets: [],
    stats: [],
    source: '',
  }
}

/**
 * 解析 Lua 文本
 * @param {string} raw 文件内容
 * @param {string} fileName 文件名（用于推断主 AppID）
 */
function parseLua(raw, fileName = '') {
  const text = stripComments(String(raw || ''))
  const order = []
  const map = new Map()

  function ensure(id) {
    let d = map.get(id)
    if (!d) {
      d = { id, key: '', manifestGid: '', mode: 0 }
      map.set(id, d)
      order.push(d)
    }
    return d
  }

  // addappid(id)
  for (const m of text.matchAll(/addappid\s*\(\s*(\d{1,20})\s*\)/gi)) ensure(m[1])

  // addappid(id, mode, "str")
  for (const m of text.matchAll(/addappid\s*\(\s*(\d{1,20})\s*,\s*([^,()"']*?)\s*,\s*"([^"]*)"\s*\)/gi)) {
    const depot = ensure(m[1])
    const mode = Number(String(m[2]).trim())
    depot.mode = Number.isFinite(mode) ? mode : 0
    const val = String(m[3]).trim()
    if (KEY_RE.test(val)) depot.key = val.toLowerCase()
    else if (GID_RE.test(val)) depot.manifestGid = val
  }

  // setManifestid(depot, "gid"[, size])
  for (const m of text.matchAll(/setManifestid\s*\(\s*(\d{1,20})\s*,\s*"(\d{1,20})"\s*(?:,\s*(\d{1,20})\s*)?\)/gi)) {
    const depot = ensure(m[1])
    depot.manifestGid = m[2]
    if (m[3]) depot.manifestSize = Number(m[3]) || 0
  }

  // addtoken(appid, "token")
  const tokens = []
  for (const m of text.matchAll(/addtoken\s*\(\s*(\d{1,20})\s*,\s*"([^"]*)"\s*\)/gi)) {
    tokens.push({ appId: m[1], token: m[2] })
  }

  // setAppTicket / setETicket
  const ticketMap = new Map()
  for (const m of text.matchAll(/(setAppTicket|setETicket)\s*\(\s*(\d{1,20})\s*,\s*"([^"]*)"\s*\)/gi)) {
    const kind = m[1].toLowerCase() === 'setappticket' ? 'appTicket' : 'eTicket'
    const t = ticketMap.get(m[2]) || { appId: m[2], appTicket: '', eTicket: '' }
    t[kind] = m[3]
    ticketMap.set(m[2], t)
  }

  // setStat(appid, "steamid")
  const stats = []
  for (const m of text.matchAll(/setStat\s*\(\s*(\d{1,20})\s*,\s*"(\d{17})"\s*\)/gi)) {
    stats.push({ appId: m[1], steamId: m[2] })
  }

  const mainAppIds = order.filter((d) => !d.key && !d.manifestGid).map((d) => d.id)

  let appId = ''
  const fm = String(fileName || '').match(/^(\d{1,20})\.(lua|st|o)$/i)
  if (fm && order.some((d) => d.id === fm[1])) appId = fm[1]
  if (!appId) appId = mainAppIds[0] || (order[0] && order[0].id) || ''

  const depots = order.map((d) => ({
    id: d.id,
    key: d.key || '',
    manifestGid: d.manifestGid || '',
    mode: d.mode || 0,
    manifestSize: d.manifestSize || 0,
  }))

  return {
    appId,
    mainAppIds,
    depots,
    tokens,
    tickets: Array.from(ticketMap.values()),
    stats,
    fileName: path.basename(String(fileName || '')),
    bytes: Buffer.byteLength(String(raw || ''), 'utf8'),
    counts: {
      all: depots.length,
      key: depots.filter((d) => d.key).length,
      manifest: depots.filter((d) => d.manifestGid).length,
      token: tokens.length,
      ticket: ticketMap.size,
    },
  }
}

/** 校验结构化条目，返回 { errors, warnings } */
function validateEntry(entry) {
  const errors = []
  const warnings = []
  const appId = toId(entry && entry.appId)
  if (!appId) errors.push('主 AppID 不能为空，且必须是纯数字')
  if (appId && appId === '0') errors.push('主 AppID 不能为 0')

  const depots = Array.isArray(entry && entry.depots) ? entry.depots : []
  const seen = new Set()
  depots.forEach((d, i) => {
    const id = toId(d.id)
    if (!id) errors.push(`第 ${i + 1} 行 depot ID 无效`)
    if (seen.has(id)) warnings.push(`Depot ${id} 重复出现`)
    seen.add(id)
    if (d.key) {
      if (!KEY_RE.test(String(d.key).trim())) errors.push(`Depot ${id} 的密钥必须是 64 位十六进制`)
    }
    if (d.manifestGid && !GID_RE.test(String(d.manifestGid).trim())) {
      errors.push(`Depot ${id} 的清单 GID 必须是纯数字`)
    }
  })

  if (appId && !depots.some((d) => toId(d.id) === appId)) {
    warnings.push('主 AppID 未出现在 depot 列表中，生成时会自动补一行 addappid(' + appId + ')')
  }
  if (!depots.some((d) => d.key)) {
    warnings.push('当前没有任何 depot 密钥：游戏能显示在库中，但通常无法下载内容')
  }
  if (!depots.some((d) => d.manifestGid)) {
    warnings.push('未绑定清单版本：解压/下载时会使用 Steam 返回的最新清单')
  }
  return { errors, warnings }
}

/** 由结构化条目生成 Lua 文本 */
function generateLua(entry) {
  const appId = toId(entry && entry.appId)
  const depots = (Array.isArray(entry && entry.depots) ? entry.depots : []).filter((d) => toId(d.id))
  const name = String((entry && entry.name) || '').trim()

  const lines = []
  lines.push(`-- SteamVault 生成 · AppID ${appId}${name ? ' · ' + name.replace(/\s+/g, ' ') : ''}`)
  lines.push(`-- 时间 ${new Date().toLocaleString('zh-CN', { hour12: false })} · 内核 OpenSteamTool`)
  lines.push(`-- 放置位置：<Steam>/config/lua/${appId || 'appid'}.lua`)
  lines.push('')

  lines.push(`addappid(${appId})`)
  for (const d of depots) {
    const id = toId(d.id)
    if (id === appId) continue
    const key = d.key && KEY_RE.test(String(d.key).trim()) ? String(d.key).trim().toLowerCase() : ''
    const mode = Number.isFinite(Number(d.mode)) ? Number(d.mode) : 0
    if (key) lines.push(`addappid(${id}, ${mode}, "${key}")`)
    else lines.push(`addappid(${id})`)
  }

  const pinned = depots.filter((d) => d.manifestGid && GID_RE.test(String(d.manifestGid).trim()))
  if (pinned.length) {
    lines.push('')
    lines.push('-- 绑定清单版本（固定 depot 的 manifest，避免被更新）')
    for (const d of pinned) {
      const extra = d.manifestSize ? `, ${Number(d.manifestSize)}` : ''
      lines.push(`setManifestid(${toId(d.id)}, "${String(d.manifestGid).trim()}"${extra})`)
    }
  }

  const tokens = (entry && entry.tokens) || []
  if (tokens.length) {
    lines.push('')
    lines.push('-- 访问令牌（受保护游戏 / DLC 需要）')
    for (const t of tokens) {
      if (!toId(t.appId) || !t.token) continue
      lines.push(`addtoken(${toId(t.appId)}, "${String(t.token).trim()}")`)
    }
  }

  const tickets = (entry && entry.tickets) || []
  if (tickets.length) {
    lines.push('')
    lines.push('-- 票据（Denuvo / SteamStub 相关）')
    for (const t of tickets) {
      if (!toId(t.appId)) continue
      if (t.appTicket) lines.push(`setAppTicket(${toId(t.appId)}, "${String(t.appTicket).trim()}")`)
      if (t.eTicket) lines.push(`setETicket(${toId(t.appId)}, "${String(t.eTicket).trim()}")`)
    }
  }

  const stats = (entry && entry.stats) || []
  if (stats.length) {
    lines.push('')
    lines.push('-- 成就 / 统计来源 SteamID')
    for (const s of stats) {
      if (!toId(s.appId) || !s.steamId) continue
      lines.push(`setStat(${toId(s.appId)}, "${String(s.steamId).trim()}")`)
    }
  }

  lines.push('')
  return lines.join('\n')
}

/** 把解析结果转成可编辑条目（保留 key / 清单 / token / 票据 / 统计） */
function toEntry(parsed, extra = {}) {
  return Object.assign(emptyEntry(parsed.appId), {
    name: '',
    depots: (parsed.depots || []).map((d) => ({
      id: d.id,
      key: d.key || '',
      manifestGid: d.manifestGid || '',
      mode: d.mode || 0,
      manifestSize: d.manifestSize || 0,
    })),
    tokens: (parsed.tokens || []).map((t) => ({ appId: t.appId, token: t.token })),
    tickets: (parsed.tickets || []).map((t) => ({
      appId: t.appId,
      appTicket: t.appTicket || '',
      eTicket: t.eTicket || '',
    })),
    stats: (parsed.stats || []).map((s) => ({ appId: s.appId, steamId: s.steamId })),
  }, extra)
}

/** 把 lua 内部第一个主 appid 之外的 DLC 识别为「附加 AppID」（无 key 无清单） */
function extraAppIds(parsed) {
  return (parsed.mainAppIds || []).filter((id) => id !== parsed.appId)
}

module.exports = {
  stripComments,
  parseLua,
  generateLua,
  validateEntry,
  toEntry,
  emptyEntry,
  toId,
  KEY_RE,
  GID_RE,
  extraAppIds,
}
