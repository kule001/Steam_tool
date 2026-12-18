'use strict'
/**
 * 端到端验证票据导入：
 *  ① 造一份 tickets.txt（含库里存在的 AppID + 一个不存在的）
 *  ② 导入 → 检查 lua 里是否出现 setAppTicket / setETicket
 *  ③ 还原原始 lua（不留痕）
 *
 * 用法：node scripts/test-tickets-import.js [steamPath] [appId]
 */
const fs = require('node:fs')
const path = require('node:path')
const library = require('../electron/core/library')
const tickets = require('../electron/core/tickets')

const REAL = process.argv[2] || 'D:/steam'
const APPID = process.argv[3] || '2103140'

const luaDir = library.luaDirOf(REAL)
const target = path.join(luaDir, `${APPID}.lua`)
if (!fs.existsSync(target)) {
  console.log('找不到 ' + target + '，先在库里入库一个游戏再测')
  process.exit(1)
}
const before = fs.readFileSync(target, 'utf8')
console.log('原始文件字节:', before.length)

// 票据必须是合法十六进制串
const APP_TICKET = '14000000' + 'a1b2c3d4'.repeat(8)
const E_TICKET = '14000000' + 'deadbeef'.repeat(6)

const text = [
  '# 测试用票据',
  `setAppTicket(${APPID}, "${APP_TICKET}")`,
  `setETicket(${APPID}, "${E_TICKET}")`,
  'setAppTicket(999999999, "14000000ffffffffffffffff")',
].join('\n')

console.log('\n=== 解析 ===')
const parsed = tickets.parseTicketsText(text)
console.log('  条目:', parsed.list.map((t) => `${t.appId}(app ${t.appTicket.length}/e ${t.eTicket.length})`).join(', '))
console.log('  警告:', parsed.warnings.length ? parsed.warnings.join('；') : '(无)')

console.log('\n=== 导入 ===')
const r = tickets.importTickets({ text }, REAL)
console.log('  成功:', r.done.map((d) => `${d.appId} app=${d.appTicket} e=${d.eTicket}`).join('; ') || '(无)')
console.log('  跳过:', r.missing.map((m) => `${m.appId}: ${m.reason}`).join('; ') || '(无)')

console.log('\n=== 写入结果 ===')
const after = fs.readFileSync(target, 'utf8')
const hitApp = new RegExp(`setAppTicket\\(${APPID},`).test(after)
const hitE = new RegExp(`setETicket\\(${APPID},`).test(after)
console.log('  setAppTicket 存在:', hitApp ? '✓' : '✗')
console.log('  setETicket 存在:', hitE ? '✓' : '✗')
const back = after.match(new RegExp(`setAppTicket\\(${APPID}, "([^"]+)"\\)`))
console.log('  值一致:', back && back[1] === APP_TICKET ? '✓' : '✗ ' + (back ? back[1].slice(0, 16) : ''))

// 再解析一次，确认能被读回来
const lib = library.getItem(APPID)
console.log('  库条目 hasTicket:', lib && lib.hasTicket ? '✓' : '✗')
console.log('  库条目 ticket 数:', lib && lib.entry ? (lib.entry.tickets || []).length : 0)

console.log('\n=== 还原 ===')
fs.writeFileSync(target, before, 'utf8')
library.syncLibrary(REAL)
const restored = fs.readFileSync(target, 'utf8')
console.log('  已还原到原始内容:', restored === before ? '✓ 逐字节一致' : '✗ 不一致')
