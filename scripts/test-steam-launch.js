'use strict'
/**
 * 实测：程序以管理员身份运行时，「启动 Steam」是否走降权路径并成功
 * 用法：node scripts/test-steam-launch.js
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
  const r = await handlers.get('steam:launch')({}, { onlineFix: false })
  if (!r.ok) {
    console.log('❌ 启动失败：', r.error)
    process.exit(1)
  }
  console.log('启动结果：', JSON.stringify(r.data))
  console.log(r.data.deElevated ? '✅ 已走降权路径（runas /trustlevel）' : '⚠️ 直接启动（当前非管理员）')

  await new Promise((x) => setTimeout(x, 12000))
  const { execFileSync } = require('node:child_process')
  const out = execFileSync('tasklist', ['/fi', 'imagename eq steam.exe', '/nh'], { encoding: 'utf8' })
  console.log('steam.exe 进程：', out.includes('steam.exe') ? '已运行 ✅' : '未运行 ❌')
})()
