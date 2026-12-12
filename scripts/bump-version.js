'use strict'
/**
 * 版本号管理：一条命令同步所有版本来源，并写 CHANGELOG。
 *
 * 用法：
 *   node scripts/bump-version.js patch "修复了xxx"     # 1.0.0 -> 1.0.1
 *   node scripts/bump-version.js minor "新增了xxx"     # 1.0.0 -> 1.1.0
 *   node scripts/bump-version.js major "重构了xxx"     # 1.0.0 -> 2.0.0
 *   node scripts/bump-version.js 1.2.3 "说明"          # 指定版本
 *   node scripts/bump-version.js --show                # 只看当前版本
 *
 * 约定：每次交付（重新打包）之前先跑一次 bump，别让版本号停在原地。
 */
const fs = require('node:fs')
const path = require('node:path')

const root = path.join(__dirname, '..')
const pkgFile = path.join(root, 'package.json')
const lockFile = path.join(root, 'package-lock.json')
const changelogFile = path.join(root, 'CHANGELOG.md')

const args = process.argv.slice(2)

function readJson(p) {
  return JSON.parse(fs.readFileSync(p, 'utf8'))
}

function writeJson(p, obj) {
  fs.writeFileSync(p, JSON.stringify(obj, null, 2) + '\n', 'utf8')
}

const pkg = readJson(pkgFile)
const current = pkg.version || '0.0.0'

if (args[0] === '--show' || args.length === 0) {
  console.log('当前版本：' + current)
  console.log('文件    ：' + path.relative(root, pkgFile))
  process.exit(0)
}

const kind = args[0]
const note = (args[1] || '').trim()

let next = null
if (/^\d+\.\d+\.\d+$/.test(kind)) {
  next = kind
} else if (kind === 'patch' || kind === 'minor' || kind === 'major') {
  const [ma, mi, pa] = current.split('.').map((n) => parseInt(n, 10) || 0)
  if (kind === 'patch') next = `${ma}.${mi}.${pa + 1}`
  else if (kind === 'minor') next = `${ma}.${mi + 1}.0`
  else next = `${ma + 1}.0.0`
} else {
  console.error('用法：node scripts/bump-version.js <patch|minor|major|x.y.z> ["说明"]')
  process.exit(1)
}

if (!note) {
  console.error('请给一条变更说明（会写进 CHANGELOG）：例如 "修复了xxx"')
  process.exit(1)
}

// 1) package.json（写前留底，写后校验，异常自动回滚）
const backup = fs.readFileSync(pkgFile, 'utf8')
pkg.version = next
writeJson(pkgFile, pkg)

try {
  const check = readJson(pkgFile)
  if (!check.scripts || !check.name || !check.dependencies) {
    throw new Error('写入后校验失败：scripts/name/dependencies 有缺失')
  }
} catch (e) {
  fs.writeFileSync(pkgFile, backup, 'utf8')
  console.error('❌ package.json 写入校验失败，已回滚：' + e.message)
  process.exit(1)
}

// 2) package-lock.json（根包与 lock 自身两处）
try {
  const lock = readJson(lockFile)
  if (lock.version) lock.version = next
  if (lock.packages && lock.packages['']) lock.packages[''].version = next
  writeJson(lockFile, lock)
} catch (_) {}

// 3) CHANGELOG
const today = new Date().toISOString().slice(0, 10)
const entry = `## ${next} · ${today}\n\n- ${note}\n`
let changelog = '# 更新日志\n\n'
try {
  changelog = fs.readFileSync(changelogFile, 'utf8')
  if (!changelog.startsWith('# 更新日志')) changelog = '# 更新日志\n\n'
} catch (_) {}
changelog = changelog.replace(/^# 更新日志\n+/, '# 更新日志\n\n') + entry
fs.writeFileSync(changelogFile, changelog, 'utf8')

console.log(`版本号已更新：${current} → ${next}`)
console.log('  package.json / package-lock.json 已同步')
console.log('  CHANGELOG.md 已追加一条')
console.log('')
console.log('下一步：npm run build && npx electron-builder --win dir -c.directories.output=outXX')
