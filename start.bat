@echo off
rem InayaCorner — double-click to start the shop on this computer (http://localhost:3000)
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo.
  echo  Node.js is not installed.
  echo  Download the LTS version from https://nodejs.org , install it, then run this file again.
  echo.
  pause
  exit /b 1
)
if not exist node_modules (
  echo Installing packages for the first time...
  call npm install --omit=dev
)
echo.
echo  Starting InayaCorner... open http://localhost:3000 in your browser.
echo  (Your first Owner password is saved in data\initial-owner-password.txt)
echo.
call npm start
pause
