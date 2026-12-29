#!/bin/sh
# Monte un PostgreSQL 16 jetable, y joue tout le SQL et les tests, puis le supprime. Docker requis.
set -eu
cd "$(dirname "$0")"
N="ugp-verif-$$"
trap 'docker rm -f "$N" >/dev/null 2>&1' EXIT
docker run -d --name "$N" -e POSTGRES_HOST_AUTH_METHOD=trust -e POSTGRES_DB=ugp postgres:16 >/dev/null
until docker exec "$N" pg_isready -q -h 127.0.0.1 -U postgres -d ugp; do sleep 1; done
jouer() { docker exec -i -e PGOPTIONS="-c search_path=ugp" "$N" psql -q -h 127.0.0.1 -U "$1" -d ugp -v ON_ERROR_STOP=1 -1 < "$2"; }
jouer postgres 00_roles.sql
for f in 01_tables.sql 02_securite.sql 03_regles.sql 04_donnees.sql; do jouer ugp_owner "$f"; done
docker exec -i "$N" psql -q -h 127.0.0.1 -U ugp_app -d ugp -o /dev/null < 04_tests.sql 2>&1 | sed 's/^psql:<stdin>:[0-9]*: //'
docker exec -i "$N" psql -tA -h 127.0.0.1 -U ugp_app -d ugp < 04_tests.sql 2>/dev/null | grep -q 'TOUS LES TESTS SQL PASSENT' || { echo 'ÉCHEC'; exit 1; }

# Deux demandes simultanées de 300 sur un don dont 500 seulement sont reçus : une seule passe.
app() { docker exec -i "$N" psql -q -h 127.0.0.1 -U ugp_app -d ugp -v ON_ERROR_STOP=1; }
{ sed -n '/^CREATE FUNCTION pg_temp.moi/,/END \$\$;/p' 04_tests.sql; cat 05_concurrence.sql; } | app >/dev/null
soumettre() { { sed -n '/^CREATE FUNCTION pg_temp.moi/,/END \$\$;/p' 04_tests.sql
  echo "SET search_path=ugp; SELECT pg_temp.moi('focal.sante'); BEGIN; UPDATE decaissement SET statut='en_signature' WHERE numero LIKE '%-0000$1'; SELECT pg_sleep(2); COMMIT;"; } | app 2>&1 >/dev/null || true; }
soumettre 1 > /tmp/ugp-$$-1 & soumettre 2 > /tmp/ugp-$$-2 & wait
refus=$(cat /tmp/ugp-$$-1 /tmp/ugp-$$-2 | grep -c 'CONTROLE_FONDS_RECUS' || true)
passes=$(docker exec "$N" psql -tA -h 127.0.0.1 -U postgres -d ugp -c "SELECT count(*) FROM ugp.decaissement WHERE statut='en_signature'")
cat /tmp/ugp-$$-*; rm -f /tmp/ugp-$$-*
[ "$refus" = 1 ] && [ "$passes" = 1 ] || { echo "ÉCHEC concurrence: $refus refus, $passes passée(s)"; exit 1; }
echo 'ok  demandes simultanées : une seule passe'
echo 'SQL VÉRIFIÉ'
