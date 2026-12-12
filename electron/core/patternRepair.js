'use strict'
/**
 * OpenSteamTool 签名（pattern）诊断与修复。
 *
 * 为什么需要：
 *   Steam 每次更新会让 dll 里某个段整体平移，pattern TOML 里的**特征字节串还能匹配**，
 *   但写死的 `rva` 全部偏移 → OpenSteamTool 判为无效签名，启动 Steam 弹
 *   「signature file not found for steamui.dll」。
 *
 * 判定思路：
 *   把 sig 里的 `??` 当通配符在 dll 里搜，得到真实偏移，再和 TOML 写的 rva 比。
 *   如果差值一致（本次实测统一 -0xC00），说明是整体平移 → 平移回来即可。
 *
 * 只改 `<Steam>\opensteamtool\pattern\` 下的 TOML，改前自动备份 .bak-<时间>。
 */
const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')

const { log } = require('./util')

/** 需要检查的两组：dll 文件名 → pattern 子目录 */
const TARGETS = [
  { key: 'steamui', dll: 'steamui.dll', label: 'steamui.dll（界面库）' },
  { key: 'steamclient', dll: 'steamclient64.dll', label: 'steamclient64.dll（入库核心）' },
]

const MAX_SIG_HITS = 40

function patternRoot(steamPath) {
  return path.join(String(steamPath || ''), 'opensteamtool', 'pattern')
}

function sha256File(p) {
  return crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex')
}

/** 解析 TOML 里的条目 */
function parseToml(text) {
  const out = []
  let cur = null
  for (const line of String(text || '').split(/\r?\n/)) {
    const t = line.trim()
    if (!t || t.startsWith('#')) continue
    if (/^\[0x[0-9A-Fa-f]+\]$/.test(t)) {
      if (cur) out.push(cur)
      cur = { hash: t.slice(1, -1), name: '', rva: '', sig: '' }
      continue
    }
    const m = t.match(/^(\w+)\s*=\s*"([^"]*)"/)
    if (m && cur) cur[m[1]] = m[2]
  }
  if (cur) out.push(cur)
  return out.filter((x) => x.sig && x.name && x.rva)
}

/** "40 53 ?? 48" → {bytes, mask} */
function toPattern(sig) {
  const parts = String(sig).trim().split(/\s+/)
  const bytes = Buffer.alloc(parts.length)
  const mask = new Uint8Array(parts.length)
  parts.forEach((p, i) => {
    if (p === '??' || p === '?') {
      mask[i] = 0
    } else {
      const v = parseInt(p, 16)
      if (Number.isNaN(v)) {
        mask[i] = 0
      } else {
        bytes[i] = v
        mask[i] = 1
      }
    }
  })
  return { bytes, mask, len: parts.length }
}

/** 在 buf 里找出 pattern 的所有匹配起点 */
function findAll(buf, pat) {
  const { bytes, mask, len } = pat
  let anchor = -1
  for (let i = 0; i < len; i += 1) {
    if (mask[i]) {
      anchor = i
      break
    }
  }
  if (anchor < 0) return []
  const hits = []
  let pos = buf.indexOf(bytes[anchor], 0)
  while (pos !== -1 && hits.length < MAX_SIG_HITS) {
    const start = pos - anchor
    if (start >= 0 && start + len <= buf.length) {
      let ok = true
      for (let i = 0; i < len; i += 1) {
        if (mask[i] && buf[start + i] !== bytes[i]) {
          ok = false
          break
        }
      }
      if (ok) hits.push(start)
    }
    pos = buf.indexOf(bytes[anchor], pos + 1)
  }
  return hits
}

/**
 * 诊断一组（一个 dll + 对应 pattern）
 * @returns {{
 *   key:string, label:string, dllPath:string, hasDll:boolean,
 *   sha:string, tomlPath:string|null, hasToml:boolean,
 *   total:number, matched:number, rvaOk:number,
 *   delta:number, deltaVotes:number, outliers:string[],
 *   status:'ok'|'stale'|'missing'|'no-dll'|'no-pattern-dir',
 *   message:string
 * }}
 */
