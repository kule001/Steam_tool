'use strict'
/**
 * 打包后校验 asar 内容是否完整。
 *
 * 起因：v1.14.0 发布时，打包动作（11:14）早于写 patch.js / patchRoute.js 的时间，
 * 结果 asar 里没有这两个模块，1.14.0 实际上没有任何增量能力，用户更新时只能走 113MB 全量。
 * 而版本号、CHANGELOG、补丁资产看起来都“正常”，不加校验根本发现不了。
 *
 * 用法：node scripts/verify-asar.js <产物目录>
 *       node scripts/verify-asar.js ../out/build1150/win-unpacked
 */
const fs = require('node:fs')
const path = require('node:path')

/** 关键模块：缺任何一个都会导致对应功能静默失效 */
const REQUIRED = [
  'electron/main.js',
  'electron/ipc.js',
  'electron/core/updater.js',
  'electron/core/updateApply.js',
  'electron/core/patch.js',
  'electron/core/patchRoute.js',
  'electron/core/browse.js',
  'electron/core/names.js',
  'electron/core/steam.js',
  'electron/core/dlc.js',
]

function asarList(file) {
  const b = fs.readFileSync(file)
  const headerSize = b.readUInt32LE(12)
  const header = JSON.parse(b.subarray(16, 16 + headerSize).toString('utf8'))
  const out = []
  const walk = (node, prefix) => {
    for (const [k, v] of Object.entries(node.files || {})) {
      const rel = prefix ? prefix + '/' + k : k
      if (v.files) walk(v, rel)
      else out.push(rel)
    }
  }
  walk(header, '')
  return out
}

const dir = process.argv[2]
if (!dir) {
  console.error('用法：node scripts/verify-asar.js <产物目录>')
  process.exit(1)
}

const asar = path.join(dir, 'resources', 'app.asar')
if (!fs.existsSync(asar)) {
  console.error('找不到 ' + asar)
  process.exit(1)
}

const files = asarList(asar)
const missing = REQUIRED.filter((f) => !files.includes(f))

console.log(`asar 文件数: ${files.length}`)
if (missing.length) {
  console.log('\n❌ 缺少关键模块（打包时这些文件可能还不存在，或 files 配置没覆盖）：')
  for (const m of missing) console.log('   · ' + m)
  console.log('\n这会导致对应功能静默失效，比如缺 patchRoute.js 时增量更新永远走全量。')
  process.exit(1)
}

// 顺带报一下版本号，方便对照发布物
let pkgVersion = ''
try {
  const src = fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8')
  pkgVersion = JSON.parse(src).version
} catch (_) {}
if (pkgVersion) console.log('package.json 版本: ' + pkgVersion)

console.log('\n✅ 关键模块齐全')
