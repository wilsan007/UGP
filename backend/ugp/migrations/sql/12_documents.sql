-- Une table par famille de documents, avec ses propres droits (plan, §4, §5, §6.3). Exécuté par ugp_owner après
-- 11_dossier_etapes.sql, search_path = ugp. `document` reste le registre des fichiers (nom, empreinte, taille), auquel
-- se rattachent les signatures, les étapes d'un dossier et le téléchargement. Il ne décide plus de rien : une pièce
-- se lit si, et seulement si, sa ligne se lit dans la table de sa famille ; elle se dépose si cette table l'accepte.

-- ---------- Types et familles ----------
-- `approbation` et `avis_juridique` viennent de la migration 0010 (étapes d'un dossier).
ALTER TABLE document DROP CONSTRAINT document_type_ferme;
ALTER TABLE document ADD CONSTRAINT document_type_ferme CHECK (type IN
    ('convention','avenant','preuve','facture','pv_reception','ptba','rapport','autre',
     'requete','evaluation','approbation','texte_officiel','avis_juridique','entree_vigueur','correspondance',
     'convention_partenaire','tdr','dao')),
  ADD CONSTRAINT document_type_de_projet
    CHECK (type NOT IN ('convention_partenaire','tdr','dao') OR projet_id IS NOT NULL);

-- Tout ce qui est joint à une demande de paiement est de la famille « décaissement », quel que soit son type :
-- l'empreinte signée compte toutes ces pièces, chaque signataire doit donc toutes les lire.
CREATE FUNCTION famille_document(type text, projet uuid, decaissement uuid) RETURNS text LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE
    WHEN projet IS NULL THEN CASE WHEN type IN ('convention','avenant','texte_officiel','avis_juridique','entree_vigueur')
                                  THEN 'convention' ELSE 'bailleur' END
    WHEN decaissement IS NOT NULL OR type IN ('facture','pv_reception') THEN 'decaissement'
    WHEN type IN ('convention_partenaire','convention','avenant') THEN 'partenariat'
    WHEN type IN ('ptba','tdr','dao') THEN type
    ELSE 'projet' END $$;
ALTER TABLE document
  ADD COLUMN famille text NOT NULL GENERATED ALWAYS AS (famille_document(type, projet_id, decaissement_id)) STORED,
  ADD CONSTRAINT uq_document_famille UNIQUE (id, famille);

-- ---------- Les tables ----------
-- Documents de l'administration centrale : la convention et ses suites, puis les échanges avec le bailleur.
CREATE TABLE document_convention (
  id uuid PRIMARY KEY, famille text NOT NULL DEFAULT 'convention' CHECK (famille='convention'),
  org_id uuid NOT NULL REFERENCES organisation, don_id uuid, dossier_id uuid,
  CHECK (num_nonnulls(don_id, dossier_id) = 1),
  FOREIGN KEY (id, famille) REFERENCES document (id, famille),
  FOREIGN KEY (don_id, org_id) REFERENCES don (id, org_id),
  FOREIGN KEY (dossier_id, org_id) REFERENCES dossier (id, org_id));
CREATE TABLE document_bailleur (
  id uuid PRIMARY KEY, famille text NOT NULL DEFAULT 'bailleur' CHECK (famille='bailleur'),
  org_id uuid NOT NULL REFERENCES organisation, don_id uuid, dossier_id uuid,
  CHECK (num_nonnulls(don_id, dossier_id) = 1),
  FOREIGN KEY (id, famille) REFERENCES document (id, famille),
  FOREIGN KEY (don_id, org_id) REFERENCES don (id, org_id),
  FOREIGN KEY (dossier_id, org_id) REFERENCES dossier (id, org_id));

-- Documents d'un projet. Si le projet change de ministère, ils le suivent.
DO $$ DECLARE f text; BEGIN
  FOREACH f IN ARRAY ARRAY['partenariat','ptba','decaissement','tdr','dao','projet'] LOOP
    EXECUTE format('CREATE TABLE %I (
      id uuid PRIMARY KEY, famille text NOT NULL DEFAULT %L CHECK (famille=%L),
      org_id uuid NOT NULL REFERENCES organisation, entite_id uuid NOT NULL, projet_id uuid NOT NULL,
      FOREIGN KEY (id, famille) REFERENCES document (id, famille),
      FOREIGN KEY (projet_id, entite_id, org_id) REFERENCES projet (id, entite_id, org_id) ON UPDATE CASCADE)',
      'document_'||f, f, f);
    EXECUTE format('CREATE INDEX ON %I (projet_id)', 'document_'||f);
  END LOOP; END $$;
