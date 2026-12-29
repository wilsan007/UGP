#!/bin/sh
# Branche le projet sur une base Supabase : rôles, schéma, migrations, vérifications.
#
# Le mot de passe n'est jamais écrit ici : il est lu dans backend/.env.supabase (0600, hors dépôt,
# déjà encodé pour l'URL). Le client psql vient de l'image postgres:16 (absent de macOS).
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
SESSION="postgresql://postgres.$REF:$SUPABASE_MDP@$HOTE:5432/postgres"   # pooler session : DDL, migrations
APPLI="postgresql://ugp_app.$REF:$SUPABASE_MDP@$HOTE:6543/postgres"      # pooler transaction : le site

psql_sur() {  # psql_sur <url> [arguments psql…]
  url=$1; shift
  if [ -n "${PGOPTIONS:-}" ]; then
    docker run --rm -i -e PGSSLMODE=require -e PGOPTIONS="$PGOPTIONS" postgres:16 psql "$url" "$@"
  else
    docker run --rm -i -e PGSSLMODE=require postgres:16 psql "$url" "$@"
  fi
}

echo "1. Connexion au pooler Supabase…"
psql_sur "$SESSION" -tAc "select current_user, rolsuper, rolbypassrls, rolcreaterole
                          from pg_roles where rolname = current_user"

if [ "${1:-}" != "verifier" ]; then
  echo "2. Rôles et schéma ugp…"
  psql_sur "$SESSION" -v owner=postgres -f - < ../infra/supabase_roles.sql || true
  # Le propriétaire des objets : ugp_owner s'il a pu être créé avec BYPASSRLS, sinon postgres.
  PROPRIETAIRE=postgres
  BYP=$(psql_sur "$SESSION" -tAc "select coalesce(rolbypassrls, false) from pg_roles
                                  where rolname = 'ugp_owner'" || echo false)
  [ "$BYP" = "t" ] && PROPRIETAIRE=ugp_owner
  echo "   propriétaire retenu : $PROPRIETAIRE"
  psql_sur "$SESSION" -v owner="$PROPRIETAIRE" -f - < ../infra/supabase_roles.sql >/dev/null 2>&1 || true
  psql_sur "$SESSION" -c "ALTER SCHEMA ugp OWNER TO \"$PROPRIETAIRE\"" >/dev/null 2>&1 || true
  psql_sur "$SESSION" -c "GRANT ugp_app TO \"$PROPRIETAIRE\"" >/dev/null 2>&1 || true

  echo "3. search_path à travers le pooler…"
  CHEMIN=$(PGOPTIONS='-c search_path=ugp' psql_sur "$SESSION" -tAc "show search_path" 2>/dev/null || true)
  echo "   options du pooler : $CHEMIN"
  case "$CHEMIN" in
    *ugp*) echo "   les options passent : rien à régler" ;;
    *)     echo "   le pooler ignore les options : search_path posé sur les rôles"
           psql_sur "$SESSION" -c "ALTER ROLE \"$PROPRIETAIRE\" SET search_path = ugp, public"
           psql_sur "$SESSION" -c "ALTER ROLE ugp_app SET search_path = ugp, public" || true ;;
  esac

  echo "4. Migrations 0001 → 0006 (propriétaire)…"
  OWNER_URL="$SESSION"
  [ "$PROPRIETAIRE" = "ugp_owner" ] && OWNER_URL="postgresql://ugp_owner.$REF:$SUPABASE_MDP@$HOTE:5432/postgres"
  export DATABASE_OWNER_URL="$OWNER_URL" DATABASE_URL="$APPLI" DB_SSLMODE=require POOLER=1 DEBUG=0 \
         SECRET_KEY="${SECRET_KEY:-}" ALLOWED_HOSTS=localhost CSRF_TRUSTED_ORIGINS=https://localhost
  UGP_ROLE=proprietaire uv run python manage.py migrate
  UGP_ROLE=proprietaire uv run python manage.py createcachetable
fi

echo "5. Le rôle du site subit bien la RLS…"
export DATABASE_URL="$APPLI" DB_SSLMODE=require POOLER=1 DEBUG=0 \
       SECRET_KEY="${SECRET_KEY:-}" ALLOWED_HOSTS=localhost CSRF_TRUSTED_ORIGINS=https://localhost
unset DATABASE_OWNER_URL
uv run python manage.py check --database default
psql_sur "$APPLI" -tAc "select current_user, current_setting('search_path')"
echo "Supabase prêt."
