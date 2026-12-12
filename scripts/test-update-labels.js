'use strict'
/**
 * 验证更新检查返回的版本号语义：
 *   version = 当前运行版本，latest = 线上最新版本
 * 用 mock 的 electron.app 骗过 updater，模拟「当前版本 1.14.0」。
 *
 * 用法：node scripts/test-update-labels.js [当前版本]
 */
const path = require('node:path')
const Module = require('node:module')

const fakeVersion = process.argv[2] || '1.14.0'

const origLoad = Module._load
Module._load = function (request, parent, isMain) {
  if (request === 'electron') {
    return {
      app: {
        getVersion: () => fakeVersion,
        isPackaged: true,
        getPath: () => path.join(require('node:os').tmpdir(), 'sv-test'),
      },
      shell: { openExternal: async () => {} },
    }
  }
  if (request === 'electron-updater') {
    // 让退路分支不至于崩
    const noop = () => {}
    return { autoUpdater: { on: noop, setFeedURL: noop, checkForUpdates: async () => {}, logger: null } }
  }
  return origLoad.apply(this, arguments)
}

const updater = require(path.join(__dirname, '..', 'electron/core/updater.js'))

;(async () => {
  console.log('模拟当前版本:', fakeVersion)
  const r = await updater.check({ silent: true })
  console.log('')
  console.log('available :', r.available)
  console.log('version   :', r.version, '   ← 应为当前版本')
  console.log('latest    :', r.latest, '   ← 应为线上最新版本')
  console.log('message   :', r.message)
  console.log('')

  const latest = String(r.latest || '')
  const cur = String(r.version || '')
  const okShape = r.available ? !!latest && latest !== cur : true
  const okMsg = !r.available || (r.message || '').includes(latest)
  if (okShape && okMsg) {
    console.log('✅ 版本号语义正确（弹窗会显示「发现新版本 ' + latest + '」，当前 ' + cur + '）')
    process.exitCode = 0
  } else {
    console.log('❌ 版本号仍然错位')
    process.exitCode = 1
  }
})()
