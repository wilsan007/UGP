-- Prépare (et valide) deux demandes concurrentes ; jouées en parallèle par verifier.sh.
SET search_path=ugp;
SELECT pg_temp.moi('focal.sante');
INSERT INTO ptba(id,org_id,entite_id,projet_id,annee,cree_par) VALUES ('00000000-0000-0000-0000-0000000000f1',app_org(),app_entite(),'00000000-0000-0000-0000-0000000000e1',extract(year FROM current_date),app_user());
INSERT INTO ptba_activite(id,org_id,entite_id,projet_id,ptba_id,numero,intitule,responsable,don_id,trimestre_debut,trimestre_fin,budget)
 VALUES ('00000000-0000-0000-0000-0000000000a1',app_org(),app_entite(),'00000000-0000-0000-0000-0000000000e1','00000000-0000-0000-0000-0000000000f1',1,'A','R','00000000-0000-0000-0000-0000000000d1',1,4,600);
UPDATE ptba SET statut='soumis';
SELECT pg_temp.moi('decideur'); UPDATE ptba SET statut='approuve';
SELECT pg_temp.moi('focal.sante');
INSERT INTO decaissement(org_id,entite_id,projet_id,don_id,activite_id,numero,objet,beneficiaire,montant,date_operation,cree_par)
 SELECT app_org(),app_entite(),'00000000-0000-0000-0000-0000000000e1','00000000-0000-0000-0000-0000000000d1','00000000-0000-0000-0000-0000000000a1',n,'o','b',300,current_date,app_user() FROM unnest(ARRAY['','']) n;
INSERT INTO document(org_id,entite_id,projet_id,decaissement_id,type,nom,mime,taille,sha256,depose_par)
 SELECT org_id,entite_id,projet_id,id,'facture','f','application/pdf',1,repeat('a',64),app_user() FROM decaissement;
