'use strict'
/**
 * DLC 入库：把某个游戏的全部 DLC 也写进库。
 *
 * DLC 列表来自 Steam 公开元数据（extended.listofdlc），
 * 每个 DLC 用与主游戏相同的思路生成脚本：
 *   depot + 清单 GID（steamcmd） + 密钥（密钥库）
 * 每个 DLC 单独存一份 <dlcId>.lua，这样它在库里是独立条目（可单独删）。
 */
const steamcmd = require('./steamcmd')
const synthLua = require('./synthLua')
const library = require('./library')
const { log } = require('./util')

/** 用给定的 depot 列表拼一份 lua（格式与 synthLua 一致） */
function buildLua(appId, depots) {
  const lines = [`addappid(${appId})`]
  for (const d of depots) {
    const id = String(d.id)
    if (id === String(appId)) continue
    if (d.keyText) lines.push(`addappid(${id}, 0, "${d.keyText}")`)
    if (d.gid) lines.push(`setManifestid(${id}, "${d.gid}")`)
  }
  return lines.join('\n') + '\n'
}

/**
 * 扫一遍 Steam 的 config/lua，算出「每个 depot 归属于哪个 app」。
 *
 * 为什么需要：内核把 addappid(depotId, ...) 理解成「把 depot 归属到这个文件声明的 appid」。
 * 同一个 depot 被两个 app 同时声明就会造成归属冲突，内核构建 depot 依赖时会把
 * steamclient 直接干崩（表现是 Steam 起不来，日志里 pipe 写入失败）。
 * 写新脚本前先查一遍，别制造这种冲突。
 */
function collectDepotOwners(steamPath) {
  const owners = new Map()
  try {
    const dir = library.luaDirOf(steamPath)
    const files = require('node:fs').readdirSync(dir).filter((f) => /\.lua$/i.test(f))
    for (const f of files) {
      let text = ''
      try {
        text = require('node:fs').readFileSync(require('node:path').join(dir, f), 'utf8')
      } catch (_) {
        continue
      }
      const appM = text.match(/^\s*addappid\((\d+)\)\s*$/m)
      if (!appM) continue
      const app = appM[1]
      for (const m of text.matchAll(/addappid\((\d+)\s*,\s*\d+\s*,/g)) {
        const depot = m[1]
        if (!owners.has(depot)) owners.set(depot, app)
        else if (owners.get(depot) !== app) owners.set(depot, 'CONFLICT')
      }
    }
  } catch (_) {}
  return owners
}

/** 取某游戏的 DLC 清单（含名称） */
async function list(appId) {
  const id = String(appId || '').trim()
  if (!/^\d{1,20}$/.test(id)) throw new Error('AppID 必须是纯数字')
  const info = await steamcmd.appInfo(id)
  const ids = info.dlcs || []
  if (!ids.length) return { appId: id, name: info.name, nameZh: info.nameZh, dlcs: [] }
  const details = await steamcmd.dlcDetails(ids)
  return { appId: id, name: info.name, nameZh: info.nameZh, dlcs: details }
}

/**
 * 把 DLC 一起入库
 * @param {string} appId 主游戏
 * @param {{steamPath:string, ids?:string[]}} opts
 */
async function install(appId, opts = {}) {
  const steamPath = opts.steamPath
  if (!steamPath) throw new Error('未找到 Steam 安装目录')
  const id = String(appId || '').trim()

  const meta = await list(id)
  const wanted = (opts.ids && opts.ids.length ? opts.ids.map(String) : meta.dlcs.map((d) => d.appId))

  // DLC 的内容 depot **id 就等于它自己的 appid**（steamcmd 的 depots 里带 dlcappid /
  // config.optionaldlc 标记），所以 synthLua.build(dlcId) 现在能直接拿到 depot + 清单 gid。
  //
  // ⚠️ 绝不能把「主游戏的 depot」写进 DLC 的脚本：
  // 内核把 addappid(X, ...) 理解成「把 depot X 归属到这个文件声明的 appid」，
  // 同一个 depot 同时挂在本体和多个 DLC 上会造成归属冲突，
  // 内核构建 depot 依赖时会直接把 steamclient 干崩（Steam 起不来，pipe 写入失败）。
  // 所以 DLC 拿不到自己的 depot 时，只能退化成 addappid(dlcId)（只有授权条目、没有内容 depot）。
  const done = []
  const failed = []
  // 写之前先查 depot 归属，避免制造冲突把 Steam 干崩
  const owners = collectDepotOwners(steamPath)
  for (const dlcId of wanted) {
    try {
      let text = ''
      let keys = 0
      let manifests = 0

      // 首选：DLC 自己的 depot
      try {
        const synth = await synthLua.build(dlcId)
        if (synth.text) {
          // 逐个 depot 校验归属：DLC 自己的 depot（id == dlcId）安全；
          // 别人的 depot 会造成归属冲突，必须剔除。
          if (synth.depots && synth.depots.length) {
            const conflict = synth.depots.filter(
              (d) => String(d.id) !== String(dlcId) && owners.has(String(d.id))
            )
            if (conflict.length) {
              log(
                'warn',
                `DLC ${dlcId} 的 depot ${conflict.map((d) => d.id).join(',')} 已属于别的 app，跳过以免冲突`
              )
              const filtered = synth.depots.filter(
                (d) => String(d.id) === String(dlcId) || !owners.has(String(d.id))
              )
              if (filtered.length !== synth.depots.length) {
                text = buildLua(dlcId, filtered)
                keys = filtered.filter((d) => d.keyText).length
                manifests = filtered.filter((d) => d.gid).length
              }
            }
          }
          if (!text) {
            text = synth.text
            keys = synth.withKeys
            manifests = synth.gids
          }
        }
      } catch (e) {
        log('warn', `DLC ${dlcId} 没有可用 depot：${e.message}`)
      }

      // 兜底：只有授权条目，没有内容 depot
      if (!text) {
        text = `addappid(${dlcId})\n`
      }
      library.importLuaText(text, `${dlcId}.lua`, steamPath)
      const detail = meta.dlcs.find((d) => d.appId === dlcId) || {}
      const name = detail.nameZh || detail.name || ''
      if (name) {
        try {
          library.updateItem(dlcId, { name, isDlc: true, parentAppId: id })
        } catch (_) {}
      }
      done.push({
        appId: dlcId,
        name: detail.name || '',
        nameZh: detail.nameZh || '',
        keys,
        manifests,
      })
    } catch (e) {
      failed.push({ appId: dlcId, error: e.message })
    }
  }

  log('info', `DLC 入库：${id} → 成功 ${done.length} 个，失败 ${failed.length} 个`)
  return { appId: id, total: wanted.length, done, failed }
}

module.exports = { list, install }
