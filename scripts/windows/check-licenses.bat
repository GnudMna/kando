@echo off
REM ========================================================================
REM Script Name : check-licenses.bat
REM Description : Check production dependency licenses (Blue Oak bronze or better)
REM Usage       : check-licenses.bat
REM ========================================================================
REM Note: keep this file ASCII-only. cmd.exe misreads UTF-8 batch files
REM       (even after chcp 65001) and can run parts of comments as commands.

setlocal
set SCRIPT_DIR=%~dp0
call "%SCRIPT_DIR%..\common\cd-project-root.bat"

call pnpm run check:licenses
exit /b %ERRORLEVEL%
