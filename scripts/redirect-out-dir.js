'use strict'
/**
 * 把打包相关脚本的产物路径统一到「工作区 out\」：
 *   · 打包安装包.bat  → 输出到 ..\out，成品为 ..\out\app\（新的覆盖旧的）
 *   · 启动.bat        → 兜底查找 ..\out\app\SteamVault.exe
 *   · 清理残留.bat    → 清理目标指向 ..\out
 * 用法：node scripts/redirect-out-dir.js
 */
const fs = require('node:fs')
const path = require('node:path')

const root = path.join(__dirname, '..')

let TABLE = null
function buildTable() {
  if (TABLE) return TABLE
  TABLE = new Map()
  for (let hi = 0x81; hi <= 0xfe; hi++) {
    for (let lo = 0x40; lo <= 0xfe; lo++) {
      if (lo === 0x7f) continue
      const d = new TextDecoder('gbk', { fatal: false }).decode(Buffer.from([hi, lo]))
      if (d.length === 1 && d !== '' && !TABLE.has(d)) TABLE.set(d, [hi, lo])
    }
  }
  return TABLE
}

function encodeGbk(text) {
  const table = buildTable()
  const out = []
  for (const ch of text) {
    const c = ch.codePointAt(0)
    if (c < 128) {
      out.push(c)
      continue
    }
    const g = table.get(ch)
    if (g) out.push(g[0], g[1])
    else out.push(0x3f)
  }
  return Buffer.from(out)
}

function readGbk(file) {
  return new TextDecoder('gbk').decode(fs.readFileSync(file))
}

function writeGbk(file, text) {
  fs.writeFileSync(file, encodeGbk(text))
}

/* ---------------- 打包安装包.bat ---------------- */
{
  const file = path.join(root, '打包安装包.bat')
  let s = readGbk(file)
  if (!s.includes('..\\out')) {
    s = s.replace(
      'echo [2/3] 修正产物完整性标签 ...\r\ncall node scripts\\fix-integrity.js portable-tmp\\win-unpacked\r\necho [2/2] 正在打包免安装版到 portable\\ ...\r\ncall npm run build\r\ncall npx electron-builder --win dir --x64 -c.directories.output=portable-tmp\r\nif errorlevel 1 (\r\n  echo [错误] 打包失败，请查看上面的输出\r\n  pause\r\n  exit /b 1\r\n)\r\nif exist "portable" (\r\n  echo 已存在 portable 目录，新产物在 portable-tmp\\win-unpacked，请手动替换\r\n) else (\r\n  move "portable-tmp\\win-unpacked" "portable"\r\n  rmdir "portable-tmp"\r\n)\r\necho.\r\necho 完成。直接双击 启动便携版.bat 即可运行',
      [
        'rem 产物统一输出到「工作区 out\\」，新的覆盖旧的',
        'set OUTDIR=%~dp0..\\out',
        '',
        'echo [2/3] 正在打包免安装版到 ..\\out ...',
        'call npm run build',
        'call npx electron-builder --win dir --x64 -c.directories.output="%OUTDIR%"',
        'if errorlevel 1 (',
        '  echo [错误] 打包失败，请查看上面的输出',
        '  pause',
        '  exit /b 1',
        ')',
        '',
        'rem 成品放成 out\\app\\，方便直接双击',
        'if exist "%OUTDIR%\\app" rmdir /s /q "%OUTDIR%\\app"',
        'move "%OUTDIR%\\win-unpacked" "%OUTDIR%\\app" >nul 2>&1',
        'if exist "%OUTDIR%\\app\\SteamVault.exe" (',
        '  echo [3/3] 修正产物完整性标签 ...',
        '  call node scripts\\fix-integrity.js "%OUTDIR%\\app"',
        ') else (',
        '  echo [警告] 没找到成品：%OUTDIR%\\app\\SteamVault.exe',
        ')',
        'echo.',
        'echo 完成。成品：%OUTDIR%\\app\\SteamVault.exe',
      ].join('\r\n')
    )
    writeGbk(file, s)
    console.log('打包安装包.bat: 输出已指向 ..\\out')
  } else {
    console.log('打包安装包.bat: 已改过')
  }
}

