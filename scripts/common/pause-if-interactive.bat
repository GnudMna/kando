@echo off
REM ========================================================================
REM Script Name : pause-if-interactive.bat
REM Description : Pause only when the script was started by double-click
REM               (skipped under pnpm, CI, or an already open terminal)
REM Usage       : call "%SCRIPT_DIR%..\common\pause-if-interactive.bat"
REM ========================================================================

if defined CI exit /b 0
if defined KANDO_NO_PAUSE exit /b 0
if defined npm_lifecycle_event exit /b 0
REM Strip quotes first so that & or ^ in the path cannot break the line
set "CMDLINE=%cmdcmdline:"=%"
if "%CMDLINE:/c=%"=="%CMDLINE%" exit /b 0
pause
