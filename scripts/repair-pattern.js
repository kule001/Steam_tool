'use strict'
/**
 * 修复 OpenSteamTool 的 pattern TOML：把失效的 rva 偏移按实际 dll 重新对齐。
 *
 * 场景：Steam 更新后 steamui.dll 里某个段整体平移（实测这次是 0xC00 = 3072 字节），
 * TOML 里的特征字节串仍然能匹配到，但写死的 `rva` 全部偏了 → OpenSteamTool 判为无效签名，
 * 弹「signature file not found for steamui.dll」。
 *
 * 做法：用每个条目的 sig 在当前 dll 里搜出真实偏移，和 TOML 写着的 rva 求差，
 * 取出现次数最多的差值当统一 delta，把所有 rva 平移过去（原文件先备份）。
 *
 * 用法：
 *   node scripts/repair-pattern.js <toml> <dll>          # 只预演，不写
 *   node scripts/repair-pattern.js <toml> <dll> --write  # 实际修正（会先备份）
 */
const fs = require('node:fs')
const path = require('node:path')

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

function toPattern(sig) {
  const parts = sig.trim().split(/\s+/)
  const bytes = Buffer.alloc(parts.length)
  const mask = new Uint8Array(parts.length)
  parts.forEach((p, i) => {
    if (p === '??' || p === '?') {
      mask[i] = 0
    } else {
      bytes[i] = parseInt(p, 16)
      mask[i] = 1
    }
  })
  return { bytes, mask, len: parts.length }
}

function findFirst(buf, pat) {
  const { bytes, mask, len } = pat
  let anchor = -1
  for (let i = 0; i < len; i += 1) {
    if (mask[i]) {
      anchor = i
      break
    }
  }
  if (anchor < 0) return -1
  const needle = bytes[anchor]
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
      if (ok) return start
    }
    pos = buf.indexOf(needle, pos + 1)
  }
  return -1
}

const tomlPath = process.argv[2]
const dllPath = process.argv[3]
const write = process.argv.includes('--write')
if (!tomlPath || !dllPath) {
  console.error('用法: node scripts/repair-pattern.js <toml> <dll> [--write]')
  process.exit(1)
}

const raw = fs.readFileSync(tomlPath, 'utf8')
const entries = parseToml(raw)
const dll = fs.readFileSync(dllPath)

// 1) 统计每个条目的偏移差
const deltas = new Map()
const detail = []
for (const e of entries) {
  const actual = findFirst(dll, toPattern(e.sig))
  if (actual < 0) {
    detail.push({ name: e.name, ok: false, note: '特征码找不到' })
    continue
  }
  const delta = actual - parseInt(e.rva, 16)
  deltas.set(delta, (deltas.get(delta) || 0) + 1)
  detail.push({ name: e.name, ok: true, delta, actual, old: parseInt(e.rva, 16) })
}

// 2) 取众数当统一偏移
let best = 0
let bestCount = 0
for (const [d, c] of deltas) {
  if (c > bestCount) {
    best = d
    bestCount = c
  }
}
const signed = (n) => (n >= 0 ? '+' : '-') + '0x' + Math.abs(n).toString(16).toUpperCase()

console.log(`TOML 条目: ${entries.length} | 能定位: ${detail.filter((x) => x.ok).length}`)
console.log(`统一偏移 delta: ${signed(best)}（${bestCount} 个条目一致）`)
if (detail.filter((x) => !x.ok).length) {
  console.log('特征码找不到的条目:' + detail.filter((x) => !x.ok).map((x) => x.name).join(', '))
}

if (best === 0) {
  console.log('\n无需修正：rva 本来就对得上')
  process.exit(0)
}

// 3) 重写 rva
let changed = 0
const fixed = raw.replace(/(^\s*rva\s*=\s*"0x)([0-9A-Fa-f]+)(")/gm, (m, a, hex, b) => {
  const v = parseInt(hex, 16) + best
  if (v < 0) return m
  changed += 1
  return a + v.toString(16).toUpperCase() + b
})

console.log(`\n将修正 ${changed} 处 rva（全部 ${signed(best)}）`)
if (!write) {
  console.log('预演模式，没有写文件。加 --write 才真正修改。')
  process.exit(0)
}

// 4) 备份后写入
const bak = tomlPath + '.bak-' + new Date().toISOString().slice(0, 19).replace(/[:T]/g, '')
fs.copyFileSync(tomlPath, bak)
fs.writeFileSync(tomlPath, fixed, 'utf8')
console.log(`已备份: ${path.basename(bak)}`)
console.log(`已修正: ${tomlPath}`)
