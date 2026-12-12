'use strict'
/**
 * 本地库索引：把 <Steam>/config/lua 下的脚本扫描成可管理的条目
 * 索引文件：%APPDATA%/SteamVault/library.json
 */
const fs = require('node:fs')
const path = require('node:path')
const { dataDir, readJson, writeJson, log, isInside, writeFileSafe } = require('./util')
const luaCore = require('./lua')
const stfile = require('./stfile')
const manifestRec = require('./manifestRec')

function indexPath() {
  return path.join(dataDir(), 'library.json')
}

function readIndex() {
  const raw = readJson(indexPath(), null)
  if (!raw || typeof raw !== 'object' || !raw.items) return { version: 1, items: {}, updatedAt: 0 }
  return raw
}

function writeIndex(idx) {
  idx.updatedAt = Date.now()
  try {
    writeJson(indexPath(), idx)
  } catch (e) {
    // 索引只是缓存：写不进去不能让整个库功能挂掉（lua 文件才是唯一真实数据）
    log('warn', '写入库索引失败（不影响已写入的 lua）：' + e.message)
  }
}

function luaDirOf(steamPath) {
  return path.join(steamPath, 'config', 'lua')
}

function listLuaFiles(luaDir) {
  try {
    return fs
      .readdirSync(luaDir, { withFileTypes: true })
      .filter((d) => d.isFile() && /\.(lua|st)$/i.test(d.name))
      .map((d) => d.name)
  } catch (_) {
    return []
  }
}

function buildItem(appId, parsed, fileName, filePath, prev) {
  const entry = luaCore.toEntry(parsed, { name: (prev && prev.name) || '' })
  let size = 0
  let mtime = Date.now()
  try {
    const st = fs.statSync(filePath)
    size = st.size
    mtime = st.mtimeMs
  } catch (_) {}
  return Object.assign({}, prev || {}, {
    appId,
    name: (prev && prev.name) || '',
    installed: true,
    fileName,
    filePath,
    sizeBytes: size,
    updatedAt: mtime,
    createdAt: (prev && prev.createdAt) || Date.now(),
    depotCount: parsed.counts.all,
    keyCount: parsed.counts.key,
    manifestCount: parsed.counts.manifest,
    tokenCount: parsed.counts.token,
    hasTicket: parsed.counts.ticket > 0,
    extraAppIds: luaCore.extraAppIds(parsed),
    entry,
    note: (prev && prev.note) || '',
    tags: (prev && prev.tags) || [],
    source: (prev && prev.source) || 'local',
    type: (prev && prev.type) || '',
    cover: (prev && prev.cover) || '',
  })
}

