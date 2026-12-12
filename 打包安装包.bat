@echo off
chcp 936 >nul
setlocal
set ELECTRON_RUN_AS_NODE=
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo [错误] 未找到 Node.js，请先安装 Node 18 或更高版本
  pause
  exit /b 1
)

if not exist "node_modules\electron" (
  echo [1/2] 正在安装依赖 ...
  call npm install --no-audit --no-fund
)

echo [2/3] 修正产物完整性标签 ...
call node scripts\fix-integrity.js portable-tmp\win-unpacked
echo [2/2] 正在打包免安装版到 portable\ ...
call npm run build
call npx electron-builder --win dir --x64 -c.directories.output=portable-tmp
if errorlevel 1 (
  echo [错误] 打包失败，请查看上面的输出
  pause
  exit /b 1
)
if exist "portable" (
  echo 已存在 portable 目录，新产物在 portable-tmp\win-unpacked，请手动替换
) else (
  move "portable-tmp\win-unpacked" "portable"
  rmdir "portable-tmp"
)
echo.
echo 完成。直接双击 启动便携版.bat 即可运行
pause
