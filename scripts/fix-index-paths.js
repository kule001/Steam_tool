'use strict'
/**
 * 修复被 DLC 复用脚本污染的库索引：
 * importLuaText 早期版本用「内容里声明的 appId」写 index，
 * DLC 复用主游戏脚本时会把主游戏的条目覆盖成指向临时目录。
 * 这个脚本把主游戏条目指回它真正的 lua 文件。
 */
const fs = require('node:fs')
const path = require('node:path')
const library = require('../electron/core/library')

const REAL = process.argv[2] || 'D:/steam'
const luaDir = library.luaDirOf(REAL)

const idx = library.readIndex()
let fixed = 0
for (const [appId, it] of Object.entries(idx.items || {})) {
  if (!it || !it.fileName) continue
  const real = path.join(luaDir, it.fileName)
  if (!fs.existsSync(real)) continue
  const want = path.resolve(real)
  const have = path.resolve(it.filePath || '')
  if (have !== want) {
    it.filePath = want
    it.sizeBytes = fs.statSync(real).size
    fixed += 1
    console.log('  修正 ' + appId + ' → ' + want)
  }
}
if (fixed) {
  library.writeIndex(idx)
  console.log('共修正 ' + fixed + ' 条')
} else {
  console.log('无需修正')
}
