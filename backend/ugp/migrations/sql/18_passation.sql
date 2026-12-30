-- Passation : le seuil, la consultation et ses offres (plan, §7.7, lot 18a). Exécuté par ugp_owner, search_path = ugp.
-- L'activité approuvée du PTBA mène au TDR, à l'appel d'offres, aux offres reçues et à l'évaluation. Le contrat, les
-- livrables et les tranches viennent avec le lot 18b.

-- ---------- Le seuil : daté, jamais codé en dur ----------
CREATE TABLE seuil_passation (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), org_id uuid NOT NULL REFERENCES organisation,
  date_effet date NOT NULL, montant numeric(20,2) NOT NULL CHECK (montant > 0),
  par uuid REFERENCES utilisateur, cree_le timestamptz NOT NULL DEFAULT now(),
  UNIQUE (org_id, date_effet));

-- Le seuil en vigueur un jour donné : le dernier posé à cette date ou avant. Vide : pas de consultation possible.
CREATE FUNCTION seuil_du_jour(o uuid, jour date) RETURNS numeric LANGUAGE sql STABLE AS $$
  SELECT montant FROM seuil_passation WHERE org_id=o AND date_effet<=jour ORDER BY date_effet DESC LIMIT 1 $$;

-- ---------- La consultation : un achat, sur une activité du PTBA ----------
CREATE TABLE consultation (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), org_id uuid NOT NULL, entite_id uuid NOT NULL,
  projet_id uuid NOT NULL, cle_activite uuid NOT NULL, numero smallint NOT NULL CHECK (numero > 0),
  intitule text NOT NULL CHECK (btrim(intitule) <> ''),
  montant_estime numeric(20,2) NOT NULL CHECK (montant_estime > 0), devise char(3) NOT NULL REFERENCES devise,
  date_tdr date NOT NULL, -- la date du TDR : c'est elle qui fixe le taux de conversion du seuil
  -- la procédure DÉCOULE du montant converti et du seuil : « commission » à partir du seuil, « interne » en dessous
  procedure text NOT NULL DEFAULT 'interne' CHECK (procedure IN ('commission','interne')),
  publie_le date, date_limite date, -- l'appel d'offres : dans les deux procédures
  poids_technique smallint, poids_financier smallint, -- fixés avant l'ouverture des offres
  statut text NOT NULL DEFAULT 'ouverte' CHECK (statut IN ('ouverte','choisie','annulee')),
  cree_par uuid NOT NULL REFERENCES utilisateur, cree_le timestamptz NOT NULL DEFAULT now(),
  UNIQUE (projet_id, numero), UNIQUE (id, projet_id, entite_id, org_id),
  CHECK ((poids_technique IS NULL) = (poids_financier IS NULL)),
  CHECK (poids_technique IS NULL OR (poids_technique >= 0 AND poids_financier >= 0
                                     AND poids_technique + poids_financier = 100)),
  CHECK (date_limite IS NULL OR publie_le IS NULL OR date_limite >= publie_le),
  FOREIGN KEY (projet_id, entite_id, org_id) REFERENCES projet (id, entite_id, org_id) ON UPDATE CASCADE);


-- ---------- Les offres reçues ----------
CREATE TABLE offre (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), org_id uuid NOT NULL, entite_id uuid NOT NULL,
  projet_id uuid NOT NULL, consultation_id uuid NOT NULL,
  soumissionnaire text NOT NULL CHECK (btrim(soumissionnaire) <> ''),
  montant numeric(20,2) NOT NULL CHECK (montant > 0), devise char(3) NOT NULL REFERENCES devise,
  recue_le date NOT NULL,
  hors_delai boolean NOT NULL DEFAULT false, -- posé par le déclencheur : reçue après la date limite
  note_technique numeric(5,2), -- saisie ; la note financière se calcule (la moins chère a 100)
  retenue boolean NOT NULL DEFAULT false, motif text NOT NULL DEFAULT '',
  par uuid NOT NULL REFERENCES utilisateur, cree_le timestamptz NOT NULL DEFAULT now(),
  CHECK (note_technique IS NULL OR note_technique BETWEEN 0 AND 100),
  FOREIGN KEY (consultation_id, projet_id, entite_id, org_id)
    REFERENCES consultation (id, projet_id, entite_id, org_id) ON UPDATE CASCADE);
CREATE INDEX ON offre (consultation_id);
CREATE UNIQUE INDEX uq_offre_retenue ON offre (consultation_id) WHERE retenue;

-- La note financière : 100 pour l'offre la moins chère, au prorata pour les autres, hors délai écartées.
CREATE FUNCTION note_financiere(o offre) RETURNS numeric LANGUAGE sql STABLE AS $$
  SELECT CASE WHEN o.hors_delai THEN NULL ELSE (
    SELECT round(100 * x.moins_cher / NULLIF(convertir(o.montant, o.devise, x.jour), 0), 2)
      FROM (SELECT c.date_tdr AS jour, min(convertir(y.montant, y.devise, c.date_tdr)) AS moins_cher
              FROM offre y JOIN consultation c ON c.id = y.consultation_id
             WHERE y.consultation_id = o.consultation_id AND NOT y.hors_delai
             GROUP BY c.date_tdr) x) END $$;

