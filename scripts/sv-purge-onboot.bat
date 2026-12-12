@echo off
rem 开机清理：删除被 Defender 独占而删不掉的打包残留
set ROOT=D:\工作区\2026-12-11-16-32-38\steamvault
for %%N in (app out release release2 rel-v relv2) do (
  if exist "%ROOT%\%%N" rmdir /s /q "%ROOT%\%%N" 2>nul
)
schtasks /delete /tn SVPurge /f >nul 2>&1
