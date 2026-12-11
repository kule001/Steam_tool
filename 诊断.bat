@echo off
chcp 936 >nul
setlocal
cd /d "%~dp0"
set RPT=诊断报告.txt
set CLOG=%APPDATA%\SteamVault\chromium.log
set SYS=%SystemRoot%\System32

> "%RPT%" echo SteamVault 诊断报告  %DATE% %TIME%
>>"%RPT%" echo.
>>"%RPT%" echo ===== 1. 进程与环境 =====
>>"%RPT%" echo ELECTRON_RUN_AS_NODE=%ELECTRON_RUN_AS_NODE%
>>"%RPT%" echo APPDATA=%APPDATA%
>>"%RPT%" echo 当前目录=%CD%
>>"%RPT%" echo --- node ---
where node >>"%RPT%" 2>&1
node -v >>"%RPT%" 2>&1
>>"%RPT%" echo.
>>"%RPT%" echo --- 正在运行的 SteamVault 进程 ---
"%SYS%\tasklist.exe" /fi "imagename eq SteamVault.exe" >>"%RPT%" 2>&1
>>"%RPT%" echo.

>>"%RPT%" echo ===== 2. 关键文件 =====
if exist "app\SteamVault.exe" (>>"%RPT%" echo [OK] app\SteamVault.exe) else (>>"%RPT%" echo [缺失] app\SteamVault.exe)
if exist "app\resources\app.asar" (>>"%RPT%" echo [OK] app\resources\app.asar) else (>>"%RPT%" echo [缺失] app.asar)
if exist "dist\index.html" (>>"%RPT%" echo [OK] dist\index.html) else (>>"%RPT%" echo [缺失] dist\index.html)
if exist "node_modules\electron\dist\electron.exe" (>>"%RPT%" echo [OK] electron 运行时) else (>>"%RPT%" echo [缺失] electron 运行时)
>>"%RPT%" echo.

>>"%RPT%" echo ===== 3. Steam 目录 =====
reg query "HKCU\Software\Valve\Steam" /v SteamPath >>"%RPT%" 2>&1
>>"%RPT%" echo.

>>"%RPT%" echo ===== 4. 主进程日志（最后 80 行）=====
if exist "%APPDATA%\SteamVault\steamvault.log" (
  "%SYS%\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -Command "Get-Content -LiteralPath \"$env:APPDATA\SteamVault\steamvault.log\" -Encoding UTF8 -Tail 80 | Out-File -FilePath \"$env:TEMP\sv-log.txt\" -Encoding Default"
  type "%TEMP%\sv-log.txt" >>"%RPT%"
) else (
  >>"%RPT%" echo 日志文件不存在：主进程从未执行
)
>>"%RPT%" echo.

>>"%RPT%" echo ===== 5. 试启动一次并抓 Chromium 日志 =====
if exist "%CLOG%" del "%CLOG%"
if not exist "app\SteamVault.exe" (
  >>"%RPT%" echo 跳过：找不到 app\SteamVault.exe
  goto SKIPLAUNCH
)
>>"%RPT%" echo 启动：app\SteamVault.exe --enable-logging=file
start "" "app\SteamVault.exe" --enable-logging=file --log-file="%CLOG%"
"%SYS%\ping.exe" -n 8 127.0.0.1 >nul
"%SYS%\tasklist.exe" /fi "imagename eq SteamVault.exe" /nh | "%SYS%\findstr.exe" /i "SteamVault.exe" >nul
if errorlevel 1 (>>"%RPT%" echo 结果：进程未启动) else (>>"%RPT%" echo 结果：进程已启动)
if exist "%CLOG%" (
  >>"%RPT%" echo ---- chromium 日志最后 60 行 ----
  "%SYS%\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -Command "Get-Content -LiteralPath '%CLOG%' -Tail 60 | Out-File -FilePath \"$env:TEMP\sv-clog.txt\" -Encoding Default"
  type "%TEMP%\sv-clog.txt" >>"%RPT%"
) else (
  >>"%RPT%" echo 没有 chromium 日志：exe 在 Chromium 初始化之前就退出了
)
:SKIPLAUNCH
>>"%RPT%" echo.

>>"%RPT%" echo ===== 6. 配置与索引 =====
if exist "%APPDATA%\SteamVault\settings.json" (>>"%RPT%" echo [OK] settings.json) else (>>"%RPT%" echo [缺失] settings.json)
if exist "%APPDATA%\SteamVault\library.json" (>>"%RPT%" echo [OK] library.json) else (>>"%RPT%" echo [缺失] library.json)

echo.
echo 报告已生成：%CD%\%RPT%
start "" notepad "%RPT%"
