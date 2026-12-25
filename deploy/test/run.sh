#!/usr/bin/env bash
# Starts the whole server setup on this computer with stand-ins for the bucket and the mail service, uses it, breaks it and restores it.
# Needs Docker, Node 22, openssl and age, and the ports 80, 443 and 8025.   deploy/test/run.sh [keep]
set -euo pipefail
cd "$(dirname "$0")/.."
export COMPOSE_PROJECT_NAME=auxzon-test AUXZON_ENV=test/run/server.env AUXZON_STATE=test/run/state AUXZON_COMPOSE=test/compose.yml AUXZON_CURL=-k AUXZON_YES=yes AUXZON_WAIT=${AUXZON_WAIT:-240}
export NODE_TLS_REJECT_UNAUTHORIZED=0 NODE_NO_WARNINGS=1 # the certificate for localhost is Caddy's own; this script only talks to this computer
down() { TAG=x docker compose --env-file "$AUXZON_ENV" -f compose.yml -f test/compose.yml --profile tool down -v --remove-orphans >/dev/null 2>&1 || true; }
fail() { echo "FAILED: $*" >&2; exit 1; }
# After a failure: what listens on the ports this needs, or is still closing on them.
holders() { echo "== ports 80, 443 and 8025"; { sudo -n ss -Hanptu || ss -Hanptu; } 2>/dev/null | grep -E ":(80|443|8025) " | awk '$5 ~ /:(80|443|8025)$/' || true; }
[ -f "$AUXZON_ENV" ] && down
rm -rf test/run; mkdir -p test/run/tls
[ "${1:-}" = keep ] || trap 'c=$?; [ $c = 0 ] || TAG=x docker compose --env-file "$AUXZON_ENV" -f compose.yml -f test/compose.yml logs --tail 40 api reader web caddy backup 2>&1 | tail -120; [ $c = 0 ] || holders; down; exit $c' EXIT
openssl req -x509 -newkey rsa:2048 -nodes -days 2 -subj /CN=mail -addext subjectAltName=DNS:mail -keyout test/run/tls/mail.key -out test/run/tls/mail.crt 2>/dev/null; chmod 644 test/run/tls/*
age-keygen -o test/run/backup.key 2>/dev/null; age-keygen -o test/run/wrong.key 2>/dev/null
part() { echo "== $((SECONDS))s  $*"; }

part "settings"
./auxzon setup >/dev/null; [ "$(stat -c %a "$AUXZON_ENV")" = 600 ] || fail "the settings can be read by others"
./auxzon setup >/dev/null 2>&1 && fail "setup wrote over the settings"
{ ./auxzon update here 2>&1 || true; } | grep -q "Fill in these settings.*DOMAIN.*SMTP_URL" || fail "empty settings were not named"
set_() { sed -i "s|^$1=.*|$1=$2|" "$AUXZON_ENV"; }
set_ DOMAIN localhost; set_ ALERT_EMAIL ops@example.test; set_ SMTP_URL smtp://mail:1025; set_ S3_BUCKET papers; set_ S3_ENDPOINT http://s3:7070; set_ S3_ACCESS_KEY_ID test-access; set_ S3_SECRET_ACCESS_KEY test-secret-key; set_ BACKUP_PUBLIC_KEY "$(age-keygen -y test/run/backup.key)"

part "first start"; TAG=x docker compose --env-file "$AUXZON_ENV" -f compose.yml -f test/compose.yml up -d s3 mail >/dev/null 2>&1
sed -i 's/^S3_REGION=.*/S3_REGION=us-east-1/' "$AUXZON_ENV"; ./auxzon update here >test/run/out 2>&1 && fail "a wrong bucket setting went unnoticed"
grep -q "could not be copied to the bucket.*region" test/run/out || { tail -5 test/run/out; fail "the reason was not given"; }; set_ S3_REGION ap-south-1
./auxzon update here
part "a person uses it"; node test/user.mjs first
./auxzon backup; NAME=$(./auxzon backups | tail -1 | cut -d' ' -f1); [[ $NAME == auxzon-*.dump.age ]] || fail "no copy in the bucket"
node test/user.mjs later

part "the same update again"; ./auxzon update here >/dev/null; node test/user.mjs both
part "a version that does not start"
GOOD=$(cat test/run/state/live)
cat > test/run/broken.sh <<'B'
for p in api web; do docker tag "auxzon-$p:$GOOD" "auxzon-$p:$TAG"; done
printf 'FROM auxzon-api:%s\nCMD ["node","-e","process.exit(1)"]\n' "$GOOD" | docker build -q -t "auxzon-api:$TAG" - >/dev/null
B
chmod +x test/run/broken.sh; sed -i '1i #!/usr/bin/env bash' test/run/broken.sh
# A made-up version number, so that it differs from the one that runs.
echo "good-$GOOD" > test/run/state/live; for p in api web; do docker tag "auxzon-$p:$GOOD" "auxzon-$p:good-$GOOD"; done
GOOD="good-$GOOD" AUXZON_WAIT=30 AUXZON_BUILD=$PWD/test/run/broken.sh ./auxzon update here >test/run/out 2>&1 && fail "a broken version counted as good"
grep -q "was started again, and it works" test/run/out || { cat test/run/out; fail "the older version did not come back"; }
[ "$(cat test/run/state/live)" = "good-$GOOD" ] || fail "the broken version is written down as live"
node test/user.mjs both