-- La note totale : technique et financière, pondérées par les poids fixés avant l'ouverture.
CREATE FUNCTION note_totale(o offre) RETURNS numeric LANGUAGE sql STABLE AS $$
  SELECT CASE WHEN o.hors_delai OR o.note_technique IS NULL THEN NULL
    ELSE round((c.poids_technique * o.note_technique + c.poids_financier * note_financiere(o)) / 100, 2) END
  FROM consultation c WHERE c.id = o.consultation_id $$;

-- La procédure suit le seuil : montant converti au taux de la date du TDR, seuil en vigueur ce jour-là.
CREATE FUNCTION regle_consultation() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=ugp,pg_temp AS $$
DECLARE converti numeric; seuil numeric;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NOT EXISTS (SELECT 1 FROM ptba_activite a JOIN ptba p ON p.id=a.ptba_id
                    WHERE a.cle=NEW.cle_activite AND a.projet_id=NEW.projet_id AND p.statut='approuve')
    THEN PERFORM refuser('REFERENCE_INVALIDE'); END IF;
    converti := convertir(NEW.montant_estime, NEW.devise, NEW.date_tdr);
    IF converti IS NULL THEN PERFORM refuser('TAUX_MANQUANT'); END IF; -- jamais estimé
    seuil := seuil_du_jour(NEW.org_id, NEW.date_tdr);
    IF seuil IS NULL THEN PERFORM refuser('SEUIL_ABSENT'); END IF;
    NEW.procedure := CASE WHEN converti >= seuil THEN 'commission' ELSE 'interne' END;
    NEW.cree_par := app_user(); NEW.cree_le := now(); NEW.statut := 'ouverte';
  ELSE
    -- l'activité, le montant, la devise et la date du TDR ne bougent plus : la procédure en découle
    IF (NEW.projet_id, NEW.cle_activite, NEW.numero, NEW.montant_estime, NEW.devise, NEW.date_tdr, NEW.procedure)
       IS DISTINCT FROM (OLD.projet_id, OLD.cle_activite, OLD.numero, OLD.montant_estime, OLD.devise,
                         OLD.date_tdr, OLD.procedure)
    THEN PERFORM refuser('RATTACHEMENT_FIGE'); END IF;
    -- les poids se fixent avant l'ouverture : plus de retouche dès qu'une offre est enregistrée
    IF (NEW.poids_technique, NEW.poids_financier) IS DISTINCT FROM (OLD.poids_technique, OLD.poids_financier)
       AND EXISTS (SELECT 1 FROM offre WHERE consultation_id = NEW.id)
    THEN PERFORM refuser('POIDS_FIGES'); END IF;
    NEW.cree_par := OLD.cree_par; NEW.cree_le := OLD.cree_le;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER regle BEFORE INSERT OR UPDATE ON consultation FOR EACH ROW EXECUTE FUNCTION regle_consultation();
CREATE TRIGGER ouvert BEFORE INSERT ON consultation FOR EACH ROW EXECUTE FUNCTION garde_projet_ferme();


