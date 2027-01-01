-- Étanchéité entre organisations (un tenant = une ligne `organisation`) et portefeuille d'un tenant.
-- Exécuté par ugp_owner après 18_passation.sql, search_path = ugp.

-- ---------- 1. Une organisation se suspend ----------
-- Suspendue, aucun de ses comptes n'ouvre de contexte : la RLS ne rend plus une ligne. Rien n'est effacé.
-- Seul le rôle propriétaire crée ou suspend une organisation : le site n'a que SELECT sur cette table.
ALTER TABLE organisation ADD COLUMN actif boolean NOT NULL DEFAULT true;

CREATE OR REPLACE FUNCTION ouvrir_contexte(p_user uuid, p_ip text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ugp, pg_temp AS $$
DECLARE u utilisateur; genre text;
BEGIN
  SELECT * INTO u FROM utilisateur WHERE id=p_user AND is_active;
  SELECT e.type INTO genre FROM entite e JOIN organisation o ON o.id=e.org_id
   WHERE e.id=u.entite_id AND e.org_id=u.org_id AND e.actif AND o.actif;
  IF genre IS NULL THEN
    PERFORM set_config(k,'',true) FROM unnest(ARRAY['app.org_id','app.user_id','app.entite_id','app.role','app.portee','app.ip']) k;
    RETURN false; END IF;
  PERFORM set_config('app.org_id',u.org_id::text,true), set_config('app.user_id',u.id::text,true),
    set_config('app.entite_id',u.entite_id::text,true), set_config('app.role',u.role,true),
    set_config('app.portee',CASE genre WHEN 'centrale' THEN 'centrale' ELSE 'entite' END,true),
    set_config('app.ip',COALESCE(p_ip,''),true);
  RETURN true;
END $$;

-- ---------- 2. Comptes et seconds facteurs ----------
-- Avant la connexion il n'y a pas de contexte : le compte doit se lire pour vérifier son mot de passe. Dès qu'un
-- contexte est ouvert, les comptes (et les secrets à usage unique) des autres organisations disparaissent.
ALTER TABLE utilisateur ENABLE ROW LEVEL SECURITY; ALTER TABLE utilisateur FORCE ROW LEVEL SECURITY;
CREATE POLICY lire ON utilisateur FOR SELECT USING (app_org() IS NULL OR org_id = app_org());
CREATE POLICY creer ON utilisateur FOR INSERT WITH CHECK (org_id = app_org());
CREATE POLICY modifier ON utilisateur FOR UPDATE USING (app_org() IS NULL OR org_id = app_org())
  WITH CHECK (app_org() IS NULL OR org_id = app_org()); -- `garde_utilisateur` borne les colonnes

DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['otp_totp_totpdevice','otp_static_staticdevice'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY meme_organisation ON %I USING (app_org() IS NULL
      OR EXISTS (SELECT 1 FROM utilisateur u WHERE u.id = %I.user_id AND u.org_id = app_org()))', t, t);
  END LOOP; END $$;
ALTER TABLE otp_static_statictoken ENABLE ROW LEVEL SECURITY; ALTER TABLE otp_static_statictoken FORCE ROW LEVEL SECURITY;
CREATE POLICY meme_organisation ON otp_static_statictoken USING (app_org() IS NULL
  OR EXISTS (SELECT 1 FROM otp_static_staticdevice d WHERE d.id = otp_static_statictoken.device_id)); -- lu sous sa RLS

-- Tables techniques de Django : le site les lit au plus, il ne les écrit jamais.
REVOKE INSERT, UPDATE, DELETE ON django_migrations, django_content_type, auth_permission, auth_group,
  auth_group_permissions FROM ugp_app;

-- ---------- 3. Aucune ligne ne pointe vers une autre organisation ----------
-- Le contrôle d'une clé étrangère ignore la RLS : une clé sans `org_id` acceptait l'identifiant d'un autre tenant.
-- Chaque clé vers l'`id` d'une table à `org_id` porte désormais l'organisation. Celles qui passent par une autre
-- paire (projet_id, don_id) sont déjà bornées par la clé du projet.
DO $$ DECLARE r record; colonne text; BEGIN
  FOR r IN SELECT k.oid, k.conname, k.conkey, k.confkey, k.confupdtype, k.conrelid::regclass AS fille, k.conrelid,
                  k.confrelid::regclass AS mere, k.confrelid, i.attnum AS id_mere
             FROM pg_constraint k
             JOIN pg_attribute o ON o.attrelid=k.conrelid AND o.attname='org_id' AND NOT o.attisdropped
             JOIN pg_attribute m ON m.attrelid=k.confrelid AND m.attname='org_id' AND NOT m.attisdropped
             JOIN pg_attribute i ON i.attrelid=k.confrelid AND i.attname='id' AND NOT i.attisdropped
            WHERE k.contype='f' AND k.connamespace='ugp'::regnamespace
              AND NOT o.attnum = ANY(k.conkey) AND i.attnum = ANY(k.confkey)
            ORDER BY k.conrelid::regclass::text, k.conname
  LOOP
    SELECT attname INTO STRICT colonne FROM pg_attribute
     WHERE attrelid=r.conrelid AND attnum=r.conkey[array_position(r.confkey, r.id_mere)];
    IF NOT EXISTS (SELECT 1 FROM pg_constraint u WHERE u.conrelid=r.confrelid AND u.contype IN ('u','p')
                    AND pg_get_constraintdef(u.oid) LIKE '%(id, org_id)%') THEN
      EXECUTE format('ALTER TABLE %s ADD UNIQUE (id, org_id)', r.mere);
    END IF;
    IF array_length(r.conkey, 1) = 1 THEN -- la clé simple est remplacée ; une clé composée garde son propre rôle
      EXECUTE format('ALTER TABLE %s DROP CONSTRAINT %I', r.fille, r.conname);
    END IF;
    EXECUTE format('ALTER TABLE %s ADD CONSTRAINT %I FOREIGN KEY (%I, org_id) REFERENCES %s (id, org_id)%s',
      r.fille, left(r.conname, 58)||'_org', colonne, r.mere, CASE r.confupdtype WHEN 'c' THEN ' ON UPDATE CASCADE' ELSE '' END);
  END LOOP; END $$;

-- ---------- 4. Le portefeuille d'une organisation ----------
-- Un programme d'investissement (PIP) liste des conventions avec leurs flux d'une année, sans date, sans ministère et
-- sans projet : il ne peut donc pas devenir des dons sans rien inventer. Il se garde tel qu'il a été publié, ligne
-- par ligne, rattaché à son fichier. Ses montants sont dans la devise de référence de l'organisation.
DO $$ DECLARE regle text; BEGIN
  SELECT pg_get_constraintdef(oid) INTO STRICT regle FROM pg_constraint
   WHERE conrelid='document'::regclass AND conname='document_type_ferme';
  IF regle NOT LIKE '%ARRAY[%' THEN RAISE EXCEPTION 'document_type_ferme : forme inattendue %', regle; END IF;
  ALTER TABLE document DROP CONSTRAINT document_type_ferme;
  EXECUTE 'ALTER TABLE document ADD CONSTRAINT document_type_ferme '||replace(regle, 'ARRAY[', 'ARRAY[''portefeuille''::text, ');
END $$;
ALTER TABLE document DROP CONSTRAINT document_un_rattachement;
-- Un document de portefeuille est celui de l'organisation entière : ni don, ni projet, ni dossier.
ALTER TABLE document ADD CONSTRAINT document_un_rattachement
  CHECK (num_nonnulls(don_id, projet_id, dossier_id) = CASE WHEN type='portefeuille' THEN 0 ELSE 1 END);

CREATE OR REPLACE FUNCTION famille_document(type text, projet uuid, decaissement uuid) RETURNS text LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE
    WHEN type = 'portefeuille' THEN 'portefeuille'
    WHEN projet IS NULL THEN CASE WHEN type IN ('convention','avenant','texte_officiel','avis_juridique','entree_vigueur')
                                  THEN 'convention' ELSE 'bailleur' END
    WHEN decaissement IS NOT NULL OR type IN ('facture','pv_reception') THEN 'decaissement'
    WHEN type IN ('convention_partenaire','convention','avenant') THEN 'partenariat'
    WHEN type IN ('ptba','tdr','dao') THEN type
    ELSE 'projet' END $$;

CREATE TABLE document_portefeuille (
  id uuid PRIMARY KEY, famille text NOT NULL DEFAULT 'portefeuille' CHECK (famille='portefeuille'),
  org_id uuid NOT NULL REFERENCES organisation, UNIQUE (id, org_id),
  FOREIGN KEY (id, famille) REFERENCES document (id, famille),
  FOREIGN KEY (id, org_id) REFERENCES document (id, org_id));
CREATE TRIGGER rattacher BEFORE INSERT ON document_portefeuille FOR EACH ROW EXECUTE FUNCTION rattacher_document();

CREATE TABLE portefeuille_convention (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), org_id uuid NOT NULL REFERENCES organisation,
  document_id uuid NOT NULL, ligne smallint NOT NULL CHECK (ligne > 0), -- sa ligne dans le fichier
  intitule text NOT NULL CHECK (intitule <> ''), donateur_id uuid NOT NULL, domaine_id uuid NOT NULL,
  nature text NOT NULL CHECK (nature IN ('don','pret')),
  montant numeric(20,2) NOT NULL CHECK (montant > 0),
  a_verifier text NOT NULL DEFAULT '', -- ce qui paraît faux dans le fichier : signalé, jamais corrigé
  UNIQUE (document_id, ligne), UNIQUE (id, org_id),
  FOREIGN KEY (document_id, org_id) REFERENCES document_portefeuille (id, org_id),
  FOREIGN KEY (donateur_id, org_id) REFERENCES donateur (id, org_id),
  FOREIGN KEY (domaine_id, org_id) REFERENCES domaine (id, org_id));
CREATE TABLE portefeuille_flux (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), org_id uuid NOT NULL REFERENCES organisation,
  convention_id uuid NOT NULL, annee smallint NOT NULL CHECK (annee BETWEEN 2000 AND 2100),
  genre text NOT NULL CHECK (genre IN ('realise','prevu')), montant numeric(20,2) NOT NULL CHECK (montant >= 0),
  UNIQUE (convention_id, annee, genre),
  FOREIGN KEY (convention_id, org_id) REFERENCES portefeuille_convention (id, org_id));

