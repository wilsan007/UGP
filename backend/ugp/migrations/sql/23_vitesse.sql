-- Vitesse de lecture : aucun chiffre ne change, seulement le travail fait pour l'obtenir.
-- Exécuté par ugp_owner après 20_suivi_don.sql, search_path = ugp.

-- Les sommes d'un don (`v_don` : payé, en signature, paiement direct) relisaient toute la table des décaissements.
CREATE INDEX ix_decaissement_don ON decaissement (don_id, statut) INCLUDE (montant, paiement_direct, org_id, entite_id);
-- Celles d'un projet se lisent dans l'index, sans ouvrir la table (org_id et entite_id : ce que la RLS relit).
CREATE INDEX ix_decaissement_projet ON decaissement (projet_id, don_id, statut) INCLUDE (montant, org_id, entite_id);
DROP INDEX decaissement_projet_id_don_id_idx; -- couvert par le précédent

-- `avancement_projet` convertissait deux fois chaque paiement ; seul le programme se lit en devise de référence.
CREATE OR REPLACE FUNCTION avancement_projet(p uuid, r uuid DEFAULT NULL::uuid)
 RETURNS TABLE(activites integer, activites_terminees integer, activites_sans_composante integer, programme numeric, programmation numeric, realise_plan numeric, taux_physique numeric, taux_acquis numeric, taux_execution numeric)
 LANGUAGE sql
 STABLE
AS $function$
  WITH alloue AS (
    SELECT d.devise, sum(pd.montant_alloue) AS m FROM projet_don pd JOIN don d ON d.id=pd.don_id
     WHERE pd.projet_id=p GROUP BY d.devise),
  -- une seule devise : les rapports n'ont besoin d'aucun taux de change
  unite AS (SELECT count(*)<=1 AS seule FROM alloue),
  jalon_temps AS (SELECT annee, trimestre FROM rapport WHERE id=r),
  act AS (
    SELECT a.budget, a.importance, a.composante_id, d.devise,
           COALESCE(pourcent_realise(x.quantite, x.unite, a.quantite, a.unite, x.realise),0) AS realise
      FROM ptba t JOIN ptba_activite a ON a.ptba_id=t.id JOIN don d ON d.id=a.don_id
      LEFT JOIN LATERAL (SELECT ra.realise, ra.quantite, ra.unite FROM rapport_activite ra JOIN rapport q ON q.id=ra.rapport_id
         WHERE ra.cle_activite=a.cle AND q.projet_id=p AND q.annee=t.annee AND (q.statut='valide' OR q.id=r)
           AND (r IS NULL OR (q.annee,q.trimestre) <= (SELECT annee, trimestre FROM jalon_temps))
         ORDER BY q.trimestre DESC LIMIT 1) x ON true
     WHERE t.projet_id=p AND t.statut='approuve'),
  montants AS ( -- ce qui s'additionne : dans la devise unique, sinon converti
    SELECT 'alloue' AS quoi, m, devise FROM alloue
    UNION ALL SELECT 'programme', budget, devise FROM act
    UNION ALL SELECT 'acquis', budget*realise/100, devise FROM act
    UNION ALL SELECT 'paye', z.montant, d.devise FROM decaissement z JOIN don d ON d.id=z.don_id
      WHERE z.projet_id=p AND z.statut='paye'),
  s AS (
    SELECT quoi, CASE WHEN bool_or(v IS NULL) THEN NULL ELSE sum(v) END AS v,
           CASE WHEN bool_or(converti IS NULL) THEN NULL ELSE sum(converti) END AS converti
      FROM (SELECT quoi, CASE WHEN quoi='programme' THEN convertir(m,devise,current_date) END AS converti,
                   CASE WHEN (SELECT seule FROM unite) THEN m ELSE convertir(m,devise,current_date) END AS v
              FROM montants) c GROUP BY quoi),
  t AS (SELECT
      CASE WHEN EXISTS (SELECT 1 FROM alloue) THEN (SELECT v FROM s WHERE quoi='alloue') ELSE 0 END AS alloue,
      CASE WHEN EXISTS (SELECT 1 FROM act) THEN (SELECT v FROM s WHERE quoi='programme') ELSE 0 END AS programme,
      CASE WHEN EXISTS (SELECT 1 FROM act) THEN (SELECT v FROM s WHERE quoi='acquis') ELSE 0 END AS acquis,
      CASE WHEN EXISTS (SELECT 1 FROM act) THEN (SELECT converti FROM s WHERE quoi='programme') ELSE 0 END AS programme_ref,
      COALESCE((SELECT v FROM s WHERE quoi='paye'),0) AS paye),
  n AS (SELECT count(*)::int AS nb, (count(*) FILTER (WHERE realise>=100))::int AS finies,
      (count(*) FILTER (WHERE composante_id IS NULL))::int AS sans,
      sum(importance*realise)/NULLIF(sum(importance),0) AS realise FROM act),
  -- on peut reprogrammer un reliquat : le cumul des plans dépasse alors la convention, d'où le plafond
  -- (LEAST ignore NULL : un taux de change absent doit rester un vide, pas devenir 100 %)
  f AS (SELECT CASE WHEN t.alloue=0 THEN 0 WHEN t.programme<t.alloue THEN t.programme/t.alloue
                    WHEN t.programme>=t.alloue THEN 1 END AS part,
               CASE WHEN t.alloue=0 THEN 0 WHEN t.acquis<t.alloue THEN t.acquis/t.alloue
                    WHEN t.acquis>=t.alloue THEN 1 END AS acquis FROM t)
  SELECT n.nb, n.finies, n.sans, t.programme_ref, round(100*f.part,1), round(n.realise,1),
    CASE WHEN COALESCE(n.realise,0)=0 THEN 0.00 ELSE round(n.realise*f.part,2) END, round(100*f.acquis,1), round(100*t.paye/NULLIF(t.programme,0),1)
  FROM n, t, f $function$;
