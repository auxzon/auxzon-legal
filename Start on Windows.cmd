@echo off
rem Double-click this to try the app on a Windows computer. See "Try it on your computer" in README.md.
cd /d "%~dp0"
title Auxzon Legal
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js is not installed. Get version 22 or later from https://nodejs.org and then open this file again.
  goto end
)
if not exist "node_modules\.package-lock.json" (
  echo Installing. This takes a few minutes the first time.
  call npm install --no-audit --no-fund
  if errorlevel 1 goto end
)
node scripts\local.mjs %*
:end
if not defined CI pause
