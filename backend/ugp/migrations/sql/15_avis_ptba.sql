-- PTBA : préparation dès la signature, adoption par le comité de pilotage, avis du bailleur (plan, §7.2 quinquies).
-- Exécuté par ugp_owner, search_path = ugp. Un plan « approuvé » reste le seul sur lequel on paie : le décideur
-- l'approuve donc EN DERNIER, une fois les avis attendus rendus et leur document déposé.

-- ---------- Ce que l'accord exige, don par don ----------
ALTER TABLE projet_don ADD COLUMN avis_ptba boolean NOT NULL DEFAULT false;

-- ---------- Les avis ----------
-- Ajout seul : un bailleur peut lever son objection, une saisie se corrige par l'avis suivant. Le dernier compte.
CREATE TABLE ptba_avis (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), org_id uuid NOT NULL, entite_id uuid NOT NULL,
  projet_id uuid NOT NULL, ptba_id uuid NOT NULL,
  don_id uuid, -- vide : le comité de pilotage ; sinon le bailleur de ce don
  rang bigint GENERATED ALWAYS AS IDENTITY,
  avis text NOT NULL CHECK (avis IN ('favorable','defavorable')),
  rendu_le date NOT NULL, motif text NOT NULL DEFAULT '', document_id uuid NOT NULL,
  par uuid NOT NULL REFERENCES utilisateur, cree_le timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT avis_ptba_motive CHECK (avis='favorable' OR btrim(motif)<>''),
  FOREIGN KEY (ptba_id, projet_id, entite_id, org_id)
    REFERENCES ptba (id, projet_id, entite_id, org_id) ON UPDATE CASCADE,
  FOREIGN KEY (projet_id, don_id) REFERENCES projet_don (projet_id, don_id));
CREATE INDEX ON ptba_avis (ptba_id, don_id, rang DESC);
ALTER TABLE document ADD COLUMN ptba_id uuid REFERENCES ptba,
  ADD CONSTRAINT uq_document_ptba UNIQUE (id, ptba_id),
  ADD CONSTRAINT document_avis_ptba CHECK (ptba_id IS NULL OR (projet_id IS NOT NULL AND decaissement_id IS NULL AND type='ptba'));
CREATE INDEX ON document (ptba_id);
ALTER TABLE ptba_avis ADD CONSTRAINT avis_ptba_document_fk FOREIGN KEY (document_id, ptba_id) REFERENCES document (id, ptba_id);

-- LA seule source de ce qu'un plan attend : l'écran l'affiche, l'approbation l'exige. Le comité est attendu dès
-- qu'un président a été désigné, même si son mandat a pris fin. Lue sous les droits de l'appelant.
CREATE FUNCTION ptba_avis_attendus(p uuid) RETURNS TABLE (don_id uuid, avis_id uuid, avis text)
LANGUAGE sql STABLE SET search_path=ugp,pg_temp AS $$
  SELECT x.don_id, a.id, a.avis FROM (
    SELECT NULL::uuid AS don_id FROM ptba t WHERE t.id=p
       AND EXISTS (SELECT 1 FROM projet_membre m WHERE m.projet_id=t.projet_id AND m.fonction='comite_president')
    UNION ALL
    SELECT pd.don_id FROM ptba t JOIN projet_don pd ON pd.projet_id=t.projet_id AND pd.avis_ptba
     WHERE t.id=p AND EXISTS (SELECT 1 FROM ptba_activite l WHERE l.ptba_id=p AND l.don_id=pd.don_id)) x
  LEFT JOIN LATERAL (SELECT v.id, v.avis FROM ptba_avis v WHERE v.ptba_id=p AND v.don_id IS NOT DISTINCT FROM x.don_id
                      ORDER BY v.rang DESC LIMIT 1) a ON true $$;

