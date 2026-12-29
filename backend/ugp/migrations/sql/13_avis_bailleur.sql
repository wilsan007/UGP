-- Accord du bailleur et paiement direct (plan, §7.2 et §7.7, lot 16). Exécuté par ugp_owner, search_path = ugp.
-- L'avis porte sur une demande SOUMISE, donc figée. Il précède la signature de la centrale et, en dernier
-- rempart, le paiement. Aucune dérogation.

-- ---------- Ce que la convention exige ----------
ALTER TABLE don
  ADD COLUMN accord_bailleur text NOT NULL DEFAULT 'jamais' CHECK (accord_bailleur IN ('jamais','seuil','toujours')),
  ADD COLUMN accord_seuil numeric(20,2), -- dans la devise du don ; exigé à partir de ce montant, lui compris
  ADD CONSTRAINT don_accord_seuil CHECK ((accord_bailleur='seuil') = (accord_seuil IS NOT NULL) AND (accord_seuil IS NULL OR accord_seuil > 0));

-- `accord_exige` est tenu par la base : posé à la soumission, il ne tombe plus si la règle du don s'allège ensuite.
ALTER TABLE decaissement
  ADD COLUMN accord_exige boolean NOT NULL DEFAULT false,
  ADD COLUMN paiement_direct boolean NOT NULL DEFAULT false; -- le bailleur paie le bénéficiaire, l'argent ne passe pas ici

-- La règle de 03_regles.sql ; seule l'exigence d'accord se règle encore sur un don signé et non clos.
CREATE OR REPLACE FUNCTION regle_don() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE libres text[] := CASE WHEN TG_OP='UPDATE' AND OLD.statut IN ('actif','suspendu')
                              THEN '{statut,accord_bailleur,accord_seuil}' ELSE '{statut}' END;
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

-- ---------- L'avis ----------
CREATE TABLE avis_bailleur (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), org_id uuid NOT NULL, entite_id uuid NOT NULL,
  projet_id uuid NOT NULL, decaissement_id uuid NOT NULL,
  empreinte text NOT NULL, -- la demande telle que le bailleur l'a reçue
  statut text NOT NULL DEFAULT 'demande' CHECK (statut IN ('demande','obtenu','refuse')),
  demande_le date NOT NULL, demande_par uuid NOT NULL REFERENCES utilisateur,
  repondu_le date, reference text NOT NULL DEFAULT '', motif text NOT NULL DEFAULT '', document_id uuid,
  decide_par uuid REFERENCES utilisateur, cree_le timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT avis_reponse_ecrite CHECK ((statut='demande') = (document_id IS NULL)
    AND (statut='demande') = (repondu_le IS NULL) AND (statut='demande') = (decide_par IS NULL)),
  CONSTRAINT avis_refus_motive CHECK (statut<>'refuse' OR btrim(motif)<>''),
  CONSTRAINT avis_dates CHECK (repondu_le >= demande_le),
  UNIQUE (id, org_id),
  FOREIGN KEY (decaissement_id, projet_id, entite_id, org_id)
    REFERENCES decaissement (id, projet_id, entite_id, org_id) ON UPDATE CASCADE);
-- Une seule demande ouverte ou accordée ; après un refus, on redemande.
CREATE UNIQUE INDEX uq_avis_ouvert ON avis_bailleur (decaissement_id) WHERE statut IN ('demande','obtenu');
CREATE INDEX ON avis_bailleur (decaissement_id); CREATE INDEX ON avis_bailleur (org_id, statut, demande_le);

-- La réponse écrite. Elle ne se joint pas à la demande de paiement : l'empreinte signée ne doit pas changer.
ALTER TABLE document ADD COLUMN avis_id uuid,
  ADD CONSTRAINT document_avis_fk FOREIGN KEY (avis_id, org_id) REFERENCES avis_bailleur (id, org_id),
  ADD CONSTRAINT uq_document_avis UNIQUE (id, avis_id);
CREATE INDEX ON document (avis_id);
-- Le registre (12_documents.sql) montre la colonne de l'avis ; elle s'ajoute en fin de vue, l'ordre des autres ne bouge pas.
CREATE OR REPLACE VIEW v_document WITH (security_invoker=true) AS
SELECT id, org_id, entite_id, don_id, dossier_id, projet_id, decaissement_id, tache_id, famille, type, nom, mime,
  taille, sha256, depose_par, depose_le, avis_id FROM document;
