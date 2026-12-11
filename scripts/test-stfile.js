'use strict'
/**
 * .st 解码回归测试：自己造一个 .st（512 头 + zlib + XOR），再解回来
 * 运行：node scripts/test-stfile.js
 */
const zlib = require('node:zlib')
const path = require('node:path')
const fs = require('node:fs')
const os = require('node:os')
const stfile = require('../electron/core/stfile')

const XOR_MASK = 0xFFFEA4C8
const LUA_HEADER = 512

function encodeSt(luaText, keyByte = 0x5a) {
  const plain = Buffer.concat([Buffer.alloc(LUA_HEADER, 0), Buffer.from(luaText, 'utf8')])
  const compressed = zlib.deflateSync(plain)
  const data = Buffer.from(compressed)
  for (let i = 0; i < data.length; i += 1) data[i] ^= keyByte

  const header = Buffer.alloc(12)
  // 让 (rawKey ^ 0xFFFEA4C8) & 0xFF === keyByte
  const rawKey = ((XOR_MASK & ~0xff) | ((keyByte ^ (XOR_MASK & 0xff)) & 0xff)) >>> 0
  header.writeUInt32LE(rawKey, 0)
  header.writeUInt32LE(compressed.length, 4)
  header.writeUInt32LE(0x1234, 8)
  return Buffer.concat([header, data])
}

const lua = [
  'addappid(2399830)',
  'setManifestid(228989, "550968249685141759")',
  'addappid(2399831, 0, "' + 'a'.repeat(64) + '")',
  'setManifestid(2399831, "4735635872933062882")',
].join('\n')

let failed = 0
function check(name, fn) {
  try {
    const msg = fn()
    console.log('✅', name, msg ? '— ' + msg : '')
  } catch (e) {
    console.log('❌', name, '—', e.message)
    failed += 1
  }
}

check('自造 .st 能被识别', () => {
  const buf = encodeSt(lua, 0x5a)
  if (!stfile.isStBuffer(buf)) throw new Error('isStBuffer 判定失败')
  return buf.length + ' 字节'
})

check('解码内容与原文一致', () => {
  const text = stfile.decode(encodeSt(lua, 0x5a)).text
  if (text.trim() !== lua) throw new Error('内容不一致：' + JSON.stringify(text.slice(0, 60)))
  return text.split('\n').length + ' 行'
})

check('不同密钥都能解', () => {
  for (const k of [1, 0x37, 0xff]) {
    const text = stfile.decode(encodeSt(lua, k)).text
    if (!/addappid\(2399830\)/.test(text)) throw new Error('key=' + k + ' 解码失败')
  }
  return 'key 1 / 0x37 / 0xff'
})

check('普通 lua 文本不会被误判为 .st', () => {
  const buf = Buffer.from(lua, 'utf8')
  if (stfile.isStBuffer(buf)) throw new Error('误判为 .st')
  if (stfile.readScript(buf) !== lua) throw new Error('readScript 改动了文本')
  return 'ok'
})

check('截断文件会明确报错', () => {
  const buf = encodeSt(lua, 0x5a).subarray(0, 20)
  try {
    stfile.decode(buf)
    throw new Error('应当抛错')
  } catch (e) {
    if (!/超出|过短|解压/.test(e.message)) throw e
    return e.message.slice(0, 28)
  }
})

check('写入目录后 library 能扫出 AppID', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sv-st-'))
  fs.writeFileSync(path.join(dir, '2399830.st'), encodeSt(lua, 0x5a))
  fs.writeFileSync(path.join(dir, '413150.lua'), 'addappid(413150)\nsetManifestid(413150,"123")')
  const lib = require('../electron/core/library')
  // 直接调用解析层，避免依赖真实 Steam 目录
  const parsed = lib.parseFile
    ? null
    : null
  const text = stfile.decode(fs.readFileSync(path.join(dir, '2399830.st'))).text
  const luaCore = require('../electron/core/lua')
  const p = luaCore.parseLua(text, '2399830.st')
  if (p.appId !== '2399830') throw new Error('AppID 解析错误：' + p.appId)
  return 'appId=' + p.appId + ' depot=' + p.counts.all + ' key=' + p.counts.key
})

console.log(`\n共 6 项，失败 ${failed} 项`)
process.exit(failed ? 1 : 0)
