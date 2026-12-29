-- Règles métier garanties par la base. Exécuté par ugp_owner après 02_securite.sql, search_path = ugp.
-- Les messages d'exception sont des CODES stables : l'API les traduit (plan, §7.4).
-- SECURITY DEFINER : ces fonctions doivent voir les totaux de TOUS les ministères pour un plafond.

CREATE FUNCTION refuser(code text) RETURNS void LANGUAGE plpgsql AS
  $$ BEGIN RAISE EXCEPTION '%', code USING ERRCODE='P0001'; END $$;

-- À appeler au début de toute requête qui écrit : évite les interblocages (plan, §6.4).
CREATE FUNCTION verrou_ecriture() RETURNS void LANGUAGE sql AS
  $$ SELECT pg_advisory_xact_lock(hashtextextended('ugp:'||app_org(), 0)) $$;

CREATE FUNCTION don_montant(d uuid) RETURNS numeric LANGUAGE sql STABLE AS $$
  SELECT COALESCE((SELECT montant FROM don_avenant WHERE don_id=d ORDER BY numero DESC LIMIT 1),
                  (SELECT montant_initial FROM don WHERE id=d)) $$;
CREATE FUNCTION don_date_fin(d uuid) RETURNS date LANGUAGE sql STABLE AS $$
  SELECT COALESCE((SELECT date_fin FROM don_avenant WHERE don_id=d ORDER BY numero DESC LIMIT 1),
                  (SELECT date_fin FROM don WHERE id=d)) $$;

-- ---------- Dons ----------
CREATE FUNCTION regle_don() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP='INSERT' THEN
    IF NEW.statut <> 'brouillon' THEN PERFORM refuser('TRANSITION_INTERDITE'); END IF; RETURN NEW; END IF;
  IF OLD.statut <> 'brouillon' AND (to_jsonb(NEW)-'statut') <> (to_jsonb(OLD)-'statut') THEN
    PERFORM refuser('DON_FIGE_PASSER_PAR_UN_AVENANT'); END IF;
  IF NEW.statut='clos' AND EXISTS (SELECT 1 FROM decaissement WHERE don_id=NEW.id AND statut IN ('en_signature','signe'))
  THEN PERFORM refuser('DECAISSEMENTS_EN_COURS'); END IF;
  IF NEW.statut <> OLD.statut AND (OLD.statut, NEW.statut) NOT IN
     (('brouillon','actif'),('brouillon','annule'),('actif','suspendu'),('suspendu','actif'),('actif','clos'),('suspendu','clos'))
  THEN PERFORM refuser('TRANSITION_INTERDITE'); END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER regle BEFORE INSERT OR UPDATE ON don FOR EACH ROW EXECUTE FUNCTION regle_don();

CREATE FUNCTION regle_avenant() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=ugp,pg_temp AS $$
DECLARE st text;
BEGIN
  SELECT statut INTO st FROM don WHERE id=NEW.don_id FOR UPDATE;
  IF st NOT IN ('actif','suspendu') THEN PERFORM refuser('DON_NON_ACTIF'); END IF;
  IF NEW.numero <> 1 + COALESCE((SELECT max(numero) FROM don_avenant WHERE don_id=NEW.don_id),0) THEN
    PERFORM refuser('NUMERO_AVENANT_NON_CONSECUTIF'); END IF;
  IF NEW.montant < COALESCE((SELECT sum(montant_alloue) FROM projet_don WHERE don_id=NEW.don_id),0) THEN
    PERFORM refuser('MONTANT_INFERIEUR_AUX_ALLOCATIONS'); END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER regle BEFORE INSERT ON don_avenant FOR EACH ROW EXECUTE FUNCTION regle_avenant();

CREATE FUNCTION regle_versement() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=ugp,pg_temp AS $$
DECLARE st text;
BEGIN -- un encaissement constaté ne se réécrit pas
  SELECT statut INTO st FROM don WHERE id=NEW.don_id FOR UPDATE;
  IF NEW.montant_recu IS NOT NULL AND st NOT IN ('actif','suspendu') THEN PERFORM refuser('DON_NON_ACTIF'); END IF;
  IF TG_OP='UPDATE' THEN
    IF OLD.date_recue IS NOT NULL THEN PERFORM refuser('VERSEMENT_DEJA_RECU'); END IF;
    IF (NEW.don_id,NEW.nature) IS DISTINCT FROM (OLD.don_id,OLD.nature) THEN PERFORM refuser('RATTACHEMENT_FIGE'); END IF;
  ELSIF NEW.nature='regularisation' AND NEW.montant_recu + COALESCE((SELECT sum(montant_recu) FROM versement WHERE don_id=NEW.don_id),0)
      < COALESCE((SELECT sum(montant) FROM decaissement WHERE don_id=NEW.don_id AND statut IN ('en_signature','signe','paye')),0)
  THEN PERFORM refuser('RECU_INFERIEUR_AUX_ENGAGEMENTS'); END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER regle BEFORE INSERT OR UPDATE ON versement FOR EACH ROW EXECUTE FUNCTION regle_versement();

