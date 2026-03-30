@echo off
title Bot Suporte Tecnico - WhatsApp
color 0A

echo.
echo  ==========================================
echo   BOT SUPORTE TECNICO - WhatsApp
echo  ==========================================
echo.

:: Verificar se Node.js esta instalado
where node >nul 2>nul
if %errorlevel% neq 0 (
    color 0C
    echo  [ERRO] Node.js nao encontrado!
    echo.
    echo  Por favor instale o Node.js em:
    echo  https://nodejs.org  (versao LTS recomendada)
    echo.
    pause
    exit
)

:: Verificar se as dependencias estao instaladas
if not exist "node_modules" (
    echo  Instalando dependencias pela primeira vez...
    echo  (isso pode demorar alguns minutos)
    echo.
    call npm install
    echo.
)

echo  Iniciando o bot...
echo  Acesse o painel em: http://localhost:3000
echo.
echo  Para parar o bot pressione CTRL+C
echo.

:: Abrir o navegador automaticamente apos 3 segundos
start /b cmd /c "timeout /t 3 /nobreak >nul && start http://localhost:3001"

node server.js

pause
