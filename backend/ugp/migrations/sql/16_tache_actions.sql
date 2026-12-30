-- Actions d'une tâche (plan, §7.2 ter) : les étapes libres qu'on coche avant qu'une tâche soit finalisée,
-- comme les actions de Compta. Une tâche reste faite par le dépôt de sa pièce, jamais par ses actions : elles
-- disent où l'on en est, elles ne décident de rien. Exécuté par ugp_owner, search_path = ugp.

CREATE TABLE tache_action (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), org_id uuid NOT NULL, entite_id uuid NOT NULL,
  tache_id uuid NOT NULL, numero smallint NOT NULL,
  intitule text NOT NULL CHECK (btrim(intitule) <> ''),
  poids smallint NOT NULL DEFAULT 100 CHECK (poids BETWEEN 1 AND 100), -- sa part dans l'avancement de la tâche
  faite boolean NOT NULL DEFAULT false, faite_le timestamptz, faite_par uuid,
  cree_par uuid NOT NULL REFERENCES utilisateur, cree_le timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT action_faite_datee CHECK (faite = (faite_le IS NOT NULL) AND faite = (faite_par IS NOT NULL)),
  UNIQUE (tache_id, numero),
  FOREIGN KEY (tache_id, entite_id, org_id) REFERENCES tache (id, entite_id, org_id) ON UPDATE CASCADE);
CREATE INDEX ON tache_action (tache_id, numero);

-- Le numéro suit la tâche ; le geste et sa date viennent du compte connecté ; une tâche fermée n'en prend plus.
CREATE FUNCTION regle_action() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=ugp,pg_temp AS $$
DECLARE t tache;
BEGIN
  IF TG_OP = 'DELETE' THEN
    SELECT * INTO t FROM tache WHERE id = OLD.tache_id FOR UPDATE;
  ELSE
    SELECT * INTO t FROM tache WHERE id = NEW.tache_id FOR UPDATE;
  END IF;
  IF t.id IS NULL OR NOT app_voit(t.org_id, t.entite_id) THEN PERFORM refuser('INTROUVABLE'); END IF;
  IF NOT app_suit(t.org_id, t.entite_id) THEN PERFORM refuser('ROLE_NON_AUTORISE'); END IF;
  IF t.statut IN ('faite', 'annulee') THEN PERFORM refuser('TACHE_FERMEE'); END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  IF TG_OP = 'INSERT' THEN
    NEW.org_id := t.org_id; NEW.entite_id := t.entite_id;
    NEW.cree_par := app_user(); NEW.cree_le := now();
    NEW.numero := 1 + COALESCE((SELECT max(numero) FROM tache_action WHERE tache_id = t.id), 0);
    NEW.faite := false; NEW.faite_le := NULL; NEW.faite_par := NULL;
    RETURN NEW;
  END IF;
  IF (NEW.id, NEW.org_id, NEW.entite_id, NEW.tache_id, NEW.numero)
     IS DISTINCT FROM (OLD.id, OLD.org_id, OLD.entite_id, OLD.tache_id, OLD.numero)
  THEN PERFORM refuser('RATTACHEMENT_FIGE'); END IF;
  NEW.cree_par := OLD.cree_par; NEW.cree_le := OLD.cree_le;
  NEW.faite_le := CASE WHEN NEW.faite THEN COALESCE(OLD.faite_le, now()) ELSE NULL END;
  NEW.faite_par := CASE WHEN NEW.faite THEN COALESCE(OLD.faite_par, app_user()) ELSE NULL END;
  RETURN NEW;
END $$;
CREATE TRIGGER regle BEFORE INSERT OR UPDATE OR DELETE ON tache_action FOR EACH ROW EXECUTE FUNCTION regle_action();

-- ---------- RLS, droits, audit ----------
ALTER TABLE tache_action ENABLE ROW LEVEL SECURITY; ALTER TABLE tache_action FORCE ROW LEVEL SECURITY;
REVOKE ALL ON tache_action FROM PUBLIC, ugp_app;
GRANT SELECT, INSERT, DELETE ON tache_action TO ugp_app;
-- L'état d'une action se coche, son libellé et son poids se corrigent ; le reste ne s'écrit pas.
GRANT UPDATE (intitule, poids, faite) ON tache_action TO ugp_app;
CREATE POLICY lire ON tache_action FOR SELECT USING (app_voit(org_id, entite_id));
CREATE POLICY creer ON tache_action FOR INSERT WITH CHECK (app_suit(org_id, entite_id));
CREATE POLICY modifier ON tache_action FOR UPDATE USING (app_suit(org_id, entite_id))
  WITH CHECK (app_suit(org_id, entite_id));
CREATE POLICY supprimer ON tache_action FOR DELETE USING (app_suit(org_id, entite_id));
CREATE TRIGGER zz_audit AFTER INSERT OR UPDATE OR DELETE ON tache_action FOR EACH ROW EXECUTE FUNCTION auditer();

REVOKE EXECUTE ON FUNCTION regle_action() FROM PUBLIC;