-- ---------- Projets et allocations ----------
CREATE FUNCTION regle_projet() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP='INSERT' THEN
    IF NEW.statut<>'actif' THEN PERFORM refuser('TRANSITION_INTERDITE'); END IF; RETURN NEW; END IF;
  IF OLD.statut IN ('clos','annule') THEN PERFORM refuser('PROJET_FERME'); END IF;
  IF NEW.statut IN ('clos','annule') AND EXISTS (SELECT 1 FROM decaissement WHERE projet_id=NEW.id AND statut IN ('en_signature','signe'))
  THEN PERFORM refuser('DECAISSEMENTS_EN_COURS'); END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER regle BEFORE INSERT OR UPDATE ON projet FOR EACH ROW EXECUTE FUNCTION regle_projet();

CREATE FUNCTION regle_allocation() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=ugp,pg_temp AS $$
DECLARE st text; autres numeric; engage numeric;
BEGIN
  IF TG_OP='UPDATE' AND (NEW.projet_id,NEW.don_id) IS DISTINCT FROM (OLD.projet_id,OLD.don_id) THEN
    PERFORM refuser('RATTACHEMENT_FIGE'); END IF;
  SELECT statut INTO st FROM don WHERE id=NEW.don_id FOR UPDATE;
  IF TG_OP='INSERT' AND st <> 'actif' THEN PERFORM refuser('DON_NON_ACTIF'); END IF;
  SELECT COALESCE(sum(montant_alloue),0) INTO autres FROM projet_don WHERE don_id=NEW.don_id AND id<>NEW.id;
  IF autres + NEW.montant_alloue > don_montant(NEW.don_id) THEN PERFORM refuser('DON_DEPASSE'); END IF;
  SELECT COALESCE(sum(montant),0) INTO engage FROM decaissement
   WHERE projet_id=NEW.projet_id AND don_id=NEW.don_id AND statut IN ('en_signature','signe','paye');
  IF NEW.montant_alloue < engage THEN PERFORM refuser('ALLOCATION_INFERIEURE_AUX_ENGAGEMENTS'); END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER regle BEFORE INSERT OR UPDATE ON projet_don FOR EACH ROW EXECUTE FUNCTION regle_allocation();

