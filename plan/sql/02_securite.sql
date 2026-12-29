-- RLS, droits et journal d'audit. Exécuté par ugp_owner après 01_tables.sql, search_path = ugp.

-- Le périmètre de la requête, posé par le middleware avec set_config(..., true).
-- Absent ou vide => NULL => aucune ligne : le défaut est la fermeture.
CREATE FUNCTION app_org()    RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT NULLIF(current_setting('app.org_id',true),'')::uuid $$;
CREATE FUNCTION app_user()   RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT NULLIF(current_setting('app.user_id',true),'')::uuid $$;
CREATE FUNCTION app_entite() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT NULLIF(current_setting('app.entite_id',true),'')::uuid $$;
CREATE FUNCTION app_role()   RETURNS text LANGUAGE sql STABLE AS $$ SELECT COALESCE(current_setting('app.role',true),'') $$;
CREATE FUNCTION app_centrale() RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT COALESCE(current_setting('app.portee',true),'')='centrale' $$;
CREATE FUNCTION app_voit(o uuid, e uuid) RETURNS boolean LANGUAGE sql STABLE AS
  $$ SELECT o = app_org() AND (app_centrale() OR e = app_entite()) $$;
CREATE FUNCTION app_gere(o uuid) RETURNS boolean LANGUAGE sql STABLE AS
  $$ SELECT o = app_org() AND app_centrale() AND app_role() IN ('administrateur','gestionnaire','decideur') $$;
-- Saisie d'une entité : la sienne seulement, même pour l'administration centrale.
CREATE FUNCTION app_saisit(o uuid, e uuid) RETURNS boolean LANGUAGE sql STABLE AS
  $$ SELECT o = app_org() AND e = app_entite() AND app_role() IN ('gestionnaire','responsable_entite','point_focal') $$;

