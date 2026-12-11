'use strict'
/**
 * 端到端验证：electron-updater 能否读到 GitHub Release 的更新清单
 *
 * 用法（scripts\run-electron-test.bat 改成跑这个文件，或直接）：
 *   STEAMVAULT_TEST_UPDATE=1 node scripts/test-updater-e2e.js
 *
 * 通过 devUpdaterConfig 模拟已打包环境的 provider 配置。
 */
const { app } = require('electron')
const fs = require('node:fs')
const path = require('node:path')

const out = path.join(__dirname, 'updater-e2e-result.txt')
const lines = []

app.whenReady().then(async () => {
  try {
    const { autoUpdater } = require('electron-updater')
    autoUpdater.forceDevUpdateConfig = true
    autoUpdater.devUpdaterConfig = {
      provider: 'github',
      owner: 'kule001',
      repo: 'Steam_tool',
    }
    autoUpdater.autoDownload = false
    autoUpdater.logger = {
      log: (...a) => lines.push('[log] ' + a.map(String).join(' ')),
      warn: (...a) => lines.push('[warn] ' + a.map(String).join(' ')),
      error: (...a) => lines.push('[error] ' + a.map(String).join(' ')),
      info: (...a) => lines.push('[info] ' + a.map(String).join(' ')),
      debug: (...a) => lines.push('[debug] ' + a.map(String).join(' ')),
    }
    if (process.env.GH_UPDATE_TOKEN) {
      autoUpdater.privateKey = process.env.GH_UPDATE_TOKEN
      lines.push('已注入访问令牌（私有仓库模式）')
    } else {
      lines.push('未注入令牌（公开仓库模式）')
    }
    const r = await autoUpdater.checkForUpdates()
    if (r && r.updateInfo) {
      lines.push(`✅ 检查成功：当前 ${r.updateInfo.currentVersion} → 最新 ${r.updateInfo.version}`)
      lines.push(`   下载地址：${r.updateInfo.files && r.updateInfo.files[0] ? r.updateInfo.files[0].url : '（无）'}`)
    } else {
      lines.push('⚠️ checkForUpdates 没有返回 updateInfo')
    }
  } catch (e) {
    lines.push('❌ 失败：' + (e && e.message ? e.message : String(e)))
  }
  fs.writeFileSync(out, lines.join('\n'), 'utf8')
  app.quit()
})
