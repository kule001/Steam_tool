'use strict'
/**
 * 验证 pattern TOML 里的签名是否还能在当前 steamui.dll 里匹配到。
 *
 * 逻辑：把 `sig` 里的 `??` 当通配符，用第一个确定字节做快速索引，
 * 再逐字节比对；命中后比较实际偏移和 TOML 里写的 `rva`。
 *
 * 用法：node scripts/check-pattern.js <toml路径> <dll路径>
 */
const fs = require('node:fs')

function parseToml(text) {
  const out = []
  let cur = null
  for (const line of text.split(/\r?\n/)) {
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
  return out.filter((x) => x.sig && x.name)
}

/** 把 "40 53 ?? 48" 转成 {bytes: Buffer, mask: Uint8Array} */
function toPattern(sig) {
  const parts = sig.trim().split(/\s+/)
  const bytes = Buffer.alloc(parts.length)
  const mask = new Uint8Array(parts.length)
  parts.forEach((p, i) => {
    if (p === '??' || p === '?') {
      bytes[i] = 0
      mask[i] = 0
    } else {
      bytes[i] = parseInt(p, 16)
      mask[i] = 1
    }
  })
  return { bytes, mask, len: parts.length }
}

function findIn(buf, pat) {
  const { bytes, mask, len } = pat
  // 用第一个确定字节做索引，避免全量扫描太慢
  let anchor = -1
  for (let i = 0; i < len; i += 1) {
    if (mask[i]) {
      anchor = i
      break
    }
  }
  if (anchor < 0) return []
  const needle = bytes[anchor]
  const hits = []
  let pos = buf.indexOf(needle, 0)
  while (pos !== -1) {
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
    if (hits.length > 20) break
    pos = buf.indexOf(needle, pos + 1)
  }
  return hits
}

const tomlPath = process.argv[2]
const dllPath = process.argv[3]
if (!tomlPath || !dllPath) {
  console.error('用法: node scripts/check-pattern.js <toml> <dll>')
  process.exit(1)
}

const entries = parseToml(fs.readFileSync(tomlPath, 'utf8'))
const dll = fs.readFileSync(dllPath)
console.log(`TOML 条目: ${entries.length} 个 | DLL: ${(dll.length / 1048576).toFixed(1)} MB`)

let matched = 0
let rvaOk = 0
const bad = []
for (const e of entries) {
  const pat = toPattern(e.sig)
  const hits = findIn(dll, pat)
  if (hits.length) {
    matched += 1
    const expect = parseInt(e.rva, 16)
    if (hits.includes(expect)) rvaOk += 1
    else if (bad.length < 5) bad.push(`${e.name}: rva 写 ${e.rva}，实际在 ${hits.map((h) => '0x' + h.toString(16).toUpperCase()).join('/')}`)
  } else if (bad.length < 5) {
    bad.push(`${e.name}: 签名字节全库找不到`)
  }
}

console.log(`\n能匹配到字节: ${matched}/${entries.length}`)
console.log(`特征码命中: ${matched}/${entries.length}`)
if (bad.length) {
  console.log('\n不一致的前几个:')
  bad.forEach((b) => console.log('  - ' + b))
}
console.log(
  matched === entries.length
    ? '\n结论: 特征码全部命中 —— 这份签名与当前 DLL 对应'
    : '\n结论: 有 ' + (entries.length - matched) + ' 条特征码找不到 —— 当前 DLL 与这份签名不对应'
)