function diagnoseOne(target, steamPath) {
  const base = {
    key: target.key,
    label: target.label,
    dllPath: '',
    hasDll: false,
    sha: '',
    tomlPath: null,
    hasToml: false,
    total: 0,
    matched: 0,
    rvaOk: 0,
    delta: 0,
    deltaVotes: 0,
    outliers: [],
    status: 'no-dll',
    message: '',
  }

  const root = patternRoot(steamPath)
  if (!steamPath || !fs.existsSync(root)) {
    return { ...base, status: 'no-pattern-dir', message: '还没装内核（找不到 opensteamtool\\pattern 目录）' }
  }

  const dllPath = path.join(String(steamPath), target.dll)
  if (!fs.existsSync(dllPath)) {
    return { ...base, status: 'no-dll', message: `找不到 ${target.dll}` }
  }
  let dll
  let sha
  try {
    dll = fs.readFileSync(dllPath)
    sha = crypto.createHash('sha256').update(dll).digest('hex')
  } catch (e) {
    return { ...base, dllPath, hasDll: true, status: 'no-dll', message: `${target.dll} 读取失败：${e.message}` }
  }

  const dir = path.join(root, target.key)
  const tomlPath = path.join(dir, `${sha}.toml`)
  const hasToml = fs.existsSync(tomlPath)
  if (!hasToml) {
    return {
      ...base,
      dllPath,
      hasDll: true,
      sha,
      tomlPath,
      status: 'missing',
      message: `没有这个版本的签名（需要 ${sha.slice(0, 8)}… 的 TOML），可以点上游客源或等更新`,
    }
  }

  let entries
  try {
    entries = parseToml(fs.readFileSync(tomlPath, 'utf8'))
  } catch (e) {
    return { ...base, dllPath, hasDll: true, sha, tomlPath, hasToml: true, status: 'missing', message: '签名文件读不出来：' + e.message }
  }
  if (!entries.length) {
    return { ...base, dllPath, hasDll: true, sha, tomlPath, hasToml: true, status: 'missing', message: '签名文件里没有有效条目' }
  }

  // 逐条比对
  const deltas = new Map()
  const detail = []
  for (const e of entries) {
    const hits = findAll(dll, toPattern(e.sig))
    if (!hits.length) {
      detail.push({ name: e.name, ok: false, note: '特征码找不到' })
      continue
    }
    const want = parseInt(e.rva, 16)
    if (hits.includes(want)) {
      detail.push({ name: e.name, ok: true, exact: true })
      continue
    }
    // 没精确命中：记下与预期最接近的那个位置，作为平移候选
    let bestHit = hits[0]
    let bestGap = Math.abs(hits[0] - want)
    for (const h of hits) {
      const gap = Math.abs(h - want)
      if (gap < bestGap) {
        bestGap = gap
        bestHit = h
      }
    }
    const delta = bestHit - want
    deltas.set(delta, (deltas.get(delta) || 0) + 1)
    detail.push({ name: e.name, ok: false, exact: false, delta, actual: bestHit, want })
  }

  const rvaOk = detail.filter((d) => d.ok && d.exact).length
  const matched = detail.filter((d) => d.ok || d.actual !== undefined).length

  // 众数偏移（只在需要平移时才用）
  let delta = 0
  let deltaVotes = 0
  for (const [d, c] of deltas) {
    if (c > deltaVotes) {
      delta = d
      deltaVotes = c
    }
  }

  const outliers = detail.filter((d) => d.ok === false && d.note).map((d) => `${d.name}: ${d.note}`)

  if (rvaOk === entries.length) {
    return {
      ...base,
      dllPath,
      hasDll: true,
      sha,
      tomlPath,
      hasToml: true,
      total: entries.length,
      matched,
      rvaOk,
      status: 'ok',
      message: `签名全部匹配（${rvaOk}/${entries.length}）`,
    }
  }

  const sign = (n) => (n >= 0 ? '+' : '-') + '0x' + Math.abs(n).toString(16).toUpperCase()
  return {
    ...base,
    dllPath,
    hasDll: true,
    sha,
    tomlPath,
    hasToml: true,
    total: entries.length,
    matched,
    rvaOk,
    delta,
    deltaVotes,
    outliers,
    status: 'stale',
    message:
      delta && deltaVotes
        ? `签名失效：${rvaOk}/${entries.length} 对得上，整体偏移 ${sign(delta)}（${deltaVotes} 条一致）→ 可一键修复`
        : `签名失效：${rvaOk}/${entries.length} 对得上，且偏移不统一 → 建议从上游同步`,
  }
}

