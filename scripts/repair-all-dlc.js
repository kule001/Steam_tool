'use strict'
/**
 * 最终修复：本体 + DLC 一次到位。
 *  ① 用本地拼装重建主游戏脚本（带**全部** depot；在线源那份常常只有 1 个 depot）
 *  ② 按新逻辑重写所有 DLC（自己的 depot 优先；纯授权型复用主游戏那份）
 *  ③ 扫 depot 归属冲突，必须为 0
 *
 * 用法：node scripts/repair-all-dlc.js [steamPath]
 */
const fs = require('node:fs')
const path = require('node:path')
const library = require('../electron/core/library')
const dlc = require('../electron/core/dlc')
const synthLua = require('../electron/core/synthLua')
const steamcmd = require('../electron/core/steamcmd')

const REAL = process.argv[2] || 'D:/steam'

/** 扫 depot 归属冲突：lua 里第一个 addappid 是「声明」，后面的 addappid(x,mode,key) 是「加 depot」 */
function scanConflicts() {
  const dir = library.luaDirOf(REAL)
  const owner = new Map()
  const conflicts = []
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.lua'))) {
    let t = ''
    try {
      t = fs.readFileSync(path.join(dir, f), 'utf8')
    } catch (_) {
      continue
    }
    const appM = t.match(/^\s*addappid\((\d+)\)\s*$/m)
    if (!appM) continue
    const app = appM[1]
    for (const m of t.matchAll(/addappid\((\d+)\s*,\s*\d+\s*,/g)) {
      const d = m[1]
      if (owner.has(d) && owner.get(d) !== app) conflicts.push(`depot ${d} ← ${owner.get(d)} / ${app} (${f})`)
      else owner.set(d, app)
    }
  }
  return { owner, conflicts }
}

;(async () => {
  const luaDir = library.luaDirOf(REAL)
  const idx = library.readIndex()

  const parents = new Set()
  for (const it of Object.values(idx.items || {})) {
    if (it.isDlc && it.parentAppId) parents.add(String(it.parentAppId))
  }
  console.log('涉及的主游戏:', [...parents].join(', ') || '(无)')

  for (const p of parents) {
    let info
    try {
      info = await steamcmd.appInfo(p)
    } catch (e) {
      console.log('  ✗ ' + p + ' 元数据查询失败：' + e.message)
      continue
    }
    const ids = info.dlcs || []
    if (!ids.length) continue

    // ① 重建主游戏脚本（完整 depot）
    try {
      const s = await synthLua.build(p)
      library.importLuaText(s.text, p + '.lua', REAL)
      console.log('  主游戏 ' + p + '.lua 重建（depot ' + s.depots.length + ' · 清单 ' + s.gids + ' · 密钥 ' + s.withKeys + '）')
    } catch (e) {
      console.log('  ✗ 主游戏 ' + p + ' 无法重建：' + e.message)
    }

    // ② DLC
    await dlc.install(p, { steamPath: REAL, ids })
    for (const id of ids) {
      const f = path.join(luaDir, id + '.lua')
      const body = fs.existsSync(f)
        ? fs.readFileSync(f, 'utf8').split('\n').filter((l) => l.trim() && !l.startsWith('--'))
        : []
      const it = library.getItem(id)
      console.log(
        '  DLC ' + id + ' → ' + (body[0] || '(缺)') +
        '  depot ' + body.filter((l) => /addappid\(\d+\s*,\s*\d+\s*,/.test(l)).length +
        '  库条目: ' + (it ? `isDlc=${it.isDlc} parent=${it.parentAppId}` : '(无)')
      )
    }
  }

  // ③ 冲突复查
  const { owner, conflicts } = scanConflicts()
  console.log('\ndepot 归属：' + owner.size + ' 个，冲突 ' + conflicts.length)
  conflicts.forEach((c) => console.log('  ⚠ ' + c))
})()
