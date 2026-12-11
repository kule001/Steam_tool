'use strict'
/**
 * 新增能力的离线回归测试（不写系统 hosts、不碰真实 Steam 目录）
 * 运行：node scripts/test-newcore.js
 */
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

let failed = 0
function check(name, fn) {
  try {
    const msg = fn()
    console.log('✅', name, msg ? '— ' + msg : '')
  } catch (e) {
    console.log('❌', name, '—', e.message)
    failed += 1
  }
}
function tmpSteam() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sv-core-'))
  fs.mkdirSync(path.join(root, 'config', 'lua'), { recursive: true })
  fs.mkdirSync(path.join(root, 'depotcache'), { recursive: true })
  fs.mkdirSync(path.join(root, 'AppList'), { recursive: true })
  return root
}

/* ---------------- manifestRec ---------------- */
const manifestRec = require('../electron/core/manifestRec')

const steam = tmpSteam()
const appId = '2399830'
fs.writeFileSync(
  path.join(steam, 'config', 'lua', `${appId}.lua`),
  [
    'addappid(2399830)',
    'setManifestid(228989, "550968249685141759")',
    'addappid(2399831, 0, "' + 'a'.repeat(64) + '")',
    'setManifestid(2399831, "4735635872933062882")',
  ].join('\n')
)
// 造两个真实存在的 manifest 文件（一个在 depotcache，一个在 config/depotcache）
fs.writeFileSync(path.join(steam, 'depotcache', '228989_550968249685141759.manifest'), 'M')
fs.mkdirSync(path.join(steam, 'config', 'depotcache'), { recursive: true })
fs.writeFileSync(path.join(steam, 'config', 'depotcache', '2399831_4735635872933062882.manifest'), 'M')
// 干扰项：不属于这个 AppID
fs.writeFileSync(path.join(steam, 'depotcache', '999999_111.manifest'), 'M')

check('从 lua 推导 manifest 文件名', () => {
  const names = manifestRec.expectedFromLua(steam, appId)
  if (!names.includes('228989_550968249685141759.manifest')) throw new Error('缺少 228989')
  if (!names.includes('2399831_4735635872933062882.manifest')) throw new Error('缺少 2399831')
  return names.length + ' 个'
})

check('record 只记录属于该 AppID 的文件', () => {
  const n = manifestRec.record(appId, steam)
  if (n !== 2) throw new Error('应命中 2 个，实际 ' + n)
  const list = manifestRec.list(appId)
  if (list.includes('999999_111.manifest')) throw new Error('误记录了无关文件')
  return list.join(', ')
})

check('cleanup 删掉两个目录里的 manifest 且保留无关文件', () => {
  const r = manifestRec.cleanup(appId, steam)
  if (r.removed !== 2) throw new Error('应删 2 个，实际 ' + r.removed)
  if (fs.existsSync(path.join(steam, 'depotcache', '228989_550968249685141759.manifest'))) throw new Error('depotcache 未删')
  if (fs.existsSync(path.join(steam, 'config', 'depotcache', '2399831_4735635872933062882.manifest')))
    throw new Error('config/depotcache 未删')
  if (!fs.existsSync(path.join(steam, 'depotcache', '999999_111.manifest'))) throw new Error('误删无关文件')
  if (manifestRec.list(appId).length) throw new Error('记录未清除')
  return r.removed + ' 个'
})

/* ---------------- greenluma ---------------- */
const greenluma = require('../electron/core/greenluma')

check('AppList 写入与去重', () => {
  const r1 = greenluma.add(steam, ['2399830', '228980'])
  if (r1.added.length !== 2) throw new Error('首轮应写 2 个')
  const r2 = greenluma.add(steam, ['2399830'])
  if (r2.added.length !== 0 || r2.skipped.length !== 1) throw new Error('去重失败')
  const st = greenluma.status(steam)
  if (st.total !== 2) throw new Error('状态统计错误：' + st.total)
  return '共 ' + st.total + ' 个，自建 ' + st.ours.length
})

check('clearOurs 只删自己写的', () => {
  fs.writeFileSync(path.join(steam, 'AppList', '99.txt'), '555', 'utf8') // 别人的文件
  const r = greenluma.clearOurs(steam)
  if (r.removed !== 2) throw new Error('应清理 2 个，实际 ' + r.removed)
  if (!fs.existsSync(path.join(steam, 'AppList', '99.txt'))) throw new Error('误删他人文件')
  return r.removed + ' 个'
})

check('备份恢复', () => {
  const r = greenluma.restoreBackup(steam)
  if (r.restored < 2) throw new Error('恢复数量不足：' + r.restored)
  const st = greenluma.status(steam)
  if (st.total < 3) throw new Error('恢复后统计不对：' + st.total)
  return r.restored + ' 个文件'
})

/* ---------------- key.vdf / hosts ---------------- */
const { parseKeyVdf } = require('../electron/core/zipRepo')
const hosts = require('../electron/core/hosts')

check('key.vdf 解析', () => {
  const vdf = `"Test"
{
	"123456"
	{
		"DecryptionKey"		"${'b'.repeat(64)}"
	}
}`
  const keys = parseKeyVdf(vdf)
  if (keys['123456'] !== 'b'.repeat(64)) throw new Error('解析失败')
  return '1 个 depot'
})

check('hosts 状态（只读检查）', () => {
  const st = hosts.status()
  if (typeof st.enabled !== 'boolean') throw new Error('返回值异常')
  return `启用=${st.enabled} 可写=${st.writable} 域名=${st.domains}`
})

console.log(`\n共 9 项，失败 ${failed} 项`)
process.exit(failed ? 1 : 0)