ALTER TABLE avis_bailleur ADD CONSTRAINT avis_document_fk FOREIGN KEY (document_id, id) REFERENCES document (id, avis_id);
-- Le nouveau type s'ajoute à la liste en place, quelle qu'elle soit : une migration voisine l'allonge aussi.
DO $$ DECLARE regle text; BEGIN
  SELECT pg_get_constraintdef(oid) INTO STRICT regle FROM pg_constraint
   WHERE conrelid='document'::regclass AND conname='document_type_ferme';
  IF regle NOT LIKE '%ARRAY[%' THEN RAISE EXCEPTION 'document_type_ferme : forme inattendue %', regle; END IF;
  ALTER TABLE document DROP CONSTRAINT document_type_ferme;
  EXECUTE 'ALTER TABLE document ADD CONSTRAINT document_type_ferme '||replace(regle, 'ARRAY[', 'ARRAY[''non_objection''::text, ');
END $$;
ALTER TABLE document ADD CONSTRAINT document_avis_type
  CHECK ((type='non_objection') = (avis_id IS NOT NULL) AND (avis_id IS NULL OR (projet_id IS NOT NULL AND decaissement_id IS NULL)));

-- Où en est l'accord d'une demande. LA seule source : l'écran l'affiche, la signature et le paiement l'exigent.
CREATE FUNCTION accord_bailleur(p uuid) RETURNS text LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=ugp,pg_temp AS $$
DECLARE d decaissement; v_don don; dernier text;
BEGIN
  SELECT * INTO d FROM decaissement WHERE id=p;
  IF d.id IS NULL OR app_voit(d.org_id,d.entite_id) IS NOT TRUE THEN PERFORM refuser('INTROUVABLE'); END IF;
  SELECT * INTO v_don FROM don WHERE id=d.don_id;
  -- une règle devenue plus stricte vaut pour ce qui n'est pas encore payé ; plus souple, seulement pour la suite
  IF NOT (d.accord_exige OR (d.statut IN ('brouillon','en_signature','signe') AND
          (v_don.accord_bailleur='toujours' OR (v_don.accord_bailleur='seuil' AND d.montant>=v_don.accord_seuil))))
  THEN RETURN 'non_exige'; END IF;
  SELECT statut INTO dernier FROM avis_bailleur WHERE decaissement_id=p AND empreinte=d.empreinte
   ORDER BY (statut<>'refuse') DESC LIMIT 1;
  RETURN COALESCE(dernier,'a_demander');
END $$;

CREATE FUNCTION regle_avis() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=ugp,pg_temp AS $$
DECLARE d decaissement; suivant text; jour date := (now() AT TIME ZONE 'Africa/Djibouti')::date;
BEGIN
  IF TG_OP='UPDATE' AND NEW.entite_id<>OLD.entite_id AND (to_jsonb(NEW)-'entite_id')=(to_jsonb(OLD)-'entite_id') THEN RETURN NEW; END IF;
  SELECT * INTO d FROM decaissement WHERE id=NEW.decaissement_id FOR UPDATE;
  IF d.id IS NULL OR app_voit(d.org_id,d.entite_id) IS NOT TRUE THEN PERFORM refuser('INTROUVABLE'); END IF;
  IF NOT (app_centrale() AND app_role()='gestionnaire') THEN PERFORM refuser('ROLE_NON_AUTORISE'); END IF;
  IF TG_OP='UPDATE' AND OLD.statut<>'demande' THEN PERFORM refuser('AVIS_DEJA_REPONDU'); END IF;
  IF d.statut NOT IN ('en_signature','signe') THEN PERFORM refuser('TRANSITION_INTERDITE'); END IF;
  IF TG_OP='INSERT' THEN
    CASE accord_bailleur(d.id) WHEN 'non_exige' THEN PERFORM refuser('ACCORD_NON_EXIGE');
      WHEN 'demande','obtenu' THEN PERFORM refuser('AVIS_DEJA_DEMANDE'); ELSE NULL; END CASE;
    -- le bailleur reçoit ce que le ministère a signé
    SELECT cote INTO suivant FROM decaissement_etape WHERE decaissement_id=d.id
       AND rang=1+COALESCE((SELECT max(rang) FROM signature WHERE decaissement_id=d.id),0);
    IF suivant='entite' THEN PERFORM refuser('AVIS_TROP_TOT'); END IF;
    NEW.org_id:=d.org_id; NEW.entite_id:=d.entite_id; NEW.projet_id:=d.projet_id; NEW.empreinte:=d.empreinte;
    NEW.statut:='demande'; NEW.demande_par:=app_user(); NEW.cree_le:=now();
    NEW.repondu_le:=NULL; NEW.reference:=''; NEW.motif:=''; NEW.document_id:=NULL; NEW.decide_par:=NULL;
    IF NEW.demande_le>jour THEN PERFORM refuser('DATE_FUTURE'); END IF;
    RETURN NEW; END IF;
  IF (to_jsonb(NEW)-'{statut,repondu_le,reference,motif,document_id,decide_par}'::text[])
     <>(to_jsonb(OLD)-'{statut,repondu_le,reference,motif,document_id,decide_par}'::text[]) OR NEW.statut='demande'
  THEN PERFORM refuser('TRANSITION_INTERDITE'); END IF;
  IF app_user()=d.cree_par THEN PERFORM refuser('SEPARATION_DES_TACHES'); END IF;
  IF NEW.document_id IS NULL THEN PERFORM refuser('REPONSE_SANS_PIECE'); END IF;
  IF NEW.statut='refuse' AND btrim(NEW.motif)='' THEN PERFORM refuser('MOTIF_OBLIGATOIRE'); END IF;
  IF NEW.repondu_le>jour THEN PERFORM refuser('DATE_FUTURE'); END IF;
  IF NEW.repondu_le<NEW.demande_le THEN PERFORM refuser('REPONSE_AVANT_LA_DEMANDE'); END IF;
  NEW.decide_par:=app_user();
  RETURN NEW;