CREATE FUNCTION regle_ptba_avis() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=ugp,pg_temp AS $$
DECLARE t ptba;
BEGIN
  SELECT * INTO t FROM ptba WHERE id=NEW.ptba_id FOR UPDATE;
  IF t.id IS NULL OR app_voit(t.org_id,t.entite_id) IS NOT TRUE THEN PERFORM refuser('INTROUVABLE'); END IF;
  -- l'unité note l'adoption par son comité ; la réponse du bailleur arrive à la gestion centrale
  IF NOT ((app_gere(t.org_id) AND app_role()='gestionnaire') OR (NEW.don_id IS NULL AND app_saisit(t.org_id,t.entite_id)))
  THEN PERFORM refuser('ROLE_NON_AUTORISE'); END IF;
  IF t.statut<>'soumis' THEN PERFORM refuser('TRANSITION_INTERDITE'); END IF;
  IF NOT EXISTS (SELECT 1 FROM ptba_avis_attendus(t.id) x WHERE x.don_id IS NOT DISTINCT FROM NEW.don_id)
  THEN PERFORM refuser('AVIS_PTBA_NON_ATTENDU'); END IF;
  IF NEW.don_id IS NOT NULL AND EXISTS (SELECT 1 FROM ptba_avis_attendus(t.id) x WHERE x.don_id IS NULL AND x.avis IS DISTINCT FROM 'favorable')
  THEN PERFORM refuser('PTBA_NON_ADOPTE'); END IF;
  IF NEW.avis='defavorable' AND btrim(NEW.motif)='' THEN PERFORM refuser('MOTIF_OBLIGATOIRE'); END IF;
  IF NEW.rendu_le>(now() AT TIME ZONE 'Africa/Djibouti')::date THEN PERFORM refuser('DATE_FUTURE'); END IF;
  NEW.org_id:=t.org_id; NEW.entite_id:=t.entite_id; NEW.projet_id:=t.projet_id; NEW.par:=app_user(); NEW.cree_le:=now();
  RETURN NEW;
END $$;
CREATE TRIGGER regle BEFORE INSERT ON ptba_avis FOR EACH ROW EXECUTE FUNCTION regle_ptba_avis();

CREATE FUNCTION garde_piece_ptba() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=ugp,pg_temp AS $$
DECLARE t ptba;
BEGIN
  SELECT * INTO t FROM ptba WHERE id=NEW.ptba_id FOR UPDATE;
  IF (t.projet_id,t.entite_id,t.org_id) IS DISTINCT FROM (NEW.projet_id,NEW.entite_id,NEW.org_id) THEN PERFORM refuser('REFERENCE_INVALIDE'); END IF;
  IF t.statut<>'soumis' THEN PERFORM refuser('TRANSITION_INTERDITE'); END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER ptba_soumis BEFORE INSERT ON document FOR EACH ROW
  WHEN (NEW.ptba_id IS NOT NULL) EXECUTE FUNCTION garde_piece_ptba();

CREATE FUNCTION garde_avis_ptba() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=ugp,pg_temp AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM ptba_avis_attendus(NEW.id) x WHERE x.don_id IS NULL AND x.avis IS DISTINCT FROM 'favorable')
  THEN PERFORM refuser('PTBA_NON_ADOPTE'); END IF;
  IF EXISTS (SELECT 1 FROM ptba_avis_attendus(NEW.id) x WHERE x.avis IS DISTINCT FROM 'favorable')
  THEN PERFORM refuser('PTBA_SANS_AVIS_BAILLEUR'); END IF;
  RETURN NEW;
END $$;
-- après `regle` (ordre alphabétique) ; un rejet reste possible sans attendre personne
CREATE TRIGGER z_avis BEFORE UPDATE ON ptba FOR EACH ROW
  WHEN (OLD.statut='soumis' AND NEW.statut='approuve') EXECUTE FUNCTION garde_avis_ptba();

-- ---------- Préparer le premier plan entre la signature et l'entrée en vigueur ----------
-- La règle de 03_regles.sql ; un don né d'une convention signée se répartit avant d'être actif. On ne paie rien
-- pour autant : CONVENTION_ACTIVE reste exigé de chaque décaissement.
CREATE OR REPLACE FUNCTION regle_allocation() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=ugp,pg_temp AS $$
DECLARE v_don don; autres numeric; engage numeric;
BEGIN
  IF TG_OP='UPDATE' AND (NEW.projet_id,NEW.don_id) IS DISTINCT FROM (OLD.projet_id,OLD.don_id) THEN
    PERFORM refuser('RATTACHEMENT_FIGE'); END IF;
  SELECT * INTO v_don FROM don WHERE id=NEW.don_id FOR UPDATE;
  IF TG_OP='INSERT' AND v_don.statut <> 'actif' AND NOT (v_don.statut='brouillon' AND v_don.dossier_id IS NOT NULL)
  THEN PERFORM refuser('DON_NON_ACTIF'); END IF;
  SELECT COALESCE(sum(montant_alloue),0) INTO autres FROM projet_don WHERE don_id=NEW.don_id AND id<>NEW.id;
  IF autres + NEW.montant_alloue > don_montant(NEW.don_id) THEN PERFORM refuser('DON_DEPASSE'); END IF;
  SELECT COALESCE(sum(montant),0) INTO engage FROM decaissement
   WHERE projet_id=NEW.projet_id AND don_id=NEW.don_id AND statut IN ('en_signature','signe','paye');
  IF NEW.montant_alloue < engage THEN PERFORM refuser('ALLOCATION_INFERIEURE_AUX_ENGAGEMENTS'); END IF;
  RETURN NEW;
