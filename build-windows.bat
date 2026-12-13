@echo off
setlocal
echo ============================================
echo   NeliPlay Desktop - Windows Installer Build
echo ============================================
echo.

where node >nul 2>nul
if errorlevel 1 (
  echo [ERROR] Node.js was not found on PATH. Please install Node.js LTS from https://nodejs.org/ and re-run this file.
  pause
  exit /b 1
)

echo [1/4] Installing web app dependencies...
call npm install
if errorlevel 1 (
  echo [ERROR] Root npm install failed.
  pause
  exit /b 1
)

echo [2/4] Building NeliPlay web bundle...
call npm run build
if errorlevel 1 (
  echo [ERROR] Web build failed.
  pause
  exit /b 1
)

echo [3/4] Installing Windows Electron packaging dependencies...
pushd desktop
call npm install
if errorlevel 1 (
  popd
  echo [ERROR] Desktop npm install failed.
  pause
  exit /b 1
)

echo [4/4] Building NeliPlay-Setup.exe and NeliPlay-Portable.exe...
call npm run desktop:win
if errorlevel 1 (
  popd
  echo [ERROR] Electron Windows build failed. Check output above.
  pause
  exit /b 1
)
popd

echo.
echo Done! Check the "release" folder for:
echo   - release\NeliPlay-Setup.exe     (Windows Installer)
echo   - release\NeliPlay-Portable.exe  (Portable Edition)
echo.
if exist release explorer release
pause