-- vide : une facture jointe au projet, hors de toute demande
ALTER TABLE document_decaissement ADD COLUMN decaissement_id uuid REFERENCES decaissement;
CREATE INDEX ON document_decaissement (decaissement_id);
CREATE INDEX ON document_convention (don_id); CREATE INDEX ON document_convention (dossier_id);
CREATE INDEX ON document_bailleur (don_id); CREATE INDEX ON document_bailleur (dossier_id);

-- Les rattachements se recopient du registre : personne ne peut ranger une pièce ailleurs que là où elle est.
CREATE FUNCTION rattacher_document() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=ugp,pg_temp AS $$
DECLARE d document;
BEGIN
  SELECT * INTO d FROM document WHERE id=NEW.id;
  IF d.id IS NULL OR 'document_'||d.famille <> TG_TABLE_NAME THEN PERFORM refuser('INTROUVABLE'); END IF;
  RETURN jsonb_populate_record(NEW, to_jsonb(d));
END $$;

-- SANS « SECURITY DEFINER » : la ligne s'écrit avec les droits de l'appelant, donc sous la RLS de la famille.
CREATE FUNCTION ranger_document() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  EXECUTE format('INSERT INTO %I (id) VALUES ($1)', 'document_'||NEW.famille) USING NEW.id;
  RETURN NULL;
END $$;

-- ---------- RLS, droits, audit ----------
DO $$ DECLARE f text; t text; BEGIN
  FOREACH f IN ARRAY ARRAY['convention','bailleur','partenariat','ptba','decaissement','tdr','dao','projet'] LOOP
    t := 'document_'||f;
    EXECUTE format('CREATE TRIGGER rattacher BEFORE INSERT ON %I FOR EACH ROW EXECUTE FUNCTION rattacher_document()', t);
    EXECUTE format('INSERT INTO %I (id) SELECT id FROM document WHERE famille=%L', t, f); -- les pièces déjà là
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON %I FROM PUBLIC, ugp_app', t);
    EXECUTE format('GRANT SELECT, INSERT ON %I TO ugp_app', t); -- preuves : ajout seul
    EXECUTE format('CREATE TRIGGER zz_audit AFTER INSERT OR UPDATE OR DELETE ON %I FOR EACH ROW EXECUTE FUNCTION auditer()', t);
  END LOOP; END $$;
CREATE TRIGGER ranger AFTER INSERT ON document FOR EACH ROW EXECUTE FUNCTION ranger_document();

-- La convention : lue aussi du ministère qu'elle finance, même si un autre a fait la requête.
CREATE POLICY lire ON document_convention FOR SELECT USING (org_id=app_org() AND (app_centrale()
  OR EXISTS (SELECT 1 FROM projet_don pd WHERE pd.don_id=document_convention.don_id)
  OR EXISTS (SELECT 1 FROM dossier x WHERE x.id=document_convention.dossier_id)
  OR EXISTS (SELECT 1 FROM don d WHERE d.dossier_id=document_convention.dossier_id)));
-- Les échanges avec le bailleur : la centrale et le ministère demandeur, ou celui que le don finance.
CREATE POLICY lire ON document_bailleur FOR SELECT USING (org_id=app_org() AND (app_centrale()
  OR EXISTS (SELECT 1 FROM projet_don pd WHERE pd.don_id=document_bailleur.don_id)
  OR EXISTS (SELECT 1 FROM dossier x WHERE x.id=document_bailleur.dossier_id)));
DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['document_convention','document_bailleur'] LOOP
    EXECUTE format('CREATE POLICY creer ON %I FOR INSERT WITH CHECK
      (org_id=app_org() AND app_centrale() AND app_role()=''gestionnaire'')', t);
  END LOOP;
  FOREACH t IN ARRAY ARRAY['document_partenariat','document_ptba','document_decaissement','document_projet'] LOOP
    EXECUTE format('CREATE POLICY lire ON %I FOR SELECT USING (app_voit(org_id, entite_id))', t);
  END LOOP;
  -- Avant l'attribution d'un marché, TDR et DAO ne se montrent pas à un compte de simple lecture.
  FOREACH t IN ARRAY ARRAY['document_tdr','document_dao'] LOOP
    EXECUTE format('CREATE POLICY lire ON %I FOR SELECT USING (app_voit(org_id, entite_id) AND app_role()<>''lecteur'')', t);
  END LOOP;
  FOREACH t IN ARRAY ARRAY['document_ptba','document_decaissement','document_tdr','document_dao','document_projet'] LOOP
    EXECUTE format('CREATE POLICY creer ON %I FOR INSERT WITH CHECK (app_saisit(org_id, entite_id))', t);
  END LOOP; END $$;
-- Une convention avec un partenaire engage l'entité : son responsable la dépose, pas le point focal.
CREATE POLICY creer ON document_partenariat FOR INSERT WITH CHECK
  (app_saisit(org_id, entite_id) AND app_role() IN ('gestionnaire','responsable_entite'));

-- Le registre suit la famille. Une famille inconnue ne se lit pas.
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
  ELSE false END);