END $$;
CREATE TRIGGER regle BEFORE INSERT OR UPDATE ON avis_bailleur FOR EACH ROW EXECUTE FUNCTION regle_avis();

CREATE FUNCTION garde_piece_avis() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=ugp,pg_temp AS $$
DECLARE a avis_bailleur;
BEGIN
  SELECT * INTO a FROM avis_bailleur WHERE id=NEW.avis_id FOR UPDATE;
  IF NOT (app_centrale() AND app_role()='gestionnaire') THEN PERFORM refuser('ROLE_NON_AUTORISE'); END IF;
  IF (a.projet_id,a.entite_id) IS DISTINCT FROM (NEW.projet_id,NEW.entite_id) THEN PERFORM refuser('REFERENCE_INVALIDE'); END IF;
  IF a.statut<>'demande' THEN PERFORM refuser('AVIS_DEJA_REPONDU'); END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER avis_ouvert BEFORE INSERT ON document FOR EACH ROW
  WHEN (NEW.avis_id IS NOT NULL) EXECUTE FUNCTION garde_piece_avis();

-- ---------- Sans accord, ni signature de la centrale, ni paiement ----------
CREATE FUNCTION garde_accord_signature() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=ugp,pg_temp AS $$
BEGIN
  IF (SELECT cote FROM decaissement_etape WHERE decaissement_id=NEW.decaissement_id AND rang=NEW.rang)='centrale'
     AND accord_bailleur(NEW.decaissement_id) NOT IN ('non_exige','obtenu')
  THEN PERFORM refuser('ACCORD_BAILLEUR_MANQUANT'); END IF;
  RETURN NEW;
END $$;
-- après `regle` (ordre alphabétique) ; un rejet reste possible sans attendre le bailleur
CREATE TRIGGER z_accord BEFORE INSERT ON signature FOR EACH ROW
  WHEN (NEW.approuve) EXECUTE FUNCTION garde_accord_signature();

CREATE FUNCTION garde_accord_paiement() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=ugp,pg_temp AS $$
BEGIN
  IF TG_OP='INSERT' THEN NEW.accord_exige:=false; RETURN NEW; END IF;
  NEW.accord_exige:=OLD.accord_exige;
  IF (OLD.statut,NEW.statut)=('brouillon','en_signature') THEN NEW.accord_exige:=accord_bailleur(NEW.id)<>'non_exige';
  ELSIF (OLD.statut,NEW.statut)=('signe','paye') AND accord_bailleur(NEW.id) NOT IN ('non_exige','obtenu')
  THEN PERFORM refuser('ACCORD_BAILLEUR_MANQUANT'); END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER z_accord BEFORE INSERT OR UPDATE ON decaissement FOR EACH ROW EXECUTE FUNCTION garde_accord_paiement();

