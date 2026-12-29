-- Tests de la base, joués en tant que ugp_app (04_donnees.sql a été chargé par ugp_owner).
-- Chaque test échoue bruyamment ; la transaction finale est annulée.
\set ON_ERROR_STOP on
\set QUIET on
SET search_path=ugp;
CREATE FUNCTION pg_temp.moi(u text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE x ugp.utilisateur; BEGIN SELECT * INTO x FROM ugp.utilisateur WHERE courriel=u||'@test.dj';
  PERFORM set_config('app.org_id',x.org_id::text,false), set_config('app.user_id',x.id::text,false),
    set_config('app.entite_id',x.entite_id::text,false), set_config('app.role',x.role,false),
    set_config('app.portee', CASE WHEN x.entite_id::text LIKE '%c0' THEN 'centrale' ELSE 'entite' END,false); END $$;
CREATE FUNCTION pg_temp.refus(q text, attendu text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE n int; BEGIN
  BEGIN EXECUTE q; GET DIAGNOSTICS n=ROW_COUNT;
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM NOT LIKE '%'||attendu||'%' THEN RAISE EXCEPTION 'attendu %, obtenu % (%)',attendu,SQLERRM,q; END IF;
    RAISE NOTICE 'ok  refus %',attendu; RETURN; END;
  IF attendu='0 LIGNE' AND n=0 THEN RAISE NOTICE 'ok  0 ligne'; RETURN; END IF;
  RAISE EXCEPTION 'AURAIT DÛ ÊTRE REFUSÉ (%): %',attendu,q; END $$;
CREATE FUNCTION pg_temp.egal(nom text, a anyelement, b anyelement) RETURNS void LANGUAGE plpgsql AS $$
BEGIN IF a IS DISTINCT FROM b THEN RAISE EXCEPTION '%: % au lieu de %',nom,a,b; END IF; RAISE NOTICE 'ok  %',nom; END $$;

-- 1. Isolation -----------------------------------------------------------------
SELECT pg_temp.egal('sans périmètre: aucun don',(SELECT count(*) FROM don),0::bigint);
SELECT pg_temp.egal('sans périmètre: aucun projet',(SELECT count(*) FROM projet),0::bigint);
SELECT pg_temp.moi('gestion');
SELECT pg_temp.egal('centrale voit 2 projets',(SELECT count(*) FROM projet),2::bigint);
SELECT pg_temp.moi('focal.sante');
SELECT pg_temp.egal('santé voit 1 projet',(SELECT count(*) FROM projet),1::bigint);
SELECT pg_temp.egal('santé voit 1 don sur 2',(SELECT count(*) FROM don),1::bigint);
SELECT pg_temp.egal('santé: besoins invisibles',(SELECT count(*) FROM besoin),0::bigint);
SELECT pg_temp.egal('santé: audit invisible',(SELECT count(*) FROM journal_audit),0::bigint);
SELECT pg_temp.moi('gestion.b');
SELECT pg_temp.egal('organisation B ne voit rien de A',(SELECT count(*) FROM don)+(SELECT count(*) FROM projet)+(SELECT count(*) FROM ptba),0::bigint);
SELECT pg_temp.refus($$INSERT INTO projet_don(org_id,entite_id,projet_id,don_id,montant_alloue) VALUES (app_org(),app_entite(),'00000000-0000-0000-0000-0000000000e1','00000000-0000-0000-0000-0000000000d2',1)$$,'foreign key');

-- 2. Écritures hors périmètre --------------------------------------------------
SELECT pg_temp.moi('focal.sante');
SELECT pg_temp.refus($$UPDATE don SET intitule='x'$$,'0 LIGNE');
SELECT pg_temp.refus($$INSERT INTO ptba(org_id,entite_id,projet_id,annee,cree_par) VALUES (app_org(),'00000000-0000-0000-0000-0000000000c2','00000000-0000-0000-0000-0000000000e2',2027,app_user())$$,'row-level security');
SELECT pg_temp.refus($$INSERT INTO ptba(org_id,entite_id,projet_id,annee,cree_par) VALUES (app_org(),app_entite(),'00000000-0000-0000-0000-0000000000e2',2027,app_user())$$,'foreign key');
SELECT pg_temp.refus($$UPDATE utilisateur SET role='decideur' WHERE id=app_user()$$,'UTILISATEUR_NON_AUTORISE');
SELECT pg_temp.moi('lecteur.sante');
SELECT pg_temp.refus($$INSERT INTO ptba(org_id,entite_id,projet_id,annee,cree_par) VALUES (app_org(),app_entite(),'00000000-0000-0000-0000-0000000000e1',2027,app_user())$$,'row-level security');
SELECT pg_temp.refus($$DELETE FROM don$$,'permission denied');
SELECT pg_temp.refus($$DELETE FROM journal_audit$$,'permission denied');
SELECT pg_temp.refus($$INSERT INTO journal_audit(org_id) VALUES (app_org())$$,'permission denied');

-- 3. Dons et allocations -------------------------------------------------------
SELECT pg_temp.moi('gestion');
SELECT pg_temp.refus($$UPDATE don SET montant_initial=9999 WHERE code='DON-A'$$,'DON_FIGE');
SELECT pg_temp.refus($$UPDATE projet_don SET montant_alloue=1001 WHERE projet_id='00000000-0000-0000-0000-0000000000e1'$$,'DON_DEPASSE');
SELECT pg_temp.refus($$INSERT INTO don_avenant(org_id,don_id,numero,date_avenant,montant,date_fin,motif,cree_par) VALUES (app_org(),'00000000-0000-0000-0000-0000000000d1',1,current_date,500,current_date+900,'baisse',app_user())$$,'MONTANT_INFERIEUR');

-- 4. PTBA ------------------------------------------------------------------------
SELECT pg_temp.moi('focal.sante');
BEGIN;
INSERT INTO ptba(id,org_id,entite_id,projet_id,annee,cree_par) VALUES ('00000000-0000-0000-0000-0000000000f1',app_org(),app_entite(),'00000000-0000-0000-0000-0000000000e1',extract(year FROM current_date),app_user());
SELECT pg_temp.refus($$UPDATE ptba SET statut='soumis'$$,'PTBA_SANS_ACTIVITE');
INSERT INTO ptba_activite(id,org_id,entite_id,projet_id,ptba_id,cle,numero,intitule,responsable,don_id,trimestre_debut,trimestre_fin,budget)
 VALUES ('00000000-0000-0000-0000-0000000000a1',app_org(),app_entite(),'00000000-0000-0000-0000-0000000000e1','00000000-0000-0000-0000-0000000000f1','00000000-0000-0000-0000-00000000c1e1',1,'Réhabiliter','DAF','00000000-0000-0000-0000-0000000000d1',1,4,900);
SELECT pg_temp.refus($$UPDATE ptba SET statut='soumis'$$,'PTBA_DEPASSE_ALLOCATION');
UPDATE ptba_activite SET budget=300;
SELECT pg_temp.refus($$UPDATE ptba SET statut='approuve'$$,'TRANSITION_INTERDITE');
UPDATE ptba SET statut='soumis';
SELECT pg_temp.refus($$UPDATE ptba_activite SET budget=1$$,'PTBA_FIGE');
SELECT pg_temp.refus($$UPDATE ptba SET statut='approuve'$$,'ROLE_NON_AUTORISE');
SELECT pg_temp.moi('gestion');
SELECT pg_temp.refus($$UPDATE ptba SET statut='approuve'$$,'ROLE_NON_AUTORISE');
SELECT pg_temp.moi('decideur');
UPDATE ptba SET statut='approuve';
SELECT pg_temp.egal('PTBA approuvé',(SELECT statut FROM ptba),'approuve');

-- 5. Décaissement : contrôles, dérogation --------------------------------------
SELECT pg_temp.moi('focal.sante');
INSERT INTO decaissement(id,org_id,entite_id,projet_id,don_id,activite_id,numero,objet,beneficiaire,montant,date_operation,cree_par)
 VALUES ('00000000-0000-0000-0000-0000000000b1',app_org(),app_entite(),'00000000-0000-0000-0000-0000000000e1','00000000-0000-0000-0000-0000000000d1','00000000-0000-0000-0000-0000000000a1','D-1','Travaux','Entreprise',350,current_date,app_user());
SELECT pg_temp.refus($$UPDATE decaissement SET statut='en_signature'$$,'CONTROLE_BUDGET_ACTIVITE');
SELECT pg_temp.egal('détail des fonds masqué au ministère',(SELECT detail FROM controler_decaissement('00000000-0000-0000-0000-0000000000b1') WHERE code='FONDS_RECUS'),'{}'::jsonb);
INSERT INTO derogation(org_id,entite_id,projet_id,decaissement_id,controle,motif,demande_par,montant_vise)
 VALUES (app_org(),app_entite(),'00000000-0000-0000-0000-0000000000e1','00000000-0000-0000-0000-0000000000b1','BUDGET_ACTIVITE','Urgence',app_user(),1);
SELECT pg_temp.refus($$UPDATE derogation SET statut='accordee',motif_decision='ok'$$,'ROLE_NON_AUTORISE');
SELECT pg_temp.moi('decideur');
UPDATE derogation SET statut='accordee',motif_decision='Accordé';
SELECT pg_temp.moi('focal.sante');
UPDATE decaissement SET montant=360;
SELECT pg_temp.refus($$UPDATE decaissement SET statut='en_signature'$$,'CONTROLE_BUDGET_ACTIVITE');
UPDATE decaissement SET montant=350;
SELECT pg_temp.refus($$UPDATE decaissement SET statut='en_signature'$$,'CONTROLE_PIECES');
INSERT INTO document(org_id,entite_id,projet_id,decaissement_id,type,nom,mime,taille,sha256,depose_par)
 VALUES (app_org(),app_entite(),'00000000-0000-0000-0000-0000000000e1','00000000-0000-0000-0000-0000000000b1','facture','f.pdf','application/pdf',10,repeat('a',64),app_user());
SELECT pg_temp.refus($$UPDATE decaissement SET statut='signe'$$,'TRANSITION_INTERDITE');
SELECT pg_temp.refus($$UPDATE decaissement SET statut='en_signature', montant=1$$,'ENREGISTRER_AVANT');
UPDATE decaissement SET statut='en_signature';
SELECT pg_temp.refus($$UPDATE decaissement SET montant=1$$,'DECAISSEMENT_FIGE');
SELECT pg_temp.refus($$INSERT INTO document(org_id,entite_id,projet_id,decaissement_id,type,nom,mime,taille,sha256,depose_par) VALUES (app_org(),app_entite(),'00000000-0000-0000-0000-0000000000e1','00000000-0000-0000-0000-0000000000b1','facture','g.pdf','application/pdf',10,repeat('b',64),app_user())$$,'DECAISSEMENT_FIGE');

-- 6. Signatures ------------------------------------------------------------------
CREATE FUNCTION pg_temp.signer(r int, ok boolean DEFAULT true, emp text DEFAULT NULL) RETURNS void LANGUAGE sql AS $$
 INSERT INTO ugp.signature(org_id,entite_id,projet_id,decaissement_id,rang,utilisateur_id,nom,fonction,approuve,conforme_ptba,conforme_convention,motif,empreinte)
 SELECT org_id,entite_id,projet_id,id,r,ugp.app_user(),'faux nom','',ok,ok,ok,CASE WHEN ok THEN '' ELSE 'non' END,COALESCE(emp,empreinte)
 FROM ugp.decaissement WHERE id='00000000-0000-0000-0000-0000000000b1' $$;
SELECT pg_temp.refus($$SELECT pg_temp.signer(1)$$,'SIGNATAIRE_NON_HABILITE');
SELECT pg_temp.moi('gestion');   SELECT pg_temp.refus($$SELECT pg_temp.signer(2)$$,'ETAPE_NON_COURANTE');
SELECT pg_temp.moi('resp.eau');
SELECT pg_temp.refus($$INSERT INTO signature(org_id,entite_id,projet_id,decaissement_id,rang,utilisateur_id,nom,fonction,approuve,conforme_ptba,conforme_convention,empreinte) VALUES (app_org(),app_entite(),'00000000-0000-0000-0000-0000000000e1','00000000-0000-0000-0000-0000000000b1',1,app_user(),'','',true,true,true,'x')$$,'SIGNATAIRE_NON_HABILITE');
-- un rôle usurpé dans la session ne suffit pas : la base relit le compte
SELECT pg_temp.moi('lecteur.sante'); SELECT set_config('app.role','responsable_entite',false);
SELECT pg_temp.refus($$SELECT pg_temp.signer(1)$$,'SIGNATAIRE_NON_HABILITE');
SELECT pg_temp.moi('resp.sante');
SELECT pg_temp.refus($$SELECT pg_temp.signer(1,true,'autre')$$,'CONTENU_MODIFIE');
SELECT pg_temp.signer(1);
SELECT pg_temp.egal('nom du signataire imposé par la base',(SELECT nom FROM signature),'Resp Santé');
SELECT pg_temp.refus($$SELECT pg_temp.signer(2)$$,'SIGNATAIRE_NON_HABILITE');
SELECT pg_temp.refus($$UPDATE signature SET nom='x'$$,'permission denied');
SELECT pg_temp.moi('gestion');   SELECT pg_temp.signer(2);
SELECT pg_temp.refus($$UPDATE decaissement SET statut='paye',paye_le=current_date,reference_paiement='V1'$$,'TRANSITION_INTERDITE');
SELECT pg_temp.moi('decideur');  SELECT pg_temp.signer(3);
SELECT pg_temp.egal('signé après la 3e signature',(SELECT statut FROM decaissement),'signe');
SELECT pg_temp.moi('gestion');
UPDATE decaissement SET statut='paye',paye_le=current_date,reference_paiement='V1';
SELECT pg_temp.refus($$UPDATE decaissement SET statut='annule'$$,'ROLE_NON_AUTORISE');
SELECT pg_temp.moi('decideur');
SELECT pg_temp.refus($$UPDATE decaissement SET statut='annule'$$,'MOTIF_OBLIGATOIRE');
SELECT pg_temp.moi('gestion');
SELECT pg_temp.refus($$INSERT INTO versement(org_id,don_id,numero,nature,date_prevue,montant_prevu,date_recue,montant_recu,motif) VALUES (app_org(),'00000000-0000-0000-0000-0000000000d1',2,'regularisation',current_date,0,current_date,-200,'erreur')$$,'RECU_INFERIEUR');
SELECT pg_temp.egal('numéro donné par la base',(SELECT numero FROM decaissement),'D-'||extract(year FROM current_date)||'-00001');
SELECT pg_temp.egal('besoin restant à financer: 900000 - 1400 USD convertis',(SELECT a_financer FROM v_domaine),900000-round(1400*177.721,2));

-- 7. Vues, rapport, révision du PTBA, audit ---------------------------------------
SELECT pg_temp.egal('don: payé',(SELECT paye FROM v_don WHERE code='DON-A'),350.00);
SELECT pg_temp.moi('focal.sante');
INSERT INTO rapport(id,org_id,entite_id,projet_id,annee,trimestre,avancement_global,cree_par) VALUES ('00000000-0000-0000-0000-0000000000aa',app_org(),app_entite(),'00000000-0000-0000-0000-0000000000e1',extract(year FROM current_date),1,30,app_user());
INSERT INTO rapport_activite(org_id,entite_id,projet_id,rapport_id,cle_activite,realise) VALUES (app_org(),app_entite(),'00000000-0000-0000-0000-0000000000e1','00000000-0000-0000-0000-0000000000aa','00000000-0000-0000-0000-00000000c1e1',40);
UPDATE rapport SET statut='soumis';
SELECT pg_temp.refus($$UPDATE rapport_activite SET realise=99$$,'RAPPORT_FIGE');
SELECT pg_temp.egal('non validé: réalisé à 0',(SELECT realise FROM v_activite),0::numeric);
SELECT pg_temp.moi('gestion'); UPDATE rapport SET statut='valide';
SELECT pg_temp.egal('validé: réalisé à 40',(SELECT realise FROM v_activite),40.00);
SELECT pg_temp.egal('taux physique du projet',(SELECT taux_physique FROM v_projet WHERE code='P-SANTE'),30.00);
SELECT pg_temp.egal('taux financier en devise de référence',(SELECT taux_financier FROM v_projet WHERE code='P-SANTE'),58.3);
SELECT pg_temp.moi('focal.sante');
INSERT INTO ptba(id,org_id,entite_id,projet_id,annee,version,cree_par) VALUES ('00000000-0000-0000-0000-0000000000f2',app_org(),app_entite(),'00000000-0000-0000-0000-0000000000e1',extract(year FROM current_date),2,app_user());
INSERT INTO ptba_activite(org_id,entite_id,projet_id,ptba_id,cle,numero,intitule,responsable,don_id,trimestre_debut,trimestre_fin,budget)
 VALUES (app_org(),app_entite(),'00000000-0000-0000-0000-0000000000e1','00000000-0000-0000-0000-0000000000f2','00000000-0000-0000-0000-00000000c1e1',1,'Réhabiliter','DAF','00000000-0000-0000-0000-0000000000d1',1,4,340);
UPDATE ptba SET statut='soumis' WHERE version=2;
SELECT pg_temp.moi('decideur');
SELECT pg_temp.refus($$UPDATE ptba SET statut='approuve' WHERE version=2$$,'PTBA_SOUS_ENGAGE');
UPDATE ptba SET statut='rejete', motif='Budget inférieur au dépensé' WHERE version=2;
SELECT pg_temp.moi('focal.sante');
INSERT INTO ptba(id,org_id,entite_id,projet_id,annee,version,cree_par) VALUES ('00000000-0000-0000-0000-0000000000f3',app_org(),app_entite(),'00000000-0000-0000-0000-0000000000e1',extract(year FROM current_date),3,app_user());
INSERT INTO ptba_activite(org_id,entite_id,projet_id,ptba_id,cle,numero,intitule,responsable,don_id,trimestre_debut,trimestre_fin,budget)
 VALUES (app_org(),app_entite(),'00000000-0000-0000-0000-0000000000e1','00000000-0000-0000-0000-0000000000f3','00000000-0000-0000-0000-00000000c1e1',1,'Réhabiliter','DAF','00000000-0000-0000-0000-0000000000d1',1,4,400);
UPDATE ptba SET statut='soumis' WHERE version=3;
SELECT pg_temp.moi('decideur'); UPDATE ptba SET statut='approuve' WHERE version=3;
SELECT pg_temp.egal('version 1 remplacée',(SELECT statut FROM ptba WHERE version=1),'remplace');
SELECT pg_temp.egal('le payé suit la clé d''activité',(SELECT paye FROM v_activite WHERE version=3),350.00);
-- changement de ministère : la clé composite propage l'entité partout
SELECT pg_temp.moi('gestion');
UPDATE projet SET entite_id='00000000-0000-0000-0000-0000000000c2' WHERE code='P-SANTE';
SELECT pg_temp.moi('focal.sante');
SELECT pg_temp.egal('santé ne voit plus rien du projet transféré',(SELECT count(*) FROM projet)+(SELECT count(*) FROM decaissement)+(SELECT count(*) FROM ptba_activite)+(SELECT count(*) FROM signature)+(SELECT count(*) FROM decaissement_etape),0::bigint);
SELECT pg_temp.moi('decideur');
SELECT pg_temp.egal('audit: chaîne intacte',verifier_audit(app_org()),NULL::bigint);
SELECT pg_temp.egal('audit: aucun mot de passe',(SELECT count(*) FROM journal_audit WHERE apres ? 'password'),0::bigint);
ROLLBACK;

-- 7 bis. Le vrai contexte, relu en base ---------------------------------------
SELECT set_config(k,'',false) FROM unnest(ARRAY['app.org_id','app.user_id','app.entite_id','app.role','app.portee']) k;
BEGIN;
SELECT pg_temp.egal('contexte ouvert',ouvrir_contexte((SELECT id FROM utilisateur WHERE courriel='focal.sante@test.dj'),NULL),true);
SELECT pg_temp.egal('contexte: santé voit 1 projet',(SELECT count(*) FROM projet),1::bigint);
SELECT pg_temp.egal('comptes: son ministère seulement',(SELECT count(*) FROM v_utilisateur),3::bigint);
SELECT pg_temp.egal('compte inconnu',ouvrir_contexte(gen_random_uuid(),NULL),false);
SELECT pg_temp.egal('compte inconnu: rien',(SELECT count(*) FROM projet),0::bigint);
ROLLBACK;
SELECT pg_temp.egal('le contexte meurt avec la transaction',(SELECT count(*) FROM domaine),0::bigint);

-- 8. Aucune table oubliée ------------------------------------------------------
SELECT pg_temp.egal('toute table à org_id a sa RLS forcée et une politique',(SELECT count(*) FROM pg_class c JOIN pg_attribute a ON a.attrelid=c.oid AND a.attname='org_id'
 WHERE c.relnamespace='ugp'::regnamespace AND c.relkind='r' AND c.relname<>'utilisateur'
 AND NOT (c.relrowsecurity AND c.relforcerowsecurity AND EXISTS (SELECT 1 FROM pg_policy p WHERE p.polrelid=c.oid))),0::bigint);
SELECT pg_temp.egal('toute vue subit la RLS',(SELECT count(*) FROM pg_class WHERE relnamespace='ugp'::regnamespace AND relkind='v' AND NOT COALESCE(reloptions,'{}') @> '{security_invoker=true}'),0::bigint);
\echo TOUS LES TESTS SQL PASSENT
