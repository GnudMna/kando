@echo off
REM ========================================================================
REM Script Name : dev.bat
REM Description : Start the dev servers (Windows)
REM Usage       : dev.bat [--install|-i]
REM ========================================================================
REM Note: keep this file ASCII-only. cmd.exe misreads UTF-8 batch files
REM       (even after chcp 65001) and can run parts of comments as commands.

setlocal
set SCRIPT_DIR=%~dp0
call "%SCRIPT_DIR%..\common\cd-project-root.bat"

set INSTALL=false
for %%A in (%*) do (
    if "%%~A"=="--install" set INSTALL=true
    if "%%~A"=="-i" set INSTALL=true
)

echo Starting Kando in development mode...
echo.

if "%INSTALL%"=="true" (
    echo Installing workspace dependencies...
    call pnpm install --frozen-lockfile
    if errorlevel 1 (
        echo Failed to install dependencies.
        call "%SCRIPT_DIR%..\common\pause-if-interactive.bat"
        exit /b 1
    )
    echo.
)

echo Backend: DB migration...
call pnpm --filter ./backend run migrate:dev
if errorlevel 1 (
    echo Backend: DB migration failed.
    call "%SCRIPT_DIR%..\common\pause-if-interactive.bat"
    exit /b 1
)
echo.

REM Vite 8 scans dependencies at startup, so @kando/types dist is needed first

echo Shared types: build...
call pnpm --filter @kando/types run build
if errorlevel 1 (
    echo Shared types: build failed.
    call "%SCRIPT_DIR%..\common\pause-if-interactive.bat"
    exit /b 1
)
echo.

echo Starting backend API (port 3001)...
start "Kando Backend" /d "%PROJECT_ROOT%\backend" cmd /k pnpm run dev

echo Starting frontend Vite (port 5173)...
start "Kando Frontend" /d "%PROJECT_ROOT%\frontend" cmd /k pnpm run dev --host

echo.
echo Dev servers started. Close each window to stop its server.
