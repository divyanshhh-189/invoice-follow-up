@echo off
title Invoice Follow-Up
if not exist "%~dp0tools\install.ps1" (
  echo The rest of the app was not found. Unzip the whole folder first, then open this file from inside it.
  pause
  exit /b 1
)
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0tools\install.ps1"
pause
