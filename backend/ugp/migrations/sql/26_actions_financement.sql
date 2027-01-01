-- Les colonnes d'action du module Financements — le tableau dynamique repris de Compta (demande du 01/01/2027).
-- Le gestionnaire crée autant d'actions qu'il veut : chacune devient une COLONNE du tableau, et chaque dossier
-- porte une case par action. Une case cochée sans sa preuve est refusée, comme dans le module d'origine.
-- Exécuté par ugp_owner après 25_codes.sql, search_path = ugp.

CREATE TABLE action_financement (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), org_id uuid NOT NULL REFERENCES organisation,
  numero smallint NOT NULL, -- l'ordre des colonnes ; posé par la base
  intitule text NOT NULL CHECK (btrim(intitule) <> ''),
  poids smallint NOT NULL DEFAULT 100 CHECK (poids BETWEEN 1 AND 100), -- sa part dans l'avancement du dossier
  cree_par uuid NOT NULL, cree_le timestamptz NOT NULL DEFAULT now(),
  UNIQUE (org_id, numero), UNIQUE (id, org_id),
  FOREIGN KEY (cree_par, org_id) REFERENCES utilisateur (id, org_id)); -- clé bornée à l'organisation
-- Deux actions du même titre feraient deux colonnes pour la même chose : refusées. Comme dans Compta, la clé
-- ignore la casse et les espaces en trop (« Valider le devis » et « valider  le devis » sont la même colonne).
CREATE UNIQUE INDEX uq_action_financement_titre
  ON action_financement (org_id, lower(regexp_replace(btrim(intitule), '\s+', ' ', 'g')));

-- La preuve est une pièce du dossier ET de la même organisation : la clé le garantit.
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint u WHERE u.conrelid='document'::regclass AND u.contype IN ('u','p')
                  AND pg_get_constraintdef(u.oid) LIKE '%(id, dossier_id, org_id)%') THEN
    ALTER TABLE document ADD UNIQUE (id, dossier_id, org_id);
  END IF;
END $$;

CREATE TABLE dossier_action (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), org_id uuid NOT NULL, entite_id uuid NOT NULL,
  dossier_id uuid NOT NULL, action_id uuid NOT NULL,
  faite boolean NOT NULL DEFAULT false, faite_le timestamptz, faite_par uuid,
  preuve_id uuid, -- la pièce du dossier qui l'atteste ; sans elle, la case ne se coche pas
  cree_le timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT dossier_action_datee CHECK (faite = (faite_le IS NOT NULL) AND faite = (faite_par IS NOT NULL)),
  UNIQUE (dossier_id, action_id), UNIQUE (id, org_id),
  FOREIGN KEY (dossier_id, entite_id, org_id) REFERENCES dossier (id, entite_id, org_id) ON UPDATE CASCADE,
  FOREIGN KEY (action_id, org_id) REFERENCES action_financement (id, org_id) ON DELETE CASCADE,
  FOREIGN KEY (preuve_id, dossier_id, org_id) REFERENCES document (id, dossier_id, org_id));
CREATE INDEX ON dossier_action (dossier_id);

-- Le numéro suit la liste ; retirer une colonne retire ses cases (cascade).
CREATE FUNCTION regle_action_financement() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=ugp,pg_temp AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  NEW.org_id := COALESCE(NEW.org_id, app_org());
  IF TG_OP = 'INSERT' THEN
    NEW.cree_par := app_user(); NEW.cree_le := now();
    NEW.numero := 1 + COALESCE((SELECT max(numero) FROM action_financement WHERE org_id = NEW.org_id), 0);
  ELSE
    NEW.numero := OLD.numero; NEW.cree_par := OLD.cree_par; NEW.cree_le := OLD.cree_le;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER regle BEFORE INSERT OR UPDATE ON action_financement FOR EACH ROW EXECUTE FUNCTION regle_action_financement();