/** 扫描 lua 目录并与索引合并 */
function syncLibrary(steamPath) {
  const luaDir = luaDirOf(steamPath)
  const idx = readIndex()
  const files = listLuaFiles(luaDir)
  const present = new Set()
  const warnings = []
  const helpers = []

  // 按 appid 分组，优先使用 <appid>.lua 命名的文件
  const best = new Map()
  for (const name of files) {
    const full = path.join(luaDir, name)
    let text = ''
    try {
      const buf = fs.readFileSync(full)
      if (buf.includes(0)) {
        // SteamTools 的 .st 是 XOR+zlib 二进制，必须先解码
        try {
          text = stfile.decode(buf).text
        } catch (e) {
          warnings.push(`${name}：二进制文件无法解码（${e.message}）`)
          continue
        }
      } else {
        text = buf.toString('utf8')
      }
    } catch (e) {
      warnings.push(`${name}：读取失败 ${e.message}`)
      continue
    }
    const parsed = luaCore.parseLua(text, name)
    if (!parsed.appId) {
      // 辅助脚本（如 OpenSteamTool 的 manifest.lua，只定义 function、不含 addappid）
      // 本来就不是条目，静默跳过，不打扰用户
      const isHelper = /(^|\n)\s*(local\s+)?function\s+[A-Za-z_]/.test(text) || /\bfunction\s+[A-Za-z_][\w.]*\s*\(/.test(text)
      const looksLikeEntry = /^\d{1,20}\.(lua|st)$/i.test(name)
      if (isHelper || !looksLikeEntry) {
        helpers.push(name)
      } else {
        warnings.push(`${name}：未能识别主 AppID`)
      }
      continue
    }
    const prev = best.get(parsed.appId)
    const isNamed = new RegExp('^' + parsed.appId + '\\.lua$', 'i').test(name)
    if (!prev || (isNamed && !new RegExp('^' + parsed.appId + '\\.lua$', 'i').test(prev.fileName))) {
      best.set(parsed.appId, { parsed, fileName: name, filePath: full })
    }
    present.add(parsed.appId)
    // 一份脚本可以声明**多个** app（DLC 复用主游戏脚本时，末尾会补一条 addappid(<dlcId>)），
    // 每一个声明到的 app 都算「已入库」，否则 DLC 会被判成未入库。
    for (const id of parsed.mainAppIds || []) present.add(id)
  }

  for (const [appId, info] of best) {
    idx.items[appId] = buildItem(appId, info.parsed, info.fileName, info.filePath, idx.items[appId])
  }

  for (const appId of Object.keys(idx.items)) {
    if (!present.has(appId)) {
      idx.items[appId].installed = false
    }
  }

  writeIndex(idx)
  if (warnings.length) log('warn', '扫描提示：' + warnings.join('；'))

  if (helpers.length) log('info', '跳过辅助脚本：' + helpers.join('、'))
  return { items: listItems(idx), warnings, helpers }
}

function listItems(idx) {
  const src = idx || readIndex()
  return Object.values(src.items).sort((a, b) => {
    if (a.installed !== b.installed) return a.installed ? -1 : 1
    return (b.updatedAt || 0) - (a.updatedAt || 0)
  })
}

function getItem(appId) {
  const idx = readIndex()
  return idx.items[String(appId)] || null
}

function updateItem(appId, patch) {
  const idx = readIndex()
  const id = String(appId)
  if (!idx.items[id]) throw new Error('库中不存在 AppID ' + id)
  idx.items[id] = Object.assign({}, idx.items[id], patch, { appId: id })
  writeIndex(idx)
  return idx.items[id]
}

/**
 * 写入（或覆盖）一个条目的 lua 文件
 */
function saveEntry(entry, steamPath, options = {}) {
  const luaDir = luaDirOf(steamPath)
  const check = luaCore.validateEntry(entry)
  if (check.errors.length) throw new Error(check.errors.join('；'))
  const appId = luaCore.toId(entry.appId)
  if (!appId) throw new Error('主 AppID 无效')

  const fileName = options.fileName || `${appId}.lua`
  const target = path.join(luaDir, fileName)
  if (!isInside(luaDir, target)) throw new Error('目标路径越界')

  fs.mkdirSync(luaDir, { recursive: true })

  // 覆盖前把旧文件留一份副本
  if (fs.existsSync(target)) {
    const bakDir = path.join(dataDir(), 'file-backup')
    fs.mkdirSync(bakDir, { recursive: true })
    const bak = path.join(bakDir, `${appId}.${Date.now()}.lua`)
    try {
      fs.copyFileSync(target, bak)
    } catch (_) {}
  }

  const text = luaCore.generateLua(entry)
  writeFileSafe(target, text, 'utf8')
  log('info', `已写入 ${target}（${Buffer.byteLength(text, 'utf8')} 字节）`)

  const parsed = luaCore.parseLua(text, fileName)
  const idx = readIndex()
  idx.items[appId] = buildItem(appId, parsed, fileName, target, Object.assign({}, idx.items[appId], {
    name: entry.name || (idx.items[appId] && idx.items[appId].name) || '',
    source: entry.source || (idx.items[appId] && idx.items[appId].source) || 'steamvault',
    note: entry.note !== undefined ? entry.note : (idx.items[appId] && idx.items[appId].note) || '',
  }))
  writeIndex(idx)

  return { item: idx.items[appId], filePath: target, text, warnings: check.warnings }
}

/** 删除单个 lua 文件（保留索引，便于一键恢复） */
function deleteEntry(appId, steamPath, options = {}) {
  const luaDir = luaDirOf(steamPath)
  const idx = readIndex()
  const id = String(appId)
  const item = idx.items[id]
  if (!item) throw new Error('库中不存在 AppID ' + id)

  // 先按 lua 推导 + 历史记录清掉 depotcache 里的 manifest，再删脚本
  let manifestCleanup = { removed: 0, files: [] }
  try {
    manifestCleanup = manifestRec.cleanup(id, steamPath)
  } catch (e) {
    log('warn', `清理 ${id} 的 manifest 失败：${e.message}`)
  }

  const removed = []
  const candidates = [item.fileName, `${id}.lua`, `${id}.st`].filter(Boolean)
  for (const name of new Set(candidates)) {
    const full = path.join(luaDir, name)
    if (!isInside(luaDir, full)) continue
    if (fs.existsSync(full)) {
      fs.unlinkSync(full)
      removed.push(name)
      log('warn', `已删除 ${full}`)
    }
  }

  if (options.forget) delete idx.items[id]
  else idx.items[id] = Object.assign({}, item, { installed: false, filePath: '' })
  writeIndex(idx)

  return {
    removed,
    manifests: manifestCleanup.removed,
    manifestFiles: manifestCleanup.files,
    item: options.forget ? null : idx.items[id],
  }
}

/** 直接把一个 lua 文本导入到目录（不经过结构化编辑） */
/**
 * 导入一段 lua 文本。
 *
 * @param {string} text        lua 内容
 * @param {string} fileName    逻辑文件名（用于解析出错信息）
 * @param {string} steamPath
 * @param {object} [opts]
 * @param {string} [opts.targetName]  落盘文件名（默认按内容里第一个 addappid() 命名）
 * @param {string} [opts.entryAppId]  库条目要挂到哪个 appId 下（默认按内容里的声明）。
 *        DLC 复用主游戏脚本时，内容里声明的是**主游戏**，但这条记录要挂在 **DLC** 名下，
 *        否则会把主游戏的 index 条目覆盖掉。
 * @param {object} [opts.extra]        附加到条目的字段（name / isDlc / parentAppId …）
 */
function importLuaText(text, fileName, steamPath, opts) {
  const o = opts || {}
  const luaDir = luaDirOf(steamPath)
  const parsed = luaCore.parseLua(text, fileName)
  if (!parsed.appId) throw new Error(`${fileName}：未能识别主 AppID`)
  const entryAppId = o.entryAppId ? String(o.entryAppId) : String(parsed.appId)
  const finalName = o.targetName ? String(o.targetName) : `${parsed.appId}.lua`
  const target = path.join(luaDir, finalName)
  if (!isInside(luaDir, target)) throw new Error('目标路径越界')
  fs.mkdirSync(luaDir, { recursive: true })
  writeFileSafe(target, text, 'utf8')
  log('info', `导入 ${fileName} → ${target}`)

  const idx = readIndex()
  // 条目挂到 entryAppId 下；解析出来的 depot 等信息仍来自内容
  idx.items[entryAppId] = buildItem(
    entryAppId,
    Object.assign({}, parsed, { appId: entryAppId }),
    path.basename(target),
    target,
    Object.assign({}, idx.items[entryAppId], o.extra || {}, { source: 'import' })
  )
  writeIndex(idx)
  return { appId: entryAppId, item: idx.items[entryAppId], filePath: target, parsed }
}

/** 读取某条目当前的 lua 并解析（.st 会自动解码） */
function readEntryParsed(appId, steamPath) {
  const idx = readIndex()
  const item = idx.items[String(appId)]
  if (!item || !item.fileName) return null
  const full = path.join(luaDirOf(steamPath), item.fileName)
  try {
    const buf = fs.readFileSync(full)
    const text = buf.includes(0) ? stfile.decode(buf).text : buf.toString('utf8')
    return luaCore.parseLua(text, item.fileName)
  } catch (_) {
    return null
  }
}

module.exports = {
  indexPath,
  readIndex,
  writeIndex,
  luaDirOf,
  listLuaFiles,
  syncLibrary,
  listItems,
  getItem,
  updateItem,
  saveEntry,
  deleteEntry,
  importLuaText,
  readEntryParsed,
}
