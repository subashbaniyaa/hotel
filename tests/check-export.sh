#!/usr/bin/env bash
set -euo pipefail
# Simulate the downloaded htdocs/motel layout with PHP's development server.
# XAMPP/Apache itself is not installed in this environment.
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
WORKSPACE="$(cd "$ROOT/../.." && pwd)"
SOCKET="$ROOT/.data/mysql/mariadb.sock"
TEST_DB="hotel_export_test_$(date +%s)_$$"
TEMP_DIR="$(mktemp -d "$WORKSPACE/generated-artifacts/export-check-XXXXXX")"
SERVER_PID=""
cleanup() {
  if [[ -n "$SERVER_PID" ]]; then
    kill "$SERVER_PID" 2>/dev/null || true
    wait "$SERVER_PID" 2>/dev/null || true
  fi
  case "$TEST_DB" in
    hotel_export_test_*) mariadb --socket="$SOCKET" --user=root -e "DROP DATABASE IF EXISTS \`$TEST_DB\`" ;;
  esac
  rm -rf "$TEMP_DIR"
}
trap cleanup EXIT

unzip -q "$WORKSPACE/generated-artifacts/hotel-heritage-xampp.zip" -d "$TEMP_DIR"
mariadb --socket="$SOCKET" --user=root -e "CREATE DATABASE \`$TEST_DB\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci"
mariadb --socket="$SOCKET" --user=root "$TEST_DB" < "$TEMP_DIR/motel/hotel.sql"
export DB_HOST=127.0.0.1 DB_PORT=3307 DB_USER=root DB_PASSWORD="" DB_NAME="$TEST_DB"
php "$TEMP_DIR/motel/tests/verify-demo.php"
# First-admin setup is tested only in this isolated throwaway database.
mariadb --socket="$SOCKET" --user=root "$TEST_DB" -e 'DELETE FROM customer'
php -S 127.0.0.1:8099 -t "$TEMP_DIR" "$TEMP_DIR/motel/scripts/router.php" > "$TEMP_DIR/server.log" 2>&1 &
SERVER_PID=$!
for _ in $(seq 1 20); do
  kill -0 "$SERVER_PID" 2>/dev/null || { cat "$TEMP_DIR/server.log"; exit 1; }
  if curl -fsS http://localhost:8099/motel/sign-in.php -o /dev/null 2>/dev/null; then break; fi
  sleep 0.2
done

curl -fsS -c "$TEMP_DIR/cookies" http://localhost:8099/motel/setup.php -o "$TEMP_DIR/setup.html"
TOKEN="$(php -r 'preg_match("/name=\"csrf_token\" value=\"([^\"]+)\"/", file_get_contents($argv[1]), $m); echo $m[1] ?? "";' "$TEMP_DIR/setup.html")"
test -n "$TOKEN"
PASSWORD="$(php -r 'echo bin2hex(random_bytes(16));')"
curl -fsS -b "$TEMP_DIR/cookies" -c "$TEMP_DIR/cookies" \
  --data-urlencode "csrf_token=$TOKEN" --data-urlencode "name=Offline Setup Test" \
  --data-urlencode "email=offline-admin@example.test" --data-urlencode "password=$PASSWORD" \
  http://localhost:8099/motel/setup.php -o "$TEMP_DIR/setup-result.html"
grep -q 'Administrator created' "$TEMP_DIR/setup-result.html"
echo 'PASS: first-admin setup in downloaded /motel/ folder'
curl -fsS -b "$TEMP_DIR/cookies" http://localhost:8099/motel/setup.php | grep -q 'Setup is locked'
echo 'PASS: first-admin setup locks after account creation'
php "$TEMP_DIR/motel/tests/http-regression.php" http://localhost:8099/motel/
for path in assets/js/jquery.min.js assets/js/bootstrap.bundle.min.js assets/js/jquery.dataTables.min.js assets/js/dataTables.select.min.js assets/css/fontawesome.min.css assets/webfonts/fa-solid-900.woff2; do
  curl -fsS "http://localhost:8099/motel/$path" -o /dev/null
done
echo 'PASS: bundled browser libraries and fonts served from /motel/'
if grep -Ei 'Fatal error|PHP Warning|PHP Deprecated|Uncaught' "$TEMP_DIR/server.log"; then exit 1; fi
echo 'PASS: exported project server log contains no PHP warnings or fatal errors'
