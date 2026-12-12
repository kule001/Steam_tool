'use strict'
/**
 * 递归尝试删除目录，能删的删掉，删不掉的列出来（通常是被杀软独占的文件）。
 *
 * 用法：node scripts/purge-dir.js <目录...>
 */
const fs = require('node:fs')
const path = require('node:path')

const targets = process.argv.slice(2)
if (!targets.length) {
  console.error('用法：node scripts/purge-dir.js <目录...>')
  process.exit(1)
}

const failed = []

function purge(dir) {
  let entries = []
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true })
  } catch (e) {
    failed.push(dir + '  →  ' + e.code)
    return
  }
  for (const e of entries) {
    const full = path.join(dir, e.name)
    if (e.isDirectory()) purge(full)
    else {
      try {
        fs.unlinkSync(full)
      } catch (err) {
        failed.push(full + '  →  ' + err.code)
      }
    }
  }
  try {
    fs.rmdirSync(dir)
  } catch (err) {
    if (err.code !== 'ENOENT') failed.push(dir + '/  →  ' + err.code)
  }
}

for (const t of targets) {
  const abs = path.resolve(t)
  if (!fs.existsSync(abs)) {
    console.log('跳过（不存在）：' + abs)
    continue
  }
  const before = failed.length
  purge(abs)
  const gone = !fs.existsSync(abs)
  console.log((gone ? '✅ 已删除：' : '⚠️  部分残留：') + abs)
  if (!gone) {
    failed.slice(before).forEach((f) => console.log('     占用：' + f))
  }
}

console.log('\n被占用无法删除的条目：' + failed.length)
failed.slice(0, 20).forEach((f) => console.log('  ' + f))
if (failed.length) {
  console.log('\n提示：这些通常是杀软（Defender）实时扫描时独占的文件，等它扫完或重启电脑后重试即可。')
}