part "a table update that fails"
cat > test/run/badtable.sh <<'B'
#!/usr/bin/env bash
docker tag "auxzon-web:$GOOD" "auxzon-web:$TAG"
printf 'FROM auxzon-api:%s\nUSER root\nRUN echo "create table half (x int); select no_such_thing;" > migrations/999_bad.sql\nUSER app\n' "$GOOD" | docker build -q -t "auxzon-api:$TAG" - >/dev/null
B
chmod +x test/run/badtable.sh; GOOD="good-$GOOD" AUXZON_BUILD=$PWD/test/run/badtable.sh ./auxzon update here >test/run/out 2>&1 && fail "a failed table update went unnoticed"
grep -q "The step that failed was undone" test/run/out || { cat test/run/out; fail "no reason was given"; }; node test/user.mjs both

part "restore with the wrong key"; ./auxzon restore "$NAME" test/run/wrong.key >test/run/out 2>&1 && fail "restored with a wrong key"
grep -q "The database is as it was" test/run/out || { cat test/run/out; fail "no way back"; }; sleep 5; for i in $(seq 30); do curl -fsk https://localhost/api/health >/dev/null && break; sleep 2; done; node test/user.mjs both
part "restore, with the copy on this server gone"; docker run --rm -v auxzon-test_backups:/b --entrypoint sh postgres:16 -c 'rm -f /b/*'
./auxzon restore "$NAME" test/run/backup.key | tee test/run/out; node test/user.mjs restored
./auxzon forget "$(grep -o 'before_restore_[0-9_]*' test/run/out | head -1)"; ./auxzon check

part "what can reach what"
dc() { TAG=$(cat test/run/state/live) docker compose --env-file "$AUXZON_ENV" -f compose.yml -f test/compose.yml "$@"; }
open=$(docker ps --filter "label=com.docker.compose.project=$COMPOSE_PROJECT_NAME" --format '{{.Names}} {{.Ports}}' | grep -v -- '-mail-' | grep -oE '(0\.0\.0\.0|\[::\]):[0-9]+' | sed 's/.*://' | sort -u | xargs)
[ "$open" = "443 80" ] || fail "open ports: $open"
dc exec -T web node -e "require('net').connect(5432,'postgres').on('connect',()=>process.exit(1)).on('error',()=>process.exit(0))" || fail "the web app can reach the database"
dc exec -T caddy sh -c 'wget -T3 -qO- http://api:4000/api/health' >/dev/null 2>&1 && fail "the outside door can reach the API directly"
dc exec -T web printenv | grep -E "MASTER_KEY|PASSWORD|DATABASE" && fail "the web app has secrets"
dc exec -T backup printenv | grep -E "MASTER_KEY" && fail "the backup has the master key"
dc exec -T api printenv | grep -E "OWNER" && fail "the app has the owner's password"
for s in api web backup; do [ "$(dc exec -T $s id -u)" != 0 ] || fail "$s runs as root"; dc exec -T $s sh -c 'touch /app/x' 2>/dev/null && fail "$s can change its own files"; done
dc exec -T postgres psql -w "postgres://auxzon_app@postgres/auxzon_legal?sslmode=disable" -c 'select 1' >/dev/null 2>&1 && fail "the database opened without a password"
[ "$(dc exec -T reader sh -c 'ls /sys/class/net')" = lo ] || fail "the file reader has a network"
dc exec -T reader printenv | grep -E "KEY|PASSWORD|DATABASE|SMTP|S3_" && fail "the file reader has secrets"
for f in /app/x /tmp/x /dev/shm/x /x; do dc exec -T reader sh -c "touch $f" 2>/dev/null && fail "the file reader can write to $f"; done
dc exec -T -u 123456:123456 reader sh -c 'touch /run/reader/x' 2>/dev/null && fail "someone else can write beside the socket"
dc exec -T -u 123456:123456 reader node -e "require('net').connect('/run/reader/socket').on('connect',()=>process.exit(1)).on('error',()=>process.exit(0))" || fail "a file's own process can use the socket"
part "the app without the file reader"; dc stop -t 5 reader >/dev/null 2>&1; sleep 31; [ "$(curl -sk -o /dev/null -w '%{http_code}' https://localhost/api/health/ready)" = 503 ] || fail "a missing file reader went unnoticed"
dc start reader >/dev/null 2>&1; for i in $(seq 40); do curl -fsk https://localhost/api/health/ready >/dev/null && break; sleep 2; done; node test/user.mjs reads
part "all passed"