END $$;

-- Tant que le don est en attente, sa signature peut encore se corriger, ou son dossier tomber.
CREATE FUNCTION garde_don_reparti() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=ugp,pg_temp AS $$
DECLARE reparti numeric;
BEGIN
  SELECT COALESCE(sum(montant_alloue),0) INTO reparti FROM projet_don WHERE don_id=NEW.id;
  IF reparti=0 THEN RETURN NEW; END IF;
  IF NEW.statut='annule' OR NEW.devise<>OLD.devise THEN PERFORM refuser('DON_REPARTI'); END IF;
  IF NEW.montant_initial<reparti THEN PERFORM refuser('MONTANT_INFERIEUR_AUX_ALLOCATIONS'); END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER reparti BEFORE UPDATE ON don FOR EACH ROW
  WHEN (OLD.statut='brouillon') EXECUTE FUNCTION garde_don_reparti();

-- La vue de 03_regles.sql ; un don qui n'est pas entré en vigueur ne couvre encore aucun besoin.
CREATE OR REPLACE VIEW v_domaine WITH (security_invoker=true) AS
SELECT d.id, d.org_id, d.code, d.nom, b.besoin, a.acquis, GREATEST(b.besoin-a.acquis,0) AS a_financer,
  round(100*a.acquis/NULLIF(b.besoin,0),1) AS taux_couverture
FROM domaine d
CROSS JOIN LATERAL (SELECT COALESCE(sum(montant),0) AS besoin FROM besoin WHERE domaine_id=d.id AND actif) b
CROSS JOIN LATERAL (SELECT CASE WHEN bool_or(convertir(1,o.devise,current_date) IS NULL) THEN NULL
    ELSE COALESCE(sum(convertir(pd.montant_alloue,o.devise,current_date)),0) END AS acquis
  FROM projet p JOIN projet_don pd ON pd.projet_id=p.id JOIN don o ON o.id=pd.don_id
  WHERE p.domaine_id=d.id AND p.statut<>'annule' AND o.statut NOT IN ('brouillon','annule')) a
WHERE d.actif AND app_centrale();

-- ---------- RLS, droits, audit ----------
ALTER TABLE ptba_avis ENABLE ROW LEVEL SECURITY; ALTER TABLE ptba_avis FORCE ROW LEVEL SECURITY;
REVOKE ALL ON ptba_avis FROM PUBLIC, ugp_app;
GRANT SELECT, INSERT ON ptba_avis TO ugp_app;
CREATE POLICY lire ON ptba_avis FOR SELECT USING (app_voit(org_id, entite_id));
CREATE POLICY creer ON ptba_avis FOR INSERT WITH CHECK (app_saisit(org_id, entite_id) OR app_gere(org_id)); -- le reste : `regle`
CREATE TRIGGER zz_audit AFTER INSERT OR UPDATE OR DELETE ON ptba_avis FOR EACH ROW EXECUTE FUNCTION auditer();
-- La pièce est du projet, mais la réponse du bailleur est déposée par la centrale.
CREATE POLICY creer_avis_ptba ON document FOR INSERT WITH CHECK
  (ptba_id IS NOT NULL AND depose_par=app_user() AND app_gere(org_id) AND app_role()='gestionnaire');
-- Sa famille aussi (12_documents.sql). Le registre a déjà jugé : la centrale n'y inscrit une pièce de PTBA qu'avec un avis.
CREATE POLICY creer_avis_ptba ON document_ptba FOR INSERT WITH CHECK (app_gere(org_id) AND app_role()='gestionnaire');

REVOKE EXECUTE ON FUNCTION ptba_avis_attendus(uuid), regle_ptba_avis(), garde_piece_ptba(), garde_avis_ptba(),
  garde_don_reparti() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION ptba_avis_attendus(uuid) TO ugp_app;
