-- L'avancement se CALCULE, il ne se déclare plus (plan, §7.4). Exécuté par ugp_owner après 08_dossiers.sql,
-- search_path = ugp. La chaîne : convention (part du projet) → composantes → PTBA → activités → paiements.
-- L'avancement compte les activités, selon leur importance ; la dépense compte l'argent. Les deux diffèrent
-- dès que des activités de même importance n'ont pas le même budget.

-- ---------- Composantes : le découpage de la part d'un don dans un projet ----------
CREATE TABLE composante (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), org_id uuid NOT NULL, entite_id uuid NOT NULL,
  projet_id uuid NOT NULL, don_id uuid NOT NULL,
  numero smallint NOT NULL CHECK (numero > 0), intitule text NOT NULL CHECK (btrim(intitule) <> ''),
  montant numeric(20,2) NOT NULL CHECK (montant >= 0), -- devise du don ; 0 = composante retirée
  UNIQUE (projet_id, numero), UNIQUE (id, projet_id, don_id),
  FOREIGN KEY (projet_id, entite_id, org_id) REFERENCES projet (id, entite_id, org_id) ON UPDATE CASCADE,
  FOREIGN KEY (projet_id, don_id) REFERENCES projet_don (projet_id, don_id));

ALTER TABLE ptba_activite
  -- ce que l'activité pèse dans l'avancement, indépendamment de son budget
  ADD COLUMN importance smallint NOT NULL DEFAULT 1 CHECK (importance BETWEEN 1 AND 10),
  ADD COLUMN composante_id uuid,
  -- ce que l'activité doit produire : « 20 forages ». Vide : le ministère déclare un pourcentage
  ADD COLUMN unite text CHECK (btrim(unite) <> ''),
  ADD COLUMN quantite numeric(18,2) CHECK (quantite > 0),
  ADD CONSTRAINT activite_quantite_et_unite CHECK ((unite IS NULL) = (quantite IS NULL)),
  -- la composante est celle du même projet ET du même don
  ADD CONSTRAINT activite_composante_fk FOREIGN KEY (composante_id, projet_id, don_id)
    REFERENCES composante (id, projet_id, don_id);
-- La quantité faite depuis le début de l'activité (un cumul), dans l'unité du plan.
ALTER TABLE rapport_activite ADD COLUMN quantite numeric(18,2) CHECK (quantite >= 0), ADD COLUMN unite text;
CREATE INDEX ix_activite_composante ON ptba_activite (composante_id);

-- Ce qui est engagé ou payé sur une composante. Une révision peut déplacer une activité : la dépense suit sa
-- `cle`, et se lit donc dans la version approuvée. `sauf` : une année à laisser de côté.
CREATE FUNCTION engage_composante(c uuid, sauf smallint) RETURNS numeric LANGUAGE sql STABLE SECURITY DEFINER
SET search_path=ugp,pg_temp AS $$
  SELECT COALESCE(sum(d.montant),0) FROM ptba_activite a JOIN ptba p ON p.id=a.ptba_id AND p.statut='approuve'
    JOIN ptba_activite o ON o.cle=a.cle AND o.projet_id=a.projet_id
    JOIN decaissement d ON d.activite_id=o.id AND d.statut IN ('en_signature','signe','paye')
   WHERE a.composante_id=c AND (sauf IS NULL OR p.annee<>sauf) $$;

CREATE FUNCTION regle_composante() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=ugp,pg_temp AS $$
DECLARE part numeric; autres numeric; engage numeric;
BEGIN
  IF TG_OP='UPDATE' AND (NEW.projet_id,NEW.don_id) IS DISTINCT FROM (OLD.projet_id,OLD.don_id) THEN
    PERFORM refuser('RATTACHEMENT_FIGE'); END IF;
  SELECT montant_alloue INTO part FROM projet_don WHERE projet_id=NEW.projet_id AND don_id=NEW.don_id FOR UPDATE;
  SELECT COALESCE(sum(montant),0) INTO autres FROM composante
   WHERE projet_id=NEW.projet_id AND don_id=NEW.don_id AND id<>NEW.id;
  IF autres + NEW.montant > part THEN PERFORM refuser('COMPOSANTES_DEPASSENT_ALLOCATION'); END IF;
  engage := engage_composante(NEW.id, NULL);
  IF NEW.montant < engage THEN PERFORM refuser('COMPOSANTE_INFERIEURE_AUX_ENGAGEMENTS'); END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER regle BEFORE INSERT OR UPDATE ON composante FOR EACH ROW EXECUTE FUNCTION regle_composante();
