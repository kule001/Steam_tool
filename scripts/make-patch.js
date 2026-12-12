'use strict'
/**
 * 生成增量更新补丁：对比两个打包产物目录，只记录「真正变化的字节」。
 *
 * 用法：
 *   node scripts/make-patch.js <旧版本产物目录> <新版本产物目录> <输出 patch.json>
 *
 * 产物格式：
 *   {
 *     "from": "1.13.1", "to": "1.13.2",
 *     "files": [ { path, size, sha256 } ],          // 新增或整体变化太大的文件，需要整份下载
 *     "patches": [ { path, offset, from, to } ]     // 大小相同、差异很小的二进制，只存变化区间
 *   }
 *   （from/to 都是 base64）
 *
 * 为什么值得做：实测 1.13.0 → 1.13.1 的 72 个文件里 70 个完全没变，
 * SteamVault.exe 188MB 只差 61 字节（asar 的 SHA256），app.asar 3.6MB 才是真变化。
 * 全量包 113MB，增量只要 ~3.6MB。
 */
const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')

/** 差异小于这个字节数才用补丁，否则整份下载（补丁太大不划算） */
const PATCH_MAX_DIFF = 512 * 1024

const [oldDir, newDir, outFile, fromVer, toVer, minBase] = process.argv.slice(2)
if (!oldDir || !newDir || !outFile) {
  console.error('用法：node scripts/make-patch.js <旧目录> <新目录> <out.json>')
  process.exit(1)
}
if (!fs.existsSync(oldDir) || !fs.existsSync(newDir)) {
  console.error('目录不存在')
  process.exit(1)
}

/** 变化文件在 Release 上的资产名：resources/app.asar → app-<ver>.asar */
function assetName(rel) {
  const base = rel
    .replace(/^resources[\\/]/, '')
    .replace(/[\\/]/g, '-')
  return (toVer ? toVer + '-' : '') + base
}

const walk = (d, rel = '') => {
  const out = new Map()
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const abs = path.join(d, e.name)
    const r = rel ? rel + '/' + e.name : e.name
    if (e.isDirectory()) {
      for (const [k, v] of walk(abs, r)) out.set(k, v)
    } else {
      out.set(r, { abs, size: fs.statSync(abs).size })
    }
  }
  return out
}

/** 找一个「差异区间」：返回 [start, end)，内容完全相同时返回 null */
function diffRange(a, b) {
  const n = Math.min(a.length, b.length)
  let start = -1
  let end = -1
  for (let i = 0; i < n; i += 1) {
    if (a[i] !== b[i]) {
      if (start < 0) start = i
      end = i + 1
    }
  }
  if (a.length !== b.length) {
    if (start < 0) start = n
    end = Math.max(end, Math.max(a.length, b.length))
  }
  if (start < 0) return null
  return [start, end]
}

const oldFiles = walk(oldDir)
const newFiles = walk(newDir)

const files = []
const patches = []
let savedBytes = 0
let fullBytes = 0

for (const [rel, nf] of newFiles) {
  const of = oldFiles.get(rel)
  fullBytes += nf.size

  if (!of) {
    // 新文件：只能整份下
    files.push({ path: rel, size: nf.size, asset: assetName(rel) })
    savedBytes += nf.size
    continue
  }

  const a = fs.readFileSync(of.abs)
  const b = fs.readFileSync(nf.abs)
  if (a.equals(b)) continue // 完全没变，不用管

  const range = diffRange(a, b)
  if (!range) continue

  const [start, end] = range
  const diffLen = end - start

  // 差异很小 → 补丁；否则整份下
  if (of.size === nf.size && diffLen <= PATCH_MAX_DIFF) {
    patches.push({
      path: rel,
      offset: start,
      len: diffLen,
      // from 用于客户端「先校验本地确实是旧版这一段的字节」，防止补丁打错文件
      from: Buffer.from(a.subarray(start, end)).toString('base64'),
      to: Buffer.from(b.subarray(start, end)).toString('base64'),
      sha256: crypto.createHash('sha256').update(b).digest('hex'),
    })
    savedBytes += nf.size - diffLen
  } else {
    files.push({ path: rel, size: nf.size, asset: assetName(rel) })
    savedBytes += nf.size
  }
}

const out = {
  from: fromVer || '',
  to: toVer || '',
  // 从哪个版本起才支持增量（更老的那批 exe 还开着 asar 完整性校验，必须全量）
  minBase: minBase || '',
  createdAt: new Date().toISOString(),
  totalBytes: fullBytes,
  downloadBytes:
    files.reduce((s, f) => s + f.size, 0) + patches.reduce((s, p) => s + p.len, 0),
  files: files.map((f) => ({
    ...f,
    sha256: crypto
      .createHash('sha256')
      .update(fs.readFileSync(path.join(newDir, ...f.path.split('/'))))
      .digest('hex'),
  })),
  patches,
}

fs.writeFileSync(outFile, JSON.stringify(out, null, 2))
const dl = (out.downloadBytes / 1048576).toFixed(2)
console.log('补丁已生成:', outFile)
console.log('  新版本文件总数:', newFiles.size)
console.log(`  需整份下载: ${out.files.length} 个文件`)
console.log(`  需打补丁  : ${patches.length} 处（合计 ${(patches.reduce((s, p) => s + p.len, 0) / 1024).toFixed(1)} KB）`)
console.log(`  全量 ${(fullBytes / 1048576).toFixed(1)} MB → 增量 ${dl} MB（省 ${(100 - (out.downloadBytes / fullBytes) * 100).toFixed(1)}%）`)
for (const p of patches) {
  console.log(`    · ${p.path}  偏移 0x${p.offset.toString(16)}  ${p.len} 字节`)
}
for (const f of out.files) {
  console.log(`    · ${f.path}  ${(f.size / 1048576).toFixed(2)} MB（整份）`)
}