-- Une offre : aucune avant la date limite (les offres s'ouvrent ce jour-là) ; une offre en retard est hors délai et
-- non évaluée ; le choix retient le mieux-disant, sauf motif écrit, et ferme la consultation.
CREATE FUNCTION regle_offre() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=ugp,pg_temp AS $$
DECLARE c consultation; meilleur numeric;
BEGIN
  IF TG_OP = 'UPDATE' AND pg_trigger_depth() > 1 THEN RETURN NEW; END IF;
  SELECT * INTO c FROM consultation WHERE id=NEW.consultation_id FOR UPDATE;
  IF c.id IS NULL OR NOT app_voit(c.org_id, c.entite_id) THEN PERFORM refuser('INTROUVABLE'); END IF;
  IF c.statut = 'annulee' THEN PERFORM refuser('CONSULTATION_ANNULEE'); END IF;
  NEW.org_id := c.org_id; NEW.entite_id := c.entite_id; NEW.projet_id := c.projet_id;
  NEW.hors_delai := c.date_limite IS NOT NULL AND NEW.recue_le > c.date_limite;
  IF c.date_limite IS NULL OR current_date < c.date_limite THEN PERFORM refuser('OFFRE_AVANT_OUVERTURE'); END IF;
  IF NEW.hors_delai AND (NEW.note_technique IS NOT NULL OR NEW.retenue) THEN PERFORM refuser('OFFRE_HORS_DELAI'); END IF;
  IF TG_OP = 'INSERT' THEN
    NEW.par := app_user(); NEW.cree_le := now(); NEW.retenue := false; NEW.motif := '';
  END IF;
  IF NEW.retenue THEN
    IF c.poids_technique IS NULL OR NEW.note_technique IS NULL THEN PERFORM refuser('NOTE_ABSENTE'); END IF;
    UPDATE offre SET retenue = false WHERE consultation_id = c.id AND id <> NEW.id AND retenue; -- un seul choix
    SELECT max(note_totale(x)) INTO meilleur FROM offre x WHERE x.consultation_id = c.id AND x.id <> NEW.id;
    IF meilleur IS NOT NULL AND note_totale(NEW) < meilleur AND btrim(NEW.motif) = ''
    THEN PERFORM refuser('CHOIX_MOTIVE'); END IF;
    UPDATE consultation SET statut = 'choisie' WHERE id = c.id AND statut = 'ouverte';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER regle BEFORE INSERT OR UPDATE ON offre FOR EACH ROW EXECUTE FUNCTION regle_offre();

-- ---------- Lecture ----------
CREATE VIEW v_consultation WITH (security_invoker=true) AS
SELECT c.id, c.org_id, c.entite_id, c.projet_id, c.cle_activite, c.numero, c.intitule, c.montant_estime, c.devise,
  c.date_tdr, c.procedure, c.publie_le, c.date_limite, c.poids_technique, c.poids_financier, c.statut, c.cree_par,
  c.cree_le, convertir(c.montant_estime, c.devise, c.date_tdr) AS montant_reference,
  (SELECT count(*) FROM offre o WHERE o.consultation_id=c.id)::int AS offres,
  (SELECT count(*) FROM offre o WHERE o.consultation_id=c.id AND NOT o.hors_delai)::int AS offres_evaluees
FROM consultation c;
REVOKE ALL ON v_consultation FROM ugp_app; GRANT SELECT ON v_consultation TO ugp_app;

CREATE VIEW v_offre WITH (security_invoker=true) AS
SELECT o.id, o.org_id, o.entite_id, o.projet_id, o.consultation_id, o.soumissionnaire, o.montant, o.devise,
  o.recue_le, o.hors_delai, o.note_technique, note_financiere(o) AS note_financiere, note_totale(o) AS note_totale,
  o.retenue, o.motif
FROM offre o;
REVOKE ALL ON v_offre FROM ugp_app; GRANT SELECT ON v_offre TO ugp_app;

-- ---------- RLS, droits, audit ----------
ALTER TABLE seuil_passation ENABLE ROW LEVEL SECURITY; ALTER TABLE seuil_passation FORCE ROW LEVEL SECURITY;
REVOKE ALL ON seuil_passation FROM PUBLIC, ugp_app; GRANT SELECT, INSERT, UPDATE ON seuil_passation TO ugp_app;
CREATE POLICY lire ON seuil_passation FOR SELECT USING (org_id=app_org());
CREATE POLICY creer ON seuil_passation FOR INSERT WITH CHECK (app_gere(org_id));
CREATE POLICY modifier ON seuil_passation FOR UPDATE USING (app_gere(org_id)) WITH CHECK (app_gere(org_id));
CREATE TRIGGER zz_audit AFTER INSERT OR UPDATE OR DELETE ON seuil_passation FOR EACH ROW EXECUTE FUNCTION auditer();

ALTER TABLE consultation ENABLE ROW LEVEL SECURITY; ALTER TABLE consultation FORCE ROW LEVEL SECURITY;
REVOKE ALL ON consultation FROM PUBLIC, ugp_app; GRANT SELECT, INSERT, UPDATE ON consultation TO ugp_app;
CREATE POLICY lire ON consultation FOR SELECT USING (app_voit(org_id, entite_id));
CREATE POLICY creer ON consultation FOR INSERT WITH CHECK (app_saisit(org_id, entite_id) OR app_gere(org_id));
CREATE POLICY modifier ON consultation FOR UPDATE USING (app_saisit(org_id, entite_id) OR app_gere(org_id))
  WITH CHECK (app_saisit(org_id, entite_id) OR app_gere(org_id));
CREATE TRIGGER zz_audit AFTER INSERT OR UPDATE OR DELETE ON consultation FOR EACH ROW EXECUTE FUNCTION auditer();

ALTER TABLE offre ENABLE ROW LEVEL SECURITY; ALTER TABLE offre FORCE ROW LEVEL SECURITY;
REVOKE ALL ON offre FROM PUBLIC, ugp_app; GRANT SELECT, INSERT, UPDATE ON offre TO ugp_app;
CREATE POLICY lire ON offre FOR SELECT USING (app_voit(org_id, entite_id));
CREATE POLICY creer ON offre FOR INSERT WITH CHECK (app_saisit(org_id, entite_id) OR app_gere(org_id));
CREATE POLICY modifier ON offre FOR UPDATE USING (app_saisit(org_id, entite_id) OR app_gere(org_id))
  WITH CHECK (app_saisit(org_id, entite_id) OR app_gere(org_id));
CREATE TRIGGER zz_audit AFTER INSERT OR UPDATE OR DELETE ON offre FOR EACH ROW EXECUTE FUNCTION auditer();

REVOKE EXECUTE ON FUNCTION regle_consultation(), regle_offre() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION seuil_du_jour(uuid, date), note_financiere(offre), note_totale(offre) TO ugp_app;

