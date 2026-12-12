'use strict'
/**
 * 补全「清理残留.bat」的清理列表（覆盖历史遗留的产物目录）
 * 用法：node scripts/patch-clean-bat.js
 */
const fs = require('node:fs')
const path = require('node:path')

const root = path.join(__dirname, '..')
const file = path.join(root, '清理残留.bat')

let TABLE = null
function buildTable() {
  if (TABLE) return TABLE
  TABLE = new Map()
  for (let hi = 0x81; hi <= 0xfe; hi++) {
    for (let lo = 0x40; lo <= 0xfe; lo++) {
      if (lo === 0x7f) continue
      const d = new TextDecoder('gbk', { fatal: false }).decode(Buffer.from([hi, lo]))
      if (d.length === 1 && d !== '' && !TABLE.has(d)) TABLE.set(d, [hi, lo])
    }
  }
  return TABLE
}

function encodeGbk(text) {
  const table = buildTable()
  const out = []
  for (const ch of text) {
    const c = ch.codePointAt(0)
    if (c < 128) {
      out.push(c)
      continue
    }
    const g = table.get(ch)
    if (g) out.push(g[0], g[1])
    else out.push(0x3f)
  }
  return Buffer.from(out)
}

let s = new TextDecoder('gbk').decode(fs.readFileSync(file))

const OLD_LIST = 'for %%N in (app-out app-out2 app-out3 app-tmp portable release release-build _stale-portable-build) do ('
const NEW_LIST =
  'for %%N in (app app-out app-out2 app-out3 app-tmp portable release release2 release-build _stale-portable-build rel-v relv2 out) do ('

if (s.includes(OLD_LIST)) {
  s = s.replace(OLD_LIST, NEW_LIST)
  console.log('清理列表已补全')
} else {
  console.log('清理列表未匹配（可能已改过）')
}

if (!s.includes('工作区 out')) {
  s = s.replace(
    'echo [1/3] 清理构建产物目录...',
    'echo [1/3] 清理构建产物目录...（打包产物统一放在「工作区 out\\」，新的覆盖旧的）'
  )
}

fs.writeFileSync(file, encodeGbk(s))
console.log('清理残留.bat 已更新')
