@echo off
setlocal
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Neko needs Node.js 22 or newer. Install the LTS version from https://nodejs.org/
  pause
  exit /b 1
)
node src\server.mjs --open
if errorlevel 1 pause