-- ---------- Paiement direct ----------
-- Un paiement direct entre dans l'empreinte ; celle des autres demandes, déjà signées, reste la même.
CREATE OR REPLACE FUNCTION empreinte_decaissement(d decaissement) RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path=ugp,pg_temp AS $$
  SELECT encode(sha256(convert_to((jsonb_build_array(d.id,d.numero,d.projet_id,d.don_id,d.activite_id,d.objet,
    d.beneficiaire,d.montant,d.date_operation,
    (SELECT jsonb_agg(sha256 ORDER BY sha256, id) FROM document WHERE decaissement_id=d.id))
    || CASE WHEN d.paiement_direct THEN '["paiement_direct"]'::jsonb ELSE '[]'::jsonb END)::text,'UTF8')),'hex') $$;

-- La liste de 03_regles.sql ; seul FONDS_RECUS change. Un paiement direct ne puise pas dans l'argent reçu :
-- il se compare à ce que le bailleur doit encore verser.
CREATE OR REPLACE FUNCTION controler_decaissement(p uuid)
RETURNS TABLE (code text, conforme boolean, derogeable boolean, detail jsonb)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=ugp,pg_temp AS $$
DECLARE d decaissement; v_don don; a ptba_activite; t ptba; pr projet; c text[] := '{en_signature,signe,paye}';
        n1 numeric; n2 numeric; fin date; ok boolean;
BEGIN
  SELECT * INTO d FROM decaissement x WHERE x.id=p;
  IF d.id IS NULL OR NOT app_voit(d.org_id,d.entite_id) THEN PERFORM refuser('INTROUVABLE'); END IF;
  SELECT * INTO v_don FROM don x WHERE x.id=d.don_id;   SELECT * INTO a FROM ptba_activite x WHERE x.id=d.activite_id;
  SELECT * INTO t FROM ptba x WHERE x.id=a.ptba_id;     SELECT * INTO pr FROM projet x WHERE x.id=d.projet_id;

  RETURN QUERY SELECT 'PROJET_ACTIF', pr.statut='actif', false, jsonb_build_object('statut',pr.statut);
  RETURN QUERY SELECT 'ACTIVITE_PTBA', t.statut='approuve' AND t.annee=extract(year FROM d.date_operation), false,
    jsonb_build_object('statut_ptba',t.statut,'annee',t.annee);
  SELECT COALESCE(sum(x.montant),0) INTO n1 FROM decaissement x JOIN ptba_activite y ON y.id=x.activite_id
   WHERE x.projet_id=d.projet_id AND y.cle=a.cle AND x.id<>d.id AND x.statut=ANY(c);
  RETURN QUERY SELECT 'BUDGET_ACTIVITE', n1+d.montant<=a.budget, true, jsonb_build_object('reste',(a.budget-n1)::text,'demande',d.montant::text);
  RETURN QUERY SELECT 'CONVENTION_ACTIVE', v_don.statut='actif', false, jsonb_build_object('statut',v_don.statut);
  RETURN QUERY SELECT 'PERIODE_CONVENTION', d.date_operation BETWEEN v_don.date_debut AND don_date_fin(d.don_id), false,
    jsonb_build_object('debut',v_don.date_debut,'fin',don_date_fin(d.don_id));
  SELECT montant_alloue INTO n2 FROM projet_don x WHERE x.projet_id=d.projet_id AND x.don_id=d.don_id;
  SELECT COALESCE(sum(x.montant),0) INTO n1 FROM decaissement x WHERE x.projet_id=d.projet_id AND x.don_id=d.don_id AND x.id<>d.id AND x.statut=ANY(c);
  RETURN QUERY SELECT 'ALLOCATION', n1+d.montant<=n2, false, jsonb_build_object('reste',(n2-n1)::text,'demande',d.montant::text);
  SELECT COALESCE(sum(montant_recu),0) INTO n2 FROM versement x WHERE x.don_id=d.don_id;
  IF d.paiement_direct THEN
    n2 := don_montant(d.don_id)-n2;
    SELECT COALESCE(sum(x.montant),0) INTO n1 FROM decaissement x
     WHERE x.don_id=d.don_id AND x.id<>d.id AND x.paiement_direct AND x.statut IN ('en_signature','signe');
  ELSE -- un paiement direct payé compte des deux côtés ; en chemin, il n'attend pas l'argent reçu
    SELECT COALESCE(sum(x.montant),0) INTO n1 FROM decaissement x
     WHERE x.don_id=d.don_id AND x.id<>d.id AND x.statut=ANY(c) AND (x.statut='paye' OR NOT x.paiement_direct);
  END IF;
  -- pas de total d'autres ministères dans le détail rendu à l'entité
  ok := n1+d.montant<=n2;
  RETURN QUERY SELECT 'FONDS_RECUS', ok, false, jsonb_build_object('direct',d.paiement_direct)
    || CASE WHEN app_centrale() THEN jsonb_build_object('reste',(n2-n1)::text) ELSE '{}'::jsonb END;
  RETURN QUERY SELECT 'PIECES', EXISTS (SELECT 1 FROM document x WHERE x.decaissement_id=d.id AND x.type IN ('facture','preuve','pv_reception')), false, '{}'::jsonb;
  fin := (date_trunc('quarter', current_date-30) - interval '1 day')::date; -- 30 jours pour rendre le rapport
  ok := fin<pr.date_debut OR EXISTS (SELECT 1 FROM rapport x WHERE x.projet_id=d.projet_id AND x.statut='valide'
        AND x.annee=extract(year FROM fin) AND x.trimestre=extract(quarter FROM fin));
  RETURN QUERY SELECT 'RAPPORT_EN_RETARD', ok, true, jsonb_build_object('trimestre',extract(quarter FROM fin),'annee',extract(year FROM fin));
