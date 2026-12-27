#!/bin/bash
# ========================================================================
# Script Name : db-restore.sh
# Description : Restores a logical PostgreSQL backup into the running db service
# Usage       : ./db-restore.sh <backup-file.sql> [--yes] [--skip-backup]
# ========================================================================

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
source "$SCRIPT_DIR/../common/cd-project-root.sh"

usage() {
    echo "Usage: $0 <backup-file.sql> [--yes] [--skip-backup]"
    exit 1
}

[[ $# -ge 1 ]] || usage

BACKUP_FILE="$1"
shift

ASSUME_YES=""
SKIP_BACKUP=""
for arg in "$@"; do
    case "$arg" in
        --yes) ASSUME_YES=1 ;;
        --skip-backup) SKIP_BACKUP=1 ;;
        *) usage ;;
    esac
done

if [[ ! -f "$BACKUP_FILE" ]]; then
    echo "Backup file not found: $BACKUP_FILE"
    exit 1
fi

if ! docker compose ps --status running --services db | grep -q '^db$'; then
    echo "The db service is not running. Start it with: docker compose up -d db"
    exit 1
fi

# A truncated dump ends without an error, so psql would commit a partial restore
DUMP_END="^-- PostgreSQL database dump complete"
if ! grep -q -e "$DUMP_END" "$BACKUP_FILE"; then
    echo "Backup file is incomplete or not a pg_dump SQL file: $BACKUP_FILE"
    exit 1
fi

if [[ -z "$ASSUME_YES" ]]; then
    echo "This operation will erase current database contents before restore."
    read -r -p "Type YES to continue: " CONFIRM
    if [[ "$CONFIRM" != "YES" ]]; then
        echo "Restore canceled."
        exit 0
    fi
fi

BACKEND_WAS_RUNNING="$(docker compose ps --status running --status restarting --services backend)"

start_backend() {
    if [[ -n "$BACKEND_WAS_RUNNING" ]]; then
        echo "Starting backend..."
        docker compose start backend || echo "Failed to start backend. Run: docker compose start backend"
    fi
}

if [[ -n "$BACKEND_WAS_RUNNING" ]]; then
    echo "Stopping backend..."
    trap start_backend EXIT
    docker compose stop backend
fi

if [[ -n "$SKIP_BACKUP" ]]; then
    echo "Skipping the backup of the current database."
else
    echo "Backing up the current database..."
    if ! bash "$SCRIPT_DIR/db-backup.sh"; then
        echo "Restore canceled. To restore without this backup, add --skip-backup."
        exit 1
    fi
fi

# Copy the whole file into the container before running psql: if the stream is cut off,
# psql would take it as the end of the script and commit what it has received
echo "Restoring from: $BACKUP_FILE"
if ! docker compose exec -T db sh -c 'f=$(mktemp) && cat > "$f" && grep -q "^-- PostgreSQL database dump complete" "$f" && psql -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB" --single-transaction -c "DROP SCHEMA public CASCADE; CREATE SCHEMA public;" -f "$f"; rc=$?; rm -f "$f"; exit $rc' < "$BACKUP_FILE"; then
    echo "Restore failed. An SQL error leaves the database unchanged."
    echo "If the connection to the container was lost, check the data: the restore may have completed."
    exit 1
fi

echo "Restore completed."
