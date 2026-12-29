-- Étapes manquantes et dates limites d'un dossier (plan, §7.2 bis ; sources : PARCOURS_PROJET_FINANCE.md).
-- Exécuté par ugp_owner après 10_suivi_taches.sql, search_path = ugp. Les dossiers en cours gardent leur étape :
-- les étapes ajoutées avant elle restent « non renseignées », on ne leur invente ni date ni pièce.

CREATE OR REPLACE FUNCTION rang_etape(e text) RETURNS int LANGUAGE sql IMMUTABLE AS $$
  SELECT array_position(ARRAY['visa','requete','preparation','evaluation','negociation','approbation','signature','conseil','parlement',
                              'promulgation','avis_juridique','entree_vigueur'], e) $$;

ALTER TABLE dossier ALTER COLUMN etape SET DEFAULT 'visa',
  ADD COLUMN date_limite date; -- pour signer, puis pour entrer en vigueur ; tenue par les déclencheurs

ALTER TABLE dossier_evenement ADD COLUMN date_limite date,
  DROP CONSTRAINT dossier_evenement_genre_check,
  ADD CONSTRAINT dossier_evenement_genre_check
    CHECK (genre IN ('franchie','non_requise','echange','report','retour','refuse','abandonne')),
  ADD CONSTRAINT dossier_evenement_limite CHECK (CASE WHEN genre='report' THEN date_limite IS NOT NULL
    ELSE date_limite IS NULL OR (genre='franchie' AND etape IN ('approbation','signature')) END);

ALTER TABLE document DROP CONSTRAINT document_type_ferme, ADD CONSTRAINT document_type_ferme CHECK (type IN
  ('convention','avenant','preuve','facture','pv_reception','ptba','rapport','autre',
   'requete','evaluation','approbation','texte_officiel','avis_juridique','entree_vigueur'));

-- Les trois fonctions de 08_dossiers.sql, reprises en entier ; leurs droits ne changent pas.
CREATE OR REPLACE FUNCTION regle_dossier() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=ugp,pg_temp AS $$
BEGIN
  IF TG_OP='INSERT' THEN
    NEW.cree_par:=app_user(); NEW.etape:='visa'; NEW.chez:='centrale'; NEW.statut:='en_cours';
    NEW.signe:=false; NEW.evenements:=0; NEW.date_limite:=NULL; NEW.depuis:=(now() AT TIME ZONE 'Africa/Djibouti')::date;
    RETURN NEW; END IF;
  IF pg_trigger_depth()>1 THEN RETURN NEW; END IF; -- `suite_evenement`, seul à tenir l'état
  IF OLD.statut<>'en_cours' THEN PERFORM refuser('DOSSIER_FERME'); END IF;
  IF OLD.signe THEN PERFORM refuser('DOSSIER_FIGE'); END IF;
  IF (NEW.org_id,NEW.nature,NEW.cree_par,NEW.cree_le) IS DISTINCT FROM (OLD.org_id,OLD.nature,OLD.cree_par,OLD.cree_le)
  THEN PERFORM refuser('DOSSIER_FIGE'); END IF;
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION regle_evenement() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=ugp,pg_temp AS $$
DECLARE d dossier; piece text; attendue text;
BEGIN
  SELECT * INTO d FROM dossier WHERE id=NEW.dossier_id FOR UPDATE;
  IF d.id IS NULL OR NOT app_gere(d.org_id) THEN PERFORM refuser('INTROUVABLE'); END IF;
  NEW.org_id:=d.org_id; NEW.entite_id:=d.entite_id; NEW.par:=app_user(); NEW.cree_le:=now();
  NEW.numero:=d.evenements+1;
  IF d.statut<>'en_cours' THEN PERFORM refuser('DOSSIER_FERME'); END IF;
  IF NEW.date_evenement > (now() AT TIME ZONE 'Africa/Djibouti')::date THEN PERFORM refuser('DATE_FUTURE'); END IF;
  IF d.evenements>0 AND NEW.date_evenement<d.depuis THEN PERFORM refuser('DATE_AVANT_LA_PRECEDENTE'); END IF;
  IF NEW.genre<>'franchie' AND btrim(NEW.note)='' THEN PERFORM refuser('MOTIF_OBLIGATOIRE'); END IF;
  IF NEW.genre='retour' THEN
    IF rang_etape(NEW.etape)>=rang_etape(d.etape) THEN PERFORM refuser('RETOUR_IMPOSSIBLE'); END IF;
    -- une convention signée ne se renégocie pas : on corrige la signature, ou on abandonne le dossier
    IF d.signe AND rang_etape(NEW.etape)<rang_etape('signature') THEN PERFORM refuser('CONVENTION_DEJA_SIGNEE'); END IF;
  ELSIF NEW.etape<>d.etape THEN PERFORM refuser('ETAPE_DOSSIER_NON_COURANTE');
  ELSIF NEW.genre='non_requise' AND NEW.etape IN ('requete','signature','entree_vigueur') THEN
    PERFORM refuser('ETAPE_OBLIGATOIRE');
  ELSIF NEW.genre='franchie' THEN
    attendue := CASE NEW.etape WHEN 'signature' THEN 'convention' WHEN 'parlement' THEN 'texte_officiel'
                               WHEN 'requete' THEN 'requete' WHEN 'approbation' THEN 'approbation'
                               WHEN 'avis_juridique' THEN 'avis_juridique' WHEN 'entree_vigueur' THEN 'entree_vigueur' END;
    SELECT type INTO piece FROM document WHERE id=NEW.document_id AND dossier_id=d.id;
    IF attendue IS NOT NULL AND piece IS DISTINCT FROM attendue THEN PERFORM refuser('PIECE_ETAPE_ABSENTE'); END IF;
    IF NEW.etape='signature' THEN
      IF num_nonnulls(NEW.montant,NEW.devise,NEW.date_debut,NEW.date_fin)<4 THEN PERFORM refuser('CONVENTION_INCOMPLETE'); END IF;
      IF d.nature='don' AND EXISTS (SELECT 1 FROM don WHERE org_id=d.org_id AND code=d.code AND dossier_id IS DISTINCT FROM d.id)
      THEN PERFORM refuser('CODE_DON_DEJA_PRIS'); END IF;
    END IF;
  END IF;
  -- La date limite : donnée par l'approbation (pour signer) ou par l'accord (pour entrer en vigueur), puis reportée.
  IF NEW.genre='report' THEN
    IF NOT d.signe AND rang_etape(d.etape)<=rang_etape('approbation') THEN PERFORM refuser('LIMITE_SANS_OBJET'); END IF;
    IF NEW.date_limite IS NULL THEN PERFORM refuser('LIMITE_OBLIGATOIRE'); END IF;
  ELSIF NEW.date_limite IS NOT NULL AND NOT (NEW.genre='franchie' AND NEW.etape IN ('approbation','signature')) THEN
    PERFORM refuser('LIMITE_SANS_OBJET'); END IF;
  IF NEW.date_limite < NEW.date_evenement THEN PERFORM refuser('LIMITE_AVANT_LA_DATE'); END IF;
  -- Passé la limite, l'offre ou l'accord tombe : le bailleur doit d'abord la reporter.
  IF NEW.genre='franchie' AND NEW.date_evenement>d.date_limite
     AND (NEW.etape='entree_vigueur' OR (NEW.etape='signature' AND NOT d.signe))
  THEN PERFORM refuser('DATE_LIMITE_DEPASSEE'); END IF;
  RETURN NEW;
