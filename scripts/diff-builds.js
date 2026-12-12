'use strict'
/**
 * 对比两个打包目录，算出「实际变化的文件」有多少 —— 用来判断增量更新能省多少。
 * 用法：node scripts/diff-builds.js <dirA> <dirB>
 */
const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')

const [A, B] = process.argv.slice(2)
if (!A || !B) {
  console.error('用法：node scripts/diff-builds.js <旧目录> <新目录>')
  process.exit(1)
}
if (!fs.existsSync(A) || !fs.existsSync(B)) {
  console.error('目录不存在')
  process.exit(1)
}

const walk = (d, rel = '') => {
  const out = []
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const abs = path.join(d, e.name)
    const r = rel ? rel + '/' + e.name : e.name
    if (e.isDirectory()) out.push(...walk(abs, r))
    else out.push({ rel: r, size: fs.statSync(abs).size, abs })
  }
  return out
}

const la = walk(A)
const lb = walk(B)
const mapA = new Map(la.map((f) => [f.rel, f]))

let same = 0
let sameBytes = 0
const changed = []
const onlyB = []

for (const f of lb) {
  const a = mapA.get(f.rel)
  if (!a) {
    onlyB.push(f)
    continue
  }
  const ha = crypto.createHash('sha1').update(fs.readFileSync(a.abs)).digest('hex')
  const hb = crypto.createHash('sha1').update(fs.readFileSync(f.abs)).digest('hex')
  if (ha === hb) {
    same += 1
    sameBytes += f.size
  } else {
    changed.push(f)
  }
}

const totalBytes = lb.reduce((s, f) => s + f.size, 0)
const diffBytes =
  changed.reduce((s, f) => s + f.size, 0) + onlyB.reduce((s, f) => s + f.size, 0)

console.log('文件总数:', lb.length)
console.log('未变化  :', same, `(${(sameBytes / 1048576).toFixed(1)} MB)`)
console.log('有变化  :', changed.length + onlyB.length, `→ ${(diffBytes / 1048576).toFixed(2)} MB`)
console.log('产物总计:', (totalBytes / 1048576).toFixed(1), 'MB')
console.log('变化占比:', ((diffBytes / totalBytes) * 100).toFixed(2), '%')
console.log('--- 变化的文件 ---')
for (const f of [...changed, ...onlyB]) {
  console.log('  ', f.rel.padEnd(46), (f.size / 1048576).toFixed(2) + ' MB')
}
