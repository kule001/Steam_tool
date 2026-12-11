'use strict'
/**
 * 把数据目录迁到 D 盘（默认 D:\SteamVaultData），并确保旧目录被彻底删除。
 * 用法：node scripts/migrate-data.js [目标目录]
 *   目标目录省略时用 paths.defaultDataDir()
 */
const fs = require('node:fs')
const path = require('node:path')
const paths = require('../electron/core/paths')

const target = process.argv[2] || paths.defaultDataDir()
const from = paths.currentDataDir()

console.log('当前数据目录：', from)
console.log('目标目录    ：', target)

if (from.toLowerCase() === path.resolve(target).toLowerCase()) {
  console.log('已在目标目录，无需迁移')
  process.exit(0)
}

const r = paths.migrate(target)
console.log(`已复制 ${r.copied} 个文件（${(r.bytes / 1048576).toFixed(2)} MB），跳过缓存 ${r.skipped.length} 个`)

// 旧目录：能删就删，删不掉的部分留给下次启动（PendingCleanup）
function rmOld(dir) {
  try {
    fs.rmSync(dir, { recursive: true, force: true })
  } catch (e) {
    console.log('旧目录删除失败（将留待下次启动清理）：', e.message)
  }
  return !fs.existsSync(dir)
}

const gone = rmOld(r.from)
console.log(gone ? '旧目录已彻底删除：' + r.from : '旧目录仍有残留，下次启动会继续清理：' + r.from)

// 核对迁移结果
let left = []
try {
  left = fs.readdirSync(r.from)
} catch (_) {
  left = []
}
console.log('旧目录剩余条目：', left.length ? left.join(', ') : '（无）')

const files = fs.existsSync(r.to) ? fs.readdirSync(r.to) : []
console.log('新目录内容：', files.join(', '))
console.log('注册表已更新，重启后生效')