END $$;

-- L'état du dossier suit l'événement ; la signature d'un DON crée (ou corrige) son don en brouillon.
CREATE OR REPLACE FUNCTION suite_evenement() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=ugp,pg_temp AS $$
DECLARE d dossier; fini boolean := NEW.genre='franchie' AND NEW.etape='entree_vigueur';
BEGIN
  UPDATE dossier SET chez=NEW.chez, depuis=NEW.date_evenement, evenements=NEW.numero,
    date_limite = CASE WHEN NEW.genre='report' OR (NEW.genre='franchie' AND NEW.etape IN ('approbation','signature'))
                       THEN NEW.date_limite
                       WHEN NEW.genre='retour' AND rang_etape(NEW.etape)<=rang_etape('approbation') THEN NULL
                       ELSE date_limite END,
    signe = signe OR (NEW.genre='franchie' AND NEW.etape='signature'),
    statut = CASE WHEN fini THEN 'en_vigueur' WHEN NEW.genre IN ('refuse','abandonne') THEN NEW.genre ELSE statut END,
    etape = CASE WHEN NEW.genre='retour' THEN NEW.etape
                 WHEN NEW.genre IN ('franchie','non_requise') AND NOT fini
                 THEN (ARRAY['visa','requete','preparation','evaluation','negociation','approbation','signature','conseil','parlement',
                              'promulgation','avis_juridique','entree_vigueur'])[rang_etape(NEW.etape)+1] ELSE etape END
   WHERE id=NEW.dossier_id RETURNING * INTO d;
  IF d.nature='don' AND NEW.genre='franchie' AND NEW.etape='signature' THEN
    UPDATE don SET montant_initial=NEW.montant, devise=NEW.devise, date_signature=NEW.date_evenement,
      date_debut=NEW.date_debut, date_fin=NEW.date_fin WHERE dossier_id=d.id;
    IF NOT FOUND THEN
      INSERT INTO don (org_id,code,intitule,donateur_id,devise,montant_initial,date_signature,date_debut,date_fin,cree_par,dossier_id)
      VALUES (d.org_id,d.code,d.intitule,d.donateur_id,NEW.devise,NEW.montant,NEW.date_evenement,NEW.date_debut,NEW.date_fin,NEW.par,d.id);
    END IF;
  ELSIF NEW.genre IN ('refuse','abandonne') THEN
    UPDATE don SET statut='annule' WHERE dossier_id=d.id AND statut='brouillon';
  END IF;
  RETURN NULL;
END $$;
