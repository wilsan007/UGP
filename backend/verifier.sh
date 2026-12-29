#!/bin/sh
# Vérifie le noyau Django sur un PostgreSQL 16 jetable. Docker et uv requis. Port : UGP_PORT (55699).
set -eu
cd "$(dirname "$0")"
for f in 01_tables 02_securite 03_regles; do cmp "../plan/sql/$f.sql" "ugp/migrations/sql/$f.sql"; done
P=${UGP_PORT:-55699}; N="ugp-noyau-$$"; S=$(openssl rand -hex 32)
trap 'docker rm -f "$N" >/dev/null 2>&1' EXIT
docker run -d --name "$N" -p "127.0.0.1:$P:5432" -e POSTGRES_HOST_AUTH_METHOD=trust -e POSTGRES_DB=test_ugp postgres:16 >/dev/null
until docker exec "$N" pg_isready -q -h 127.0.0.1 -U postgres -d test_ugp; do sleep 1; done
docker exec -i "$N" psql -q -h 127.0.0.1 -U postgres -d test_ugp -v ON_ERROR_STOP=1 < ../plan/sql/00_roles.sql
docker exec "$N" psql -q -h 127.0.0.1 -U postgres -d test_ugp -c 'GRANT CREATE ON DATABASE test_ugp TO ugp_owner'
export SECRET_KEY="$S" DEBUG=1 DATABASE_URL="postgres://ugp_app@127.0.0.1:$P/test_ugp" DATABASE_OWNER_URL="postgres://ugp_owner@127.0.0.1:$P/test_ugp"
UGP_ROLE=proprietaire uv run pytest -q "$@"
UGP_ROLE=proprietaire uv run python manage.py migrate --check
uv run python manage.py check --database default
if DATABASE_URL="$DATABASE_OWNER_URL" uv run python manage.py check --database default >/dev/null 2>&1; then
  echo 'ÉCHEC : le démarrage accepte un rôle qui contourne la RLS'; exit 1; fi
# Un vrai serveur, sous ugp_app : le ministère se connecte et ne voit qu'un don sur deux.
W=$((P+1)); J=$(mktemp); uv run python manage.py runserver --noreload "127.0.0.1:$W" >/dev/null 2>&1 & SRV=$!
trap 'kill $SRV 2>/dev/null; rm -f "$J"; docker rm -f "$N" >/dev/null 2>&1' EXIT
until curl -sf "http://127.0.0.1:$W/api/sante" >/dev/null; do sleep 0.3; done
curl -s -c "$J" "http://127.0.0.1:$W/api/connexion"
curl -sf -b "$J" -c "$J" -H "X-CSRFToken: $(awk '/csrftoken/{print $7}' "$J")" -H 'Content-Type: application/json' \
  -d '{"courriel":"focal.sante@test.dj","mot_de_passe":"un-mot-de-passe-de-test"}' "http://127.0.0.1:$W/api/connexion"
[ "$(curl -s -b "$J" "http://127.0.0.1:$W/api/dons" | grep -o '"code"' | wc -l | tr -d ' ')" = 1 ] || { echo 'ÉCHEC serveur réel'; exit 1; }
echo 'ok  serveur réel : un don visible sur deux'
uv run ruff check .
echo 'NOYAU VÉRIFIÉ'
