@echo off
REM ========================================================================
REM Script Name : db-restore.bat
REM Description : Restores a logical PostgreSQL backup into the running db service
REM Usage       : db-restore.bat <backup-file.sql> [--yes] [--skip-backup]
REM ========================================================================

setlocal EnableDelayedExpansion

set SCRIPT_DIR=%~dp0
call "%SCRIPT_DIR%..\common\cd-project-root.bat"

if "%~1"=="" goto usage

set BACKUP_FILE=%~1
set ASSUME_YES=
set SKIP_BACKUP=

:parse_options
if "%~2"=="" goto options_done
if /I "%~2"=="--yes" (
    set ASSUME_YES=1
) else if /I "%~2"=="--skip-backup" (
    set SKIP_BACKUP=1
) else (
    goto usage
)
shift /2
goto parse_options

:options_done
if not exist "%BACKUP_FILE%" (
    echo Backup file not found: %BACKUP_FILE%
    call "%SCRIPT_DIR%..\common\pause-if-interactive.bat"
    exit /b 1
)

set DB_RUNNING=
for /f %%I in ('docker compose ps --status running --services db') do set DB_RUNNING=%%I
if not "%DB_RUNNING%"=="db" (
    echo The db service is not running. Start it with: docker compose up -d db
    call "%SCRIPT_DIR%..\common\pause-if-interactive.bat"
    exit /b 1
)

REM A truncated dump ends without an error, so psql would commit a partial restore
findstr /b /c:"-- PostgreSQL database dump complete" "%BACKUP_FILE%" >nul
if errorlevel 1 (
    echo Backup file is incomplete or not a pg_dump SQL file: %BACKUP_FILE%
    call "%SCRIPT_DIR%..\common\pause-if-interactive.bat"
    exit /b 1
)

if not defined ASSUME_YES (
    echo This operation will erase current database contents before restore.
    choice /C YN /M "Continue"
    if errorlevel 2 (
        echo Restore canceled.
        call "%SCRIPT_DIR%..\common\pause-if-interactive.bat"
        exit /b 0
    )
)

set BACKEND_WAS_RUNNING=
for /f %%I in ('docker compose ps --status running --status restarting --services backend') do set BACKEND_WAS_RUNNING=1

set EXIT_CODE=1

if defined BACKEND_WAS_RUNNING (
    echo Stopping backend...
    docker compose stop backend
    if errorlevel 1 (
        echo Failed to stop backend.
        goto finish
    )
)

if defined SKIP_BACKUP (
    echo Skipping the backup of the current database.
    goto restore
)

echo Backing up the current database...
set KANDO_NO_PAUSE=1
call "%SCRIPT_DIR%db-backup.bat"
if errorlevel 1 (
    set KANDO_NO_PAUSE=
    echo Restore canceled. To restore without this backup, add --skip-backup.
    goto finish
)
set KANDO_NO_PAUSE=

:restore

REM Copy the whole file into the container before running psql: if the stream is cut off,
REM psql would take it as the end of the script and commit what it has received
echo Restoring from: %BACKUP_FILE%
docker compose exec -T db sh -c "f=$(mktemp) && cat > $f && grep -q '^-- PostgreSQL database dump complete' $f && psql -v ON_ERROR_STOP=1 -U $POSTGRES_USER -d $POSTGRES_DB --single-transaction -c 'DROP SCHEMA public CASCADE; CREATE SCHEMA public;' -f $f; rc=$?; rm -f $f; exit $rc" < "%BACKUP_FILE%"
if errorlevel 1 (
    echo Restore failed. An SQL error leaves the database unchanged.
    echo If the connection to the container was lost, check the data: the restore may have completed.
    goto finish
)

echo Restore completed.
set EXIT_CODE=0

:finish
if defined BACKEND_WAS_RUNNING (
    echo Starting backend...
    docker compose start backend
    if errorlevel 1 echo Failed to start backend. Run: docker compose start backend
)
call "%SCRIPT_DIR%..\common\pause-if-interactive.bat"
exit /b %EXIT_CODE%

:usage
echo Usage: %~nx0 ^<backup-file.sql^> [--yes] [--skip-backup]
call "%SCRIPT_DIR%..\common\pause-if-interactive.bat"
exit /b 1
