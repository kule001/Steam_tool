'use strict'
/**
 * 本地拼装 lua：不依赖任何清单仓库，直接用 Steam 公开元数据生成入库脚本。
 *
 * 数据来源：api.steamcmd.net（Steam 的 appinfo/PICS 镜像）
 *   - 主 AppID
 *   - 每个 depot 的 public manifest GID（→ setManifestid）
 *   - depot 体积（用于界面展示/判断是否加密）
 *
 * 拼不出来的部分：depot 的 AES 解密密钥。密钥不在公开元数据里，
 * 只能来自清单仓库或你本地已有的 lua，所以这类脚本「结构完整但没有 key」。
 */
const { appInfo } = require('./steamcmd')
const { log } = require('./util')
const keyDb = require('./keyDb')

/**
 * @param {string} appId
 * @param {{keys?: Record<string,string>, name?: string, useKeyDb?: boolean}} [opts]
 * @returns {Promise<{text, appId, name, depots, gids, withKeys, totalSize, keySource}>}
 */
async function build(appId, opts = {}) {
  const id = String(appId || '').trim()
  if (!/^\d{1,20}$/.test(id)) throw new Error('AppID 必须是纯数字')

  const info = await appInfo(id)
  const keys = Object.assign({}, opts.keys || {})
  let keySource = '无'

  // 密钥库补齐：清单仓库没收录的新游，就靠这里拿 depot 密钥
  if (opts.useKeyDb !== false) {
    try {
      const r = await keyDb.ensure(info.depots.map((d) => d.id))
      keySource = r.refreshed ? '密钥库（刚刚更新）' : '密钥库（本地缓存）'
      for (const d of info.depots) {
        if (!keys[d.id]) {
          const k = keyDb.get(d.id)
          if (k) keys[d.id] = k
        }
      }
    } catch (e) {
      log('warn', '密钥库不可用：' + e.message)
      keySource = '密钥库不可用'
    }
  }

  const lines = [`addappid(${id})`]
  let gids = 0
  let withKeys = 0

  const depots = []
  for (const d of info.depots) {
    // 属于**别的** DLC 的 depot 不能写进来：它归那个 DLC，
    // 写进本体脚本会让同一个 depot 被两个 app 声明 → 内核崩 steamclient
    if (d.isDlc && String(d.id) !== String(id)) continue
    const key = keys[d.id] || ''
    depots.push({ id: d.id, gid: d.gid, size: d.size || d.maxSize || 0, key: !!key, keyText: key || '' })
    if (key) {
      lines.push(`addappid(${d.id}, 0, "${key}")`)
      withKeys += 1
    } else if (opts.lenient) {
      // 宽松模式：没密钥也把 depot 写上（Steam 会尝试拉取，失败也只是这部分拿不到）
      lines.push(`addappid(${d.id})`)
    }
    if (d.gid) {
      lines.push(`setManifestid(${d.id}, "${d.gid}")`)
      gids += 1
    }
  }

  if (!gids && !withKeys && !opts.lenient) {
    throw new Error(`steamcmd 没有给出 ${id} 的可用 depot 清单信息，无法拼装`)
  }

  // 宽松模式也要有「这个 AppID 真实存在」的证据（名字或至少一个 depot），
  // 否则纯数字瞎填（999999999）也会被当作游戏入库。
  if (opts.lenient && !gids && !withKeys && !info.name && !(info.depots || []).length) {
    throw new Error(`steamcmd 里查不到 ${id} 的任何记录，AppID 可能有误`)
  }

  const text =
    `-- SteamVault 本地拼装 · AppID ${id}${info.name ? ' · ' + info.name : ''}\n` +
    `-- depot 与清单来自 api.steamcmd.net；密钥来自${keySource}` +
    (gids || withKeys ? '' : '\n-- 注意：没有任何清单/密钥，Steam 可能无法下载内容（仅完成入库）') +
    '\n' +
    lines.join('\n') +
    '\n'

  log('info', `本地拼装 ${id}：depot ${depots.length} · 清单 ${gids} · 密钥 ${withKeys} · ${keySource}`)

  return {
    text,
    appId: id,
    name: info.name || '',
    depots,
    gids,
    withKeys,
    keySource,
    totalSize: info.totalSize || 0,
  }
}

/** 能从现有 lua 里抠出密钥（用于「拼装 + 补密钥」） */
function keysFromLua(parsed) {
  const out = {}
  for (const d of (parsed && parsed.depots) || []) {
    if (d.key && /^[0-9a-fA-F]{64}$/.test(d.key)) out[String(d.id)] = d.key.toLowerCase()
  }
  return out
}

module.exports = { build, keysFromLua }
