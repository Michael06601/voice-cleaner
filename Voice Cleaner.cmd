@echo off
title Voice Cleaner
cd /d "%~dp0"
where node >nul 2>nul || (echo Voice Cleaner needs Node.js. Get it from https://nodejs.org, then try again. & pause & exit /b 1)
if not exist node_modules call npm install || (pause & exit /b 1)
if not exist dist call npm run build || (pause & exit /b 1)
echo Voice Cleaner is running. Keep this window open while you use it.
call npx vite preview --port 4180 --strictPort --open
pause
