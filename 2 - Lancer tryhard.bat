@echo off
title tryhard.app
cd /d "%~dp0"
if not exist "node_modules\electron" (
  call "1 - Premier lancement.bat"
  exit /b
)
call npm start
if errorlevel 1 pause