-- ---------- PTBA ----------
CREATE FUNCTION regle_ptba() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=ugp,pg_temp AS $$
BEGIN
  IF TG_OP='INSERT' THEN
    IF NEW.statut<>'brouillon' THEN PERFORM refuser('TRANSITION_INTERDITE'); END IF;
    NEW.cree_par := app_user(); RETURN NEW; END IF;
  IF (NEW.projet_id,NEW.annee,NEW.version,NEW.cree_par) IS DISTINCT FROM (OLD.projet_id,OLD.annee,OLD.version,OLD.cree_par) THEN
    PERFORM refuser('PTBA_FIGE'); END IF;
  IF NEW.statut = OLD.statut THEN
    IF NEW IS DISTINCT FROM OLD AND NEW.entite_id = OLD.entite_id THEN PERFORM refuser('PTBA_FIGE'); END IF;
    RETURN NEW; END IF;
  IF (OLD.statut,NEW.statut) = ('brouillon','soumis') THEN
    IF NOT app_saisit(NEW.org_id, NEW.entite_id) THEN PERFORM refuser('ROLE_NON_AUTORISE'); END IF;
    IF NOT EXISTS (SELECT 1 FROM ptba_activite WHERE ptba_id=NEW.id) THEN PERFORM refuser('PTBA_SANS_ACTIVITE'); END IF;
    -- budget de l'année + engagements des autres années <= allocation, don par don
    IF EXISTS (SELECT 1 FROM (SELECT don_id, sum(budget) b FROM ptba_activite WHERE ptba_id=NEW.id GROUP BY don_id) x
        JOIN projet_don pd ON pd.projet_id=NEW.projet_id AND pd.don_id=x.don_id
        WHERE x.b + COALESCE((SELECT sum(d.montant) FROM decaissement d JOIN ptba_activite a ON a.id=d.activite_id
               JOIN ptba p ON p.id=a.ptba_id WHERE d.projet_id=NEW.projet_id AND d.don_id=x.don_id
               AND p.annee<>NEW.annee AND d.statut IN ('en_signature','signe','paye')),0) > pd.montant_alloue)
    THEN PERFORM refuser('PTBA_DEPASSE_ALLOCATION'); END IF;
    NEW.soumis_par := app_user(); NEW.soumis_le := now();
  ELSIF OLD.statut='soumis' AND NEW.statut IN ('approuve','rejete') THEN
    IF NOT (app_centrale() AND app_role()='decideur') THEN PERFORM refuser('ROLE_NON_AUTORISE'); END IF;
    IF app_user() IN (OLD.soumis_par, OLD.cree_par) THEN PERFORM refuser('SEPARATION_DES_TACHES'); END IF;
    NEW.decide_par := app_user(); NEW.decide_le := now();
    IF NEW.statut='approuve' THEN
      -- une activité déjà engagée ne disparaît pas, et son budget couvre l'engagé
      -- (sauf dépassement déjà autorisé par dérogation : il faut alors relever le budget)
      IF EXISTS (SELECT 1 FROM (SELECT a.cle, sum(d.montant) m FROM decaissement d
            JOIN ptba_activite a ON a.id=d.activite_id JOIN ptba p ON p.id=a.ptba_id
           WHERE p.projet_id=NEW.projet_id AND p.annee=NEW.annee AND d.statut IN ('en_signature','signe','paye')
           GROUP BY a.cle) e LEFT JOIN ptba_activite n ON n.ptba_id=NEW.id AND n.cle=e.cle
           WHERE n.id IS NULL OR n.budget < e.m) THEN PERFORM refuser('PTBA_SOUS_ENGAGE'); END IF;
      UPDATE ptba SET statut='remplace' WHERE projet_id=NEW.projet_id AND annee=NEW.annee AND statut='approuve';
    END IF;
  ELSIF (OLD.statut,NEW.statut)=('approuve','remplace') AND pg_trigger_depth()>1 THEN NULL;
  ELSE PERFORM refuser('TRANSITION_INTERDITE'); END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER regle BEFORE INSERT OR UPDATE ON ptba FOR EACH ROW EXECUTE FUNCTION regle_ptba();

CREATE FUNCTION regle_activite() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=ugp,pg_temp AS $$
DECLARE st text; r ptba_activite;
BEGIN
  IF TG_OP='DELETE' THEN r:=OLD; ELSE r:=NEW; END IF;
  SELECT statut INTO st FROM ptba WHERE id=r.ptba_id FOR UPDATE;
  -- seule exception : le changement de ministère du projet, propagé par la clé étrangère
  IF st<>'brouillon' AND NOT (TG_OP='UPDATE' AND NEW.entite_id<>OLD.entite_id
      AND (to_jsonb(NEW)-'entite_id')=(to_jsonb(OLD)-'entite_id')) THEN PERFORM refuser('PTBA_FIGE'); END IF;
  IF TG_OP='UPDATE' AND (NEW.ptba_id,NEW.cle) IS DISTINCT FROM (OLD.ptba_id,OLD.cle) THEN PERFORM refuser('RATTACHEMENT_FIGE'); END IF;
  RETURN r;
END $$;
CREATE TRIGGER regle BEFORE INSERT OR UPDATE OR DELETE ON ptba_activite FOR EACH ROW EXECUTE FUNCTION regle_activite();

