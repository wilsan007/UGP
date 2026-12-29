#!/bin/sh
# Prépare le conteneur de développement : rôles, bases ugp et test_ugp, mots de passe, droits.
# Rejouable. À lancer depuis infra/ après `docker compose up -d` (plan, lot 0, étapes 4 à 6).
set -eu
cd "$(dirname "$0")"
. ./.env
SQL=../plan/sql

# Connexion par le socket du conteneur : le rôle postgres n'a pas de mot de passe à saisir.
super() { b=$1; shift; docker compose exec -T ugp-db psql -q -v ON_ERROR_STOP=1 -U postgres -d "$b" "$@"; }

# 1. La base de test, créée une seule fois.
super postgres -tAc "SELECT 1 FROM pg_database WHERE datname='test_ugp'" | grep -q 1 \
  || super postgres -c 'CREATE DATABASE test_ugp'

# 2. Les rôles, le schéma et les droits par défaut, dans CHACUNE des deux bases (rejouable).
for base in ugp test_ugp; do super "$base" < "$SQL/00_roles.sql"; done

# 3. Les mots de passe viennent de infra/.env : ils ne sont jamais écrits dans un fichier versionné.
super postgres -c "ALTER ROLE ugp_app PASSWORD '$MDP_APP'"
super postgres -c "ALTER ROLE ugp_owner PASSWORD '$MDP_OWNER'"

# 4. Les tests Django recréent le schéma ugp : ugp_owner doit pouvoir le créer (plan, §9).
super test_ugp -c 'GRANT CREATE ON DATABASE test_ugp TO ugp_owner'

echo 'base prête : ugp et test_ugp, rôles ugp_owner et ugp_app'
