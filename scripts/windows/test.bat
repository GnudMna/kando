@echo off
REM ========================================================================
REM Script Name : test.bat
REM Description : Run lint, typecheck, and tests (Windows)
REM Usage       : test.bat [--install|-i]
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

echo Running quality checks (lint / typecheck / tests)...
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

echo.
echo Shared types: lint...
call pnpm --filter @kando/types run lint
if errorlevel 1 (
    echo Shared types: lint failed.
    call "%SCRIPT_DIR%..\common\pause-if-interactive.bat"
    exit /b 1
)
echo.

echo Shared types: typecheck...
call pnpm --filter @kando/types run typecheck
if errorlevel 1 (
    echo Shared types: typecheck failed.
    call "%SCRIPT_DIR%..\common\pause-if-interactive.bat"
    exit /b 1
)
echo.

echo Shared types: unit tests...
call pnpm --filter @kando/types run test
if errorlevel 1 (
    echo Shared types: unit tests failed.
    call "%SCRIPT_DIR%..\common\pause-if-interactive.bat"
    exit /b 1
)
echo.

echo Shared types: coverage...
call pnpm --filter @kando/types run test:coverage
if errorlevel 1 (
    echo Shared types: coverage failed.
    call "%SCRIPT_DIR%..\common\pause-if-interactive.bat"
    exit /b 1
)
echo.

echo Backend: lint...
call pnpm --filter ./backend run lint
if errorlevel 1 (
    echo Backend: lint failed.
    call "%SCRIPT_DIR%..\common\pause-if-interactive.bat"
    exit /b 1
)
echo.

echo Backend: typecheck...
call pnpm --filter ./backend run typecheck
if errorlevel 1 (
    echo Backend: typecheck failed.
    call "%SCRIPT_DIR%..\common\pause-if-interactive.bat"
    exit /b 1
)
echo.

echo Backend: unit tests...
call pnpm --filter ./backend test
if errorlevel 1 (
    echo Backend: unit tests failed.
    call "%SCRIPT_DIR%..\common\pause-if-interactive.bat"
    exit /b 1
)
echo.

echo Backend: router tests...
call pnpm --filter ./backend run test:router
if errorlevel 1 (
    echo Backend: router tests failed.
    call "%SCRIPT_DIR%..\common\pause-if-interactive.bat"
    exit /b 1
)
echo.

echo Backend: coverage...
call pnpm --filter ./backend run test:coverage
if errorlevel 1 (
    echo Backend: coverage failed.
    call "%SCRIPT_DIR%..\common\pause-if-interactive.bat"
    exit /b 1
)
echo.

echo Frontend: lint...
call pnpm --filter ./frontend run lint
if errorlevel 1 (
    echo Frontend: lint failed.
    call "%SCRIPT_DIR%..\common\pause-if-interactive.bat"
    exit /b 1
)
echo.

echo Frontend: typecheck...
call pnpm --filter ./frontend run typecheck
if errorlevel 1 (
    echo Frontend: typecheck failed.
    call "%SCRIPT_DIR%..\common\pause-if-interactive.bat"
    exit /b 1
)
echo.

echo Frontend: unit tests...
call pnpm --filter ./frontend test
if errorlevel 1 (
    echo Frontend: unit tests failed.
    call "%SCRIPT_DIR%..\common\pause-if-interactive.bat"
    exit /b 1
)
echo.

echo Frontend: coverage...
call pnpm --filter ./frontend run test:coverage
if errorlevel 1 (
    echo Frontend: coverage failed.
    call "%SCRIPT_DIR%..\common\pause-if-interactive.bat"
    exit /b 1
)
echo.
echo All quality checks passed.
echo Run E2E tests separately with: pnpm run test:e2e
call "%SCRIPT_DIR%..\common\pause-if-interactive.bat"
