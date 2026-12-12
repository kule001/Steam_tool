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

/**
 * 签名（pattern）目录根。
 *
 * ⚠️ 内核 1.5.x 的目录结构变了：
 *   旧版（1.4.x）：`<Steam>\opensteamtool\pattern\<component>\<sha256>.toml`
 *   1.5.x：      `<Steam>\opensteamtool\<component>\<sha256>.toml`   ← 没有 pattern 这一层
 * 检测时按实际存在的那个来，两个都没有才报「没装内核」。
 */
function patternRoot(steamPath) {
  const base = path.join(String(steamPath || ''), 'opensteamtool')
  const flat = base
  const nested = path.join(base, 'pattern')
  const hasFlat = ['steamclient', 'steamui'].some((k) => fs.existsSync(path.join(flat, k)))
  const hasNested = ['steamclient', 'steamui'].some((k) => fs.existsSync(path.join(nested, k)))
  if (hasFlat) return flat
  if (hasNested) return nested
  return flat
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

  // 有效判据只有一条：**特征字节串能不能在当前 dll 里搜到**。
  // TOML 里的 rva 是虚拟地址（RVA = 虚拟地址 - 模块基址），
  // 和文件偏移之间还差一个「节的 VirtualAddress - PointerToRawData」，
  // 所以**不能拿文件偏移去改 rva**——之前那么干把正确的签名改坏了，Steam 直接崩溃。
  const matched = detail.filter((d) => d.ok || d.actual !== undefined).length
  const rvaOk = matched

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

  if (matched === entries.length) {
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
      message: `签名特征码全部命中（${matched}/${entries.length}），与当前 Steam 匹配`,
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
      `签名特征码只命中 ${matched}/${entries.length} 条 —— 当前 Steam 版本与这份签名不对应，需要上游出新版本签名`,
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

/**
 * 一键修复：**已停用**。
 *
 * 之前这里会把 TOML 里的 rva 整体平移，理由是「sig 搜到的位置和写的 rva 差一个常数」。
 * 那是错的：TOML 的 rva 是**虚拟地址**（RVA），我搜到的是**文件偏移**，
 * 两者之间还差一个「节的 VirtualAddress − PointerToRawData」（本机实测 0xC00）。
 * 把 rva 改成文件偏移 = 把本来正确的签名改成错的 → hook 跳到错误地址 → Steam 启动即崩。
 *
 * 现在只做检测，绝不改写签名文件；签名不对应时由上游（steam-monitor 仓库）出新版。
 */
function repair(steamPath) {
  const before = diagnose(steamPath)
  log('warn', '自动修复签名已停用（改写 rva 会破坏签名导致 Steam 崩溃），仅做检测')
  return {
    before,
    after: before,
    okAll: before.okAll,
    results: [],
    disabled: true,
    message:
      before.okAll
        ? '签名正常，无需处理'
        : '签名与当前 Steam 版本不对应，需等上游发布对应版本的签名（程序不会改写签名文件）',
  }
}
/**
 * 签名上游源（按优先级）。
 *
 * huanyuejue/steam-monitor 是 1.5.x 内核的维护方，签名里有 DepotLicenseGate；
 * OpenSteam001/steam-monitor 是旧内核的签名（缺那个函数），只能兜底。
 */
const SIGN_SOURCES = [
  { repo: 'huanyuejue/steam-monitor', ref: 'main', label: 'huanyuejue' },
  { repo: 'OpenSteam001/steam-monitor', ref: 'pattern', label: 'OpenSteam001' },
]

/**
 * 从上游同步当前 Steam 版本对应的签名。
 *
 * 为什么需要：内核自己也会去拉签名，但它用的是 `raw.githubusercontent.com`
 * （国内不通）加 `gh-proxy.com` 回退（对部分路径 404），所以经常「下了但不是当前版本」。
 * 这里直接按 dll 的 SHA256 去上游取对应的那一份，落到本地签名目录。
 *
 * @returns {Promise<Array<{key,label,ok,sha,message,tried?}>>}
 */
async function syncFromUpstream(steamPath) {
  const { rawRequest } = require('./net')
  const root = patternRoot(steamPath)
  const out = []
  for (const t of TARGETS) {
    const dllPath = path.join(String(steamPath || ''), t.dll)
    if (!fs.existsSync(dllPath)) {
      out.push({ key: t.key, label: t.label, ok: false, message: `找不到 ${t.dll}` })
      continue
    }
    let sha = ''
    try {
      sha = sha256File(dllPath)
    } catch (e) {
      out.push({ key: t.key, label: t.label, ok: false, message: `读取 ${t.dll} 失败：${e.message}` })
      continue
    }
    const dir = path.join(root, t.key)
    const dest = path.join(dir, `${sha}.toml`)
    if (fs.existsSync(dest)) {
      out.push({ key: t.key, label: t.label, ok: true, sha, message: '本地已有对应签名' })
      continue
    }

    const tried = []
    let done = false
    for (const src of SIGN_SOURCES) {
      for (const chan of ['pattern', 'ipc']) {
        const api =
          `https://api.github.com/repos/${src.repo}/contents/${chan}/${t.key}/${sha}.toml?ref=${src.ref}`
        try {
          const res = await rawRequest(api, {
            timeout: 20000,
            headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'SteamVault' },
          })
          if (res.status !== 200) {
            tried.push(`${src.label}/${chan} HTTP ${res.status}`)
            continue
          }
          const j = JSON.parse(res.buffer.toString('utf8'))
          const text = Buffer.from(j.content || '', 'base64').toString('utf8')
          if (!text || text.length < 50) {
            tried.push(`${src.label}/${chan} 内容为空`)
            continue
          }
          fs.mkdirSync(dir, { recursive: true })
          fs.writeFileSync(dest, text, 'utf8')
          out.push({
            key: t.key,
            label: t.label,
            ok: true,
            sha,
            source: `${src.label}/${chan}`,
            message: `已从 ${src.label}/${chan} 同步（${text.length} 字节）`,
          })
          done = true
          break
        } catch (e) {
          tried.push(`${src.label}/${chan} ${e.message}`)
        }
      }
      if (done) break
    }
    if (!done) {
      out.push({
        key: t.key,
        label: t.label,
        ok: false,
        sha,
        message: '上游还没有这个版本的签名（Steam 更新后上游通常稍后才同步，需要等）',
        tried,
      })
    }
  }
  return out
}

module.exports = { diagnose, repair, syncFromUpstream, patternRoot, TARGETS }