-- ---------- Rapports ----------
CREATE FUNCTION regle_rapport() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP='INSERT' THEN
    IF NEW.statut<>'brouillon' THEN PERFORM refuser('TRANSITION_INTERDITE'); END IF;
    NEW.cree_par := app_user(); RETURN NEW; END IF;
  IF NEW.entite_id <> OLD.entite_id AND (to_jsonb(NEW)-'entite_id')=(to_jsonb(OLD)-'entite_id') THEN RETURN NEW; END IF;
  IF (NEW.projet_id,NEW.annee,NEW.trimestre,NEW.cree_par) IS DISTINCT FROM (OLD.projet_id,OLD.annee,OLD.trimestre,OLD.cree_par) THEN
    PERFORM refuser('RAPPORT_FIGE'); END IF;
  IF OLD.statut IN ('brouillon','rejete') AND NEW.statut IN (OLD.statut,'soumis') THEN
    IF NOT app_saisit(NEW.org_id,NEW.entite_id) THEN PERFORM refuser('ROLE_NON_AUTORISE'); END IF;
    IF NEW.statut='soumis' THEN NEW.soumis_le:=now(); NEW.decide_par:=NULL; NEW.decide_le:=NULL; END IF;
  ELSIF OLD.statut='soumis' AND NEW.statut IN ('valide','rejete') THEN
    IF NOT (app_centrale() AND app_role() IN ('gestionnaire','decideur')) THEN PERFORM refuser('ROLE_NON_AUTORISE'); END IF;
    IF app_user()=OLD.cree_par THEN PERFORM refuser('SEPARATION_DES_TACHES'); END IF;
    IF (NEW.avancement_global,NEW.realisations,NEW.difficultes) IS DISTINCT FROM (OLD.avancement_global,OLD.realisations,OLD.difficultes) THEN
      PERFORM refuser('RAPPORT_FIGE'); END IF;
    NEW.decide_par:=app_user(); NEW.decide_le:=now();
  ELSE PERFORM refuser('TRANSITION_INTERDITE'); END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER regle BEFORE INSERT OR UPDATE ON rapport FOR EACH ROW EXECUTE FUNCTION regle_rapport();

CREATE FUNCTION regle_rapport_activite() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP='UPDATE' AND NEW.entite_id<>OLD.entite_id AND (to_jsonb(NEW)-'entite_id')=(to_jsonb(OLD)-'entite_id') THEN RETURN NEW; END IF;
  IF (SELECT statut FROM rapport WHERE id=NEW.rapport_id) NOT IN ('brouillon','rejete') THEN PERFORM refuser('RAPPORT_FIGE'); END IF;
  IF NOT app_saisit(NEW.org_id,NEW.entite_id) THEN PERFORM refuser('ROLE_NON_AUTORISE'); END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER regle BEFORE INSERT OR UPDATE ON rapport_activite FOR EACH ROW EXECUTE FUNCTION regle_rapport_activite();

-- ---------- Décaissements ----------
CREATE FUNCTION empreinte_decaissement(d decaissement) RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path=ugp,pg_temp AS $$
  SELECT encode(sha256(convert_to(jsonb_build_array(d.id,d.numero,d.projet_id,d.don_id,d.activite_id,d.objet,
    d.beneficiaire,d.montant,d.date_operation,
    (SELECT jsonb_agg(sha256 ORDER BY sha256, id) FROM document WHERE decaissement_id=d.id))::text,'UTF8')),'hex') $$;

-- LA liste de contrôle, une seule source : l'écran l'affiche, la soumission l'exige.
CREATE FUNCTION controler_decaissement(p uuid)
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
  SELECT COALESCE(sum(x.montant),0) INTO n1 FROM decaissement x WHERE x.don_id=d.don_id AND x.id<>d.id AND x.statut=ANY(c);
  -- pas de total d'autres ministères dans le détail rendu à l'entité
  ok := n1+d.montant<=n2;
  RETURN QUERY SELECT 'FONDS_RECUS', ok, false, CASE WHEN app_centrale() THEN jsonb_build_object('reste',(n2-n1)::text) ELSE '{}'::jsonb END;
  RETURN QUERY SELECT 'PIECES', EXISTS (SELECT 1 FROM document x WHERE x.decaissement_id=d.id AND x.type IN ('facture','preuve','pv_reception')), false, '{}'::jsonb;
  fin := (date_trunc('quarter', current_date-30) - interval '1 day')::date; -- 30 jours pour rendre le rapport
  ok := fin<pr.date_debut OR EXISTS (SELECT 1 FROM rapport x WHERE x.projet_id=d.projet_id AND x.statut='valide'
        AND x.annee=extract(year FROM fin) AND x.trimestre=extract(quarter FROM fin));
  RETURN QUERY SELECT 'RAPPORT_EN_RETARD', ok, true, jsonb_build_object('trimestre',extract(quarter FROM fin),'annee',extract(year FROM fin));
END $$;

