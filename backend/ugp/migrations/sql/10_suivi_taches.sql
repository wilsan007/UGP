-- Suivi des tâches (plan, §7.2 ter, lot 14 bis). Exécuté par ugp_owner, search_path = ugp.
-- Règle reprise de Compta (803_pm_preuve_obligatoire_action.sql) : pas de tâche faite sans son document.
-- Ce qui arrive à une tâche s'écrit dans `tache_evenement`, en ajout seul ; son état s'en déduit.

-- Qui suit une tâche : l'entité qui mène le projet, ou la gestion centrale.
CREATE FUNCTION app_suit(o uuid, e uuid) RETURNS boolean LANGUAGE sql STABLE AS
  $$ SELECT app_saisit(o, e) OR (app_gere(o) AND app_role() = 'gestionnaire') $$;

CREATE TABLE tache (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), org_id uuid NOT NULL, entite_id uuid NOT NULL,
  projet_id uuid, dossier_id uuid,
  cle_activite uuid, -- `ptba_activite.cle` : la même d'une version du PTBA à l'autre
  intitule text NOT NULL CHECK (btrim(intitule) <> ''),
  piece_attendue text NOT NULL DEFAULT '', -- « PV de réception signé »
  responsable text NOT NULL CHECK (btrim(responsable) <> ''), echeance date NOT NULL,
  -- Tenu par les déclencheurs, jamais par l'application :
  statut text NOT NULL DEFAULT 'a_faire' CHECK (statut IN ('a_faire','en_cours','a_corriger','faite','annulee')),
  chez text NOT NULL DEFAULT 'ministere'
    CHECK (chez IN ('ministere','centrale','bailleur','gouvernement','parlement','presidence')),
  evenements smallint NOT NULL DEFAULT 0, renvois smallint NOT NULL DEFAULT 0,
  document_id uuid, faite_le timestamptz, bouge_le timestamptz NOT NULL DEFAULT now(),
  cree_par uuid NOT NULL REFERENCES utilisateur, cree_le timestamptz NOT NULL DEFAULT now(),
  CHECK (num_nonnulls(projet_id, dossier_id) = 1),
  CHECK (cle_activite IS NULL OR projet_id IS NOT NULL),
  CONSTRAINT tache_faite_avec_preuve
    CHECK ((statut = 'faite') = (document_id IS NOT NULL) AND (statut = 'faite') = (faite_le IS NOT NULL)),
  UNIQUE (id, org_id), UNIQUE (id, entite_id, org_id),
  FOREIGN KEY (projet_id, entite_id, org_id) REFERENCES projet (id, entite_id, org_id) ON UPDATE CASCADE,
  FOREIGN KEY (dossier_id, entite_id, org_id) REFERENCES dossier (id, entite_id, org_id) ON UPDATE CASCADE);
CREATE INDEX ON tache (projet_id); CREATE INDEX ON tache (dossier_id); CREATE INDEX ON tache (org_id, statut, echeance);

-- Le document garde son rattachement au projet ou au dossier ; `tache_id` dit en plus pour quelle tâche.
ALTER TABLE document ADD COLUMN tache_id uuid,
  ADD CONSTRAINT document_tache_fk FOREIGN KEY (tache_id, org_id) REFERENCES tache (id, org_id),
  ADD CONSTRAINT uq_document_tache UNIQUE (id, tache_id);
CREATE INDEX ON document (tache_id);
ALTER TABLE tache ADD CONSTRAINT tache_preuve_fk FOREIGN KEY (document_id, id) REFERENCES document (id, tache_id);

