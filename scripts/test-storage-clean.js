'use strict'
/**
 * 清理功能验证（走真实 IPC 路径）
 * 用法：node scripts/test-storage-clean.js
 */
const path = require('node:path')
const Module = require('node:module')

const realUserData = path.join('D:\\', 'SteamVaultData')
const fake = {
  ipcMain: { handle: (c, f) => handlers.set(c, f) },
  dialog: {},
  shell: {},
  app: {
    getVersion: () => '1.0.0',
    getPath: (k) => (k === 'userData' ? realUserData : process.env.APPDATA),
  },
}
const handlers = new Map()
const orig = Module._load
Module._load = function (r) {
  if (r === 'electron') return fake
  return orig.apply(this, arguments)
}

require('../electron/ipc').registerIpc(() => null)

;(async () => {
  const dir = await handlers.get('paths:data-dir')({}, {})
  console.log('当前数据目录：', dir.data.current)

  const before = await handlers.get('storage:usage')({}, {})
  console.log('清理前占用：', (before.data.total / 1048576).toFixed(2), 'MB')

  const c = await handlers.get('storage:cleanup')({}, { keepBackups: 3 })
  if (!c.ok) {
    console.log('❌ 失败：', c.error)
    process.exit(1)
  }
  console.log('✅ 清理完成，释放', (c.data.freed / 1048576).toFixed(2), 'MB')
  console.log('   清理明细：', c.data.removed.map((r) => r.name).join(', ') || '（无可清项）')

  const after = await handlers.get('storage:usage')({}, {})
  console.log('清理后占用：', (after.data.total / 1048576).toFixed(2), 'MB')
})()