CREATE TRIGGER ouvert BEFORE INSERT ON composante FOR EACH ROW EXECUTE FUNCTION garde_projet_ferme();
CREATE TRIGGER ouvert_hausse BEFORE UPDATE ON composante FOR EACH ROW
  WHEN (NEW.montant > OLD.montant) EXECUTE FUNCTION garde_projet_ferme();

CREATE FUNCTION garde_part_composantes() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=ugp,pg_temp AS $$
BEGIN
  IF NEW.montant_alloue < (SELECT COALESCE(sum(montant),0) FROM composante
                            WHERE projet_id=NEW.projet_id AND don_id=NEW.don_id)
  THEN PERFORM refuser('ALLOCATION_INFERIEURE_AUX_COMPOSANTES'); END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER regle_composantes BEFORE UPDATE ON projet_don FOR EACH ROW
  WHEN (NEW.montant_alloue < OLD.montant_alloue) EXECUTE FUNCTION garde_part_composantes();

-- Le PTBA se déduit des composantes : même règle que pour l'allocation (`regle_ptba`), composante par composante.
CREATE FUNCTION garde_ptba_composantes() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=ugp,pg_temp AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM ptba_activite a WHERE a.ptba_id=NEW.id AND a.composante_id IS NULL
      AND EXISTS (SELECT 1 FROM composante c WHERE c.projet_id=a.projet_id AND c.don_id=a.don_id AND c.montant>0))
  THEN PERFORM refuser('ACTIVITE_SANS_COMPOSANTE'); END IF;
  IF EXISTS (SELECT 1 FROM (SELECT composante_id, sum(budget) b FROM ptba_activite
                             WHERE ptba_id=NEW.id AND composante_id IS NOT NULL GROUP BY composante_id) x
      JOIN composante c ON c.id=x.composante_id
      WHERE x.b + engage_composante(c.id, NEW.annee) > c.montant)
  THEN PERFORM refuser('PTBA_DEPASSE_COMPOSANTE'); END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER soumission_composantes BEFORE UPDATE ON ptba FOR EACH ROW
  WHEN (OLD.statut='brouillon' AND NEW.statut='soumis') EXECUTE FUNCTION garde_ptba_composantes();

ALTER TABLE composante ENABLE ROW LEVEL SECURITY; ALTER TABLE composante FORCE ROW LEVEL SECURITY;
REVOKE ALL ON composante FROM PUBLIC, ugp_app; GRANT SELECT, INSERT, UPDATE ON composante TO ugp_app;
CREATE POLICY lire ON composante FOR SELECT USING (app_voit(org_id, entite_id));
CREATE POLICY creer ON composante FOR INSERT WITH CHECK (app_gere(org_id));
CREATE POLICY modifier ON composante FOR UPDATE USING (app_gere(org_id)) WITH CHECK (app_gere(org_id));
CREATE TRIGGER zz_audit AFTER INSERT OR UPDATE OR DELETE ON composante FOR EACH ROW EXECUTE FUNCTION auditer();

-- ---------- Le calcul d'une ligne (méthode de TOMOTO) ----------
-- % réalisé = quantité faite ÷ quantité prévue. Une révision du plan relit la même quantité avec le nouvel
-- objectif. Sans quantité, ou si l'unité a changé, le pourcentage déclaré vaut. « 100 % » : seulement si tout y est.
CREATE FUNCTION pourcent_realise(faite numeric, unite_faite text, prevue numeric, unite_prevue text, declare_ numeric)
RETURNS numeric LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE WHEN faite IS NULL OR prevue IS NULL OR unite_faite IS DISTINCT FROM unite_prevue THEN declare_
              WHEN faite >= prevue THEN 100.00 ELSE LEAST(round(100*faite/prevue,2), 99.99) END $$;

