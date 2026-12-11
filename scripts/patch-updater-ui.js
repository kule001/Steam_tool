'use strict'
/**
 * 给 preload / ipc 接入自动更新状态推送
 * 用法：node scripts/patch-updater-ui.js
 */
const fs = require('node:fs')
const path = require('node:path')

const root = path.join(__dirname, '..')

/* ---------------- preload ---------------- */
const preFile = path.join(root, 'electron/preload.js')
let pre = fs.readFileSync(preFile, 'utf8')
if (!pre.includes('onStatus:')) {
  pre = pre.replace(
    "    state: () => call('update:state'),",
    `    state: () => call('update:state'),
    /** 订阅更新状态（主进程推送），返回取消订阅函数 */
    onStatus: (cb) => {
      const listener = (_e, state) => {
        try {
          cb(state)
        } catch (_) {}
      }
      ipcRenderer.on('update:status', listener)
      return () => ipcRenderer.removeListener('update:status', listener)
    },`
  )
  fs.writeFileSync(preFile, pre)
  console.log('preload: 已加 onStatus')
}

/* ---------------- ipc ---------------- */
const ipcFile = path.join(root, 'electron/ipc.js')
let ipc = fs.readFileSync(ipcFile, 'utf8')
if (!ipc.includes("'update:status'")) {
  ipc = ipc.replace(
    "  handle('update:check', async ({ silent }) => updater.check({ silent: !!silent }))",
    `  // 更新状态变化时推给渲染进程
  updater.onChange((state) => {
    const win = getWindow()
    if (win && !win.isDestroyed()) {
      try {
        win.webContents.send('update:status', state)
      } catch (_) {}
    }
  })

  handle('update:check', async ({ silent }) => updater.check({ silent: !!silent }))`
  )
  fs.writeFileSync(ipcFile, ipc)
  console.log('ipc: 已加状态推送')
}
