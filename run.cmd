@echo off
setlocal
title Alami (Nouba) - server
cd /d "%~dp0"


REM  Usage:
REM    run.cmd         -> development mode (hot reload)          http://localhost:3000
REM    run.cmd prod    -> production build + start (PWA / service worker active)

where node >nul 2>nul
if errorlevel 1 (
  echo [X] Node.js is not installed. Install Node 20+ from https://nodejs.org and run again.
  pause
  exit /b 1
)

if not exist "node_modules\next\package.json" (
  echo [*] Installing dependencies...
  call npm install
  if errorlevel 1 goto :fail
)

if not exist ".env.local" (
  copy /Y ".env.example" ".env.local" >nul
  echo.
  echo [!] .env.local was created. Fill in your Supabase URL, service_role key,
  echo     ADMIN_PASSWORD and SESSION_SECRET, save the file, then close Notepad.
  echo.
  notepad ".env.local"
)

if not exist "public\icons\icon-192.png" call node scripts\gen-icons.mjs

REM Open the browser as soon as the server answers
start "" /b powershell -NoProfile -WindowStyle Hidden -Command "for($i=0;$i -lt 120;$i++){try{Invoke-WebRequest 'http://localhost:3000/api/public/branches' -UseBasicParsing -TimeoutSec 3 | Out-Null; break}catch{ if($_.Exception.Response){break}; Start-Sleep -Seconds 1}}; Start-Process 'http://localhost:3000'"

if /I "%~1"=="prod" (
  echo [*] Building production bundle...
  call npm run build
  if errorlevel 1 goto :fail
  echo [*] Starting production server on http://localhost:3000
  call npm run start
) else (
  echo [*] Starting dev server on http://localhost:3000  (Ctrl+C to stop)
  call npm run dev
)
goto :eof

:fail
echo.
echo [X] Something went wrong. See the messages above.
pause
exit /b 1
