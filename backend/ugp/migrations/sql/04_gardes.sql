-- Gardes ajoutées après l'audit du 29/12/2026. Exécuté par ugp_owner après 03_regles.sql, search_path = ugp.

-- ---------- Circuit : un rang manquant ne se signe pas ----------
-- Les rangs du circuit peuvent avoir un trou (1, 2, 5) : la copie les resserre (1, 2, 3).
CREATE FUNCTION resserrer_rang() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=ugp,pg_temp AS $$
BEGIN
  NEW.rang := (SELECT count(*) FROM circuit_etape WHERE org_id=NEW.org_id AND rang<=NEW.rang);
  RETURN NEW;
END $$;
CREATE TRIGGER resserrer BEFORE INSERT ON decaissement_etape FOR EACH ROW EXECUTE FUNCTION resserrer_rang();

-- Même règle que dans 03_regles.sql, avec UNE ligne de plus : sans étape à ce rang, `u.role<>e.role`
-- valait NULL et le contrôle laissait passer n'importe quel compte.
CREATE OR REPLACE FUNCTION regle_signature() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=ugp,pg_temp AS $$
DECLARE d decaissement; e decaissement_etape; u utilisateur; attendu smallint;
BEGIN
  SELECT * INTO d FROM decaissement WHERE id=NEW.decaissement_id FOR UPDATE;
  IF d.statut IS DISTINCT FROM 'en_signature' THEN PERFORM refuser('TRANSITION_INTERDITE'); END IF;
  SELECT COALESCE(max(rang),0)+1 INTO attendu FROM signature WHERE decaissement_id=d.id;
  IF NEW.rang<>attendu THEN PERFORM refuser('ETAPE_NON_COURANTE'); END IF;
  SELECT * INTO e FROM decaissement_etape WHERE decaissement_id=d.id AND rang=attendu;
  IF e.id IS NULL THEN PERFORM refuser('SIGNATAIRE_NON_HABILITE'); END IF; -- personne n'est prévu à ce rang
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

-- ---------- L'organisation garde toujours un accès ----------
-- Une centrale inactive ferme le contexte de tous ses comptes : plus personne ne pourrait la rouvrir.
CREATE FUNCTION garde_centrale() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.type='centrale' AND NOT NEW.actif THEN PERFORM refuser('CENTRALE_OBLIGATOIRE'); END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER garde BEFORE INSERT OR UPDATE ON entite FOR EACH ROW EXECUTE FUNCTION garde_centrale();

-- Un administrateur ne compte que s'il est actif ET rattaché à la centrale (garde_utilisateur l'exige).
CREATE FUNCTION garde_dernier_administrateur() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.role='administrateur' AND OLD.is_active
     AND (NOT NEW.is_active OR (NEW.role,NEW.entite_id) IS DISTINCT FROM (OLD.role,OLD.entite_id))
     AND NOT EXISTS (SELECT 1 FROM utilisateur u JOIN entite e ON e.id=u.entite_id
           WHERE u.org_id=OLD.org_id AND u.id<>OLD.id AND u.role='administrateur' AND u.is_active AND e.type='centrale')
  THEN PERFORM refuser('DERNIER_ADMINISTRATEUR'); END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER garde_dernier BEFORE UPDATE ON utilisateur FOR EACH ROW EXECUTE FUNCTION garde_dernier_administrateur();

REVOKE EXECUTE ON FUNCTION resserrer_rang(), garde_centrale(), garde_dernier_administrateur() FROM PUBLIC;
