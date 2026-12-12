'use strict'
/**
 * package.json 守卫：写坏了自动从 git 恢复。
 *
 * 背景：这个文件在开发过程中被外部因素改坏过两次（scripts / devDependencies 整段消失，
 * 版本号回退）。npm 的 scripts 一旦丢失，`npm test` / `npm run build` 全部失效。
 *
 * 这里做两道防线：
 *   ① 结构校验：scripts / dependencies / devDependencies 是否齐全
 *   ② 自动修复：从 git 的 HEAD 版本恢复（保留当前 version）
 *
 * 挂到 npm 的 pretest / prebuild / prepack 上，任何一次 npm 命令都会先过这道闸。
 */
const fs = require('node:fs')
const path = require('node:path')
const { execFileSync } = require('node:child_process')

const root = path.join(__dirname, '..')
const pkgFile = path.join(root, 'package.json')

function readPkg() {
  try {
    return JSON.parse(fs.readFileSync(pkgFile, 'utf8'))
  } catch (e) {
    return null
  }
}

/** 检查是否缺关键字段 */
function problems(pkg) {
  if (!pkg) return ['无法解析 package.json']
  const bad = []
  if (!pkg.name) bad.push('name')
  if (!pkg.version) bad.push('version')
  if (!pkg.main) bad.push('main')
  if (!pkg.scripts || typeof pkg.scripts !== 'object' || !Object.keys(pkg.scripts).length) bad.push('scripts')
  if (!pkg.dependencies || typeof pkg.dependencies !== 'object') bad.push('dependencies')
  if (!pkg.devDependencies || typeof pkg.devDependencies !== 'object') bad.push('devDependencies')
  return bad
}

function fromGit() {
  try {
    const out = execFileSync('git', ['show', 'HEAD:package.json'], {
      cwd: root,
      encoding: 'utf8',
      maxBuffer: 8 * 1024 * 1024,
    })
    return JSON.parse(out)
  } catch (_) {
    return null
  }
}

const pkg = readPkg()
const bad = problems(pkg)

if (!bad.length) {
  // 正常：只在必要时做一次「版本号是否落后于 git 里的记录」的提示
  process.exit(0)
}

const fixed = fromGit()
if (!fixed) {
  console.error('❌ package.json 结构异常（缺 ' + bad.join(', ') + '），且无法从 git 恢复，请手动检查。')
  process.exit(1)
}

// 保留当前版本号（如果还能读到），其余一律用 git 版本
if (pkg && pkg.version) fixed.version = pkg.version

fs.writeFileSync(pkgFile, JSON.stringify(fixed, null, 2) + '\n', 'utf8')
console.log('⚠️  package.json 结构异常（缺 ' + bad.join(', ') + '），已自动从 git 恢复。')
