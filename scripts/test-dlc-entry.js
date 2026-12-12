'use strict'
/**
 * 验证「入库页 DLC 入库」能在游戏库生成独立条目：
 * 模拟 fetchLuaOnline 返回主游戏脚本、文件名却是 <dlcId>.lua 的情形。
 */
const fs = require('node:fs')
const path = require('node:path')
const library = require('../electron/core/library')
const luaCore = require('../electron/core/lua')

const TMP = 'D:/tmp-test-lua'
fs.rmSync(TMP, { recursive: true, force: true })
fs.mkdirSync(path.join(TMP, 'config', 'lua'), { recursive: true })

const body =
  'addappid(2103140)\n' +
  'addappid(2103141,0,"f0ba119c48fc700dae769f7087e735d40dc7f3a1f379c01ff163a8386ae1b3ce")\n' +
  'setManifestid(2103141,"8237188497619952451")\n'

const fileName = '5573030.lua'
const parsed = luaCore.parseLua(body, fileName)
console.log('内容里声明的 appId:', parsed.appId, '| 文件名里的 appId: 5573030')

const nameId = String(fileName).replace(/\.lua$/i, '')
const isDlcReuse = /^\d+$/.test(nameId) && nameId !== String(parsed.appId)
console.log('识别为「DLC 复用主游戏脚本」:', isDlcReuse ? '✓ 是' : '✗ 否')

const res = library.importLuaText(body, fileName, TMP, isDlcReuse
  ? {
      targetName: nameId + '.lua',
      entryAppId: nameId,
      extra: { isDlc: true, parentAppId: String(parsed.appId) },
    }
  : null)

console.log('落盘文件:', path.basename(res.filePath), '| 库条目 appId:', res.appId)
console.log('目录内容:', fs.readdirSync(path.join(TMP, 'config', 'lua')).join(', '))

const dlc = library.getItem('5573030')
console.log('库里的 DLC 条目 5573030:', dlc ? `fileName=${dlc.fileName} isDlc=${dlc.isDlc} parent=${dlc.parentAppId}` : '(无)')
const parent = library.getItem('2103140')
console.log('库里的本体条目 2103140:', parent ? `fileName=${parent.fileName}` : '(本测试没导入本体，所以没有条目 —— 关键看 DLC 导入没有动它)')

fs.rmSync(TMP, { recursive: true, force: true })
