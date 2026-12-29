#!/bin/sh
# Branche le projet sur une base Supabase : rôles, schéma, migrations, vérifications.
#
# Le mot de passe du compte `postgres` n'est jamais écrit ici : il est lu dans backend/.env.supabase
# (0600, hors dépôt, déjà encodé pour l'URL). Les mots de passe des rôles ugp_owner et ugp_app sont
# tirés au hasard à la première exécution et ajoutés au même fichier.
#
#   ./supabase.sh            rôles + schéma + migrations + contrôles
#   ./supabase.sh verifier   contrôles seulement
set -eu
cd "$(dirname "$0")"

[ -f .env.supabase ] || {
  echo "backend/.env.supabase manquant : voir README, section Supabase."; exit 1; }
. ./.env.supabase
[ -n "${SUPABASE_MDP:-}" ] || { echo "SUPABASE_MDP manquant dans backend/.env.supabase"; exit 1; }

REF=${SUPABASE_REF:-smznvkhosusyvfrmukil}
HOTE=${SUPABASE_HOTE:-aws-1-eu-west-1.pooler.supabase.com}
ADMIN="postgresql://postgres.$REF:$SUPABASE_MDP@$HOTE:5432/postgres"   # compte Supabase : rôles, schéma

psql_sur() {  # psql_sur <url> [arguments psql…] ; le client vient de l'image postgres:16
  url=$1; shift
  if [ -n "${PGOPTIONS:-}" ]; then
    docker run --rm -i -e PGSSLMODE=require -e PGOPTIONS="$PGOPTIONS" postgres:16 psql "$url" "$@"
  else
    docker run --rm -i -e PGSSLMODE=require postgres:16 psql "$url" "$@"
  fi
}

# Mots de passe des deux rôles applicatifs : tirés au hasard, jamais affichés, gardés hors dépôt.
if [ -z "${SUPABASE_MDP_OWNER:-}" ]; then
  SUPABASE_MDP_OWNER=$(openssl rand -hex 16)
  printf 'SUPABASE_MDP_OWNER=%s\n' "$SUPABASE_MDP_OWNER" >> .env.supabase
fi
if [ -z "${SUPABASE_MDP_APP:-}" ]; then
  SUPABASE_MDP_APP=$(openssl rand -hex 16)
  printf 'SUPABASE_MDP_APP=%s\n' "$SUPABASE_MDP_APP" >> .env.supabase
fi
PROPIO="postgresql://ugp_owner.$REF:$SUPABASE_MDP_OWNER@$HOTE:5432/postgres"   # session : migrations
APPLI="postgresql://ugp_app.$REF:$SUPABASE_MDP_APP@$HOTE:6543/postgres"       # transaction : le site

# Modes courts, utiles une fois la base migrée :
#   servir   API locale branchée sur Supabase (rôle ugp_app) pour l'interface
#   amorcer  devises, organisation, circuit, premier administrateur (mot de passe affiché une fois)
#   demo     jeu de démonstration fictif (refuse si DEBUG est faux)
case "${1:-}" in
  servir)
    export DATABASE_OWNER_URL= DATABASE_URL="$APPLI" DB_SSLMODE=require POOLER=1 DEBUG=1 \
           SECRET_KEY="${SECRET_KEY:-}" ALLOWED_HOSTS=localhost,127.0.0.1 \
           CSRF_TRUSTED_ORIGINS=http://localhost:5173
    echo "API sur http://127.0.0.1:8000, branchée sur Supabase (rôle ugp_app)."
    exec uv run python manage.py runserver 127.0.0.1:8000 ;;
  amorcer|demo)
    export DATABASE_OWNER_URL="$PROPIO" DATABASE_URL="$APPLI" DB_SSLMODE=require POOLER=1 DEBUG=1 \
           SECRET_KEY="${SECRET_KEY:-}" ALLOWED_HOSTS=localhost CSRF_TRUSTED_ORIGINS=http://localhost:5173
    if [ "$1" = "amorcer" ]; then
      exec env UGP_ROLE=proprietaire uv run python manage.py amorcer
    fi
    exec env UGP_ROLE=proprietaire uv run python manage.py donnees_demo ;;
esac

echo "1. Connexion au pooler Supabase…"
psql_sur "$ADMIN" -tAc "select current_user, rolsuper, rolbypassrls, rolcreaterole
                        from pg_roles where rolname = current_user"

