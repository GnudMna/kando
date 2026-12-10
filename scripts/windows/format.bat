@echo off
REM ========================================================================
REM Script Name : format.bat
REM Description : Run ESLint autofix and Prettier (Windows)
REM Usage       : format.bat
REM ========================================================================
REM Note: keep this file ASCII-only. cmd.exe misreads UTF-8 batch files
REM       (even after chcp 65001) and can run parts of comments as commands.

setlocal
set SCRIPT_DIR=%~dp0
call "%SCRIPT_DIR%..\common\cd-project-root.bat"

echo Running ESLint autofix and Prettier...
echo.

echo Shared types: ESLint autofix...
call pnpm --filter @kando/types run lint:fix
if errorlevel 1 (
    echo Shared types: ESLint autofix failed.
    call "%SCRIPT_DIR%..\common\pause-if-interactive.bat"
    exit /b 1
)
echo.

echo Backend: ESLint autofix...
call pnpm --filter ./backend run lint:fix
if errorlevel 1 (
    echo Backend: ESLint autofix failed.
    call "%SCRIPT_DIR%..\common\pause-if-interactive.bat"
    exit /b 1
)
echo.

echo Frontend: ESLint autofix...
call pnpm --filter ./frontend run lint:fix
if errorlevel 1 (
    echo Frontend: ESLint autofix failed.
    call "%SCRIPT_DIR%..\common\pause-if-interactive.bat"
    exit /b 1
)
echo.

echo Backend: Prettier...
call pnpm --filter ./backend run format
if errorlevel 1 (
    echo Backend: Prettier failed.
    call "%SCRIPT_DIR%..\common\pause-if-interactive.bat"
    exit /b 1
)
echo.

echo Frontend: Prettier...
call pnpm --filter ./frontend run format
if errorlevel 1 (
    echo Frontend: Prettier failed.
    call "%SCRIPT_DIR%..\common\pause-if-interactive.bat"
    exit /b 1
)
echo.

echo Shared types: Prettier...
call pnpm --filter ./packages/types run format
if errorlevel 1 (
    echo Shared types: Prettier failed.
    call "%SCRIPT_DIR%..\common\pause-if-interactive.bat"
    exit /b 1
)
echo.
echo ESLint autofix and Prettier completed.
call "%SCRIPT_DIR%..\common\pause-if-interactive.bat"
