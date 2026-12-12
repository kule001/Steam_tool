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

  // DLC 自己没有 depot（steamcmd 对 DLC 返回的 depots 是空的，只有 branches），
  // 它的内容实际存放在「主游戏的 depot」里（license 归主游戏）。
  // 所以只写 addappid(dlcId) 的话，内核给 DLC 生成的 manifest 里 InstalledDepots 是空的，
  // Steam 能显示「已拥有」但游戏里拿不到 DLC 内容 —— 必须把主游戏的 depot + key 一起写上。
  let parentDepots = []
  try {
    const parentEntry = library.readEntryParsed(id, steamPath)
    parentDepots = ((parentEntry && parentEntry.depots) || []).filter((d) => d && d.id && d.key)
  } catch (_) {}

  const done = []
  const failed = []
  for (const dlcId of wanted) {
    try {
      let text = ''
      let keys = 0
      let manifests = 0

      if (parentDepots.length) {
        const lines = [`addappid(${dlcId})`]
        for (const d of parentDepots) {
          if (String(d.id) === String(dlcId)) continue
          lines.push(`addappid(${d.id}, 0, "${d.key}")`)
          keys += 1
          if (d.manifestGid) {
            lines.push(`setManifestid(${d.id}, "${d.manifestGid}")`)
            manifests += 1
          }
        }
        text = lines.join('\n') + '\n'
      }

      if (!text) {
        try {
          const synth = await synthLua.build(dlcId)
          text = synth.text
          keys = synth.withKeys
          manifests = synth.gids
        } catch (e) {
          // 多数 DLC 没有自己的 depot（只是授权条目），退回最简脚本
          text = `addappid(${dlcId})\n`
        }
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