CREATE FUNCTION regle_decaissement() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=ugp,pg_temp AS $$
DECLARE k record;
BEGIN
  IF TG_OP='INSERT' THEN
    IF NEW.statut<>'brouillon' THEN PERFORM refuser('TRANSITION_INTERDITE'); END IF;
    NEW.cree_par:=app_user(); NEW.empreinte:=NULL; NEW.soumis_le:=NULL; NEW.motif_annulation:='';
    -- numéro donné ici : un ministère ne voit pas les numéros des autres, il ne peut donc pas compter
    PERFORM pg_advisory_xact_lock(hashtextextended('ugp:'||NEW.org_id, 0));
    NEW.numero := (SELECT 'D-'||a||'-'||lpad((1+COALESCE(max(split_part(numero,'-',3)::int),0))::text,5,'0')
      FROM (SELECT extract(year FROM NEW.date_operation)::int a) y LEFT JOIN decaissement x ON x.org_id=NEW.org_id AND x.numero LIKE 'D-'||a||'-%' GROUP BY a);
    RETURN NEW; END IF;
  IF NEW.entite_id<>OLD.entite_id AND (to_jsonb(NEW)-'entite_id')=(to_jsonb(OLD)-'entite_id') THEN
    IF OLD.statut='en_signature' THEN PERFORM refuser('SIGNATURE_EN_COURS'); END IF; RETURN NEW; END IF;
  IF OLD.statut<>'brouillon' AND (to_jsonb(NEW)-'{statut,paye_le,reference_paiement,motif_annulation}'::text[])
       <> (to_jsonb(OLD)-'{statut,paye_le,reference_paiement,motif_annulation}'::text[]) THEN PERFORM refuser('DECAISSEMENT_FIGE'); END IF;
  IF (NEW.cree_par,NEW.cree_le,NEW.empreinte,NEW.soumis_le,NEW.numero) IS DISTINCT FROM (OLD.cree_par,OLD.cree_le,OLD.empreinte,OLD.soumis_le,OLD.numero) THEN
    PERFORM refuser('DECAISSEMENT_FIGE'); END IF;
  IF NEW.statut<>'paye' AND (NEW.paye_le,NEW.reference_paiement) IS DISTINCT FROM (OLD.paye_le,OLD.reference_paiement) THEN
    PERFORM refuser('DECAISSEMENT_FIGE'); END IF;

  IF NEW.statut=OLD.statut THEN
    IF OLD.statut<>'brouillon' AND NEW IS DISTINCT FROM OLD THEN PERFORM refuser('DECAISSEMENT_FIGE'); END IF;
    IF NOT app_saisit(NEW.org_id,NEW.entite_id) THEN PERFORM refuser('ROLE_NON_AUTORISE'); END IF;
  ELSIF (OLD.statut,NEW.statut)=('brouillon','en_signature') THEN
    IF NOT app_saisit(NEW.org_id,NEW.entite_id) THEN PERFORM refuser('ROLE_NON_AUTORISE'); END IF;
    -- La demande se soumet telle qu'enregistrée : on ne modifie pas et ne soumet pas d'un même geste.
    IF (to_jsonb(NEW)-'statut')<>(to_jsonb(OLD)-'statut') THEN PERFORM refuser('ENREGISTRER_AVANT_DE_SOUMETTRE'); END IF;
    PERFORM 1 FROM don WHERE id=NEW.don_id FOR UPDATE;       -- deux demandes sur le même don passent
    PERFORM 1 FROM projet_don WHERE projet_id=NEW.projet_id AND don_id=NEW.don_id FOR UPDATE; -- l'une après l'autre
    FOR k IN SELECT * FROM controler_decaissement(NEW.id) WHERE NOT conforme LOOP
      IF NOT k.derogeable OR NOT EXISTS (SELECT 1 FROM derogation x WHERE x.decaissement_id=NEW.id
           AND x.controle=k.code AND x.statut='accordee' AND NEW.montant<=x.montant_vise)
      THEN PERFORM refuser('CONTROLE_'||k.code); END IF;
    END LOOP;
    INSERT INTO decaissement_etape (decaissement_id,projet_id,org_id,entite_id,rang,libelle,cote,role)
      SELECT NEW.id,NEW.projet_id,NEW.org_id,NEW.entite_id,rang,libelle,cote,role FROM circuit_etape WHERE org_id=NEW.org_id;
    IF NOT FOUND THEN PERFORM refuser('CIRCUIT_ABSENT'); END IF;
    NEW.soumis_le:=now(); NEW.empreinte:=empreinte_decaissement(NEW);
  ELSIF OLD.statut='en_signature' AND NEW.statut IN ('signe','rejete') AND pg_trigger_depth()>1 THEN NULL; -- posé par la signature
  ELSIF (OLD.statut,NEW.statut)=('signe','paye') THEN
    IF NOT (app_centrale() AND app_role()='gestionnaire') THEN PERFORM refuser('ROLE_NON_AUTORISE'); END IF;
    IF app_user()=OLD.cree_par THEN PERFORM refuser('SEPARATION_DES_TACHES'); END IF;
    IF (SELECT statut FROM don WHERE id=NEW.don_id)<>'actif' THEN PERFORM refuser('CONTROLE_CONVENTION_ACTIVE'); END IF;
  ELSIF OLD.statut='paye' AND NEW.statut='annule' THEN -- fonds restitués en totalité
    IF NOT (app_centrale() AND app_role()='decideur') THEN PERFORM refuser('ROLE_NON_AUTORISE'); END IF;
    IF app_user()=OLD.cree_par THEN PERFORM refuser('SEPARATION_DES_TACHES'); END IF;
    IF NEW.motif_annulation='' THEN PERFORM refuser('MOTIF_OBLIGATOIRE'); END IF;
  ELSIF OLD.statut IN ('brouillon','en_signature','signe') AND NEW.statut='annule' THEN
    IF OLD.statut<>'brouillon' AND NEW.motif_annulation='' THEN PERFORM refuser('MOTIF_OBLIGATOIRE'); END IF;
    IF NOT (app_saisit(NEW.org_id,NEW.entite_id) OR (app_gere(NEW.org_id) AND app_role()<>'administrateur')) THEN PERFORM refuser('ROLE_NON_AUTORISE'); END IF;
  ELSE PERFORM refuser('TRANSITION_INTERDITE'); END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER regle BEFORE INSERT OR UPDATE ON decaissement FOR EACH ROW EXECUTE FUNCTION regle_decaissement();

