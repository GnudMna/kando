@echo off
REM ========================================================================
REM Script Name : check-audit.bat
REM Description : Check production dependencies for vulnerabilities (pnpm audit)
REM Usage       : check-audit.bat
REM ========================================================================
REM Note: keep this file ASCII-only. cmd.exe misreads UTF-8 batch files
REM       (even after chcp 65001) and can run parts of comments as commands.

setlocal
set SCRIPT_DIR=%~dp0
call "%SCRIPT_DIR%..\common\cd-project-root.bat"

call pnpm run check:audit
exit /b %ERRORLEVEL%
