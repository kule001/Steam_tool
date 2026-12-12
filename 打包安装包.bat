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

rem 产物统一输出到「工作区 out\」，新的覆盖旧的
set OUTDIR=%~dp0..\out

echo [2/3] 正在打包免安装版到 ..\out ...
call npm run build
call npx electron-builder --win dir --x64 -c.directories.output="%OUTDIR%"
if errorlevel 1 (
  echo [错误] 打包失败，请查看上面的输出
  pause
  exit /b 1
)

rem 成品放成 out\app\，方便直接双击
if exist "%OUTDIR%\app" rmdir /s /q "%OUTDIR%\app"
move "%OUTDIR%\win-unpacked" "%OUTDIR%\app" >nul 2>&1
if exist "%OUTDIR%\app\SteamVault.exe" (
  echo [3/3] 修正产物完整性标签 ...
  call node scripts\fix-integrity.js "%OUTDIR%\app"
) else (
  echo [警告] 没找到成品：%OUTDIR%\app\SteamVault.exe
)
echo.
echo 完成。成品：%OUTDIR%\app\SteamVault.exe
pause