CREATE VIEW v_document WITH (security_invoker=true) AS
SELECT id, org_id, entite_id, don_id, dossier_id, projet_id, decaissement_id, tache_id, famille, type, nom, mime, taille, sha256,
  depose_par, depose_le FROM document;
REVOKE ALL ON v_document FROM ugp_app; GRANT SELECT ON v_document TO ugp_app;

-- ---------- Le besoin, et le ministère qui l'exprime ----------
ALTER TABLE besoin ADD COLUMN entite_id uuid, -- vide : besoin national, porté par aucun ministère en particulier
  ADD CONSTRAINT besoin_entite_fk FOREIGN KEY (entite_id, org_id) REFERENCES entite (id, org_id);
DROP POLICY tout ON besoin;
CREATE POLICY lire ON besoin FOR SELECT USING (app_voit(org_id, entite_id));
CREATE POLICY creer ON besoin FOR INSERT WITH CHECK (app_gere(org_id));
CREATE POLICY modifier ON besoin FOR UPDATE USING (app_gere(org_id)) WITH CHECK (app_gere(org_id));

-- ---------- Ce qu'un projet fermé rend à ses dons ----------
-- Un projet clos ou annulé ne peut plus que baisser sa part (07) : l'argent redevient libre pour un autre projet.
ALTER TABLE projet_don ADD COLUMN montant_rendu numeric(20,2) NOT NULL DEFAULT 0 CHECK (montant_rendu >= 0);
-- Les baisses déjà faites après une fermeture se retrouvent dans le journal d'audit.
UPDATE projet_don pd SET montant_rendu = x.rendu FROM (
  SELECT j.objet_id, sum((j.avant->>'montant_alloue')::numeric - (j.apres->>'montant_alloue')::numeric) AS rendu
    FROM journal_audit j
    JOIN journal_audit f ON f.table_nom='projet' AND f.objet_id=(j.apres->>'projet_id')::uuid AND f.id<j.id
     AND f.apres->>'statut' IN ('clos','annule') AND f.avant->>'statut' NOT IN ('clos','annule')
   WHERE j.table_nom='projet_don' AND j.action='UPDATE' GROUP BY j.objet_id) x
 WHERE x.objet_id=pd.id AND x.rendu>0;
CREATE FUNCTION compter_part_rendue() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=ugp,pg_temp AS $$
BEGIN
  IF TG_OP='INSERT' THEN NEW.montant_rendu := 0; RETURN NEW; END IF;
  NEW.montant_rendu := OLD.montant_rendu;
  IF NEW.montant_alloue < OLD.montant_alloue
     AND EXISTS (SELECT 1 FROM projet WHERE id=NEW.projet_id AND statut IN ('clos','annule'))
  THEN NEW.montant_rendu := OLD.montant_rendu + OLD.montant_alloue - NEW.montant_alloue; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER part_rendue BEFORE INSERT OR UPDATE ON projet_don FOR EACH ROW EXECUTE FUNCTION compter_part_rendue();

-- L'argent d'un projet, don par don, dans la devise du don. `mobilise` : ce que le projet a obtenu, rendu compris.
CREATE VIEW v_projet_don WITH (security_invoker=true) AS
SELECT pd.id, pd.org_id, pd.entite_id, pd.projet_id, pd.don_id, d.devise, d.dossier_id,
  pd.montant_alloue AS alloue, pd.montant_rendu AS rendu, pd.montant_alloue+pd.montant_rendu AS mobilise,
  COALESCE((SELECT sum(z.montant) FROM decaissement z
             WHERE z.projet_id=pd.projet_id AND z.don_id=pd.don_id AND z.statut='paye'),0.00) AS paye
FROM projet_don pd JOIN don d ON d.id=pd.don_id;
REVOKE ALL ON v_projet_don FROM ugp_app; GRANT SELECT ON v_projet_don TO ugp_app;

REVOKE EXECUTE ON FUNCTION famille_document(text, uuid, uuid), rattacher_document(), ranger_document(),
  compter_part_rendue() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION famille_document(text, uuid, uuid) TO ugp_app; -- employée par la colonne calculée
