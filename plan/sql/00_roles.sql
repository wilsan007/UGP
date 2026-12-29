-- À exécuter UNE fois, par le superutilisateur, dans la base de l'application. Rejouable.
-- Mots de passe : posés ensuite par `ALTER ROLE … PASSWORD …`, jamais écrits dans ce fichier.
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='ugp_owner') THEN
    CREATE ROLE ugp_owner LOGIN BYPASSRLS NOSUPERUSER NOCREATEROLE; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='ugp_app') THEN
    CREATE ROLE ugp_app LOGIN NOBYPASSRLS NOSUPERUSER NOCREATEDB NOCREATEROLE; END IF;
END $$;
CREATE SCHEMA IF NOT EXISTS ugp AUTHORIZATION ugp_owner;
REVOKE ALL ON SCHEMA public FROM PUBLIC;
REVOKE ALL ON SCHEMA ugp FROM PUBLIC;
GRANT USAGE ON SCHEMA ugp TO ugp_app;
-- Une fonction créée par le propriétaire n'est exécutable par personne tant qu'on ne l'accorde pas.
ALTER DEFAULT PRIVILEGES FOR ROLE ugp_owner REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
-- Tables techniques de Django (sessions, etc.) : droits par défaut. Les tables métier sont
-- resserrées explicitement dans 02_securite.sql.
ALTER DEFAULT PRIVILEGES FOR ROLE ugp_owner IN SCHEMA ugp
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO ugp_app;
ALTER DEFAULT PRIVILEGES FOR ROLE ugp_owner IN SCHEMA ugp
  GRANT USAGE, SELECT ON SEQUENCES TO ugp_app;
-- Les tests Django ouvrent une session ugp_owner puis font SET ROLE ugp_app (plan, §9).
GRANT ugp_app TO ugp_owner;
