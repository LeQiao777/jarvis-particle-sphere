@echo off
setlocal
title Jarvis - Local Server
pushd "%~dp0" || exit /b 1
where node.exe >nul 2>nul
if errorlevel 1 (
  echo Node.js was not found. Please install Node.js and try again.
  pause
  exit /b 1
)
node.exe server.cjs
if errorlevel 1 pause
popd
endlocal
