-- Trois règles tranchées après les écrans. Exécuté par ugp_owner après 06_circuit.sql, search_path = ugp.

-- 1. PTBA : une activité déjà engagée ne disparaît pas et son budget couvre l'engagé, dès la SOUMISSION.
--    `regle_ptba` le revérifie à l'approbation : des engagements peuvent arriver entre-temps.
CREATE FUNCTION garde_soumission_ptba() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=ugp,pg_temp AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM (SELECT a.cle, sum(d.montant) m FROM decaissement d
        JOIN ptba_activite a ON a.id=d.activite_id JOIN ptba p ON p.id=a.ptba_id
       WHERE p.projet_id=NEW.projet_id AND p.annee=NEW.annee AND d.statut IN ('en_signature','signe','paye')
       GROUP BY a.cle) e LEFT JOIN ptba_activite n ON n.ptba_id=NEW.id AND n.cle=e.cle
       WHERE n.id IS NULL OR n.budget < e.m) THEN PERFORM refuser('PTBA_SOUS_ENGAGE'); END IF;
  RETURN NEW;
END $$;
-- les déclencheurs passent par ordre alphabétique : après `regle`, qui juge d'abord le rôle
CREATE TRIGGER soumission BEFORE UPDATE ON ptba FOR EACH ROW
  WHEN (OLD.statut='brouillon' AND NEW.statut='soumis') EXECUTE FUNCTION garde_soumission_ptba();

-- 2. Projet clos ou annulé : plus rien ne s'y ajoute. Seule reste possible la baisse d'une part, qui rend
--    l'argent au don, et le rejet de ce qui attendait une décision.
CREATE FUNCTION garde_projet_ferme() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=ugp,pg_temp AS $$
DECLARE projet_vise uuid;
BEGIN
  IF TG_TABLE_NAME='ptba_activite' THEN SELECT projet_id INTO projet_vise FROM ptba WHERE id=NEW.ptba_id;
  ELSE projet_vise := NEW.projet_id; END IF;
  IF EXISTS (SELECT 1 FROM projet WHERE id=projet_vise AND statut IN ('clos','annule'))
  THEN PERFORM refuser('PROJET_FERME'); END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER ouvert BEFORE INSERT ON projet_don FOR EACH ROW EXECUTE FUNCTION garde_projet_ferme();
CREATE TRIGGER ouvert_hausse BEFORE UPDATE ON projet_don FOR EACH ROW
  WHEN (NEW.montant_alloue > OLD.montant_alloue) EXECUTE FUNCTION garde_projet_ferme();
CREATE TRIGGER ouvert BEFORE INSERT ON jalon FOR EACH ROW EXECUTE FUNCTION garde_projet_ferme();
CREATE TRIGGER ouvert BEFORE INSERT ON ptba FOR EACH ROW EXECUTE FUNCTION garde_projet_ferme();
CREATE TRIGGER ouvert_avance BEFORE UPDATE ON ptba FOR EACH ROW
  WHEN (NEW.statut<>OLD.statut AND NEW.statut IN ('soumis','approuve')) EXECUTE FUNCTION garde_projet_ferme();
CREATE TRIGGER ouvert BEFORE INSERT ON ptba_activite FOR EACH ROW EXECUTE FUNCTION garde_projet_ferme();
CREATE TRIGGER ouvert BEFORE INSERT ON rapport FOR EACH ROW EXECUTE FUNCTION garde_projet_ferme();
CREATE TRIGGER ouvert_avance BEFORE UPDATE ON rapport FOR EACH ROW
  WHEN (NEW.statut<>OLD.statut AND NEW.statut IN ('soumis','valide')) EXECUTE FUNCTION garde_projet_ferme();

-- 3. Une dérogation vaut pour un contrôle, un montant, un bénéficiaire ET un objet. Changer l'un des deux
--    derniers exige un nouvel accord. Un accord antérieur à cette règle (colonnes vides) est à redemander.
ALTER TABLE derogation ADD COLUMN beneficiaire_vise text NOT NULL DEFAULT '',
                       ADD COLUMN objet_vise text NOT NULL DEFAULT '';
ALTER TABLE derogation DROP CONSTRAINT uq_derogation_montant;
CREATE UNIQUE INDEX uq_derogation_contenu
  ON derogation (decaissement_id, controle, montant_vise, md5(beneficiaire_vise), md5(objet_vise));

CREATE FUNCTION viser_derogation() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=ugp,pg_temp AS $$
BEGIN
  SELECT beneficiaire, objet INTO NEW.beneficiaire_vise, NEW.objet_vise
    FROM decaissement WHERE id=NEW.decaissement_id;
  RETURN NEW;
END $$;
CREATE TRIGGER viser BEFORE INSERT ON derogation FOR EACH ROW EXECUTE FUNCTION viser_derogation();

CREATE FUNCTION garde_derogations() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=ugp,pg_temp AS $$
DECLARE k record;
BEGIN
  FOR k IN SELECT * FROM controler_decaissement(NEW.id) WHERE NOT conforme AND derogeable LOOP
    IF NOT EXISTS (SELECT 1 FROM derogation x WHERE x.decaissement_id=NEW.id AND x.controle=k.code
         AND x.statut='accordee' AND NEW.montant<=x.montant_vise
         AND x.beneficiaire_vise=NEW.beneficiaire AND x.objet_vise=NEW.objet)
    THEN PERFORM refuser('CONTROLE_'||k.code); END IF;
  END LOOP;
  RETURN NEW;
END $$;
CREATE TRIGGER vise BEFORE UPDATE ON decaissement FOR EACH ROW
  WHEN (OLD.statut='brouillon' AND NEW.statut='en_signature') EXECUTE FUNCTION garde_derogations();

REVOKE EXECUTE ON FUNCTION garde_soumission_ptba(), garde_projet_ferme(), viser_derogation(), garde_derogations()
  FROM PUBLIC;
