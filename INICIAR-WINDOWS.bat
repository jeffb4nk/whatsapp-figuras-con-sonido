@echo off
rem Instala lo que falta y enciende el bot. Basta con hacer doble clic en este archivo.
title Figuras con sonido para WhatsApp
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\iniciar.ps1"
if errorlevel 1 pause