-- LA seule porte d'entrée du contexte : tout est relu en base à partir du compte connecté.
-- Compte inconnu ou désactivé => rien n'est posé => aucune ligne visible.
CREATE FUNCTION ouvrir_contexte(p_user uuid, p_ip text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ugp, pg_temp AS $$
DECLARE u utilisateur; genre text;
BEGIN
  SELECT * INTO u FROM utilisateur WHERE id=p_user AND is_active;
  SELECT type INTO genre FROM entite WHERE id=u.entite_id AND actif;
  IF genre IS NULL THEN
    PERFORM set_config(k,'',true) FROM unnest(ARRAY['app.org_id','app.user_id','app.entite_id','app.role','app.portee','app.ip']) k;
    RETURN false; END IF;
  PERFORM set_config('app.org_id',u.org_id::text,true), set_config('app.user_id',u.id::text,true),
    set_config('app.entite_id',u.entite_id::text,true), set_config('app.role',u.role,true),
    set_config('app.portee',CASE genre WHEN 'centrale' THEN 'centrale' ELSE 'entite' END,true),
    set_config('app.ip',COALESCE(p_ip,''),true);
  RETURN true;
END $$;

DO $$
DECLARE t text;
BEGIN
  -- RLS partout où il y a un org_id (sauf utilisateur), puis droits minimaux : jamais de DELETE.
  FOR t IN SELECT c.table_name FROM information_schema.columns c
            JOIN information_schema.tables x USING (table_schema, table_name)
           WHERE c.table_schema='ugp' AND c.column_name='org_id' AND x.table_type='BASE TABLE'
             AND c.table_name <> 'utilisateur'
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON %I FROM PUBLIC, ugp_app', t);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE ON %I TO ugp_app', t);
  END LOOP;

  -- Référentiels : lus par toute l'organisation, écrits par la centrale.
  FOREACH t IN ARRAY ARRAY['entite','domaine','taux_change','donateur','circuit_etape'] LOOP
    EXECUTE format('CREATE POLICY lire ON %I FOR SELECT USING (org_id = app_org())', t);
    EXECUTE format('CREATE POLICY creer ON %I FOR INSERT WITH CHECK (app_gere(org_id))', t);
    EXECUTE format('CREATE POLICY modifier ON %I FOR UPDATE USING (app_gere(org_id)) WITH CHECK (app_gere(org_id))', t);
  END LOOP;
  -- Données de la centrale seule.
  CREATE POLICY tout ON besoin USING (org_id=app_org() AND app_centrale()) WITH CHECK (app_gere(org_id));

  -- Projet, allocations : vus par l'entité, écrits par la centrale.
  FOREACH t IN ARRAY ARRAY['projet','projet_don'] LOOP
    EXECUTE format('CREATE POLICY lire ON %I FOR SELECT USING (app_voit(org_id, entite_id))', t);
    EXECUTE format('CREATE POLICY creer ON %I FOR INSERT WITH CHECK (app_gere(org_id))', t);
    EXECUTE format('CREATE POLICY modifier ON %I FOR UPDATE USING (app_gere(org_id)) WITH CHECK (app_gere(org_id))', t);
  END LOOP;

  -- Saisie de l'entité ; la centrale lit et décide (UPDATE), les déclencheurs bornent quoi.
  FOREACH t IN ARRAY ARRAY['jalon','ptba','ptba_activite','rapport','rapport_activite','decaissement','derogation'] LOOP
    EXECUTE format('CREATE POLICY lire ON %I FOR SELECT USING (app_voit(org_id, entite_id))', t);
    EXECUTE format('CREATE POLICY creer ON %I FOR INSERT WITH CHECK (app_saisit(org_id, entite_id))', t);
    EXECUTE format('CREATE POLICY modifier ON %I FOR UPDATE USING (app_saisit(org_id, entite_id) OR app_gere(org_id))
                    WITH CHECK (app_saisit(org_id, entite_id) OR app_gere(org_id))', t);
  END LOOP;

  -- Un don n'est visible d'une entité que s'il finance un de ses projets.
  CREATE POLICY lire ON don FOR SELECT USING (org_id=app_org() AND
    (app_centrale() OR EXISTS (SELECT 1 FROM projet_don pd WHERE pd.don_id = don.id)));
  CREATE POLICY creer ON don FOR INSERT WITH CHECK (app_gere(org_id));
  CREATE POLICY modifier ON don FOR UPDATE USING (app_gere(org_id)) WITH CHECK (app_gere(org_id));
  FOREACH t IN ARRAY ARRAY['don_avenant','don_obligation','versement'] LOOP
    EXECUTE format('CREATE POLICY lire ON %I FOR SELECT USING (org_id=app_org() AND
      (app_centrale() OR EXISTS (SELECT 1 FROM projet_don pd WHERE pd.don_id = %I.don_id)))', t, t);
    EXECUTE format('CREATE POLICY creer ON %I FOR INSERT WITH CHECK (app_gere(org_id))', t);
    EXECUTE format('CREATE POLICY modifier ON %I FOR UPDATE USING (app_gere(org_id)) WITH CHECK (app_gere(org_id))', t);
  END LOOP;
END $$;

CREATE POLICY lire ON decaissement_etape FOR SELECT USING (app_voit(org_id, entite_id));
CREATE POLICY lire ON signature FOR SELECT USING (app_voit(org_id, entite_id));
CREATE POLICY creer ON signature FOR INSERT WITH CHECK (app_voit(org_id, entite_id) AND utilisateur_id = app_user());
CREATE POLICY lire ON document FOR SELECT USING (org_id=app_org() AND
  (app_centrale() OR entite_id = app_entite()
   OR (don_id IS NOT NULL AND EXISTS (SELECT 1 FROM projet_don pd WHERE pd.don_id = document.don_id))));
CREATE POLICY creer ON document FOR INSERT WITH CHECK (depose_par = app_user() AND
  (CASE WHEN projet_id IS NULL THEN app_gere(org_id) ELSE app_saisit(org_id, entite_id) END));
CREATE POLICY lire ON notification FOR SELECT USING (org_id=app_org() AND utilisateur_id=app_user());
CREATE POLICY creer ON notification FOR INSERT WITH CHECK (org_id=app_org());
CREATE POLICY modifier ON notification FOR UPDATE USING (org_id=app_org() AND utilisateur_id=app_user());
CREATE POLICY lire ON journal_audit FOR SELECT USING (org_id=app_org() AND app_centrale() AND app_role() IN ('administrateur','decideur'));

-- Preuves : ajout seul. Le journal et les étapes ne s'écrivent que par les déclencheurs.
REVOKE UPDATE ON signature, document, don_avenant, taux_change FROM ugp_app;
REVOKE INSERT, UPDATE ON decaissement_etape, journal_audit FROM ugp_app;
GRANT DELETE ON ptba_activite TO ugp_app; -- brouillon seulement (déclencheur)
CREATE POLICY supprimer ON ptba_activite FOR DELETE USING (app_saisit(org_id, entite_id));
REVOKE UPDATE ON notification FROM ugp_app; GRANT UPDATE (lu_le) ON notification TO ugp_app;

-- Tables sans org_id propre à la RLS. (La table organisation a son id pour frontière.)
ALTER TABLE organisation ENABLE ROW LEVEL SECURITY; ALTER TABLE organisation FORCE ROW LEVEL SECURITY;
CREATE POLICY lire ON organisation FOR SELECT USING (id = app_org());
REVOKE ALL ON organisation, devise FROM ugp_app; GRANT SELECT ON organisation, devise TO ugp_app;
REVOKE ALL ON utilisateur FROM ugp_app; GRANT SELECT, INSERT, UPDATE ON utilisateur TO ugp_app;

-- Les écrans listent les comptes par cette vue, jamais par la table (qui contient les mots de passe hachés).
CREATE VIEW v_utilisateur WITH (security_invoker=true) AS
  SELECT id, courriel, nom_complet, fonction, org_id, entite_id, role, is_active, last_login FROM utilisateur
  WHERE org_id = app_org() AND (app_centrale() OR entite_id = app_entite());
REVOKE ALL ON v_utilisateur FROM ugp_app; GRANT SELECT ON v_utilisateur TO ugp_app;

-- Garde sur utilisateur, puisqu'il n'a pas de RLS : on n'écrit que dans son organisation, seul un
-- administrateur crée un compte ou change ses droits, et personne ne change les siens.
CREATE FUNCTION garde_utilisateur() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF current_user = 'ugp_owner' THEN RETURN NEW; END IF; -- amorçage par commande
  IF TG_OP='UPDATE' AND (to_jsonb(NEW) - '{password,last_login,doit_changer_mdp,langue}'::text[])
                      = (to_jsonb(OLD) - '{password,last_login,doit_changer_mdp,langue}'::text[])
     AND (app_user() IS NULL OR app_user() = NEW.id) THEN RETURN NEW; END IF; -- connexion, son mot de passe
  IF NOT (app_centrale() AND app_role()='administrateur' AND NEW.org_id = app_org()
          AND (TG_OP='INSERT' OR OLD.org_id = app_org())) THEN
    RAISE EXCEPTION 'UTILISATEUR_NON_AUTORISE' USING ERRCODE='42501'; END IF;
  IF TG_OP='UPDATE' AND NEW.id = app_user() AND (NEW.role, NEW.entite_id) IS DISTINCT FROM (OLD.role, OLD.entite_id) THEN
    RAISE EXCEPTION 'PROPRE_ROLE_INTERDIT' USING ERRCODE='42501'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER garde BEFORE INSERT OR UPDATE ON utilisateur FOR EACH ROW EXECUTE FUNCTION garde_utilisateur();

-- Journal d'audit : automatique, chaîné, impossible à oublier.
CREATE FUNCTION empreinte_audit(prec bytea, l journal_audit) RETURNS bytea LANGUAGE sql IMMUTABLE AS $$
  SELECT sha256(prec || convert_to(jsonb_build_array(l.org_id, extract(epoch FROM l.survenu_le),
    l.acteur_id, l.adresse_ip, l.action, l.table_nom, l.objet_id, l.avant, l.apres)::text, 'UTF8')) $$;

CREATE FUNCTION auditer() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ugp, pg_temp AS $$
DECLARE l journal_audit; a jsonb; b jsonb; secrets text[] := '{password,last_login}';
BEGIN
  IF TG_OP <> 'INSERT' THEN a := to_jsonb(OLD) - secrets; END IF;
  IF TG_OP <> 'DELETE' THEN b := to_jsonb(NEW) - secrets; END IF;
  IF a = b THEN RETURN NULL; END IF;
  l.org_id := (COALESCE(b, a)->>'org_id')::uuid;
  PERFORM pg_advisory_xact_lock(hashtextextended('ugp:'||l.org_id, 0)); -- un écrivain à la fois
  l.survenu_le := clock_timestamp(); l.acteur_id := app_user();
  l.adresse_ip := NULLIF(current_setting('app.ip', true), '');
  l.action := TG_OP; l.table_nom := TG_TABLE_NAME; l.objet_id := (COALESCE(b, a)->>'id')::uuid;
  l.avant := a; l.apres := b;
  SELECT empreinte INTO l.precedent FROM journal_audit WHERE org_id=l.org_id ORDER BY id DESC LIMIT 1;
  l.precedent := COALESCE(l.precedent, ''::bytea);
  l.empreinte := empreinte_audit(l.precedent, l);
  INSERT INTO journal_audit (org_id,survenu_le,acteur_id,adresse_ip,action,table_nom,objet_id,avant,apres,precedent,empreinte)
  VALUES (l.org_id,l.survenu_le,l.acteur_id,l.adresse_ip,l.action,l.table_nom,l.objet_id,l.avant,l.apres,l.precedent,l.empreinte);
  RETURN NULL;
END $$;
DO $$ DECLARE t text; BEGIN
  FOR t IN SELECT c.table_name FROM information_schema.columns c JOIN information_schema.tables x USING (table_schema, table_name)
            WHERE c.table_schema='ugp' AND c.column_name='org_id' AND x.table_type='BASE TABLE'
              AND c.table_name NOT IN ('journal_audit','notification') LOOP
    EXECUTE format('CREATE TRIGGER zz_audit AFTER INSERT OR UPDATE OR DELETE ON %I FOR EACH ROW EXECUTE FUNCTION auditer()', t);
  END LOOP; END $$;

-- NULL si la chaîne est intacte, sinon l'id de la première ligne altérée.
CREATE FUNCTION verifier_audit(o uuid) RETURNS bigint LANGUAGE plpgsql STABLE AS $$
DECLARE l journal_audit; prec bytea := ''::bytea;
BEGIN
  FOR l IN SELECT * FROM journal_audit WHERE org_id=o ORDER BY id LOOP
    IF l.precedent <> prec OR l.empreinte <> empreinte_audit(prec, l) THEN RETURN l.id; END IF;
    prec := l.empreinte;
  END LOOP;
  RETURN NULL;
END $$;
