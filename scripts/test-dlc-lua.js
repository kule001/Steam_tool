'use strict'
/**
 * 端到端验证 DLC 入库生成的 lua：
 * 造一个临时 Steam 目录 → 放入本体已生成的 lua → 调 dlc.install → 检查 DLC 的 lua 内容。
 * 只写临时目录，不碰真实 Steam。
 */
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const library = require('../electron/core/library')
const dlc = require('../electron/core/dlc')
const steamcmd = require('../electron/core/steamcmd')

const REAL_STEAM = 'D:/steam'

;(async () => {
  const idx = library.readIndex()
  const items = Object.values(idx.items || {}).filter((i) => i.appId && !i.isDlc)
  console.log('库里条目数:', items.length)

  let found = null
  for (const it of items.slice(0, 60)) {
    const id = String(it.appId)
    try {
      const info = await steamcmd.appInfo(id)
      const dlcs = info.dlcs || []
      if (dlcs.length) {
        found = { id, dlcs: dlcs.slice(0, 2), file: it.fileName }
        break
      }
    } catch (e) {
      /* 跳过查不到的 */
    }
  }
  if (!found) {
    console.log('前 60 个条目都没查到 DLC 列表')
    return
  }
  console.log('选中本体:', found.id, '| DLC:', found.dlcs.join(', '))

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sv-steam-'))
  fs.mkdirSync(path.join(tmp, 'config', 'lua'), { recursive: true })
  const src = path.join(REAL_STEAM, 'config', 'lua', found.file)
  if (!fs.existsSync(src)) {
    console.log('本体 lua 不在 Steam 目录:', src)
    return
  }
  fs.copyFileSync(src, path.join(tmp, 'config', 'lua', found.file))

  const r = await dlc.install(found.id, { steamPath: tmp, ids: found.dlcs })
  console.log('install 结果: 成功', r.done.length, '失败', r.failed.length)

  for (const id of found.dlcs) {
    const p = path.join(tmp, 'config', 'lua', id + '.lua')
    console.log('--- ' + id + '.lua ---')
    console.log(fs.existsSync(p) ? fs.readFileSync(p, 'utf8').trim() : '(未生成)')
  }
})()