CREATE FUNCTION regle_signature() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=ugp,pg_temp AS $$
DECLARE d decaissement; e decaissement_etape; u utilisateur; attendu smallint;
BEGIN
  SELECT * INTO d FROM decaissement WHERE id=NEW.decaissement_id FOR UPDATE;
  IF d.statut IS DISTINCT FROM 'en_signature' THEN PERFORM refuser('TRANSITION_INTERDITE'); END IF;
  SELECT COALESCE(max(rang),0)+1 INTO attendu FROM signature WHERE decaissement_id=d.id;
  IF NEW.rang<>attendu THEN PERFORM refuser('ETAPE_NON_COURANTE'); END IF;
  SELECT * INTO e FROM decaissement_etape WHERE decaissement_id=d.id AND rang=attendu;
  -- le compte est relu en base : le rôle annoncé par la session ne suffit pas pour signer
  SELECT * INTO u FROM utilisateur WHERE id=app_user() AND org_id=d.org_id AND is_active;
  IF u.id IS NULL OR u.role<>e.role
     OR (e.cote='entite' AND u.entite_id<>d.entite_id)
     OR (e.cote='centrale' AND (SELECT type FROM entite WHERE id=u.entite_id)<>'centrale')
  THEN PERFORM refuser('SIGNATAIRE_NON_HABILITE'); END IF;
  IF u.id=d.cree_par THEN PERFORM refuser('SEPARATION_DES_TACHES'); END IF;
  IF EXISTS (SELECT 1 FROM signature WHERE decaissement_id=d.id AND utilisateur_id=u.id) THEN PERFORM refuser('DEJA_SIGNE'); END IF;
  IF NEW.empreinte IS DISTINCT FROM d.empreinte OR empreinte_decaissement(d)<>d.empreinte THEN PERFORM refuser('CONTENU_MODIFIE'); END IF;
  NEW.utilisateur_id:=u.id; NEW.nom:=u.nom_complet; NEW.fonction:=u.fonction; NEW.signe_le:=clock_timestamp();
  NEW.org_id:=d.org_id; NEW.entite_id:=d.entite_id; NEW.projet_id:=d.projet_id;
  RETURN NEW;
END $$;
CREATE TRIGGER regle BEFORE INSERT ON signature FOR EACH ROW EXECUTE FUNCTION regle_signature();

