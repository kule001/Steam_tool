'use strict'
/**
 * 修复 DLC 入库：先确保主游戏脚本在位，再按新逻辑（复用主游戏脚本）重写所有 DLC。
 *
 * 为什么需要：纯授权型 DLC（steamcmd 查不到自己的 depot）的内容其实在主游戏的 depot 里，
 * 所以 DLC 的脚本必须复用主游戏那份；但内核是按「脚本里第一个 addappid() 声明的 app」
 * 来归属 depot 的，所以复用时第一行要是 `addappid(<主游戏>)`，落盘名则用 <dlcId>.lua。
 */
const fs = require('node:fs')
const path = require('node:path')
const library = require('../electron/core/library')
const synthLua = require('../electron/core/synthLua')
const dlc = require('../electron/core/dlc')

const REAL = process.argv[2] || 'D:/steam'

;(async () => {
  const luaDir = library.luaDirOf(REAL)
  const idx = library.readIndex()
  const dlcs = Object.values(idx.items || {}).filter((i) => i.isDlc && i.parentAppId)

  // ① 按 parent 分组
  const byParent = new Map()
  for (const d of dlcs) {
    const p = String(d.parentAppId)
    if (!byParent.has(p)) byParent.set(p, [])
    byParent.get(p).push(String(d.appId))
  }

  for (const [parent, ids] of byParent) {
    // ② 确保主游戏脚本在位
    const parentFile = path.join(luaDir, parent + '.lua')
    if (!fs.existsSync(parentFile)) {
      try {
        const synth = await synthLua.build(parent)
        library.importLuaText(synth.text, parent + '.lua', REAL)
        console.log('  已重新生成主游戏脚本: ' + parent + '.lua（depot ' + synth.depots.length + ' · 清单 ' + synth.gids + ' · 密钥 ' + synth.withKeys + '）')
      } catch (e) {
        console.log('  ✗ 主游戏 ' + parent + ' 无法生成脚本：' + e.message)
      }
    }

    // ③ 重写这些 DLC
    const r = await dlc.install(parent, { steamPath: REAL, ids })
    for (const id of ids) {
      const f = path.join(luaDir, id + '.lua')
      const body = fs.existsSync(f)
        ? fs.readFileSync(f, 'utf8').split('\n').filter((l) => l.trim() && !l.startsWith('--'))
        : []
      console.log('  DLC ' + id + ' → ' + (body[0] || '(缺)') + '   depot行 ' + Math.max(0, body.length - 1))
    }
    if (r.failed.length) console.log('  失败: ' + JSON.stringify(r.failed))
  }
})()
