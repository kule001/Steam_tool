@echo off
chcp 936 >nul
setlocal
rem ==========================================================
rem  SteamVault 唯一启动入口
rem
rem  【关键】必须带 --no-sandbox --disable-gpu 启动：
rem   本机 UAC 处于关闭状态（EnableLUA=0），Chromium 的沙箱无法初始化，
rem   浏览器进程会以 0x80000003 秒退——不显示窗口、连日志都不写。
rem   在 JS 里 appendSwitch('no-sandbox') 来不及，必须在命令行给。
rem   --disable-gpu 用于绕开 GPU 进程 0xC0000005 崩溃（虚拟显示器/多显卡环境）。
rem
rem  另外：不要「以管理员身份运行」本程序，否则拉起的 Steam 会继承管理员
rem   权限并报「无法向其安装目录写入数据」。
rem ==========================================================
set ELECTRON_RUN_AS_NODE=
cd /d "%~dp0"

set SYS=%SystemRoot%\System32
rem 遄頤邚pn頤緉丐 D ?	H宧
set MLOG=%APPDATA%\SteamVault\steamvault.log
for /f "tokens=2,*" %%a in ('reg query "HKCU\Software\SteamVault" /v DataDir 2^>nul ^| findstr REG_SZ') do set "MLOG=%%b\steamvault.log"
set FLAGS=--no-sandbox --disable-gpu

rem ---------- 0.5 修正完整性标签 ----------
rem electron 发行包继承了下载标记，exe 会被打上「低完整性」标签，
rem Windows 规定从低完整性文件启动的进程一定是低完整性令牌 —— 即使管理员双击，
rem 也会写不了 Steam 目录（EPERM: operation not permitted）。这里提升回中等完整性。
node scripts\fix-integrity.js app 2>nul
rem ---------- 0. 已在运行就别再开 ----------
"%SYS%\tasklist.exe" /fi "imagename eq SteamVault.exe" /nh 2>nul | "%SYS%\findstr.exe" /i "SteamVault.exe" >nul && (
  echo [提示] SteamVault 已经在运行，请到任务栏查看窗口。
  echo        要重开请先在任务管理器结束 SteamVault.exe。
  "%SYS%\ping.exe" -n 4 127.0.0.1 >nul
  exit /b 0
)

rem ---------- 1. 找可执行文件 ----------
set EXE=
if exist "app\SteamVault.exe" set EXE=app\SteamVault.exe
if not defined EXE if exist "SteamVault.exe" set EXE=SteamVault.exe
if not defined EXE for /d %%D in ("SteamVault-*") do if exist "%%~fD\SteamVault.exe" set EXE=%%~fD\SteamVault.exe

if not defined EXE goto DEV

echo [1/2] 启动 %EXE% ...
start "" "%EXE%" %FLAGS%
"%SYS%\ping.exe" -n 5 127.0.0.1 >nul
"%SYS%\tasklist.exe" /fi "imagename eq SteamVault.exe" /nh 2>nul | "%SYS%\findstr.exe" /i "SteamVault.exe" >nul && goto OK

echo [2/2] 带沙箱参数没起来，去掉参数再试一次 ...
start "" "%EXE%"
"%SYS%\ping.exe" -n 5 127.0.0.1 >nul
"%SYS%\tasklist.exe" /fi "imagename eq SteamVault.exe" /nh 2>nul | "%SYS%\findstr.exe" /i "SteamVault.exe" >nul && goto OK2

echo.
echo [失败] 都没起来，按顺序排查：
echo   1. 杀毒软件拦截未签名 exe —— 把本目录加入白名单
echo   2. 文件来自网络 —— 右键 SteamVault.exe - 属性 - 勾选「解除锁定」
echo   3. 系统缺运行库 —— 安装 VC++ 2015-2022 x64
echo.
echo ---- 主进程日志 ----
if exist "%MLOG%" (
  "%SYS%\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -Command "Get-Content -LiteralPath '%MLOG%' -Encoding UTF8 -Tail 25 | Out-File -FilePath \"$env:TEMP\sv-log.txt\" -Encoding Default"
  type "%TEMP%\sv-log.txt"
) else (
  echo 没有主进程日志：exe 在执行业务代码之前就退出（多半是沙箱/安全策略拦截）
)
echo.
echo 需要完整环境信息请运行 诊断.bat
pause
exit /b 1

rem ---------- 源码模式 ----------
:DEV
where node >nul 2>nul
if errorlevel 1 (
  echo [错误] 既没有 app\SteamVault.exe，也没装 Node.js
  pause
  exit /b 1
)
if not exist "node_modules\electron" (
  echo 首次运行，正在安装依赖 ...
  call npm install --no-audit --no-fund
  if errorlevel 1 (
    echo [错误] 依赖安装失败
    pause
    exit /b 1
  )
)
echo 构建界面 ...
call npm run build
if errorlevel 1 (
  echo [错误] 构建失败
  pause
  exit /b 1
)
echo 启动 SteamVault（源码模式，带沙箱参数）...
call npx electron . %FLAGS%
exit /b %ERRORLEVEL%

:OK
echo 已启动（已关闭沙箱与硬件加速）。
"%SYS%\ping.exe" -n 3 127.0.0.1 >nul
exit /b 0

:OK2
echo 已用默认参数启动。
"%SYS%\ping.exe" -n 4 127.0.0.1 >nul
exit /b 0
