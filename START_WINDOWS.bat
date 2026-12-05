@echo off
setlocal
cd /d "%~dp0"
title FiberOps - Task Logger

where node >nul 2>nul
if errorlevel 1 (
  echo Node.js 20.18 or newer is required. Install Node.js LTS and retry.
  pause
  exit /b 1
)

node -e "const v=process.versions.node.split('.').map(Number); if(v[0]<20 || (v[0]===20 && v[1]<18)){process.exit(1)}"
if errorlevel 1 (
  echo Your Node.js version is too old. Install Node.js 20.18 or newer.
  pause
  exit /b 1
)

if not exist "node_modules\express" (
  echo Installing FiberOps server dependencies...
  call npm install --no-audit --no-fund
  if errorlevel 1 (
    echo Dependency installation failed. Check your internet connection.
    pause
    exit /b 1
  )
)

if "%SETUP_KEY%"=="" (
  for /f "delims=" %%I in ('powershell -NoProfile -Command "$b=New-Object byte[] 32; [Security.Cryptography.RandomNumberGenerator]::Fill($b); [Convert]::ToBase64String($b)"') do set "SETUP_KEY=%%I"
  echo.
  echo First-run setup key (keep it private):
  echo %SETUP_KEY%
  echo.
  echo Enter this key on the FiberOps first-run setup page.
)

set "APP_TIME_ZONE=Asia/Kolkata"
set "DATA_DIR=%~dp0data"
if not exist "%DATA_DIR%" mkdir "%DATA_DIR%"

echo Starting FiberOps on http://localhost:3000 ...
echo Local testing uses JSON file storage. Cloud deployment uses DATABASE_URL for Neon PostgreSQL.
call npm start
pause
