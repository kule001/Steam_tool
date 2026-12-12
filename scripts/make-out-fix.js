'use strict'
/**
 * 生成「out 目录归位」脚本 out\归位.bat —— 纯 ASCII + CRLF + 无块内 goto
 *
 * 背景：Defender 对刚生成的 exe / asar 有实时扫描句柄，而中文路径加不上排除项
 * （Add-MpPreference 按 ANSI 存路径，"工作区" 会变成乱码 ¹¤×÷Çø，排除项等于没有），
 * 所以打包后旧 out\app 删不掉也改不了名。重启后句柄释放，跑这个脚本即可归位。
 */
const fs = require('node:fs')
const path = require('node:path')

const outDir = path.join(__dirname, '..', '..', 'out')
fs.mkdirSync(outDir, { recursive: true })
const bat = path.join(outDir, 'fix-out.bat')

// 注意三条硬规则：
//   1) 纯 ASCII —— 中文注释在 GBK/UTF-8 混用下会解析坏（报 "'rem' 不是内部或外部命令"）
//   2) CRLF 换行 —— cmd 需要
//   3) goto 不能写在 if () 块内 —— 会让解析断掉，块内只 set 标记、goto 放块外
const lines = [
  '@echo off',
  'chcp 936 >nul',
  'cd /d "%~dp0"',
  '',
  'rem 1) remove electron-builder temp output (duplicate of app, ~272MB)',
  'if exist "win-unpacked" rmdir /s /q "win-unpacked" 2>nul',
  'if exist "builder-debug.yml" del /q "builder-debug.yml" 2>nul',
  '',
  'rem 2) move app-new to app',
  'if not exist "app-new\\SteamVault.exe" set NOSRC=1',
  'if defined NOSRC goto nosrc',
  '',
  'if exist "app" rmdir /s /q "app" 2>nul',
  'if exist "app" set LOCKED=1',
  'if defined LOCKED goto locked',
  '',
  'move "app-new" "app" >nul 2>&1',
  'if exist "app\\SteamVault.exe" goto ok',
  'goto failed',
  '',
  ':ok',
  'echo [OK] ready: app\\SteamVault.exe',
  'goto done',
  '',
  ':locked',
  'echo [BUSY] old "app" is still locked by antivirus. Reboot, then run this again.',
  'goto done',
  '',
  ':nosrc',
  'echo [SKIP] app-new not found. Nothing to move.',
  'goto done',
  '',
  ':failed',
  'echo [FAIL] move failed. Reboot and try again.',
  '',
  ':done',
  'echo.',
]

fs.writeFileSync(bat, lines.join('\r\n') + '\r\n', 'ascii')
console.log('已生成:', bat)
console.log('纯 ASCII + CRLF，无块内 goto')