CREATE TABLE tache_evenement (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), org_id uuid NOT NULL, entite_id uuid NOT NULL,
  tache_id uuid NOT NULL, numero smallint NOT NULL,
  genre text NOT NULL CHECK (genre IN ('echange','faite','renvoyee','annulee')),
  chez text NOT NULL CHECK (chez IN ('ministere','centrale','bailleur','gouvernement','parlement','presidence')),
  note text NOT NULL DEFAULT '', document_id uuid UNIQUE, -- un document ne prouve qu'une fois
  par uuid NOT NULL REFERENCES utilisateur, cree_le timestamptz NOT NULL DEFAULT now(),
  CHECK (genre = 'faite' OR btrim(note) <> ''),
  CHECK ((genre = 'faite') = (document_id IS NOT NULL)),
  UNIQUE (tache_id, numero),
  FOREIGN KEY (tache_id, entite_id, org_id) REFERENCES tache (id, entite_id, org_id) ON UPDATE CASCADE,
  FOREIGN KEY (document_id, tache_id) REFERENCES document (id, tache_id));

-- ---------- Règles ----------
CREATE FUNCTION regle_tache() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=ugp,pg_temp AS $$
DECLARE etat text;
BEGIN
  IF TG_OP='UPDATE' AND pg_trigger_depth()>1 THEN RETURN NEW; END IF; -- `suite_tache`, ou un changement de ministère
  IF TG_OP='INSERT' THEN
    IF NEW.projet_id IS NOT NULL THEN
      SELECT org_id, entite_id, statut INTO NEW.org_id, NEW.entite_id, etat FROM projet WHERE id=NEW.projet_id;
      IF etat IN ('clos','annule') THEN PERFORM refuser('PROJET_FERME'); END IF;
    ELSE
      SELECT org_id, entite_id, statut INTO NEW.org_id, NEW.entite_id, etat FROM dossier WHERE id=NEW.dossier_id;
      IF etat<>'en_cours' THEN PERFORM refuser('DOSSIER_FERME'); END IF;
    END IF;
    NEW.cree_par:=app_user(); NEW.cree_le:=now(); NEW.bouge_le:=now(); NEW.statut:='a_faire'; NEW.evenements:=0;
    NEW.renvois:=0; NEW.document_id:=NULL; NEW.faite_le:=NULL;
    NEW.chez:=CASE WHEN NEW.projet_id IS NULL THEN 'centrale' ELSE 'ministere' END;
  ELSE
    IF OLD.statut IN ('faite','annulee') THEN PERFORM refuser('TACHE_FERMEE'); END IF;
    IF (NEW.org_id,NEW.entite_id,NEW.projet_id,NEW.dossier_id) IS DISTINCT FROM (OLD.org_id,OLD.entite_id,OLD.projet_id,OLD.dossier_id)
    THEN PERFORM refuser('RATTACHEMENT_FIGE'); END IF;
  END IF;
  IF NEW.cle_activite IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM ptba_activite WHERE cle=NEW.cle_activite AND projet_id=NEW.projet_id)
  THEN PERFORM refuser('REFERENCE_INVALIDE'); END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER regle BEFORE INSERT OR UPDATE ON tache FOR EACH ROW EXECUTE FUNCTION regle_tache();

CREATE FUNCTION regle_tache_evenement() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=ugp,pg_temp AS $$
DECLARE t tache;
BEGIN
  SELECT * INTO t FROM tache WHERE id=NEW.tache_id FOR UPDATE;
  IF t.id IS NULL OR NOT app_voit(t.org_id,t.entite_id) THEN PERFORM refuser('INTROUVABLE'); END IF;
  NEW.org_id:=t.org_id; NEW.entite_id:=t.entite_id; NEW.par:=app_user(); NEW.cree_le:=now(); NEW.numero:=t.evenements+1;
  IF NEW.genre='renvoyee' THEN
    -- renvoyer rouvre ce qui passait pour fait : le contrôle, pas la saisie
    IF NOT ((app_gere(t.org_id) AND app_role() IN ('gestionnaire','decideur'))
            OR (app_entite()=t.entite_id AND app_role()='responsable_entite')) THEN PERFORM refuser('ROLE_NON_AUTORISE'); END IF;
    IF t.statut<>'faite' THEN PERFORM refuser('TACHE_PAS_ENCORE_FAITE'); END IF;
  ELSE
    IF NOT app_suit(t.org_id,t.entite_id) THEN PERFORM refuser('ROLE_NON_AUTORISE'); END IF;
    IF t.statut IN ('faite','annulee') THEN PERFORM refuser('TACHE_FERMEE'); END IF;
  END IF;
  IF NEW.genre='faite' THEN
    IF NOT EXISTS (SELECT 1 FROM document WHERE id=NEW.document_id AND tache_id=t.id) THEN PERFORM refuser('PREUVE_ABSENTE'); END IF;
    IF EXISTS (SELECT 1 FROM tache_evenement WHERE document_id=NEW.document_id) THEN PERFORM refuser('PREUVE_DEJA_RENVOYEE'); END IF;
    NEW.chez:=t.chez;
  ELSE
    IF btrim(NEW.note)='' THEN PERFORM refuser('MOTIF_OBLIGATOIRE'); END IF;
    NEW.document_id:=NULL;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER regle BEFORE INSERT ON tache_evenement FOR EACH ROW EXECUTE FUNCTION regle_tache_evenement();