CREATE FUNCTION suite_signature() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=ugp,pg_temp AS $$
BEGIN
  IF NOT NEW.approuve THEN UPDATE decaissement SET statut='rejete' WHERE id=NEW.decaissement_id;
  ELSIF NEW.rang=(SELECT max(rang) FROM decaissement_etape WHERE decaissement_id=NEW.decaissement_id) THEN
    UPDATE decaissement SET statut='signe' WHERE id=NEW.decaissement_id; END IF;
  RETURN NULL;
END $$;
CREATE TRIGGER suite AFTER INSERT ON signature FOR EACH ROW EXECUTE FUNCTION suite_signature();

CREATE FUNCTION regle_derogation() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=ugp,pg_temp AS $$
DECLARE d decaissement;
BEGIN
  SELECT * INTO d FROM decaissement WHERE id=NEW.decaissement_id FOR UPDATE;
  IF TG_OP='UPDATE' AND NEW.entite_id<>OLD.entite_id AND (to_jsonb(NEW)-'entite_id')=(to_jsonb(OLD)-'entite_id') THEN RETURN NEW; END IF;
  IF d.statut<>'brouillon' THEN PERFORM refuser('DECAISSEMENT_FIGE'); END IF;
  IF TG_OP='INSERT' THEN
    NEW.statut:='demandee'; NEW.demande_par:=app_user(); NEW.decide_par:=NULL; NEW.decide_le:=NULL;
    NEW.motif_decision:=''; NEW.montant_vise:=d.montant; RETURN NEW; END IF;
  IF OLD.statut<>'demandee' OR NEW.statut NOT IN ('accordee','refusee')
     OR (to_jsonb(NEW)-'{statut,motif_decision,decide_par,decide_le}'::text[])<>(to_jsonb(OLD)-'{statut,motif_decision,decide_par,decide_le}'::text[])
  THEN PERFORM refuser('TRANSITION_INTERDITE'); END IF;
  IF NOT (app_centrale() AND app_role()='decideur') THEN PERFORM refuser('ROLE_NON_AUTORISE'); END IF;
  IF app_user() IN (OLD.demande_par, d.cree_par) THEN PERFORM refuser('SEPARATION_DES_TACHES'); END IF;
  NEW.decide_par:=app_user(); NEW.decide_le:=now();
  RETURN NEW;
END $$;
CREATE TRIGGER regle BEFORE INSERT OR UPDATE ON derogation FOR EACH ROW EXECUTE FUNCTION regle_derogation();

CREATE FUNCTION regle_document() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.decaissement_id IS NOT NULL AND (SELECT statut FROM decaissement WHERE id=NEW.decaissement_id FOR UPDATE)<>'brouillon'
  THEN PERFORM refuser('DECAISSEMENT_FIGE'); END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER regle BEFORE INSERT ON document FOR EACH ROW EXECUTE FUNCTION regle_document();