/**
 * 诊断全部（steamui + steamclient）
 * @param {string} steamPath
 */
function diagnose(steamPath) {
  const dir = patternRoot(steamPath)
  const items = TARGETS.map((t) => {
    try {
      return diagnoseOne(t, steamPath)
    } catch (e) {
      return {
        key: t.key,
        label: t.label,
        status: 'missing',
        message: '诊断出错：' + e.message,
        total: 0,
        rvaOk: 0,
      }
    }
  })
  const okAll = items.length > 0 && items.every((i) => i.status === 'ok')
  const fixable = items.filter((i) => i.status === 'stale').length
  return {
    okAll,
    fixable,
    patternDir: dir,
    items,
    summary: okAll
      ? '签名库正常'
      : fixable
        ? `${fixable} 项签名失效，可以一键修复`
        : '签名库不完整（需要上游更新或重新装内核）',
  }
}

/** 修一份 TOML：整体平移 rva + 单独对齐那些唯一匹配的条目 */
function repairOne(item) {
  if (!item || item.status !== 'stale' || !item.tomlPath) return { ok: false, message: '不需要修复' }
  const dll = fs.readFileSync(item.dllPath)
  const raw = fs.readFileSync(item.tomlPath, 'utf8')
  const entries = parseToml(raw)

  // 先算出每条的真实偏移；唯一匹配的直接对齐，其余按众数平移
  const perEntry = new Map()
  for (const e of entries) {
    const hits = findAll(dll, toPattern(e.sig))
    if (!hits.length) continue
    const want = parseInt(e.rva, 16)
    if (hits.includes(want)) continue
    perEntry.set(e.name, { hits, want })
  }

  const delta = item.delta || 0
  const changed = []
  // 逐条替换 rva（按 name 定位，避免同名 hash 冲突）
  let out = raw
  for (const e of entries) {
    const info = perEntry.get(e.name)
    if (!info) continue
    let target
    if (info.hits.length === 1) {
      // 唯一匹配 → 直接用它（这条往往是原本就写偏的，不是平移）
      target = info.hits[0]
    } else {
      // 多个匹配 → 取最接近「原值 + delta」的那个
      const want = info.want + delta
      target = info.hits.reduce((best, h) => (Math.abs(h - want) < Math.abs(best - want) ? h : best), info.hits[0])
    }
    const hex = target.toString(16).toUpperCase()
    const re = new RegExp(`(name = "${e.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"[\\s\\S]*?rva = ")0x[0-9A-Fa-f]+(")`)
    const before = out
    out = out.replace(re, `$10x${hex}$2`)
    if (out !== before) changed.push(`${e.name} → 0x${hex}`)
  }

  if (!changed.length) return { ok: false, message: '没找到可修正的条目' }

  const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '')
  const bak = `${item.tomlPath}.bak-${stamp}`
  fs.copyFileSync(item.tomlPath, bak)
  fs.writeFileSync(item.tomlPath, out, 'utf8')
  log('info', `签名修复 ${item.key}：修正 ${changed.length} 条，备份 ${path.basename(bak)}`)

  return { ok: true, changed: changed.length, backup: bak, message: `已修正 ${changed.length} 条 rva` }
}

/**
 * 一键修复全部失效的签名
 * @param {string} steamPath
 */
function repair(steamPath) {
  const before = diagnose(steamPath)
  const results = []
  for (const item of before.items) {
    if (item.status !== 'stale') continue
    try {
      results.push({ key: item.key, ...repairOne(item) })
    } catch (e) {
      results.push({ key: item.key, ok: false, message: e.message })
    }
  }
  const after = diagnose(steamPath)
  return { before, after, results, okAll: after.okAll }
}

module.exports = { diagnose, repair, patternRoot, TARGETS }
