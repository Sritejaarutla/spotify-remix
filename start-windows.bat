@echo off
rem Double-click to set up and run the demo, then open it in the browser.
title Spotify Remix
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js 22 or newer is needed: https://nodejs.org
  pause
  exit /b 1
)
echo Getting Spotify Remix ready. The first time takes a few minutes.
call npm install
if errorlevel 1 (
  echo Something went wrong. The reason is above.
  pause
  exit /b 1
)
rem Opens the browser as soon as the app answers.
start "" /min powershell -NoProfile -Command "for ($i = 0; $i -lt 300; $i++) { try { Invoke-WebRequest -UseBasicParsing http://localhost:4200/api/health | Out-Null; Start-Process http://localhost:4200; break } catch { Start-Sleep 2 } }"
echo To stop the app, press Ctrl+C here.
call npm run demo
pause