-- Une case : un dossier ouvert seulement, et l'on ne coche qu'avec sa preuve. Le geste et sa date viennent du compte.
CREATE FUNCTION regle_dossier_action() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=ugp,pg_temp AS $$
DECLARE d dossier;
BEGIN
  IF TG_OP = 'DELETE' THEN
    SELECT * INTO d FROM dossier WHERE id = OLD.dossier_id FOR UPDATE;
    IF d.id IS NULL OR NOT app_gere(d.org_id) THEN PERFORM refuser('INTROUVABLE'); END IF;
    IF d.statut <> 'en_cours' THEN PERFORM refuser('DOSSIER_FERME'); END IF;
    RETURN OLD;
  END IF;
  SELECT * INTO d FROM dossier WHERE id = NEW.dossier_id FOR UPDATE;
  IF d.id IS NULL OR NOT app_gere(d.org_id) THEN PERFORM refuser('INTROUVABLE'); END IF;
  IF d.statut <> 'en_cours' THEN PERFORM refuser('DOSSIER_FERME'); END IF;
  NEW.org_id := d.org_id; NEW.entite_id := d.entite_id;
  IF TG_OP = 'INSERT' THEN
    NEW.cree_le := now();
    IF NEW.faite THEN NEW.faite_le := now(); NEW.faite_par := app_user(); END IF;
  ELSE
    IF (NEW.dossier_id, NEW.action_id) IS DISTINCT FROM (OLD.dossier_id, OLD.action_id)
    THEN PERFORM refuser('RATTACHEMENT_FIGE'); END IF;
    NEW.cree_le := OLD.cree_le;
    NEW.faite_le := CASE WHEN NEW.faite THEN COALESCE(OLD.faite_le, now()) ELSE NULL END;
    NEW.faite_par := CASE WHEN NEW.faite THEN COALESCE(OLD.faite_par, app_user()) ELSE NULL END;
  END IF;
  IF NEW.faite AND NEW.preuve_id IS NULL THEN PERFORM refuser('PREUVE_MANQUANTE'); END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER regle BEFORE INSERT OR UPDATE OR DELETE ON dossier_action FOR EACH ROW EXECUTE FUNCTION regle_dossier_action();

-- ---------- RLS, droits, audit ----------
ALTER TABLE action_financement ENABLE ROW LEVEL SECURITY; ALTER TABLE action_financement FORCE ROW LEVEL SECURITY;
REVOKE ALL ON action_financement FROM PUBLIC, ugp_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON action_financement TO ugp_app;
CREATE POLICY lire ON action_financement FOR SELECT USING (org_id = app_org());
CREATE POLICY creer ON action_financement FOR INSERT
  WITH CHECK (app_gere(org_id) AND app_role() = 'gestionnaire');
CREATE POLICY modifier ON action_financement FOR UPDATE
  USING (app_gere(org_id) AND app_role() = 'gestionnaire')
  WITH CHECK (app_gere(org_id) AND app_role() = 'gestionnaire');
CREATE POLICY supprimer ON action_financement FOR DELETE
  USING (app_gere(org_id) AND app_role() = 'gestionnaire');
CREATE TRIGGER zz_audit AFTER INSERT OR UPDATE OR DELETE ON action_financement FOR EACH ROW EXECUTE FUNCTION auditer();

ALTER TABLE dossier_action ENABLE ROW LEVEL SECURITY; ALTER TABLE dossier_action FORCE ROW LEVEL SECURITY;
REVOKE ALL ON dossier_action FROM PUBLIC, ugp_app;
GRANT SELECT, INSERT, DELETE ON dossier_action TO ugp_app;
-- On pose la preuve et on coche ; le reste (dossier, action, date, auteur) ne s'écrit pas.
GRANT UPDATE (faite, preuve_id) ON dossier_action TO ugp_app;
CREATE POLICY lire ON dossier_action FOR SELECT USING (app_voit(org_id, entite_id));
CREATE POLICY creer ON dossier_action FOR INSERT
  WITH CHECK (app_gere(org_id) AND app_role() = 'gestionnaire');
CREATE POLICY modifier ON dossier_action FOR UPDATE
  USING (app_gere(org_id) AND app_role() = 'gestionnaire')
  WITH CHECK (app_gere(org_id) AND app_role() = 'gestionnaire');
CREATE POLICY supprimer ON dossier_action FOR DELETE
  USING (app_gere(org_id) AND app_role() = 'gestionnaire');
CREATE TRIGGER zz_audit AFTER INSERT OR UPDATE OR DELETE ON dossier_action FOR EACH ROW EXECUTE FUNCTION auditer();

REVOKE EXECUTE ON FUNCTION regle_action_financement(), regle_dossier_action() FROM PUBLIC;

