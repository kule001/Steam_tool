'use strict'
/**
 * D 加密 / SteamStub 票据（appTicket / eTicket）的解析、导入与导出。
 *
 * ── 这是什么 ─────────────────────────────────────────────
 * Steam 有两层授权：
 *   ① app 所有权（license）—— lua 里的 `addappid(<appid>)` 就能伪造；
 *   ② app ticket —— 由 Steam 服务端签发的短期凭据，内核用 `setAppTicket` / `setETicket` 喂进去。
 * 带 Denuvo 的游戏会向 Steam 取这个票，再拿票去校验，所以缺票时启动会报 `e0`（no license）。
 *
 * ⚠️ 边界要说清楚：这里只处理**第 ① 层的票**。Denuvo 自己的服务器校验绕不过，
 *    强在线校验的新游戏即使导入了票也可能照样报 e0。
 *
 * ── 支持的输入格式（尽量宽松，三种都认）─────────────────
 * 1) 标准 lua 语句（FluentInstall 导出的 tickets.txt 就是这个）
 *      setAppTicket(12345, "14000000a1b2...")
 *      setETicket(12345, "14000000c3d4...")
 * 2) JSON
 *      [{"appId":"12345","appTicket":"1400...","eTicket":"1400..."}]
 *      {"12345":{"appTicket":"1400..."}}
 * 3) 纯文本两列（appid + 票据，空格 / 制表符 / 竖线 / 逗号分隔）
 *      12345  14000000a1b2...
 */
const fs = require('node:fs')
const path = require('node:path')
const luaCore = require('./lua')
const library = require('./library')
const { log } = require('./util')

/** Steam 票据是十六进制串，实测以 14000000 开头，长度几十到上千 */
const HEX_RE = /^[0-9a-fA-F]{16,}$/

/** 单条票据记录 */
function makeTicket(appId, appTicket, eTicket) {
  return {
    appId: String(appId || '').trim(),
    appTicket: String(appTicket || '').trim(),
    eTicket: String(eTicket || '').trim(),
  }
}

/**
 * 解析票据文本。返回 { list, warnings }。
 * list 里同一个 appId 的 appTicket / eTicket 会合并成一条。
 */
