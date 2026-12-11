'use strict'
/**
 * 验证：扫描 config/lua 时辅助脚本（manifest.lua）不再产生「未能识别主 AppID」告警
 * 用法：node scripts/test-library-sync.js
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
  const r = await handlers.get('library:sync')({}, {})
  if (!r.ok) {
    console.log('❌ 同步失败：', r.error)
    process.exit(1)
  }
  console.log('条目数：', r.data.items.length)
  console.log('警告：', r.data.warnings.length ? r.data.warnings.join('；') : '（无）')
  console.log('跳过的辅助脚本：', (r.data.helpers || []).join('、') || '（无）')
})()
