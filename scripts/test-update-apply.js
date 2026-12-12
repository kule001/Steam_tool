'use strict'
/**
 * 隔离测试「下载 → 解压 → 标记 → 应用」的更新流程（不碰真实程序目录）。
 * 用法：node scripts/test-update-apply.js
 */
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')

const root = path.join(__dirname, '..')
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sv-upd-'))

// 1) 造一个「旧版应用目录」
const appDir = path.join(tmp, 'app')
fs.mkdirSync(path.join(appDir, 'resources'), { recursive: true })
fs.writeFileSync(path.join(appDir, 'SteamVault.exe'), 'OLD-EXE')
fs.writeFileSync(path.join(appDir, 'resources', 'app.asar'), 'OLD-ASAR')

// 2) 造一个「新版」目录
const staged = path.join(tmp, 'staged')
fs.mkdirSync(path.join(staged, 'resources'), { recursive: true })
fs.writeFileSync(path.join(staged, 'SteamVault.exe'), 'NEW-EXE')
fs.writeFileSync(path.join(staged, 'resources', 'app.asar'), 'NEW-ASAR')

// 3) 造 pending.json（放在临时的 update 目录里）
const upd = path.join(tmp, 'upd')
fs.mkdirSync(upd, { recursive: true })
fs.writeFileSync(
  path.join(upd, 'pending.json'),
  JSON.stringify({ version: '9.9.9', staged, zip: 'x.zip' })
)

// 4) 加载 updater.js，把 util.dataDir 指向临时目录后调用
const util = require(path.join(root, 'electron/core/util.js'))
const origDataDir = util.dataDir
util.dataDir = () => upd

const { applyPendingUpdate } = require(path.join(root, 'electron/core/updateApply.js'))
const apply = (dir) => applyPendingUpdate(dir, upd, () => {})

const r = apply(appDir)
util.dataDir = origDataDir

console.log('应用结果:', JSON.stringify(r))
console.log('exe 内容   :', fs.readFileSync(path.join(appDir, 'SteamVault.exe'), 'utf8'))
console.log('asar 内容  :', fs.readFileSync(path.join(appDir, 'resources', 'app.asar'), 'utf8'))
console.log(
  'pending 标记:',
  fs.existsSync(path.join(upd, 'pending.json')) ? '还在 ✗' : '已删除 ✓'
)
console.log('旧版备份   :', fs.existsSync(path.join(appDir, '.old-version')) ? '有 ✓' : '无 ✗')

const ok =
  r.applied === true &&
  fs.readFileSync(path.join(appDir, 'SteamVault.exe'), 'utf8') === 'NEW-EXE' &&
  fs.readFileSync(path.join(appDir, 'resources', 'app.asar'), 'utf8') === 'NEW-ASAR' &&
  !fs.existsSync(path.join(upd, 'pending.json'))
console.log(ok ? '\n✅ 更新应用逻辑正常' : '\n❌ 更新应用逻辑有问题')

fs.rmSync(tmp, { recursive: true, force: true })
process.exit(ok ? 0 : 1)