function parseTicketsText(raw) {
  const text = String(raw || '')
  const warnings = []
  const map = new Map()
  const put = (appId, kind, value) => {
    const id = String(appId || '').trim()
    const v = String(value || '').trim()
    if (!/^\d{1,20}$/.test(id)) return false
    if (!HEX_RE.test(v)) return false
    const cur = map.get(id) || makeTicket(id, '', '')
    // 同一种票重复出现时保留最长的那份（有的是截断复制的）
    if (kind === 'appTicket') {
      if (!cur.appTicket || v.length > cur.appTicket.length) cur.appTicket = v
    } else if (!cur.eTicket || v.length > cur.eTicket.length) {
      cur.eTicket = v
    }
    map.set(id, cur)
    return true
  }

  const trimmed = text.trim()

  // ── 1) JSON ──────────────────────────────────────────
  if (/^[[{]/.test(trimmed)) {
    let json = null
    try {
      json = JSON.parse(trimmed)
    } catch (_) {
      warnings.push('看起来是 JSON 但解析失败，按文本继续尝试')
    }
    if (json) {
      const rows = Array.isArray(json)
        ? json
        : typeof json === 'object'
          ? Object.entries(json).map(([k, v]) =>
              typeof v === 'object' && v ? Object.assign({ appId: k }, v) : { appId: k, appTicket: v }
            )
          : []
      for (const r of rows) {
        if (!r || typeof r !== 'object') continue
        const id = r.appId || r.appid || r.app_id || r.id
        put(id, 'appTicket', r.appTicket || r.appticket || r.app_ticket || '')
        put(id, 'eTicket', r.eTicket || r.eticket || r.e_ticket || '')
      }
      if (map.size) return { list: Array.from(map.values()), warnings }
    }
  }

  // ── 2) lua 语句（最常用）────────────────────────────
  let matched = 0
  for (const m of text.matchAll(/(setAppTicket|setETicket)\s*\(\s*(\d{1,20})\s*,\s*"([^"]*)"\s*\)/gi)) {
    const kind = m[1].toLowerCase() === 'setappticket' ? 'appTicket' : 'eTicket'
    if (put(m[2], kind, m[3])) matched += 1
  }
  if (matched) return { list: Array.from(map.values()), warnings }

  // ── 3) 两列纯文本 ───────────────────────────────────
  for (const line of text.split(/\r?\n/)) {
    const s = line.trim()
    if (!s || s.startsWith('#') || s.startsWith('--') || s.startsWith('//')) continue
    const parts = s.split(/[\s|,;\t]+/).filter(Boolean)
    if (parts.length < 2) continue
    const id = parts[0]
    if (!/^\d{1,20}$/.test(id)) continue
    // 第一列之外，最长的那个 hex 当 appTicket，剩下的（若也是 hex 且不同）当 eTicket
    const hexes = parts.slice(1).filter((p) => HEX_RE.test(p)).sort((a, b) => b.length - a.length)
    if (!hexes.length) continue
    put(id, 'appTicket', hexes[0])
    if (hexes[1]) put(id, 'eTicket', hexes[1])
  }

  if (!map.size) {
    warnings.push('没有解析出任何票据：需要 `setAppTicket(<appid>, "<十六进制>")` 形式，或「appid 票据」两列文本')
  }
  return { list: Array.from(map.values()), warnings }
}

/**
 * 把票据导入到库里对应的游戏。
 *
 * 只处理**库里已存在**的游戏 —— 票据脱离 lua 清单不起作用（内核要先有 addappid 才会去读票）。
 * 对每个命中项：读取现有 entry → 合并票据（同 appId 覆盖、其余保留）→ 重新生成 lua。
 *
 * @param {{text?:string, list?:Array}} input
 * @param {string} steamPath
 * @returns {{done:Array, missing:Array, warnings:string[]}}
 */
function importTickets(input, steamPath) {
  const parsed = input && input.list ? { list: input.list, warnings: [] } : parseTicketsText(input && input.text)
  const { list, warnings } = parsed
  const done = []
  const missing = []

  for (const t of list) {
    const item = library.getItem(t.appId)
    if (!item) {
      missing.push({ appId: t.appId, reason: '库里没有这个 AppID（票据只对 lua 清单入库的游戏生效）' })
      continue
    }
    try {
      const entry = Object.assign(luaCore.emptyEntry(t.appId), item.entry || {})
      const tickets = Array.isArray(entry.tickets) ? entry.tickets.slice() : []
      const i = tickets.findIndex((x) => String(x.appId) === String(t.appId))
      const merged = {
        appId: t.appId,
        appTicket: t.appTicket || (i >= 0 ? tickets[i].appTicket : '') || '',
        eTicket: t.eTicket || (i >= 0 ? tickets[i].eTicket : '') || '',
      }
      if (i >= 0) tickets[i] = merged
      else tickets.push(merged)
      entry.tickets = tickets
      entry.appId = t.appId

      const res = library.saveEntry(entry, steamPath, { fileName: item.fileName || `${t.appId}.lua` })
      done.push({
        appId: t.appId,
        name: item.name || '',
        appTicket: merged.appTicket ? merged.appTicket.length : 0,
        eTicket: merged.eTicket ? merged.eTicket.length : 0,
        file: path.basename(res.filePath || ''),
      })
      log('info', `已导入票据 ${t.appId}（app ${merged.appTicket.length} 字符 / e ${merged.eTicket.length} 字符）`)
    } catch (e) {
      missing.push({ appId: t.appId, reason: '写入失败：' + e.message })
    }
  }
  return { done, missing, warnings }
}

/**
 * 导出库里已有的票据，生成一份可直接再导入的 tickets.txt。
 * 用途：换机器 / 重装 Steam 前先备份（注意有效期，票本身有时效性）。
 */
function exportTickets(appIds) {
  const ids = Array.isArray(appIds) && appIds.length ? appIds.map(String) : null
  const lines = ['# SteamVault 票据备份', '# 导入方式：SteamVault → 工具 → D 加密票据 → 导入', '']
  let count = 0
  const walk = (id) => {
    const item = library.getItem(id)
    const list = (item && item.entry && item.entry.tickets) || []
    for (const t of list) {
      if (t.appTicket) {
        lines.push(`setAppTicket(${t.appId}, "${t.appTicket}")`)
        count += 1
      }
      if (t.eTicket) {
        lines.push(`setETicket(${t.appId}, "${t.eTicket}")`)
        count += 1
      }
    }
  }
  if (ids) ids.forEach(walk)
  else {
    const idx = library.readIndex()
    Object.keys(idx.items || {}).forEach(walk)
  }
  return { text: lines.join('\n') + '\n', count }
}

module.exports = { parseTicketsText, importTickets, exportTickets, HEX_RE }
