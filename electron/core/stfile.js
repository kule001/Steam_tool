'use strict'
/**
 * SteamTools .st 脚本解码
 *
 * .st 不是文本，是「XOR + zlib」的二进制格式：
 *   [0..12)  header: uint32 xorKey, uint32 size, uint32 verify
 *   [12..)   加密数据：每个字节 ^ (xorKey ^ 0xFFFEA4C8 & 0xFF)
 *   解压后前 512 字节是 SteamTools 自己的头，之后才是 Lua 文本
 *
 * 参考实现：Fluent-Install 的 STConverter（Python）
 */
const zlib = require('node:zlib')

const HEADER = 12
const XOR_MASK = 0xFFFEA4C8
const LUA_OFFSET = 512

function looksLikeLua(text) {
  return /addappid\s*\(/i.test(text) || /setManifestid\s*\(/i.test(text)
}

/** 快速判断一段 Buffer 是否可能是 .st（而不是普通 lua 文本） */
function isStBuffer(buf) {
  if (!Buffer.isBuffer(buf) || buf.length <= HEADER + 4) return false
  if (!buf.includes(0)) return false
  const size = buf.readUInt32LE(4)
  if (!size || HEADER + size > buf.length) return false
  return true
}

/**
 * 解码 .st -> { text, meta }
 * 失败会抛错，调用方自行降级处理。
 */
function decode(buf) {
  if (!Buffer.isBuffer(buf)) throw new Error('.st 内容不是 Buffer')
  if (buf.length < HEADER + 8) throw new Error('.st 文件过短（' + buf.length + ' 字节）')

  const rawKey = buf.readUInt32LE(0)
  const size = buf.readUInt32LE(4)
  const verify = buf.readUInt32LE(8)

  const key = (rawKey ^ XOR_MASK) & 0xff
  const end = HEADER + size
  if (size <= 0 || end > buf.length) {
    throw new Error(`.st 声明的长度 ${size} 超出文件大小 ${buf.length - HEADER}`)
  }

  const data = Buffer.from(buf.subarray(HEADER, end))
  for (let i = 0; i < data.length; i += 1) data[i] ^= key

  let plain = null
  try {
    plain = zlib.inflateSync(data)
  } catch (_) {
    try {
      plain = zlib.inflateRawSync(data)
    } catch (e2) {
      throw new Error('.st 解压失败：' + e2.message)
    }
  }

  const body = plain.length > LUA_OFFSET ? plain.subarray(LUA_OFFSET) : plain
  let text = body.toString('utf8')
  if (!looksLikeLua(text)) {
    const whole = plain.toString('utf8')
    if (looksLikeLua(whole)) text = whole
    else throw new Error('.st 解码成功但内容里没有 addappid/setManifestid')
  }

  return { text, meta: { key, size, verify, rawBytes: buf.length, plainBytes: plain.length } }
}

/** 文本或 Buffer 统一入口：.st 自动解码，普通文本原样返回 */
function readScript(input) {
  if (Buffer.isBuffer(input)) {
    if (isStBuffer(input)) return decode(input).text
    return input.toString('utf8')
  }
  return String(input == null ? '' : input)
}

module.exports = { decode, isStBuffer, readScript, looksLikeLua }
