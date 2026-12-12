'use strict'
/**
 * 给「启动.bat」加一步：启动前把项目目录与 app 目录的完整性标签提升回「中等」。
 *
 * 背景：整个项目目录若带着「低完整性」标签，Windows 会强制从它启动的进程使用低完整性令牌，
 * 于是 Electron 连日志目录都写不了，更别说 Steam 目录了（表现为 EPERM / 界面像没启动）。
 *
 * 用法：node scripts/patch-bat-selfheal.js
 */
const fs = require('node:fs')
const path = require('node:path')

const root = path.join(__dirname, '..')
const file = path.join(root, '启动.bat')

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

const OLD = 'node scripts\\fix-integrity.js app 2>nul'
const NEW = [
  'rem 先修项目目录与 app 目录的完整性标签（低完整性目录会让进程写不了 Steam 目录）',
  'node scripts\\fix-integrity.js --dirs . "%~dp0..\\out\\app" 2>nul',
  'node scripts\\fix-integrity.js app 2>nul',
].join('\r\n')

if (s.includes(OLD) && !s.includes('--dirs .')) {
  s = s.replace(OLD, NEW)
  fs.writeFileSync(file, encodeGbk(s))
  console.log('启动.bat: 已加入目录标签自愈')
} else {
  console.log('启动.bat: 已含该步骤或未匹配')
}
