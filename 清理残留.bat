@echo off
chcp 936 >nul
setlocal
rem ==========================================================
rem  清理打包残留目录
rem
rem  【背景】electron-builder 每次打包都会生成一个 out* 目录
rem  （约 190~270 MB），构建完就该删掉。但里面的 app.asar 会被
rem  Windows Defender 实时扫描占用，删不掉，只能等系统释放句柄。
rem  本脚本做两件事：
rem    ① 直接删除所有构建产物目录
rem    ② 对仍被占用的文件与空壳目录，安排「重启后自动删除」
rem
rem  【用法】先跑一次；若提示仍有残留，重启电脑后再跑一次即可清空。
rem ==========================================================
set ROOT=%~dp0
set SV_ROOT=%ROOT%
set SYS=%SystemRoot%\System32

echo [1/3] 清理构建产物目录...
for /d %%D in ("%ROOT%out*") do (
  if exist "%%D" (
    "%SYS%\rmdir.exe" /s /q "%%D" 2>nul
    if exist "%%D" (echo    - %%~nxD 仍被占用) else (echo    - %%~nxD 已删除)
  )
)
for %%N in (app-out app-out2 app-out3 app-tmp portable release release-build _stale-portable-build) do (
  if exist "%ROOT%%%N" (
    "%SYS%\rmdir.exe" /s /q "%ROOT%%%N" 2>nul
    if exist "%ROOT%%%N" (echo    - %%N 仍被占用) else (echo    - %%N 已删除)
  )
)

echo [2/3] 对被占用的文件安排重启后删除...
powershell -NoProfile -ExecutionPolicy Bypass -File "%ROOT%scripts\sched-delete-all.ps1"

echo [3/3] 完成。
echo.
echo   若仍有残留，重启电脑后再运行一次本脚本即可清空。
echo.
pause