if [ "${1:-}" != "verifier" ]; then
  echo "2. Rôles, mots de passe et schéma ugp…"
  psql_sur "$ADMIN" -v owner=postgres -f - < ../infra/supabase_roles.sql >/dev/null 2>&1 || true
  # Le propriétaire des objets : ugp_owner s'il a pu être créé avec BYPASSRLS, sinon postgres.
  PROPRIETAIRE=postgres
  BYP=$(psql_sur "$ADMIN" -tAc "select coalesce(rolbypassrls, false) from pg_roles
                                where rolname = 'ugp_owner'" || echo false)
  [ "$BYP" = "t" ] && PROPRIETAIRE=ugp_owner
  echo "   propriétaire retenu : $PROPRIETAIRE"
  psql_sur "$ADMIN" -v owner="$PROPRIETAIRE" -f - < ../infra/supabase_roles.sql >/dev/null 2>&1 || true
  # postgres doit pouvoir « devenir » le propriétaire pour lui donner le schéma (PG16 : SET ROLE).
  [ "$PROPRIETAIRE" != "postgres" ] && psql_sur "$ADMIN" -q -c "GRANT $PROPRIETAIRE TO postgres" 2>/dev/null || true
  psql_sur "$ADMIN" -q -c "ALTER SCHEMA ugp OWNER TO \"$PROPRIETAIRE\"" || true
  psql_sur "$ADMIN" -q -c "GRANT ugp_app TO \"$PROPRIETAIRE\"" 2>/dev/null || true
  psql_sur "$ADMIN" -q -c "ALTER ROLE ugp_app PASSWORD '$SUPABASE_MDP_APP'"
  if [ "$PROPRIETAIRE" = "ugp_owner" ]; then
    psql_sur "$ADMIN" -q -c "ALTER ROLE ugp_owner PASSWORD '$SUPABASE_MDP_OWNER'"
  fi

  echo "3. search_path à travers le pooler…"
  CHEMIN=$(PGOPTIONS='-c search_path=ugp' psql_sur "$ADMIN" -tAc "show search_path" 2>/dev/null || true)
  echo "   options du pooler : $CHEMIN"
  case "$CHEMIN" in
    *ugp*) echo "   les options passent : rien à régler" ;;
    *)     echo "   le pooler ignore les options : search_path posé sur les rôles"
           psql_sur "$ADMIN" -c "ALTER ROLE \"$PROPRIETAIRE\" SET search_path = ugp, public"
           psql_sur "$ADMIN" -c "ALTER ROLE ugp_app SET search_path = ugp, public" || true ;;
  esac

  echo "4. Le rôle du site se connecte et subit la RLS…"
  # Supavisor peut mettre quelques secondes à prendre en compte un mot de passe qui vient d'être posé.
  essai=0
  until psql_sur "$PROPIO" -tAc "select 1" >/dev/null 2>&1; do
    essai=$((essai + 1))
    [ "$essai" -ge 6 ] && { echo "   ugp_owner refuse encore la connexion"; break; }
    sleep 3
  done
  psql_sur "$PROPIO" -tAc "select current_user, rolbypassrls from pg_roles where rolname = current_user"
  psql_sur "$APPLI" -tAc "select current_user, current_setting('search_path')"

  echo "5. Migrations 0001 → 0006 (propriétaire)…"
  export DATABASE_OWNER_URL="$PROPIO" DATABASE_URL="$APPLI" DB_SSLMODE=require POOLER=1 DEBUG=0 \
         SECRET_KEY="${SECRET_KEY:-}" ALLOWED_HOSTS=localhost CSRF_TRUSTED_ORIGINS=https://localhost
  UGP_ROLE=proprietaire uv run python manage.py migrate
  UGP_ROLE=proprietaire uv run python manage.py createcachetable
fi

echo "6. Contrôles…"
# Sur le serveur web, `DATABASE_OWNER_URL` ne doit pas exister : on le vide (le `.env` local le pose).
export DATABASE_OWNER_URL= DATABASE_URL="$APPLI" DB_SSLMODE=require POOLER=1 DEBUG=0 \
       SECRET_KEY="${SECRET_KEY:-}" ALLOWED_HOSTS=localhost CSRF_TRUSTED_ORIGINS=https://localhost
uv run python manage.py check --database default
psql_sur "$APPLI" -tAc "select current_user, current_setting('search_path'),
                               (select count(*) from information_schema.tables where table_schema = 'ugp')"
echo "Supabase prêt."
