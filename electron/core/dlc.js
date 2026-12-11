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

  const done = []
  const failed = []
  for (const dlcId of wanted) {
    try {
      let text = ''
      let keys = 0
      let manifests = 0
      try {
        const synth = await synthLua.build(dlcId)
        text = synth.text
        keys = synth.withKeys
        manifests = synth.gids
      } catch (e) {
        // 多数 DLC 没有自己的 depot（只是授权条目），退回最简脚本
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