-- La base pose le pourcentage d'une ligne qui a une quantité prévue : il ne se saisit pas.
CREATE FUNCTION calculer_realise() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE prevue numeric; u text;
BEGIN
  SELECT a.quantite, a.unite INTO prevue, u FROM rapport q
    JOIN ptba t ON t.projet_id=q.projet_id JOIN ptba_activite a ON a.ptba_id=t.id AND a.cle=NEW.cle_activite
   WHERE q.id=NEW.rapport_id
   ORDER BY (t.statut='approuve' AND t.annee=q.annee) DESC, t.annee DESC, t.version DESC LIMIT 1;
  IF prevue IS NULL AND NEW.quantite IS NOT NULL THEN PERFORM refuser('QUANTITE_NON_PREVUE'); END IF;
  IF prevue IS NOT NULL AND NEW.quantite IS NULL THEN PERFORM refuser('QUANTITE_ATTENDUE'); END IF;
  NEW.unite := u;
  IF prevue IS NOT NULL THEN NEW.realise := pourcent_realise(NEW.quantite, u, prevue, u, 0); END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER suite_quantite BEFORE INSERT OR UPDATE OF realise, quantite, unite ON rapport_activite
  FOR EACH ROW EXECUTE FUNCTION calculer_realise();

-- ---------- Le calcul du projet, à un seul endroit ----------
-- Toutes les activités des PTBA APPROUVÉS du projet, quelle que soit l'année, avec leur dernier % validé.
-- `r` : une mise à jour précise. On calcule alors ce qu'elle donnerait, en ne lisant rien de postérieur.
-- Pas de SECURITY DEFINER : l'appelant ne compte que ce qu'il voit.
CREATE FUNCTION avancement_projet(p uuid, r uuid DEFAULT NULL)
RETURNS TABLE (activites int, activites_terminees int, activites_sans_composante int,
  programme numeric,      -- budget des activités planifiées, en devise de référence ; NULL si un taux manque
  programmation numeric,  -- % de la part de convention déjà traduit en activités approuvées
  realise_plan numeric,   -- % réalisé des activités planifiées, pondéré par leur importance ; NULL sans activité
  taux_physique numeric,  -- avancement du projet = realise_plan × programmation : le non planifié compte pour 0
  taux_acquis numeric,    -- coût prévu de ce qui est réalisé, en % de la convention : la dépense attendue
  taux_execution numeric) -- payé ÷ budget des activités planifiées
