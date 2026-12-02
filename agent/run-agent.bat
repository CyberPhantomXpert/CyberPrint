@echo off
cd /d "%~dp0"
title CyberPrint - Agent Console
echo ========================================================
echo  CyberPrint Agent (Console Mode)
echo ========================================================
echo  Agar background mein chalana hai toh 'start-agent.bat' chalayein.
echo.
python "agent.py"
pause
