'use strict'
/**
 * 对比测试：shell.openPath 打开「带参数的 bat 包装器」能否正确启动 Steam 并带上参数
 * 用法：scripts\run-electron-test.bat
 */
const { app, shell } = require('electron')
const fs = require('node:fs')
const path = require('node:path')

const out = path.join(__dirname, 'openpath-bat-result.txt')
const lines = []
const bat = 'D:\\SteamVaultData\\tmp\\launch-steam.bat'

app.whenReady().then(async () => {
  try {
    const err = await shell.openPath(bat)
    lines.push(`shell.openPath(bat) → ${err ? '错误：' + err : 'OK'}`)
  } catch (e) {
    lines.push('shell.openPath 异常：' + e.message)
  }
  await new Promise((r) => setTimeout(r, 14000))
  try {
    const { execFileSync } = require('node:child_process')
    const tl = execFileSync('tasklist', ['/fi', 'imagename eq steam.exe', '/nh'], { encoding: 'utf8' })
    lines.push('steam.exe 进程：' + (tl.includes('steam.exe') ? '已运行' : '未运行'))
    const cl = execFileSync('wmic', ['process', 'where', "name='steam.exe'", 'get', 'commandline'], {
      encoding: 'utf8',
    })
    lines.push('命令行：' + cl.replace(/\s+/g, ' ').trim())
  } catch (e) {
    lines.push('检查失败：' + e.message)
  }
  fs.writeFileSync(out, lines.join('\n'), 'utf8')
  app.quit()
})