END $$;

ALTER TABLE versement ADD COLUMN decaissement_id uuid REFERENCES decaissement,
  ADD CONSTRAINT uq_versement_direct UNIQUE (decaissement_id, nature);

-- La règle de 03_regles.sql, plus la réception d'un paiement direct : écrite par la base seule, avec le paiement.
CREATE OR REPLACE FUNCTION regle_versement() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=ugp,pg_temp AS $$
DECLARE st text;
BEGIN -- un encaissement constaté ne se réécrit pas
  IF NEW.decaissement_id IS NOT NULL THEN
    IF TG_OP='UPDATE' OR pg_trigger_depth()=1 THEN PERFORM refuser('VERSEMENT_PAIEMENT_DIRECT'); END IF;
    RETURN NEW; END IF; -- `suite_paiement_direct` l'écrit : don actif au paiement, ou restitution
  SELECT statut INTO st FROM don WHERE id=NEW.don_id FOR UPDATE;
  IF NEW.montant_recu IS NOT NULL AND st NOT IN ('actif','suspendu') THEN PERFORM refuser('DON_NON_ACTIF'); END IF;
  IF TG_OP='UPDATE' THEN
    IF OLD.date_recue IS NOT NULL THEN PERFORM refuser('VERSEMENT_DEJA_RECU'); END IF;
    IF (NEW.don_id,NEW.nature) IS DISTINCT FROM (OLD.don_id,OLD.nature) THEN PERFORM refuser('RATTACHEMENT_FIGE'); END IF;
  ELSIF NEW.nature='regularisation' AND NEW.montant_recu + COALESCE((SELECT sum(montant_recu) FROM versement WHERE don_id=NEW.don_id),0)
      < COALESCE((SELECT sum(montant) FROM decaissement WHERE don_id=NEW.don_id
                   AND (statut='paye' OR (statut IN ('en_signature','signe') AND NOT paiement_direct))),0)
  THEN PERFORM refuser('RECU_INFERIEUR_AUX_ENGAGEMENTS'); END IF;
  RETURN NEW;
END $$;

