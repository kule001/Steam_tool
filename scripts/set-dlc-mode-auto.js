'use strict'
/** 把 DLC 脚本模式从 separate 改成 auto（含前端选项与类型）。 */
const fs = require('node:fs')
const path = require('node:path')

const ROOT = path.join(__dirname, '..')
const files = [
  ['src/pages/ConfigPage.tsx', [
    ["  dlcScriptMode: 'separate',", "  dlcScriptMode: 'auto',"],
    ["dlcScriptMode: (cfg as any).dlcScriptMode || 'separate',", "dlcScriptMode: (cfg as any).dlcScriptMode || 'auto',"],
    [
      "                    { value: 'separate', label: '分开（各写各的，推荐）' },\n                    { value: 'share', label: '复用主游戏 depot' },",
      "                    { value: 'auto', label: '自动（推荐）' },\n                    { value: 'separate', label: '强制分开' },\n                    { value: 'share', label: '强制复用主游戏 depot' },",
    ],
  ]],
  ['src/types.ts', [
    ["dlcScriptMode: 'separate' | 'share'", "dlcScriptMode: 'auto' | 'separate' | 'share'"],
    ["dlcScriptMode?: 'separate' | 'share'", "dlcScriptMode?: 'auto' | 'separate' | 'share'"],
  ]],
  ['src/lib/mock.ts', [["dlcScriptMode: 'separate',", "dlcScriptMode: 'auto',"]]],
]

for (const [rel, pairs] of files) {
  const f = path.join(ROOT, rel)
  let s = fs.readFileSync(f, 'utf8')
  let n = 0
  for (const [from, to] of pairs) {
    if (s.includes(from)) {
      s = s.split(from).join(to)
      n += 1
    }
  }
  fs.writeFileSync(f, s)
  console.log(`${rel}  替换 ${n}/${pairs.length} 处`)
}
