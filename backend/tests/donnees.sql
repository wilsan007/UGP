-- Données FICTIVES de test, chargées par ugp_owner. Deux organisations, trois entités, sept comptes.
SET search_path=ugp;
INSERT INTO devise VALUES ('DJF','Franc de Djibouti',0),('USD','Dollar',2),('EUR','Euro',2);
INSERT INTO organisation VALUES ('00000000-0000-0000-0000-000000000001','Administration A','DJF'),('00000000-0000-0000-0000-000000000002','Administration B','DJF');
INSERT INTO entite(id,org_id,code,nom,type) VALUES
 ('00000000-0000-0000-0000-0000000000c0','00000000-0000-0000-0000-000000000001','ADM','Centrale','centrale'),
 ('00000000-0000-0000-0000-0000000000c1','00000000-0000-0000-0000-000000000001','SAN','Santé','ministere'),
 ('00000000-0000-0000-0000-0000000000c2','00000000-0000-0000-0000-000000000001','EAU','Eau','ministere'),
 ('00000000-0000-0000-0000-0000000001c0','00000000-0000-0000-0000-000000000002','ADM','Centrale B','centrale');
INSERT INTO utilisateur(password,courriel,nom_complet,org_id,entite_id,role)
SELECT '!',c||'@test.dj',n,('00000000-0000-0000-0000-00000000000'||o)::uuid,('00000000-0000-0000-0000-000000000'||e)::uuid,r FROM (VALUES
 ('gestion','Gestion','1','0c0','gestionnaire'),('decideur','Décideur','1','0c0','decideur'),
 ('focal.sante','Focal Santé','1','0c1','point_focal'),('resp.sante','Resp Santé','1','0c1','responsable_entite'),
 ('lecteur.sante','Lecteur Santé','1','0c1','lecteur'),('resp.eau','Resp Eau','1','0c2','responsable_entite'),
 ('gestion.b','Gestion B','2','1c0','gestionnaire')) v(c,n,o,e,r);
INSERT INTO domaine(id,org_id,code,nom) VALUES ('00000000-0000-0000-0000-0000000000dd','00000000-0000-0000-0000-000000000001','SAN','Santé');
INSERT INTO besoin(org_id,domaine_id,annee_debut,annee_fin,intitule,source,montant) VALUES ('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-0000000000dd',2027,2029,'Plan santé','fictif',900000);
INSERT INTO taux_change(org_id,devise,date_taux,taux,source) VALUES ('00000000-0000-0000-0000-000000000001','USD','2020-01-01',177.721,'fictif');
INSERT INTO donateur(id,org_id,code,nom,type) VALUES ('00000000-0000-0000-0000-0000000000d0','00000000-0000-0000-0000-000000000001','F','Donateur fictif','fondation');
INSERT INTO circuit_etape(org_id,rang,libelle,cote,role) VALUES
 ('00000000-0000-0000-0000-000000000001',1,'Responsable du ministère','entite','responsable_entite'),
 ('00000000-0000-0000-0000-000000000001',2,'Contrôle de la centrale','centrale','gestionnaire'),
 ('00000000-0000-0000-0000-000000000001',3,'Directeur','centrale','decideur');
INSERT INTO don(id,org_id,code,intitule,donateur_id,devise,montant_initial,date_signature,date_debut,date_fin,cree_par,sans_dossier_motif)
SELECT ('00000000-0000-0000-0000-0000000000'||i)::uuid,'00000000-0000-0000-0000-000000000001',c,c,'00000000-0000-0000-0000-0000000000d0','USD',1000,'2020-01-01','2020-01-01','2040-01-01',(SELECT id FROM utilisateur WHERE courriel='gestion@test.dj'),'Antérieur aux dossiers'
FROM (VALUES ('d1','DON-A'),('d2','DON-B')) v(i,c);
UPDATE don SET statut='actif';
INSERT INTO versement(org_id,don_id,numero,date_prevue,montant_prevu,date_recue,montant_recu) SELECT org_id,id,1,'2020-02-01',500,'2020-02-01',500 FROM don;
INSERT INTO projet(id,org_id,entite_id,code,intitule,domaine_id,responsable,date_debut,date_fin,cree_par)
SELECT ('00000000-0000-0000-0000-0000000000'||i)::uuid,'00000000-0000-0000-0000-000000000001',('00000000-0000-0000-0000-0000000000'||e)::uuid,c,c,'00000000-0000-0000-0000-0000000000dd','Chef',current_date,'2040-01-01',(SELECT id FROM utilisateur WHERE courriel='gestion@test.dj')
FROM (VALUES ('e1','c1','P-SANTE'),('e2','c2','P-EAU')) v(i,e,c);
INSERT INTO projet_don(org_id,entite_id,projet_id,don_id,montant_alloue) VALUES
 ('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-0000000000c1','00000000-0000-0000-0000-0000000000e1','00000000-0000-0000-0000-0000000000d1',600),
 ('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-0000000000c2','00000000-0000-0000-0000-0000000000e2','00000000-0000-0000-0000-0000000000d2',800);

-- Le seuil des marchés (plan, §7.7) : 5 000 000 dans la devise de référence, depuis l'origine.
INSERT INTO seuil_passation(id,org_id,date_effet,montant) VALUES ('00000000-0000-0000-0000-0000000000f1','00000000-0000-0000-0000-000000000001','2000-01-01',5000000);