/* ---------------- 启动.bat ---------------- */
{
  const file = path.join(root, '启动.bat')
  let s = readGbk(file)
  const oldFind = [
    'set EXE=',
    'set PROC=SteamVault.exe',
    'if exist "app\\SteamVault.exe" set EXE=app\\SteamVault.exe',
    'if not defined EXE if exist "SteamVault.exe" set EXE=SteamVault.exe',
    'if not defined EXE for /d %%D in ("SteamVault-*") do if exist "%%~fD\\SteamVault.exe" set EXE=%%~fD\\SteamVault.exe',
  ].join('\r\n')

  const newFind = [
    'set EXE=',
    'set PROC=SteamVault.exe',
    'rem 打包成品统一在「工作区 out\\app\\」',
    'if exist "..\\out\\app\\SteamVault.exe" set EXE=..\\out\\app\\SteamVault.exe',
    'if not defined EXE if exist "app\\SteamVault.exe" set EXE=app\\SteamVault.exe',
    'if not defined EXE if exist "SteamVault.exe" set EXE=SteamVault.exe',
    'if not defined EXE for /d %%D in ("SteamVault-*") do if exist "%%~fD\\SteamVault.exe" set EXE=%%~fD\\SteamVault.exe',
  ].join('\r\n')

  if (s.includes(oldFind)) {
    s = s.replace(oldFind, newFind)
    // SRC 分支的兜底也指向 out\app
    s = s.replace(
      'if exist "app\\SteamVault.exe" (\r\n  echo 源码模式不可用，改用打包版 ...\r\n  start "" "app\\SteamVault.exe" %FLAGS%\r\n  set SV_STARTED=1\r\n)',
      'if exist "..\\out\\app\\SteamVault.exe" (\r\n  echo 源码模式不可用，改用打包版 ...\r\n  start "" "..\\out\\app\\SteamVault.exe" %FLAGS%\r\n  set SV_STARTED=1\r\n)\r\nif not defined SV_STARTED if exist "app\\SteamVault.exe" (\r\n  start "" "app\\SteamVault.exe" %FLAGS%\r\n  set SV_STARTED=1\r\n)'
    )
    writeGbk(file, s)
    console.log('启动.bat: 兜底路径已指向 ..\\out\\app')
  } else {
    console.log('启动.bat: 未匹配到（可能已改过）')
  }
}

/* ---------------- 清理残留.bat ---------------- */
{
  const file = path.join(root, '清理残留.bat')
  let s = readGbk(file)
  if (!s.includes('OUTROOT')) {
    s = s.replace(
      'set ROOT=%~dp0\nset SV_ROOT=%ROOT%',
      'set ROOT=%~dp0\nset SV_ROOT=%ROOT%\nrem 打包产物统一在「工作区 out\\」\nset OUTROOT=%ROOT%..\\out'
    )
    // 清理 out 目录里的中间产物（保留 app 成品由新打包覆盖）
    s = s.replace(
      'for %%N in (app-out app-out2 app-out3 app-tmp portable release release-build _stale-portable-build) do (',
      'for %%N in (win-unpacked builder-debug.yml builder-effective-config.yaml latest.yml) do (\r\n  if exist "%OUTROOT%\\%%N" (\r\n    "%SYS%\\rmdir.exe" /s /q "%OUTROOT%\\%%N" 2>nul\r\n    if exist "%OUTROOT%\\%%N" (echo    - out\\%%N 仍被占用) else (echo    - out\\%%N 已删除)\r\n  )\r\n)\r\nfor %%N in (app-out app-out2 app-out3 app-tmp portable release release-build _stale-portable-build) do ('
    )
    writeGbk(file, s)
    console.log('清理残留.bat: 清理目标已指向 ..\\out')
  } else {
    console.log('清理残留.bat: 已改过')
  }
}
