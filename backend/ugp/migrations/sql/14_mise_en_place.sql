-- Conditions de l'accord et mise en place du projet (plan, §7.2 quater, lot 15). Exécuté par ugp_owner, search_path = ugp.
-- Une condition est une tâche (10_suivi_taches.sql) : elle a déjà un responsable, une échéance et sa preuve obligatoire.
-- `condition` dit en plus ce qu'elle bloque. Les projets déjà en exécution y restent.

CREATE FUNCTION en_execution(e text) RETURNS boolean LANGUAGE sql IMMUTABLE AS
  $$ SELECT e IN ('execution','reception','cloture') $$;

ALTER TABLE tache ADD COLUMN condition text, -- fixé à la création : absent des droits de modification
  ADD CONSTRAINT tache_condition CHECK (condition IS NULL
    OR (dossier_id IS NOT NULL AND condition IN ('entree_vigueur','premier_versement','engagement'))
    OR (projet_id IS NOT NULL AND condition='execution'));

-- ---------- Unité de gestion ----------
CREATE TABLE projet_membre (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), org_id uuid NOT NULL, entite_id uuid NOT NULL, projet_id uuid NOT NULL,
  nom text NOT NULL CHECK (btrim(nom) <> ''),
  fonction text NOT NULL CHECK (fonction IN ('coordonnateur','finances','passation','suivi_evaluation','technique',
                                             'comite_president','comite_membre')),
  date_debut date NOT NULL, date_fin date CHECK (date_fin >= date_debut),
  cree_par uuid NOT NULL REFERENCES utilisateur, cree_le timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (projet_id, entite_id, org_id) REFERENCES projet (id, entite_id, org_id) ON UPDATE CASCADE);
CREATE INDEX ON projet_membre (projet_id);

-- Jamais le numéro entier : ses quatre derniers caractères suffisent à le reconnaître.
CREATE TABLE compte_projet (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), org_id uuid NOT NULL, entite_id uuid NOT NULL, projet_id uuid NOT NULL,
  intitule text NOT NULL CHECK (btrim(intitule) <> ''), banque text NOT NULL CHECK (btrim(banque) <> ''),
  devise text NOT NULL REFERENCES devise, numero_fin text NOT NULL CHECK (numero_fin ~ '^[0-9A-Z]{4}$'),
  ouvert_le date NOT NULL, ferme_le date CHECK (ferme_le >= ouvert_le),
  cree_par uuid NOT NULL REFERENCES utilisateur, cree_le timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (projet_id, entite_id, org_id) REFERENCES projet (id, entite_id, org_id) ON UPDATE CASCADE);
CREATE INDEX ON compte_projet (projet_id);

DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['projet_membre','compte_projet'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON %I FROM PUBLIC, ugp_app', t);
    EXECUTE format('GRANT SELECT, INSERT ON %I TO ugp_app', t);
    EXECUTE format('CREATE POLICY lire ON %I FOR SELECT USING (app_voit(org_id, entite_id))', t);
    EXECUTE format('CREATE POLICY creer ON %I FOR INSERT WITH CHECK (app_suit(org_id, entite_id))', t);
    EXECUTE format('CREATE POLICY modifier ON %I FOR UPDATE USING (app_suit(org_id, entite_id)) WITH CHECK (app_suit(org_id, entite_id))', t);
    EXECUTE format('CREATE TRIGGER ouvert BEFORE INSERT ON %I FOR EACH ROW EXECUTE FUNCTION garde_projet_ferme()', t);
    EXECUTE format('CREATE TRIGGER zz_audit AFTER INSERT OR UPDATE OR DELETE ON %I FOR EACH ROW EXECUTE FUNCTION auditer()', t);
  END LOOP; END $$;
GRANT UPDATE (nom, fonction, date_debut, date_fin) ON projet_membre TO ugp_app;
GRANT UPDATE (intitule, banque, numero_fin, ouvert_le, ferme_le) ON compte_projet TO ugp_app;

-- ---------- Ce que chaque condition bloque ----------
CREATE FUNCTION conditions_ouvertes(projet uuid, dossier uuid, moment text) RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT EXISTS (SELECT 1 FROM ugp.tache t WHERE t.condition=moment AND t.statut NOT IN ('faite','annulee')
                  AND (t.projet_id=projet OR t.dossier_id=dossier)) $$;

-- Après `regle` (ordre alphabétique) : l'étape, le rôle et la pièce sont déjà vérifiés.
CREATE FUNCTION garde_entree_vigueur() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=ugp,pg_temp AS $$
BEGIN
  IF conditions_ouvertes(NULL, NEW.dossier_id, 'entree_vigueur') THEN PERFORM refuser('CONDITIONS_NON_REMPLIES'); END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER regle_conditions BEFORE INSERT ON dossier_evenement FOR EACH ROW
  WHEN (NEW.genre='franchie' AND NEW.etape='entree_vigueur') EXECUTE FUNCTION garde_entree_vigueur();

CREATE FUNCTION garde_premier_versement() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=ugp,pg_temp AS $$
BEGIN
  IF TG_OP='UPDATE' AND OLD.date_recue IS NOT NULL THEN RETURN NEW; END IF;
  IF conditions_ouvertes(NULL, (SELECT dossier_id FROM don WHERE id=NEW.don_id), 'premier_versement')
  THEN PERFORM refuser('CONDITIONS_NON_REMPLIES'); END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER regle_conditions BEFORE INSERT OR UPDATE ON versement FOR EACH ROW
  WHEN (NEW.date_recue IS NOT NULL AND NEW.nature='versement') EXECUTE FUNCTION garde_premier_versement();

-- Un projet n'entre en exécution que dirigé, doté d'un compte, et ses préalables remplis. Seule porte de côté :
-- l'inscrire déjà en exécution (projet ancien), avec un motif écrit une fois pour toutes.
ALTER TABLE projet ADD COLUMN reprise_motif text NOT NULL DEFAULT '';
CREATE FUNCTION garde_execution() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=ugp,pg_temp AS $$
BEGIN
  IF TG_OP='INSERT' THEN
    IF en_execution(NEW.etape) AND btrim(NEW.reprise_motif)='' THEN PERFORM refuser('REPRISE_SANS_MOTIF'); END IF;
    RETURN NEW; END IF;
  IF NEW.reprise_motif<>OLD.reprise_motif THEN PERFORM refuser('RATTACHEMENT_FIGE'); END IF;
  IF en_execution(OLD.etape) OR NOT en_execution(NEW.etape) THEN RETURN NEW; END IF;
  IF NOT EXISTS (SELECT 1 FROM projet_membre WHERE projet_id=NEW.id AND fonction='coordonnateur'
                  AND date_debut<=current_date AND (date_fin IS NULL OR date_fin>=current_date))
  THEN PERFORM refuser('COORDONNATEUR_ABSENT'); END IF;
  IF NOT EXISTS (SELECT 1 FROM compte_projet WHERE projet_id=NEW.id AND ouvert_le<=current_date
                  AND (ferme_le IS NULL OR ferme_le>current_date))
  THEN PERFORM refuser('COMPTE_ABSENT'); END IF;
  IF conditions_ouvertes(NEW.id, NULL, 'execution') THEN PERFORM refuser('CONDITIONS_NON_REMPLIES'); END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER regle_execution BEFORE INSERT OR UPDATE ON projet FOR EACH ROW EXECUTE FUNCTION garde_execution();

-- ---------- Fonctions des lots 14 et 14 bis, reprises en entier ; leurs droits ne changent pas ----------
CREATE OR REPLACE FUNCTION regle_tache() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=ugp,pg_temp AS $$
DECLARE etat text; etape_projet text;
BEGIN
  IF TG_OP='UPDATE' AND pg_trigger_depth()>1 THEN RETURN NEW; END IF; -- `suite_tache`, ou un changement de ministère
  IF TG_OP='INSERT' THEN
    IF NEW.projet_id IS NOT NULL THEN
      SELECT org_id, entite_id, statut, etape INTO NEW.org_id, NEW.entite_id, etat, etape_projet FROM projet WHERE id=NEW.projet_id;
      IF etat IN ('clos','annule') THEN PERFORM refuser('PROJET_FERME'); END IF;
      IF NEW.condition IS NOT NULL AND en_execution(etape_projet) THEN PERFORM refuser('CONDITION_TROP_TARD'); END IF;
    ELSE
      SELECT org_id, entite_id, statut INTO NEW.org_id, NEW.entite_id, etat FROM dossier WHERE id=NEW.dossier_id;
      -- une fois l'accord en vigueur, il reste à remplir ce qu'il promet pour la suite
      IF etat NOT IN ('en_cours','en_vigueur') OR (etat='en_vigueur' AND NEW.condition IS NULL)
      THEN PERFORM refuser('DOSSIER_FERME'); END IF;
      IF (etat='en_vigueur' AND NEW.condition='entree_vigueur')
         OR (NEW.condition='premier_versement' AND EXISTS (SELECT 1 FROM versement v JOIN don d ON d.id=v.don_id
              WHERE d.dossier_id=NEW.dossier_id AND v.date_recue IS NOT NULL))
      THEN PERFORM refuser('CONDITION_TROP_TARD'); END IF;
    END IF;
    NEW.cree_par:=app_user(); NEW.cree_le:=now(); NEW.bouge_le:=now(); NEW.statut:='a_faire'; NEW.evenements:=0;
    NEW.renvois:=0; NEW.document_id:=NULL; NEW.faite_le:=NULL;
    NEW.chez:=CASE WHEN NEW.projet_id IS NULL THEN 'centrale' ELSE 'ministere' END;
  ELSE
    IF OLD.statut IN ('faite','annulee') THEN PERFORM refuser('TACHE_FERMEE'); END IF;
    IF (NEW.org_id,NEW.entite_id,NEW.projet_id,NEW.dossier_id) IS DISTINCT FROM (OLD.org_id,OLD.entite_id,OLD.projet_id,OLD.dossier_id)
    THEN PERFORM refuser('RATTACHEMENT_FIGE'); END IF;
  END IF;
  -- Une condition de l'accord engage l'État : la gestion centrale seule l'écrit.
  IF NEW.condition IS NOT NULL AND NEW.dossier_id IS NOT NULL
     AND NOT (app_gere(NEW.org_id) AND app_role()='gestionnaire') THEN PERFORM refuser('ROLE_NON_AUTORISE'); END IF;
  IF NEW.cle_activite IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM ptba_activite WHERE cle=NEW.cle_activite AND projet_id=NEW.projet_id)
  THEN PERFORM refuser('REFERENCE_INVALIDE'); END IF;
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION regle_tache_evenement() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=ugp,pg_temp AS $$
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
    -- annuler une condition lève un blocage : la gestion centrale seule, avec son motif
    IF NEW.genre='annulee' AND t.condition IS NOT NULL AND NOT (app_gere(t.org_id) AND app_role()='gestionnaire')
    THEN PERFORM refuser('ROLE_NON_AUTORISE'); END IF;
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

CREATE OR REPLACE FUNCTION garde_piece_dossier() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=ugp,pg_temp AS $$
DECLARE etat text;
BEGIN
  SELECT statut INTO etat FROM dossier WHERE id=NEW.dossier_id FOR UPDATE;
  -- la preuve d'une condition arrive aussi après l'entrée en vigueur
  IF etat<>'en_cours' AND NOT (etat='en_vigueur' AND NEW.tache_id IS NOT NULL) THEN PERFORM refuser('DOSSIER_FERME'); END IF;
  RETURN NEW;
END $$;

REVOKE EXECUTE ON FUNCTION en_execution(text), conditions_ouvertes(uuid, uuid, text), garde_entree_vigueur(),
  garde_premier_versement(), garde_execution() FROM PUBLIC;