-- Aucun ministère n'est nommé dans ces fichiers : la centrale les lit, son gestionnaire les dépose, en ajout seul.
DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['document_portefeuille','portefeuille_convention','portefeuille_flux'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON %I FROM PUBLIC, ugp_app', t);
    EXECUTE format('GRANT SELECT, INSERT ON %I TO ugp_app', t);
    EXECUTE format('CREATE POLICY lire ON %I FOR SELECT USING (org_id=app_org() AND app_centrale())', t);
    EXECUTE format('CREATE POLICY creer ON %I FOR INSERT WITH CHECK (app_gere(org_id) AND app_role()=''gestionnaire'')', t);
    EXECUTE format('CREATE TRIGGER zz_audit AFTER INSERT OR UPDATE OR DELETE ON %I FOR EACH ROW EXECUTE FUNCTION auditer()', t);
  END LOOP; END $$;

DROP POLICY lire ON document;
CREATE POLICY lire ON document FOR SELECT USING (org_id=app_org() AND CASE famille
  WHEN 'convention'   THEN EXISTS (SELECT 1 FROM document_convention x   WHERE x.id=document.id)
  WHEN 'bailleur'     THEN EXISTS (SELECT 1 FROM document_bailleur x     WHERE x.id=document.id)
  WHEN 'partenariat'  THEN EXISTS (SELECT 1 FROM document_partenariat x  WHERE x.id=document.id)
  WHEN 'ptba'         THEN EXISTS (SELECT 1 FROM document_ptba x         WHERE x.id=document.id)
  WHEN 'decaissement' THEN EXISTS (SELECT 1 FROM document_decaissement x WHERE x.id=document.id)
  WHEN 'tdr'          THEN EXISTS (SELECT 1 FROM document_tdr x          WHERE x.id=document.id)
  WHEN 'dao'          THEN EXISTS (SELECT 1 FROM document_dao x          WHERE x.id=document.id)
  WHEN 'projet'       THEN EXISTS (SELECT 1 FROM document_projet x       WHERE x.id=document.id)
  WHEN 'portefeuille' THEN EXISTS (SELECT 1 FROM document_portefeuille x WHERE x.id=document.id)
  ELSE false END);
