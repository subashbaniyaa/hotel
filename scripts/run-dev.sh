#!/usr/bin/env bash
set -euo pipefail

APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
DATA_DIR="${MOTEL_DATA_DIR:-$APP_DIR/.data/mysql}"
DB_PORT="${DB_PORT:-3307}"
WEB_PORT="${PORT:-5000}"
SOCKET="$DATA_DIR/mariadb.sock"
DB_PID=""

mkdir -p "$DATA_DIR"

if [[ ! -d "$DATA_DIR/mysql" ]]; then
  mariadb-install-db \
    --datadir="$DATA_DIR" \
    --auth-root-authentication-method=normal \
    --skip-test-db \
    --user="$(id -un)"
fi

mariadbd \
  --no-defaults \
  --user="$(id -un)" \
  --datadir="$DATA_DIR" \
  --socket="$SOCKET" \
  --pid-file="$DATA_DIR/mariadb.pid" \
  --log-error="$DATA_DIR/mariadb.log" \
  --port="$DB_PORT" \
  --bind-address=127.0.0.1 &
DB_PID=$!

cleanup() {
  if [[ -n "$DB_PID" ]] && kill -0 "$DB_PID" 2>/dev/null; then
    kill "$DB_PID"
    wait "$DB_PID" || true
  fi
}
trap cleanup EXIT INT TERM

ready=0
for _ in $(seq 1 30); do
  if mariadb-admin --socket="$SOCKET" --user=root ping --silent >/dev/null 2>&1; then
    ready=1
    break
  fi
  if ! kill -0 "$DB_PID" 2>/dev/null; then
    cat "$DATA_DIR/mariadb.log" >&2
    exit 1
  fi
  sleep 1
done

if [[ "$ready" -ne 1 ]]; then
  cat "$DATA_DIR/mariadb.log" >&2
  echo "MariaDB did not become ready within 30 seconds." >&2
  exit 1
fi

mariadb --socket="$SOCKET" --user=root -e \
  "CREATE DATABASE IF NOT EXISTS hotel CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci"
mariadb --socket="$SOCKET" --user=root hotel < "$APP_DIR/db/bootstrap.sql"

export DB_HOST=127.0.0.1
export DB_PORT
export DB_USER=root
export DB_PASSWORD=""
export DB_NAME=hotel

cd "$APP_DIR"
php -S "0.0.0.0:$WEB_PORT" -t "$APP_DIR" "$APP_DIR/scripts/router.php"
