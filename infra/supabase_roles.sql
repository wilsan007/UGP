-- Rôles et schéma pour Supabase (plan, §6.1). À jouer par `postgres`, le compte Supabase :
--   psql "$URL_PROPRIETAIRE" -v owner=<rôle qui migre> -f infra/supabase_roles.sql
--
-- Sur Supabase, `postgres` n'est pas superutilisateur : il ne peut créer un rôle BYPASSRLS que
-- s'il l'est lui-même. Le propriétaire (`:owner`) contourne déjà la RLS, c'est tout ce qu'il faut
-- pour les migrations et l'amorçage. `ugp_app`, lui, subit la RLS : c'est le rôle du site.
-- Le schéma `public` de Supabase n'est pas touché (son API REST s'en sert).

\set ON_ERROR_STOP on

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'ugp_app') THEN
    CREATE ROLE ugp_app LOGIN NOBYPASSRLS NOSUPERUSER NOCREATEDB NOCREATEROLE;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'ugp_owner') THEN
    BEGIN
      CREATE ROLE ugp_owner LOGIN BYPASSRLS NOSUPERUSER NOCREATEROLE;
    EXCEPTION WHEN insufficient_privilege THEN
      RAISE NOTICE 'ugp_owner non créé (privilèges insuffisants) : le propriétaire reste postgres';
    END;
  END IF;
END $$;

CREATE SCHEMA IF NOT EXISTS ugp AUTHORIZATION :"owner";
REVOKE ALL ON SCHEMA ugp FROM PUBLIC;
GRANT USAGE ON SCHEMA ugp TO ugp_app;
ALTER DEFAULT PRIVILEGES FOR ROLE :"owner" REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
ALTER DEFAULT PRIVILEGES FOR ROLE :"owner" IN SCHEMA ugp
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO ugp_app;
ALTER DEFAULT PRIVILEGES FOR ROLE :"owner" IN SCHEMA ugp
  GRANT USAGE, SELECT ON SEQUENCES TO ugp_app;

-- Les tests Django ouvrent une session propriétaire puis font SET LOCAL ROLE ugp_app (plan, §9).
-- Le GRANT est joué par le script, qui tolère un refus (il ne sert qu'aux tests, pas au site).
GRANT ugp_app TO :"owner";
