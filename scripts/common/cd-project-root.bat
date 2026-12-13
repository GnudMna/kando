@echo off
REM ========================================================================
REM Script Name : cd-project-root.bat
REM Description : Change the current directory to the project root
REM               (sets PROJECT_ROOT; call it after setlocal in the caller)
REM Usage       : call "%SCRIPT_DIR%..\common\cd-project-root.bat"
REM ========================================================================

for %%I in ("%~dp0..\..") do set PROJECT_ROOT=%%~fI
cd /d "%PROJECT_ROOT%"
