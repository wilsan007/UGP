-- L'UGP en charge et l'agence d'exécution d'un don ; et ce qu'un PIP ne dit pas de ses dons : dates, UGP, agence, cumul.
-- Exécuté par ugp_owner après 19_isolation.sql, search_path = ugp.

-- ---------- Le don : ni l'une ni l'autre n'est dans la convention, elles se règlent donc aussi sur un don signé ----------
ALTER TABLE don ADD COLUMN ugp text NOT NULL DEFAULT '', ADD COLUMN agence_execution text NOT NULL DEFAULT '';
CREATE OR REPLACE FUNCTION regle_don() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE libres text[] := CASE WHEN TG_OP='UPDATE' AND OLD.statut IN ('actif','suspendu')
                              THEN '{statut,accord_bailleur,accord_seuil,ugp,agence_execution}' ELSE '{statut}' END;
BEGIN
  IF TG_OP='INSERT' THEN
    IF NEW.statut <> 'brouillon' THEN PERFORM refuser('TRANSITION_INTERDITE'); END IF; RETURN NEW; END IF;
  IF OLD.statut <> 'brouillon' AND (to_jsonb(NEW)-libres) <> (to_jsonb(OLD)-libres) THEN
    PERFORM refuser('DON_FIGE_PASSER_PAR_UN_AVENANT'); END IF;
  IF NEW.statut='clos' AND EXISTS (SELECT 1 FROM decaissement WHERE don_id=NEW.id AND statut IN ('en_signature','signe'))
  THEN PERFORM refuser('DECAISSEMENTS_EN_COURS'); END IF;
  IF NEW.statut <> OLD.statut AND (OLD.statut, NEW.statut) NOT IN
     (('brouillon','actif'),('brouillon','annule'),('actif','suspendu'),('suspendu','actif'),('actif','clos'),('suspendu','clos'))
  THEN PERFORM refuser('TRANSITION_INTERDITE'); END IF;
  RETURN NEW;
END $$;

-- La vue reprend sa définition ; les deux colonnes s'ajoutent à la fin (CREATE OR REPLACE ne sait faire que cela).
CREATE OR REPLACE VIEW v_don WITH (security_invoker=true) AS
SELECT d.id, d.org_id, d.code, d.intitule, d.donateur_id, d.nature, d.devise, d.montant_initial, d.date_signature,
  d.date_debut, d.date_fin, d.statut, d.cree_par, d.cree_le,
  don_montant(d.id) AS montant, don_date_fin(d.id) AS date_fin_courante,
  COALESCE((SELECT sum(montant_recu) FROM versement WHERE don_id=d.id),0) AS recu,
  COALESCE((SELECT sum(montant_alloue) FROM projet_don WHERE don_id=d.id),0) AS alloue,
  COALESCE((SELECT sum(montant) FROM decaissement WHERE don_id=d.id AND statut IN ('en_signature','signe')),0) AS engage,
  COALESCE((SELECT sum(montant) FROM decaissement WHERE don_id=d.id AND statut='paye'),0) AS paye,
  d.dossier_id, d.sans_dossier_motif, d.accord_bailleur, d.accord_seuil,
  COALESCE((SELECT sum(montant) FROM decaissement WHERE don_id=d.id AND paiement_direct
    AND statut IN ('en_signature','signe')),0) AS engage_direct,
  d.ugp, d.agence_execution
FROM don d;

-- ---------- Le PIP : le fichier reste tel quel, ce qu'on y ajoute est à part ----------
CREATE TABLE portefeuille_complement (
  id uuid PRIMARY KEY, org_id uuid NOT NULL REFERENCES organisation, -- `id` : celui de la convention
  date_debut date, date_fin date, ugp text NOT NULL DEFAULT '', agence_execution text NOT NULL DEFAULT '',
  decaisse_cumule numeric(20,2) CHECK (decaisse_cumule >= 0), -- depuis le début du don ; vide : inconnu
  CHECK (date_fin >= date_debut), UNIQUE (id, org_id),
  FOREIGN KEY (id, org_id) REFERENCES portefeuille_convention (id, org_id));

CREATE FUNCTION garde_complement() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN -- à l'unité près : le fichier a des centimes que la devise n'a pas
  IF TG_OP='UPDATE' AND (NEW.id, NEW.org_id) IS DISTINCT FROM (OLD.id, OLD.org_id) THEN PERFORM refuser('RATTACHEMENT_FIGE'); END IF;
  IF NEW.decaisse_cumule > (SELECT ceil(montant) FROM portefeuille_convention WHERE id=NEW.id)
  THEN PERFORM refuser('CUMUL_DEPASSE_ACCORDE'); END IF;
  IF NEW.decaisse_cumule < (SELECT floor(COALESCE(sum(montant),0)) FROM portefeuille_flux WHERE convention_id=NEW.id AND genre='realise')
  THEN PERFORM refuser('CUMUL_SOUS_LE_CONNU'); END IF;
  RETURN NEW;
END $$;
REVOKE EXECUTE ON FUNCTION garde_complement() FROM PUBLIC;
CREATE TRIGGER regle BEFORE INSERT OR UPDATE ON portefeuille_complement FOR EACH ROW EXECUTE FUNCTION garde_complement();
CREATE TRIGGER zz_audit AFTER INSERT OR UPDATE OR DELETE ON portefeuille_complement FOR EACH ROW EXECUTE FUNCTION auditer();

ALTER TABLE portefeuille_complement ENABLE ROW LEVEL SECURITY;
ALTER TABLE portefeuille_complement FORCE ROW LEVEL SECURITY;
REVOKE ALL ON portefeuille_complement FROM PUBLIC, ugp_app;
GRANT SELECT, INSERT, UPDATE ON portefeuille_complement TO ugp_app;
CREATE POLICY lire ON portefeuille_complement FOR SELECT USING (org_id=app_org() AND app_centrale());
CREATE POLICY creer ON portefeuille_complement FOR INSERT
  WITH CHECK (app_gere(org_id) AND app_role() IN ('administrateur','gestionnaire'));
CREATE POLICY modifier ON portefeuille_complement FOR UPDATE
  USING (app_gere(org_id) AND app_role() IN ('administrateur','gestionnaire'))
  WITH CHECK (app_gere(org_id) AND app_role() IN ('administrateur','gestionnaire'));
