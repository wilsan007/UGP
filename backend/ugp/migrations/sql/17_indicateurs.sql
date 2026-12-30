-- Indicateurs de résultats d'un projet (plan, §4 et §7.4, lot 17). Trois valeurs, trois vies : le départ, figé à la
-- création ; la cible, qui se révise par une ligne datée, jamais sur place ; le mesuré, saisi avec la mise à jour
-- trimestrielle. Seule une mise à jour VALIDÉE compte dans les résultats. Exécuté par ugp_owner, search_path = ugp.

CREATE TABLE indicateur (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), org_id uuid NOT NULL, entite_id uuid NOT NULL,
  projet_id uuid NOT NULL, composante_id uuid, -- vide : l'indicateur porte sur le projet entier
  numero smallint NOT NULL CHECK (numero > 0), intitule text NOT NULL CHECK (btrim(intitule) <> ''),
  unite text NOT NULL DEFAULT '', depart numeric(20,2) NOT NULL, -- la valeur au démarrage ; ne se retouche pas
  cree_par uuid NOT NULL REFERENCES utilisateur, cree_le timestamptz NOT NULL DEFAULT now(),
  UNIQUE (projet_id, numero), UNIQUE (id, projet_id),
  FOREIGN KEY (projet_id, entite_id, org_id) REFERENCES projet (id, entite_id, org_id) ON UPDATE CASCADE,
  FOREIGN KEY (composante_id) REFERENCES composante (id) ON UPDATE CASCADE);

CREATE TABLE mesure (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), org_id uuid NOT NULL, entite_id uuid NOT NULL,
  projet_id uuid NOT NULL, indicateur_id uuid NOT NULL,
  genre text NOT NULL CHECK (genre IN ('cible','mesure')),
  valeur numeric(20,2) NOT NULL,
  date_effet date, -- une cible prend effet à cette date
  rapport_id uuid, annee smallint, trimestre smallint, -- une mesure vient d'une mise à jour trimestrielle
  rang bigint GENERATED ALWAYS AS IDENTITY,
  par uuid NOT NULL REFERENCES utilisateur, cree_le timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT mesure_cible_datee CHECK ((genre = 'cible') = (date_effet IS NOT NULL)),
  CONSTRAINT mesure_cible_hors_rapport CHECK ((genre = 'cible') = (rapport_id IS NULL)),
  CONSTRAINT mesure_trimestrielle CHECK ((genre = 'mesure') = (annee IS NOT NULL AND trimestre IS NOT NULL)),
  FOREIGN KEY (indicateur_id, projet_id) REFERENCES indicateur (id, projet_id) ON UPDATE CASCADE,
  FOREIGN KEY (rapport_id, projet_id, entite_id, org_id)
    REFERENCES rapport (id, projet_id, entite_id, org_id) ON UPDATE CASCADE);
CREATE INDEX ON mesure (indicateur_id, genre, date_effet DESC, rang DESC);
CREATE INDEX ON mesure (rapport_id);
-- Une seule mesure par indicateur et par mise à jour : la corriger, c'est changer sa valeur, pas en ajouter une.
CREATE UNIQUE INDEX uq_mesure_rapport ON mesure (rapport_id, indicateur_id) WHERE genre = 'mesure';

-- ---------- Règles ----------
-- L'indicateur suit le projet ; son numéro et sa valeur de départ ne bougent plus.
CREATE FUNCTION regle_indicateur() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=ugp,pg_temp AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF (NEW.projet_id, NEW.composante_id, NEW.numero, NEW.depart)
       IS DISTINCT FROM (OLD.projet_id, OLD.composante_id, OLD.numero, OLD.depart)
    THEN PERFORM refuser('RATTACHEMENT_FIGE'); END IF;
    NEW.cree_par := OLD.cree_par; NEW.cree_le := OLD.cree_le;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER regle BEFORE INSERT OR UPDATE ON indicateur FOR EACH ROW EXECUTE FUNCTION regle_indicateur();
CREATE TRIGGER ouvert BEFORE INSERT ON indicateur FOR EACH ROW EXECUTE FUNCTION garde_projet_ferme();