-- ---------- Vues de lecture (elles SUBISSENT la RLS de l'appelant) ----------
CREATE FUNCTION convertir(m numeric, d char(3), jour date) RETURNS numeric LANGUAGE sql STABLE AS $$
  SELECT CASE WHEN d=(SELECT devise_reference FROM organisation WHERE id=app_org()) THEN m
    ELSE round(m*(SELECT taux FROM taux_change WHERE devise=d AND date_taux<=jour ORDER BY date_taux DESC LIMIT 1),2) END $$; -- NULL sans taux

-- Pour une entité, alloue/engage/paye d'un don ne portent que sur SES projets.
CREATE VIEW v_don WITH (security_invoker=true) AS
SELECT d.*, don_montant(d.id) AS montant, don_date_fin(d.id) AS date_fin_courante,
  COALESCE((SELECT sum(montant_recu) FROM versement WHERE don_id=d.id),0) AS recu,
  COALESCE((SELECT sum(montant_alloue) FROM projet_don WHERE don_id=d.id),0) AS alloue,
  COALESCE((SELECT sum(montant) FROM decaissement WHERE don_id=d.id AND statut IN ('en_signature','signe')),0) AS engage,
  COALESCE((SELECT sum(montant) FROM decaissement WHERE don_id=d.id AND statut='paye'),0) AS paye FROM don d;

CREATE VIEW v_activite WITH (security_invoker=true) AS
SELECT a.*, p.annee, p.version, p.statut AS statut_ptba, d.devise,
  COALESCE(e.engage,0) AS engage, COALESCE(e.paye,0) AS paye,
  a.budget-COALESCE(e.engage,0)-COALESCE(e.paye,0) AS reste,
  round(100*COALESCE(e.paye,0)/a.budget,1) AS taux_depense, COALESCE(r.realise,0) AS realise
FROM ptba_activite a JOIN ptba p ON p.id=a.ptba_id JOIN don d ON d.id=a.don_id
LEFT JOIN LATERAL (SELECT sum(x.montant) FILTER (WHERE x.statut IN ('en_signature','signe')) AS engage,
    sum(x.montant) FILTER (WHERE x.statut='paye') AS paye
  FROM decaissement x JOIN ptba_activite y ON y.id=x.activite_id WHERE x.projet_id=a.projet_id AND y.cle=a.cle) e ON true
LEFT JOIN LATERAL (SELECT ra.realise FROM rapport_activite ra JOIN rapport q ON q.id=ra.rapport_id
  WHERE ra.cle_activite=a.cle AND q.projet_id=a.projet_id AND q.statut='valide' AND q.annee=p.annee
  ORDER BY q.trimestre DESC LIMIT 1) r ON true;

CREATE VIEW v_projet WITH (security_invoker=true) AS
SELECT p.*, s.alloue, s.paye, round(100*s.paye/NULLIF(s.alloue,0),1) AS taux_financier,
  COALESCE((SELECT avancement_global FROM rapport r WHERE r.projet_id=p.id AND r.statut='valide'
            ORDER BY annee DESC, trimestre DESC LIMIT 1),0) AS taux_physique
FROM projet p LEFT JOIN LATERAL ( -- en devise de référence ; NULL dès qu'un taux manque
  SELECT CASE WHEN bool_or(convertir(1,d.devise,current_date) IS NULL) THEN NULL ELSE sum(convertir(pd.montant_alloue,d.devise,current_date)) END AS alloue,
         CASE WHEN bool_or(convertir(1,d.devise,current_date) IS NULL) THEN NULL ELSE sum(convertir(COALESCE(x.m,0),d.devise,current_date)) END AS paye
  FROM projet_don pd JOIN don d ON d.id=pd.don_id
  LEFT JOIN LATERAL (SELECT sum(montant) m FROM decaissement z WHERE z.projet_id=p.id AND z.don_id=d.id AND z.statut='paye') x ON true
  WHERE pd.projet_id=p.id) s ON true;

-- Domaines à financer (centrale seule : `besoin` est invisible des ministères).
CREATE VIEW v_domaine WITH (security_invoker=true) AS
SELECT d.id, d.org_id, d.code, d.nom, b.besoin, a.acquis, GREATEST(b.besoin-a.acquis,0) AS a_financer,
  round(100*a.acquis/NULLIF(b.besoin,0),1) AS taux_couverture
FROM domaine d
CROSS JOIN LATERAL (SELECT COALESCE(sum(montant),0) AS besoin FROM besoin WHERE domaine_id=d.id AND actif) b
CROSS JOIN LATERAL (SELECT CASE WHEN bool_or(convertir(1,o.devise,current_date) IS NULL) THEN NULL
    ELSE COALESCE(sum(convertir(pd.montant_alloue,o.devise,current_date)),0) END AS acquis
  FROM projet p JOIN projet_don pd ON pd.projet_id=p.id JOIN don o ON o.id=pd.don_id
  WHERE p.domaine_id=d.id AND p.statut<>'annule' AND o.statut<>'annule') a
WHERE d.actif AND app_centrale();
REVOKE ALL ON v_don, v_activite, v_projet, v_domaine FROM ugp_app;
GRANT SELECT ON v_don, v_activite, v_projet, v_domaine TO ugp_app;

-- ---------- Droits d'exécution : liste blanche ----------
REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA ugp FROM PUBLIC;
GRANT EXECUTE ON FUNCTION ouvrir_contexte(uuid,text), app_org(), app_user(), app_entite(), app_role(), app_centrale(), app_voit(uuid,uuid),
  app_gere(uuid), app_saisit(uuid,uuid), refuser(text), verrou_ecriture(), don_montant(uuid), don_date_fin(uuid),
  convertir(numeric,char,date), controler_decaissement(uuid), verifier_audit(uuid),
  empreinte_audit(bytea,journal_audit) TO ugp_app;
