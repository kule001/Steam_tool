@echo off
chcp 936 >nul
setlocal
rem ==========================================================
rem  SteamVault Î¨Ò»Æô¶¯Èë¿Ú
rem
rem  ¡¾¹Ø¼ü¡¿±ØÐë´ø --no-sandbox --disable-gpu Æô¶¯£º
rem   ±¾»ú UAC ´¦ÓÚ¹Ø±Õ×´Ì¬£¨EnableLUA=0£©£¬Chromium µÄÉ³ÏäÎÞ·¨³õÊ¼»¯£¬
rem   ä¯ÀÀÆ÷½ø³Ì»áÒÔ 0x80000003 ÃëÍË¡ª¡ª²»ÏÔÊ¾´°¿Ú¡¢Á¬ÈÕÖ¾¶¼²»Ð´¡£
rem   ÔÚ JS Àï appendSwitch('no-sandbox') À´²»¼°£¬±ØÐëÔÚÃüÁîÐÐ¸ø¡£
rem   --disable-gpu ÓÃÓÚÈÆ¿ª GPU ½ø³Ì 0xC0000005 ±ÀÀ££¨ÐéÄâÏÔÊ¾Æ÷/¶àÏÔ¿¨»·¾³£©¡£
rem
rem  ÁíÍâ£º²»Òª¡¸ÒÔ¹ÜÀíÔ±Éí·ÝÔËÐÐ¡¹±¾³ÌÐò£¬·ñÔòÀ­ÆðµÄ Steam »á¼Ì³Ð¹ÜÀíÔ±
rem   È¨ÏÞ²¢±¨¡¸ÎÞ·¨ÏòÆä°²×°Ä¿Â¼Ð´ÈëÊý¾Ý¡¹¡£
rem ==========================================================
set ELECTRON_RUN_AS_NODE=
cd /d "%~dp0"

set SYS=%SystemRoot%\System32
rem å×îUßpnîU¾nØ¤ D Ø	HûèŒh
set MLOG=%APPDATA%\SteamVault\steamvault.log
for /f "tokens=2,*" %%a in ('reg query "HKCU\Software\SteamVault" /v DataDir 2^>nul ^| findstr REG_SZ') do set "MLOG=%%b\steamvault.log"
set FLAGS=--no-sandbox --disable-gpu

rem ---------- 0. ÒÑÔÚÔËÐÐ¾Í±ðÔÙ¿ª ----------
"%SYS%\tasklist.exe" /fi "imagename eq SteamVault.exe" /nh 2>nul | "%SYS%\findstr.exe" /i "SteamVault.exe" >nul && (
  echo [ÌáÊ¾] SteamVault ÒÑ¾­ÔÚÔËÐÐ£¬Çëµ½ÈÎÎñÀ¸²é¿´´°¿Ú¡£
  echo        ÒªÖØ¿ªÇëÏÈÔÚÈÎÎñ¹ÜÀíÆ÷½áÊø SteamVault.exe¡£
  "%SYS%\ping.exe" -n 4 127.0.0.1 >nul
  exit /b 0
)

rem ---------- 1. ÕÒ¿ÉÖ´ÐÐÎÄ¼þ ----------
set EXE=
if exist "app\SteamVault.exe" set EXE=app\SteamVault.exe
if not defined EXE if exist "SteamVault.exe" set EXE=SteamVault.exe
if not defined EXE for /d %%D in ("SteamVault-*") do if exist "%%~fD\SteamVault.exe" set EXE=%%~fD\SteamVault.exe

if not defined EXE goto DEV

echo [1/2] Æô¶¯ %EXE% ...
start "" "%EXE%" %FLAGS%
"%SYS%\ping.exe" -n 5 127.0.0.1 >nul
"%SYS%\tasklist.exe" /fi "imagename eq SteamVault.exe" /nh 2>nul | "%SYS%\findstr.exe" /i "SteamVault.exe" >nul && goto OK

echo [2/2] ´øÉ³Ïä²ÎÊýÃ»ÆðÀ´£¬È¥µô²ÎÊýÔÙÊÔÒ»´Î ...
start "" "%EXE%"
"%SYS%\ping.exe" -n 5 127.0.0.1 >nul
"%SYS%\tasklist.exe" /fi "imagename eq SteamVault.exe" /nh 2>nul | "%SYS%\findstr.exe" /i "SteamVault.exe" >nul && goto OK2

echo.
echo [Ê§°Ü] ¶¼Ã»ÆðÀ´£¬°´Ë³ÐòÅÅ²é£º
echo   1. É±¶¾Èí¼þÀ¹½ØÎ´Ç©Ãû exe ¡ª¡ª °Ñ±¾Ä¿Â¼¼ÓÈë°×Ãûµ¥
echo   2. ÎÄ¼þÀ´×ÔÍøÂç ¡ª¡ª ÓÒ¼ü SteamVault.exe - ÊôÐÔ - ¹´Ñ¡¡¸½â³ýËø¶¨¡¹
echo   3. ÏµÍ³È±ÔËÐÐ¿â ¡ª¡ª °²×° VC++ 2015-2022 x64
echo.
echo ---- Ö÷½ø³ÌÈÕÖ¾ ----
if exist "%MLOG%" (
  "%SYS%\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -Command "Get-Content -LiteralPath '%MLOG%' -Encoding UTF8 -Tail 25 | Out-File -FilePath \"$env:TEMP\sv-log.txt\" -Encoding Default"
  type "%TEMP%\sv-log.txt"
) else (
  echo Ã»ÓÐÖ÷½ø³ÌÈÕÖ¾£ºexe ÔÚÖ´ÐÐÒµÎñ´úÂëÖ®Ç°¾ÍÍË³ö£¨¶à°ëÊÇÉ³Ïä/°²È«²ßÂÔÀ¹½Ø£©
)
echo.
echo ÐèÒªÍêÕû»·¾³ÐÅÏ¢ÇëÔËÐÐ Õï¶Ï.bat
pause
exit /b 1

rem ---------- Ô´ÂëÄ£Ê½ ----------
:DEV
where node >nul 2>nul
if errorlevel 1 (
  echo [´íÎó] ¼ÈÃ»ÓÐ app\SteamVault.exe£¬Ò²Ã»×° Node.js
  pause
  exit /b 1
)
if not exist "node_modules\electron" (
  echo Ê×´ÎÔËÐÐ£¬ÕýÔÚ°²×°ÒÀÀµ ...
  call npm install --no-audit --no-fund
  if errorlevel 1 (
    echo [´íÎó] ÒÀÀµ°²×°Ê§°Ü
    pause
    exit /b 1
  )
)
echo ¹¹½¨½çÃæ ...
call npm run build
if errorlevel 1 (
  echo [´íÎó] ¹¹½¨Ê§°Ü
  pause
  exit /b 1
)
echo Æô¶¯ SteamVault£¨Ô´ÂëÄ£Ê½£¬´øÉ³Ïä²ÎÊý£©...
call npx electron . %FLAGS%
exit /b %ERRORLEVEL%

:OK
echo ÒÑÆô¶¯£¨ÒÑ¹Ø±ÕÉ³ÏäÓëÓ²¼þ¼ÓËÙ£©¡£
"%SYS%\ping.exe" -n 3 127.0.0.1 >nul
exit /b 0

:OK2
echo ÒÑÓÃÄ¬ÈÏ²ÎÊýÆô¶¯¡£
"%SYS%\ping.exe" -n 4 127.0.0.1 >nul
exit /b 0