-- Réception et paiement ensemble ; annulé, le paiement direct reprend aussi sa réception.
CREATE FUNCTION suite_paiement_direct() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=ugp,pg_temp AS $$
DECLARE rang smallint; jour date := (now() AT TIME ZONE 'Africa/Djibouti')::date;
BEGIN
  PERFORM 1 FROM don WHERE id=NEW.don_id FOR UPDATE;
  SELECT 1+COALESCE(max(numero),0) INTO rang FROM versement WHERE don_id=NEW.don_id;
  IF NEW.statut='paye' THEN
    INSERT INTO versement (org_id,don_id,numero,nature,date_prevue,montant_prevu,date_recue,montant_recu,reference,decaissement_id)
      VALUES (NEW.org_id,NEW.don_id,rang,'versement',NEW.paye_le,NEW.montant,NEW.paye_le,NEW.montant,NEW.reference_paiement,NEW.id);
  ELSE
    INSERT INTO versement (org_id,don_id,numero,nature,date_prevue,montant_prevu,date_recue,montant_recu,motif,decaissement_id)
      VALUES (NEW.org_id,NEW.don_id,rang,'regularisation',jour,0,jour,-NEW.montant,NEW.motif_annulation,NEW.id);
  END IF;
  RETURN NULL;
END $$;
CREATE TRIGGER suite_direct AFTER UPDATE ON decaissement FOR EACH ROW
  WHEN (NEW.paiement_direct AND NEW.statut<>OLD.statut AND (NEW.statut='paye' OR OLD.statut='paye'))
  EXECUTE FUNCTION suite_paiement_direct();

-- Les colonnes nouvelles s'ajoutent à la fin : c'est la seule façon de remplacer une vue sans la détruire.
CREATE OR REPLACE VIEW v_don WITH (security_invoker=true) AS
SELECT d.id, d.org_id, d.code, d.intitule, d.donateur_id, d.nature, d.devise, d.montant_initial, d.date_signature,
  d.date_debut, d.date_fin, d.statut, d.cree_par, d.cree_le,
  don_montant(d.id) AS montant, don_date_fin(d.id) AS date_fin_courante,
  COALESCE((SELECT sum(montant_recu) FROM versement WHERE don_id=d.id),0) AS recu,
  COALESCE((SELECT sum(montant_alloue) FROM projet_don WHERE don_id=d.id),0) AS alloue,
  COALESCE((SELECT sum(montant) FROM decaissement WHERE don_id=d.id AND statut IN ('en_signature','signe')),0) AS engage,
  COALESCE((SELECT sum(montant) FROM decaissement WHERE don_id=d.id AND statut='paye'),0) AS paye,
  d.dossier_id, d.sans_dossier_motif, d.accord_bailleur, d.accord_seuil,
  COALESCE((SELECT sum(montant) FROM decaissement WHERE don_id=d.id AND paiement_direct AND statut IN ('en_signature','signe')),0) AS engage_direct
FROM don d;

-- ---------- RLS, droits, audit ----------
ALTER TABLE avis_bailleur ENABLE ROW LEVEL SECURITY; ALTER TABLE avis_bailleur FORCE ROW LEVEL SECURITY;
REVOKE ALL ON avis_bailleur FROM PUBLIC, ugp_app;
GRANT SELECT, INSERT ON avis_bailleur TO ugp_app;
GRANT UPDATE (statut, repondu_le, reference, motif, document_id) ON avis_bailleur TO ugp_app;
CREATE POLICY lire ON avis_bailleur FOR SELECT USING (app_voit(org_id, entite_id));
CREATE POLICY creer ON avis_bailleur FOR INSERT WITH CHECK (app_gere(org_id) AND app_role()='gestionnaire');
CREATE POLICY modifier ON avis_bailleur FOR UPDATE USING (app_gere(org_id) AND app_role()='gestionnaire')
  WITH CHECK (app_gere(org_id) AND app_role()='gestionnaire');
CREATE TRIGGER zz_audit AFTER INSERT OR UPDATE OR DELETE ON avis_bailleur FOR EACH ROW EXECUTE FUNCTION auditer();
-- La pièce est du projet, mais c'est la centrale qui la dépose.
CREATE POLICY creer_reponse_bailleur ON document FOR INSERT WITH CHECK
  (avis_id IS NOT NULL AND depose_par=app_user() AND app_gere(org_id) AND app_role()='gestionnaire');
-- Sa famille aussi (12_documents.sql) : la centrale n'y range une pièce que pour la réponse à son avis.
CREATE POLICY creer_reponse_bailleur ON document_projet FOR INSERT WITH CHECK
  (app_gere(org_id) AND app_role()='gestionnaire');

REVOKE EXECUTE ON FUNCTION accord_bailleur(uuid), regle_avis(), garde_piece_avis(), garde_accord_signature(),
  garde_accord_paiement(), suite_paiement_direct() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION accord_bailleur(uuid) TO ugp_app;
