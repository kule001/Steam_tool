'use strict'
/**
 * 从 Steam 客户端本地 appcache/appinfo.vdf 提取 AppID → 游戏名
 * 完全离线可用，用于商店接口不可达时兜底（实测可覆盖本机 90% 以上的入库条目）
 */
const fs = require('node:fs')
const path = require('node:path')

const cache = new Map() // file -> { mtime, size, names }

function parseNamesFromBuffer(buf) {
  const names = {}
  if (!buf || buf.length < 32) return names
  const magic = buf.readUInt32LE(0)
  // 0x07564429 / 0x07564428：带字符串表的 appinfo 版本
  if (magic !== 0x07564429 && magic !== 0x07564428) return names

  let strTabOff = 0
  try {
    strTabOff = Number(buf.readBigUInt64LE(8))
  } catch (_) {
    return names
  }
  if (!strTabOff || strTabOff >= buf.length) return names

  const table = buf.subarray(strTabOff).toString('latin1').split('\x00')
  const base = table.indexOf('appid') - 1
  if (base < 0) return names
  const nameIdx = table.indexOf('name') - base
  if (nameIdx <= 0) return names

  const u32 = (v) => {
    const b = Buffer.alloc(4)
    b.writeUInt32LE(v >>> 0)
    return b.toString('latin1')
  }
  const text = buf.toString('latin1')
  const re = new RegExp('\x02' + u32(1) + '([\\x00-\\xff]{4})', 'g')
  const nameRe = new RegExp('\x01' + u32(nameIdx) + '([^\\x00]{1,160})\\x00')

  let m
  while ((m = re.exec(text))) {
    const b0 = m[1].charCodeAt(0)
    const b1 = m[1].charCodeAt(1)
    const b2 = m[1].charCodeAt(2)
    const b3 = m[1].charCodeAt(3)
    const appid = b0 | (b1 << 8) | (b2 << 16) | ((b3 << 24) >>> 0)
    if (!appid || appid > 3e9) continue
    if (names[appid]) continue
    const win = text.slice(m.index, m.index + 4000)
    const nm = win.match(nameRe)
    if (!nm) continue
    const value = Buffer.from(nm[1], 'latin1').toString('utf8').trim()
    if (value) names[appid] = value
  }
  return names
}

/** 读取并缓存 appinfo 名称表 */
function getNames(steamPath) {
  const file = path.join(steamPath, 'appcache', 'appinfo.vdf')
  try {
    const st = fs.statSync(file)
    const hit = cache.get(file)
    if (hit && hit.mtime === st.mtimeMs && hit.size === st.size) return hit.names
    const names = parseNamesFromBuffer(fs.readFileSync(file))
    cache.set(file, { mtime: st.mtimeMs, size: st.size, names })
    return names
  } catch (_) {
    return {}
  }
}

module.exports = { getNames, parseNamesFromBuffer }
