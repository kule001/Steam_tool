'use strict'
/**
 * 端到端验证增量更新：造「旧版本目录」→ 应用补丁 → 验证结果与新版本逐字节一致。
 * 用法：node scripts/test-patch-apply.js <基准产物目录> <新产物目录>
 */
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const { execFileSync } = require('node:child_process')

const root = path.join(__dirname, '..')
const [baseDir, newDir] = process.argv.slice(2)
if (!baseDir || !newDir) {
  console.error('用法：node scripts/test-patch-apply.js <基准目录> <新目录>')
  process.exit(1)
}

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sv-patch-'))
const workDir = path.join(tmp, 'app')
const staged = path.join(tmp, 'staged')
fs.mkdirSync(staged, { recursive: true })

// 1) 先把「新版本」完整复制成 workDir，然后用基准版本覆盖回去 —— 得到干净的工作副本
const copyDir = (from, to) => {
  fs.mkdirSync(to, { recursive: true })
  for (const e of fs.readdirSync(from, { withFileTypes: true })) {
    const s = path.join(from, e.name)
    const d = path.join(to, e.name)
    if (e.isDirectory()) copyDir(s, d)
    else fs.copyFileSync(s, d)
  }
}
copyDir(baseDir, workDir)

// 2) 生成补丁
const patchFile = path.join(tmp, 'patch.json')
execFileSync(
  process.execPath,
  [path.join(root, 'scripts/make-patch.js'), baseDir, newDir, patchFile, 'T-OLD', 'T-NEW', 'T-OLD'],
  { stdio: 'inherit' }
)

const doc = JSON.parse(fs.readFileSync(patchFile, 'utf8'))

// 3) 模拟「下载阶段」：把要整份替换的文件放进 staged，补丁清单也放进去
for (const f of doc.files || []) {
  const dest = path.join(staged, ...f.path.split('/'))
  fs.mkdirSync(path.dirname(dest), { recursive: true })
  fs.copyFileSync(path.join(newDir, ...f.path.split('/')), dest)
}
if ((doc.patches || []).length) {
  fs.writeFileSync(path.join(staged, '.patches.json'), JSON.stringify(doc.patches, null, 2))
}

// 4) 模拟「重启后应用」：用真实的 applyPendingUpdate
const updDir = path.join(tmp, 'upd')
fs.mkdirSync(updDir, { recursive: true })
fs.writeFileSync(
  path.join(updDir, 'pending.json'),
  JSON.stringify({ version: 'T-NEW', staged, incremental: true })
)

const util = require(path.join(root, 'electron/core/util.js'))
const orig = util.dataDir
util.dataDir = () => updDir

const { applyPendingUpdate } = require(path.join(root, 'electron/core/updateApply.js'))
const r = applyPendingUpdate(workDir, updDir, (m) => console.log('   ' + m))
util.dataDir = orig
console.log('应用结果:', JSON.stringify(r))

// 5) 校验：workDir 应与 newDir 完全一致（除了 .old-version 备份目录）
const cmp = (a, b, rel = '') => {
  const out = []
  const walk = (d) =>
    fs.readdirSync(d, { withFileTypes: true }).filter((e) => e.name !== '.old-version')
  const map = new Map()
  const collect = (d, prefix) => {
    for (const e of walk(d)) {
      const s = path.join(d, e.name)
      const p = prefix ? prefix + '/' + e.name : e.name
      if (e.isDirectory()) collect(s, p)
      else map.set(p, s)
    }
  }
  collect(a, '')
  const map2 = new Map()
  const collect2 = (d, prefix) => {
    for (const e of walk(d)) {
      const s = path.join(d, e.name)
      const p = prefix ? prefix + '/' + e.name : e.name
      if (e.isDirectory()) collect2(s, p)
      else map2.set(p, s)
    }
  }
  collect2(b, '')
  for (const [p, s2] of map2) {
    const s1 = map.get(p)
    if (!s1) {
      out.push('缺失: ' + p)
      continue
    }
    if (!fs.readFileSync(s1).equals(fs.readFileSync(s2))) out.push('不一致: ' + p)
  }
  return out
}

const bad = cmp(workDir, newDir)
if (bad.length) {
  console.log('\n❌ 有 ' + bad.length + ' 处不一致:')
  bad.slice(0, 5).forEach((x) => console.log('   ' + x))
  process.exitCode = 1
} else {
  console.log('\n✅ 补丁应用后与新版本逐字节一致')
}

fs.rmSync(tmp, { recursive: true, force: true })