-- Une cible s'ajoute et ne se retouche jamais ; une mesure appartient à une mise à jour encore modifiable.
CREATE FUNCTION regle_mesure() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=ugp,pg_temp AS $$
DECLARE i indicateur; r rapport;
BEGIN
  SELECT * INTO i FROM indicateur WHERE id = NEW.indicateur_id FOR UPDATE;
  IF i.id IS NULL OR NOT app_voit(i.org_id, i.entite_id) THEN PERFORM refuser('INTROUVABLE'); END IF;
  IF TG_OP = 'UPDATE' THEN
    IF OLD.genre = 'cible' THEN PERFORM refuser('MESURE_FIGEE'); END IF;
    IF (NEW.indicateur_id, NEW.genre, NEW.date_effet, NEW.rapport_id)
       IS DISTINCT FROM (OLD.indicateur_id, OLD.genre, OLD.date_effet, OLD.rapport_id)
    THEN PERFORM refuser('RATTACHEMENT_FIGE'); END IF;
    NEW.par := OLD.par; NEW.cree_le := OLD.cree_le; NEW.rang := OLD.rang;
  ELSE
    NEW.par := app_user(); NEW.cree_le := now();
  END IF;
  NEW.org_id := i.org_id; NEW.entite_id := i.entite_id; NEW.projet_id := i.projet_id;
  IF NEW.genre = 'cible' THEN
    NEW.rapport_id := NULL; NEW.annee := NULL; NEW.trimestre := NULL;
  ELSE
    SELECT * INTO r FROM rapport WHERE id = NEW.rapport_id FOR UPDATE;
    IF r.id IS NULL THEN PERFORM refuser('INTROUVABLE'); END IF;
    IF r.statut NOT IN ('brouillon', 'rejete') THEN PERFORM refuser('RAPPORT_FIGE'); END IF;
    NEW.annee := r.annee; NEW.trimestre := r.trimestre;
  END IF;
  IF EXISTS (SELECT 1 FROM projet WHERE id = i.projet_id AND statut IN ('clos', 'annule'))
  THEN PERFORM refuser('PROJET_FERME'); END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER regle BEFORE INSERT OR UPDATE ON mesure FOR EACH ROW EXECUTE FUNCTION regle_mesure();


-- ---------- Lecture : la cible en vigueur et la dernière mesure validée ----------
-- La cible en vigueur est la dernière datée d'aujourd'hui ou d'avant. Une mesure d'une mise à jour non validée ne
-- compte pas dans les résultats : elle attend sa validation.
CREATE VIEW v_indicateur WITH (security_invoker=true) AS
SELECT i.id, i.org_id, i.entite_id, i.projet_id, i.composante_id, i.numero, i.intitule, i.unite, i.depart,
  c.valeur AS cible, c.date_effet AS cible_le,
  m.valeur AS mesure, m.annee AS annee_mesure, m.trimestre AS trimestre_mesure
FROM indicateur i
LEFT JOIN LATERAL (SELECT v.valeur, v.date_effet FROM mesure v
                    WHERE v.indicateur_id = i.id AND v.genre = 'cible' AND v.date_effet <= current_date
                    ORDER BY v.date_effet DESC, v.rang DESC LIMIT 1) c ON true
LEFT JOIN LATERAL (SELECT v.valeur, v.annee, v.trimestre FROM mesure v
                    JOIN rapport r ON r.id = v.rapport_id AND r.statut = 'valide'
                    WHERE v.indicateur_id = i.id AND v.genre = 'mesure'
                    ORDER BY v.annee DESC, v.trimestre DESC, v.rang DESC LIMIT 1) m ON true;
REVOKE ALL ON v_indicateur FROM ugp_app; GRANT SELECT ON v_indicateur TO ugp_app;

-- ---------- RLS, droits, audit ----------
ALTER TABLE indicateur ENABLE ROW LEVEL SECURITY; ALTER TABLE indicateur FORCE ROW LEVEL SECURITY;
REVOKE ALL ON indicateur FROM PUBLIC, ugp_app;
GRANT SELECT, INSERT, UPDATE ON indicateur TO ugp_app;
CREATE POLICY lire ON indicateur FOR SELECT USING (app_voit(org_id, entite_id));
CREATE POLICY creer ON indicateur FOR INSERT WITH CHECK (app_saisit(org_id, entite_id) OR app_gere(org_id));
CREATE POLICY modifier ON indicateur FOR UPDATE USING (app_saisit(org_id, entite_id) OR app_gere(org_id))
  WITH CHECK (app_saisit(org_id, entite_id) OR app_gere(org_id));
CREATE TRIGGER zz_audit AFTER INSERT OR UPDATE OR DELETE ON indicateur FOR EACH ROW EXECUTE FUNCTION auditer();

ALTER TABLE mesure ENABLE ROW LEVEL SECURITY; ALTER TABLE mesure FORCE ROW LEVEL SECURITY;
REVOKE ALL ON mesure FROM PUBLIC, ugp_app;
GRANT SELECT, INSERT ON mesure TO ugp_app;
GRANT UPDATE (valeur) ON mesure TO ugp_app; -- corriger la mesure d'une mise à jour encore en brouillon
CREATE POLICY lire ON mesure FOR SELECT USING (app_voit(org_id, entite_id));
CREATE POLICY creer ON mesure FOR INSERT WITH CHECK (app_saisit(org_id, entite_id) OR app_gere(org_id));
CREATE POLICY modifier ON mesure FOR UPDATE USING (app_saisit(org_id, entite_id) OR app_gere(org_id))
  WITH CHECK (app_saisit(org_id, entite_id) OR app_gere(org_id));
CREATE TRIGGER zz_audit AFTER INSERT OR UPDATE OR DELETE ON mesure FOR EACH ROW EXECUTE FUNCTION auditer();

REVOKE EXECUTE ON FUNCTION regle_indicateur(), regle_mesure() FROM PUBLIC;