CREATE FUNCTION suite_tache() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=ugp,pg_temp AS $$
BEGIN
  UPDATE tache SET evenements=NEW.numero, chez=NEW.chez, bouge_le=NEW.cree_le,
    renvois = renvois + CASE WHEN NEW.genre='renvoyee' THEN 1 ELSE 0 END,
    statut = CASE NEW.genre WHEN 'faite' THEN 'faite' WHEN 'renvoyee' THEN 'a_corriger' WHEN 'annulee' THEN 'annulee'
             ELSE CASE WHEN statut='a_faire' THEN 'en_cours' ELSE statut END END,
    document_id = NEW.document_id, faite_le = CASE WHEN NEW.genre='faite' THEN NEW.cree_le END
   WHERE id=NEW.tache_id;
  RETURN NULL;
END $$;
CREATE TRIGGER suite AFTER INSERT ON tache_evenement FOR EACH ROW EXECUTE FUNCTION suite_tache();

-- Un document de tâche porte le même projet ou dossier qu'elle, et n'arrive plus une fois la tâche fermée.
CREATE FUNCTION garde_piece_tache() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=ugp,pg_temp AS $$
DECLARE t tache;
BEGIN
  SELECT * INTO t FROM tache WHERE id=NEW.tache_id FOR UPDATE;
  IF (t.projet_id,t.dossier_id) IS DISTINCT FROM (NEW.projet_id,NEW.dossier_id) THEN PERFORM refuser('REFERENCE_INVALIDE'); END IF;
  IF t.statut IN ('faite','annulee') THEN PERFORM refuser('TACHE_FERMEE'); END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER tache_ouverte BEFORE INSERT ON document FOR EACH ROW
  WHEN (NEW.tache_id IS NOT NULL) EXECUTE FUNCTION garde_piece_tache();

-- ---------- RLS, droits, audit ----------
DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['tache','tache_evenement'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON %I FROM PUBLIC, ugp_app', t);
    EXECUTE format('GRANT SELECT, INSERT ON %I TO ugp_app', t);
    EXECUTE format('CREATE POLICY lire ON %I FOR SELECT USING (app_voit(org_id, entite_id))', t);
    EXECUTE format('CREATE TRIGGER zz_audit AFTER INSERT OR UPDATE OR DELETE ON %I FOR EACH ROW EXECUTE FUNCTION auditer()', t);
  END LOOP; END $$;
CREATE POLICY creer ON tache FOR INSERT WITH CHECK (app_suit(org_id, entite_id));
CREATE POLICY creer ON tache_evenement FOR INSERT WITH CHECK (app_voit(org_id, entite_id)); -- le rôle : `regle_tache_evenement`
CREATE POLICY modifier ON tache FOR UPDATE USING (app_suit(org_id, entite_id)) WITH CHECK (app_suit(org_id, entite_id));
-- L'état n'est pas dans la liste : l'application ne peut pas l'écrire.
GRANT UPDATE (cle_activite, intitule, piece_attendue, responsable, echeance) ON tache TO ugp_app;

REVOKE EXECUTE ON FUNCTION regle_tache(), regle_tache_evenement(), suite_tache(), garde_piece_tache() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_suit(uuid, uuid) TO ugp_app; -- employée par les politiques
