@echo off
chcp 65001 >nul
title 开发基地 - 本地底座
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo [停] 没找到 Node.js。
  echo 先装 Node 18 或更新版本： https://nodejs.org
  pause
  exit /b 1
)

echo 正在启动本地底座 http://127.0.0.1:3000
start "" http://127.0.0.1:3000
node runtime\server.js
pause
