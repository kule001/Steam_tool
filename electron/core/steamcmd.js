'use strict'
/**
 * depot / 应用元数据来源：api.steamcmd.net（比商店 appdetails 更稳，且带 depot 体积）
 */
const { getJson, getText } = require('./net')
const { log } = require('./util')

const BASE = 'https://api.steamcmd.net/v1/info/'

function num(v) {
  const n = Number(v)
  return Number.isFinite(n) ? n : 0
}

/**
 * @returns {{ appId:string, name:string, type:string, oslist:string,
 *             depots:Array<{id:string,name:string,size:number,maxSize:number,gid:string,public:boolean}> }}
 */
async function appInfo(appId) {
  const id = String(appId || '').trim()
  if (!/^\d{1,20}$/.test(id)) throw new Error('AppID 必须是纯数字')

  const res = await getJson(BASE + id, { timeout: 15000 })
  if (res.status === 404) throw new Error('steamcmd.net 没有这个 AppID')
  if (res.status !== 200) throw new Error('steamcmd.net HTTP ' + res.status)

  const data = res.json && res.json.data
  if (!data) throw new Error('steamcmd.net 返回结构异常')
  const root = data[id] || Object.values(data)[0]
  if (!root) throw new Error('steamcmd.net 没有这个 AppID')

  const common = root.common || {}
  const depots = []
  for (const [depotId, v] of Object.entries(root.depots || {})) {
    // baselanguages / branches / hasdepotsindlc 这类是元数据字段，不是 depot
    if (!/^\d{1,20}$/.test(depotId)) continue
    if (String(depotId) === id) {
      // 「主 appid 不是 depot」这条规则只对本体成立。
      // DLC 的内容 depot **id 恰好等于它自己的 appid**（depot 条目里带 dlcappid /
      // config.optionaldlc 标记），把它当占位过滤掉，就等于把 DLC 的内容 depot 整个丢了
      // —— 表现为 DLC 能入库但游戏里没有内容。
      // 本体的同 id 条目通常是空占位（没有 manifests），用有没有 manifest 区分。
      const isDlcContentDepot = v && (v.dlcappid || (v.config && v.config.optionaldlc))
      const hasManifest = v && v.manifests && Object.keys(v.manifests).length > 0
      if (!isDlcContentDepot && !hasManifest) continue
    }
    const pub = (v && v.manifests && (v.manifests.public || Object.values(v.manifests)[0])) || {}
    depots.push({
      id: String(depotId),
      name: v && v.name ? String(v.name) : '',
      size: num(pub.size),
      maxSize: num(v && v.maxsize),
      gid: pub.gid ? String(pub.gid) : '',
      // DLC 的内容 depot 在 appinfo 里挂在**主游戏**下面（条目带 dlcappid 标记）。
      // 它只能归属那个 DLC 自己，写进本体的脚本会造成 depot 归属冲突（内核崩 steamclient）。
      isDlc: !!(v && (v.dlcappid || (v.config && v.config.optionaldlc))),
      public: !(v && v.encrypted === false ? false : true),
    })
  }
  depots.sort((a, b) => num(a.id) - num(b.id))

  // DLC：extended.listofdlc 是逗号分隔的 appid 列表
  const dlcs = []
  const listOfDlc = root.extended && root.extended.listofdlc
  if (listOfDlc) {
    for (const part of String(listOfDlc).split(/[,\s]+/)) {
      if (/^\d{1,20}$/.test(part)) dlcs.push(part)
    }
  }

  // 官方本地化名称（schinese 优先），中文名就来自这里
  const loc = (common.name_localized && typeof common.name_localized === 'object') ? common.name_localized : {}
  const nameZh = loc.schinese || loc.schinese_ ? loc.schinese : ''

  return {
    appId: id,
    name: common.name ? String(common.name) : '',
    nameZh: nameZh || '',
    type: common.type ? String(common.type) : '',
    // DLC 的 depot 归主游戏所有，单独拼装必然没有清单 —— 要靠 parent 入库
    parent: common.parent
      ? String(common.parent)
      : root.extended && root.extended.dlcforappid
        ? String(root.extended.dlcforappid)
        : '',
    oslist: common.oslist ? String(common.oslist) : '',
    depots,
    dlcs,
    totalSize: depots.reduce((s, d) => s + (d.size || d.maxSize || 0), 0),
  }
}

/** 批量取 DLC 的名称（每个 DLC 一次轻量查询） */
async function dlcDetails(dlcIds) {
  const out = []
  for (const id of dlcIds || []) {
    try {
      const info = await appInfo(id)
      out.push({
        appId: info.appId,
        name: info.name,
        nameZh: info.nameZh,
        type: info.type,
        depots: info.depots.length,
        size: info.totalSize,
      })
    } catch (_) {
      out.push({ appId: id, name: '', nameZh: '', type: '', depots: 0, size: 0 })
    }
  }
  return out
}

/** 只取名字，失败返回空串（用于补齐缺失标题） */
async function nameOf(appId) {
  try {
    const info = await appInfo(appId)
    return info.name || ''
  } catch (e) {
    log('warn', `steamcmd.net 取名失败 ${appId}：${e.message}`)
    return ''
  }
}

/** 探测可用性（设置页显示状态用） */
async function ping() {
  const started = Date.now()
  const res = await getText(BASE + '400', { timeout: 10000 })
  return { ok: res.status === 200, ms: Date.now() - started, status: res.status }
}

module.exports = { appInfo, dlcDetails, nameOf, ping }