LANGUAGE sql STABLE AS $$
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
      FROM (SELECT quoi, convertir(m,devise,current_date) AS converti,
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
  FROM n, t, f $$;

-- L'avancement global d'une mise à jour est posé par la base : personne ne le saisit. Il l'est à l'envoi, puis
-- à la validation : deux trimestres envoyés ensemble ne se comptent l'un l'autre qu'une fois validés.
-- Le nom suit « regle » (ordre alphabétique) : la garde refuse d'abord un chiffre venu d'ailleurs.
-- NULL : le projet a plusieurs devises et un taux de change manque.
ALTER TABLE rapport ALTER COLUMN avancement_global DROP NOT NULL;
CREATE FUNCTION calculer_avancement_rapport() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.avancement_global := (SELECT a.taux_physique FROM avancement_projet(NEW.projet_id, NEW.id) a);
  RETURN NEW;
END $$;
CREATE TRIGGER suite_avancement BEFORE UPDATE ON rapport FOR EACH ROW
  WHEN ((OLD.statut IN ('brouillon','rejete') OR NEW.statut='valide') AND NEW.entite_id=OLD.entite_id) EXECUTE FUNCTION calculer_avancement_rapport();

-- ---------- Vues : les colonnes nouvelles à la fin ----------
CREATE OR REPLACE VIEW v_activite WITH (security_invoker=true) AS
SELECT a.id, a.org_id, a.entite_id, a.projet_id, a.ptba_id, a.cle, a.numero, a.intitule, a.responsable, a.don_id,
  a.trimestre_debut, a.trimestre_fin, a.budget, p.annee, p.version, p.statut AS statut_ptba, d.devise,
  COALESCE(e.engage,0) AS engage, COALESCE(e.paye,0) AS paye,
  a.budget-COALESCE(e.engage,0)-COALESCE(e.paye,0) AS reste,
  round(100*COALESCE(e.paye,0)/a.budget,1) AS taux_depense, f.realise,
  a.importance, a.composante_id, a.unite, a.quantite,
  CASE WHEN r.unite=a.unite THEN r.quantite END AS quantite_realisee,
  -- la dépense attendue de la ligne : son budget × son % réalisé
  round(a.budget*f.realise/100, dv.decimales) AS attendu
FROM ptba_activite a JOIN ptba p ON p.id=a.ptba_id JOIN don d ON d.id=a.don_id JOIN devise dv ON dv.code=d.devise
LEFT JOIN LATERAL (SELECT sum(x.montant) FILTER (WHERE x.statut IN ('en_signature','signe')) AS engage,
    sum(x.montant) FILTER (WHERE x.statut='paye') AS paye
  FROM decaissement x JOIN ptba_activite y ON y.id=x.activite_id WHERE x.projet_id=a.projet_id AND y.cle=a.cle) e ON true
LEFT JOIN LATERAL (SELECT ra.realise, ra.quantite, ra.unite FROM rapport_activite ra JOIN rapport q ON q.id=ra.rapport_id
  WHERE ra.cle_activite=a.cle AND q.projet_id=a.projet_id AND q.statut='valide' AND q.annee=p.annee
  ORDER BY q.trimestre DESC LIMIT 1) r ON true
CROSS JOIN LATERAL (SELECT COALESCE(pourcent_realise(r.quantite, r.unite, a.quantite, a.unite, r.realise),0) AS realise) f;

CREATE OR REPLACE VIEW v_projet WITH (security_invoker=true) AS
SELECT p.id, p.org_id, p.entite_id, p.code, p.intitule, p.description, p.domaine_id, p.responsable, p.date_debut,
  p.date_fin, p.etape, p.statut, p.cree_par, p.cree_le,
  s.alloue, s.paye, round(100*s.paye/NULLIF(s.alloue,0),1) AS taux_financier, a.taux_physique,
  a.activites, a.activites_terminees, a.activites_sans_composante, a.programme, a.programmation, a.realise_plan,
  a.taux_acquis, a.taux_execution
FROM projet p LEFT JOIN LATERAL ( -- en devise de référence ; NULL dès qu'un taux manque
  SELECT CASE WHEN bool_or(convertir(1,d.devise,current_date) IS NULL) THEN NULL ELSE sum(convertir(pd.montant_alloue,d.devise,current_date)) END AS alloue,
         CASE WHEN bool_or(convertir(1,d.devise,current_date) IS NULL) THEN NULL ELSE sum(convertir(COALESCE(x.m,0),d.devise,current_date)) END AS paye
  FROM projet_don pd JOIN don d ON d.id=pd.don_id
  LEFT JOIN LATERAL (SELECT sum(montant) m FROM decaissement z WHERE z.projet_id=p.id AND z.don_id=d.id AND z.statut='paye') x ON true
  WHERE pd.projet_id=p.id) s ON true
CROSS JOIN LATERAL avancement_projet(p.id) a;

-- Une composante, dans la devise de son don : les mêmes formules, à son échelle.
CREATE VIEW v_composante WITH (security_invoker=true) AS
SELECT c.id, c.org_id, c.entite_id, c.projet_id, c.don_id, c.numero, c.intitule, c.montant, d.devise,
  d.code AS don_code, a.activites, a.activites_terminees, a.programme, a.engage, a.paye,
  GREATEST(c.montant-a.programme,0) AS a_programmer,
  CASE WHEN c.montant>0 THEN round(100*LEAST(1,a.programme/c.montant),1) END AS programmation, round(a.realise,1) AS realise_plan,
  CASE WHEN c.montant>0 THEN round(COALESCE(a.realise,0)*LEAST(1,a.programme/c.montant),2) END AS taux_physique,
  round(100*a.paye/NULLIF(c.montant,0),1) AS taux_financier
FROM composante c JOIN don d ON d.id=c.don_id
CROSS JOIN LATERAL (SELECT count(*)::int AS activites, (count(*) FILTER (WHERE v.realise>=100))::int AS activites_terminees,
    COALESCE(sum(v.budget),0) AS programme, COALESCE(sum(v.engage),0) AS engage, COALESCE(sum(v.paye),0) AS paye,
    sum(v.importance*v.realise)/NULLIF(sum(v.importance),0) AS realise
  FROM v_activite v WHERE v.composante_id=c.id AND v.statut_ptba='approuve') a;
REVOKE ALL ON v_composante FROM ugp_app; GRANT SELECT ON v_composante TO ugp_app;

REVOKE EXECUTE ON FUNCTION engage_composante(uuid,smallint), regle_composante(), garde_part_composantes(), garde_ptba_composantes(),
  calculer_avancement_rapport(), avancement_projet(uuid,uuid), calculer_realise(),
  pourcent_realise(numeric,text,numeric,text,numeric) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION avancement_projet(uuid,uuid), pourcent_realise(numeric,text,numeric,text,numeric) TO ugp_app;
