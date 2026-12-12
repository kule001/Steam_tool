'use strict'
/**
 * DLC 入库：把某个游戏的全部 DLC 也写进库。
 *
 * DLC 列表来自 Steam 公开元数据（extended.listofdlc），
 * 每个 DLC 单独存一份 <dlcId>.lua，这样它在库里是独立条目（可单独删）。
 *
 * ★ 关键：DLC 的 depot 归主游戏所有。内核把 `addappid(depotId, ...)` 理解成
 *   「depot 归属到这个文件里 addappid 声明的那个 app」，所以
 *   - 写 `addappid(<dlcId>)` + `addappid(<主游戏depot>, ...)` = 把主游戏的 depot
 *     抢归给 DLC，**同一个 depot 被本体和多个 DLC 同时声明 → 归属冲突 → 内核崩 steamclient**；
 *   - 正确做法和入库页「DLC 自动转 parent」一致：**复用主游戏那份 lua**，
 *     文件里第一行是 `addappid(<主游戏>)`，depot 归属主游戏，不冲突，DLC 随主游戏解锁。
 *
 * 优先用 DLC 自己的 depot（部分 DLC 公开 appinfo 里就有自己的 depot，
 * 那时第一行是 `addappid(<dlcId>)`，归属同样正确）；拿不到才复用主游戏的 lua。
 */
const fs = require('node:fs')
const path = require('node:path')
const steamcmd = require('./steamcmd')
const synthLua = require('./synthLua')
const library = require('./library')
const { log } = require('./util')

/** 读 DLC 脚本模式设置（auto / separate / share），读不到按 auto */
function readDlcScriptMode() {
  try {
    const s = require('./settings').read()
    const m = s.dlcScriptMode
    return m === 'separate' || m === 'share' ? m : 'auto'
  } catch (_) {
    return 'auto'
  }
}

/** 读主游戏已生成的 lua 原文（找不到返回空串） */
function readParentLua(parentId, steamPath) {
  try {
    let fileName = ''
    try {
      const item = library.getItem(String(parentId))
      if (item && item.fileName) fileName = item.fileName
    } catch (_) {}
    const dir = library.luaDirOf(steamPath)
    const candidates = [fileName, `${parentId}.lua`].filter(Boolean)
    for (const f of candidates) {
      const p = path.join(dir, f)
      if (fs.existsSync(p)) {
        const text = fs.readFileSync(p, 'utf8')
        if (text.trim()) return text
      }
    }
  } catch (_) {}
  return ''
}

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
  // 主游戏的本地拼装**只做一次**（每个 DLC 都重拼一次会慢到不可用：5 个 DLC 要 15 分钟）
  let parentSynth = null
  try {
    parentSynth = await synthLua.build(id)
  } catch (e) {
    log('warn', `主游戏 ${id} 本地拼装失败：${e.message}`)
  }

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

      // 兜底：这个 DLC 没有自己的 depot（纯授权型，内容在主游戏的 depot 里）。
      //
      // ★ 'separate' 模式（默认，用户要求）：**本体 1 个 lua、每个 DLC 各自 1 个 lua，各写各的**。
      //   纯授权型 DLC 只写一行 addappid(<dlcId>) —— 它拿到授权，内容随主游戏一起下载；
      //   DLC 文件里**不重复主游戏的 depot**，所以：
      //     ① 三个文件彻底独立、可以单独删/单独改；
      //     ② 同一个 depot 只被主游戏声明一次 → **不会有 depot 归属冲突**。
      // ★ 'share' 模式：复用主游戏的 depot 行，内容最完整，
      //   但 DLC 文件里会重复主游戏的 depot（同一 depot 被多个文件声明）。
      let reusedParent = false
      if (!text) {
        // ★ 模式判定：
        //   auto（默认）—— 纯授权型 DLC 的 depot 物理上就住在主游戏里，
        //     拿不到自己的 depot id/gid/key → 只能带主游戏的 depot 行（share），
        //     否则它必然「无清单 无密钥」。有自己 depot 的 DLC 走上面的首选路径，本来就是独立的。
        //   separate —— 强制完全分开（纯授权型 DLC 会显示「无清单 无密钥」）。
        //   share     —— 强制复用主游戏的 depot 行。
        const mode = readDlcScriptMode()
        const useShare = mode === 'share' || mode === 'auto'
        if (useShare) {
          // 优先本地拼装主游戏：**在线源给的脚本可能只带 1 个 depot**，
          // 而 DLC 的内容分散在主游戏的多个 depot 里（实测 2077 有 4 个 depot 承载 5 个 DLC）。
          let parentLua = ''
          if (parentSynth && parentSynth.text && parentSynth.depots && parentSynth.depots.length) {
            parentLua = parentSynth.text
            log('info', `DLC ${dlcId} 使用本地拼装的主游戏 ${id}（depot ${parentSynth.depots.length} · 清单 ${parentSynth.gids}）`)
          }
          if (!parentLua) parentLua = readParentLua(id, steamPath)
          if (parentLua) {
            // 末尾补一条 addappid(<dlcId>)：内核把每条 addappid 都当成「声明一个 app」，
            // 这一句让 DLC 自己也拿到授权；depot 归属仍归第一个声明（主游戏）。
            const decl = `addappid(${dlcId})`
            if (!new RegExp(`^\\s*${decl}\\s*$`, 'm').test(parentLua)) {
              parentLua = parentLua.replace(/\s*$/, '') + '\n' + decl + '\n'
            }
            text = parentLua
            reusedParent = true
            keys = (parentLua.match(/addappid\(\d+\s*,\s*\d+\s*,/g) || []).length
            manifests = (parentLua.match(/setManifestid\(/g) || []).length
            log('info', `DLC ${dlcId} 复用主游戏 ${id} 的 lua（depot ${keys} · 清单 ${manifests}）并声明自身`)
          } else {
            text = `addappid(${dlcId})\n`
            log('warn', `DLC ${dlcId} 没有自己的 depot，且主游戏 ${id} 也没有入库脚本`)
          }
        } else {
          // separate：只声明 DLC 自己，内容随主游戏下载
          text = `addappid(${dlcId})\n`
          log('info', `DLC ${dlcId} 没有独立 depot（内容随主游戏 ${id} 下载），脚本只写授权声明`)
        }
      }
      // reusedParent 时内容里的 appId 是主游戏，必须显式指定落盘名与条目 appId，
      // 否则会覆盖主游戏的脚本和库条目。
      library.importLuaText(text, `${dlcId}.lua`, steamPath, {
        targetName: `${dlcId}.lua`,
        entryAppId: String(dlcId),
        extra: { name: '', isDlc: true, parentAppId: String(id) },
      })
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
