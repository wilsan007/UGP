-- Les codes : attribués par la base, jamais deux fois le même (demande du 01/01/2027).
-- Exécuté par ugp_owner après 24_vitesse_pieces.sql, search_path = ugp.
--
-- Un dossier, un don et un projet portent un code lisible : PRÉFIXE-ANNÉE-NUMÉRO (DOS-2027-0001, DON-…, PRJ-…).
-- Le gestionnaire peut proposer le sien, ou le remplacer tant que le dossier n'a pas commencé son circuit ; vide,
-- la base l'attribue. Un code inscrit au registre ne sert plus jamais, même si son titulaire en change depuis.
-- Le compteur s'incrémente sous verrou (upsert) : deux créations simultanées n'obtiennent jamais le même numéro.

CREATE TABLE compteur_code (
  org_id uuid NOT NULL REFERENCES organisation,
  prefixe text NOT NULL CHECK (prefixe ~ '^[A-Z]{2,4}$'),
  annee smallint NOT NULL CHECK (annee BETWEEN 2000 AND 2100),
  dernier integer NOT NULL CHECK (dernier > 0),
  PRIMARY KEY (org_id, prefixe, annee));

-- Le registre : un code une fois inscrit est pris pour toujours. `objet` dit qui le détient aujourd'hui.
CREATE TABLE code_attribue (
  org_id uuid NOT NULL REFERENCES organisation, code text NOT NULL CHECK (btrim(code) <> ''),
  genre text NOT NULL CHECK (genre IN ('dossier','don','projet')), objet uuid NOT NULL,
  attribue_le timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (org_id, code));
CREATE INDEX ON code_attribue (objet);

-- Le numéro suivant, sous verrou : l'upsert sérialise deux créations simultanées (READ COMMITTED : la seconde
-- attend la première, relit `dernier` et prend le numéro d'après).
CREATE FUNCTION code_suivant(o uuid, p text, a smallint) RETURNS text LANGUAGE plpgsql AS $$
DECLARE n integer;
BEGIN
  INSERT INTO compteur_code AS c (org_id, prefixe, annee, dernier) VALUES (o, p, a, 1)
  ON CONFLICT (org_id, prefixe, annee) DO UPDATE SET dernier = c.dernier + 1
  RETURNING dernier INTO n;
  RETURN p || '-' || a::text || '-' || lpad(n::text, 4, '0');
END $$;

-- Le code d'un objet : celui proposé, ou le suivant. Un code déjà inscrit pour un autre objet est refusé ; un
-- dossier et le don qu'il crée à la signature partagent le leur (`parent` = le dossier, pour ce don).
CREATE FUNCTION attribuer_code(o uuid, g text, demande text, p text, id_objet uuid, id_parent uuid) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path=ugp,pg_temp AS $$
DECLARE choisi text := btrim(COALESCE(demande, '')); proprietaire uuid; essais smallint := 0;
BEGIN
  IF choisi = '' THEN
    LOOP
      choisi := code_suivant(o, p, EXTRACT(YEAR FROM (now() AT TIME ZONE 'Africa/Djibouti'))::smallint);
      essais := essais + 1;
      EXIT WHEN NOT EXISTS (SELECT 1 FROM code_attribue c WHERE c.org_id = o AND c.code = choisi)
                AND NOT (g = 'dossier' AND EXISTS (SELECT 1 FROM don d WHERE d.org_id = o AND d.code = choisi))
                AND NOT (g = 'don' AND EXISTS (SELECT 1 FROM dossier x WHERE x.org_id = o AND x.code = choisi))
                AND NOT (g = 'projet' AND (EXISTS (SELECT 1 FROM don d WHERE d.org_id = o AND d.code = choisi)
                                         OR EXISTS (SELECT 1 FROM dossier x WHERE x.org_id = o AND x.code = choisi)));
      IF essais > 1000 THEN PERFORM refuser('CODE_INTROUVABLE'); END IF;
    END LOOP;
  END IF;
  SELECT c.objet INTO proprietaire FROM code_attribue c WHERE c.org_id = o AND c.code = choisi FOR UPDATE;
  IF FOUND AND proprietaire IS DISTINCT FROM id_objet AND proprietaire IS DISTINCT FROM id_parent
  THEN PERFORM refuser('CODE_DEJA_ATTRIBUE'); END IF;
  IF NOT FOUND THEN
    -- les codes déjà portés par les objets d'avant ce registre restent pris
    IF g = 'dossier'
       AND EXISTS (SELECT 1 FROM don d WHERE d.org_id = o AND d.code = choisi AND d.dossier_id IS DISTINCT FROM id_objet)
    THEN PERFORM refuser('CODE_DEJA_ATTRIBUE'); END IF;
    IF g <> 'dossier'
       AND EXISTS (SELECT 1 FROM dossier x WHERE x.org_id = o AND x.code = choisi AND x.id IS DISTINCT FROM id_parent)
    THEN PERFORM refuser('CODE_DEJA_ATTRIBUE'); END IF;
    INSERT INTO code_attribue (org_id, code, genre, objet) VALUES (o, choisi, g, id_objet);
  END IF;
  RETURN choisi;
END $$;

-- ---------- Les trois déclencheurs ----------
-- Un dossier : son code se remplace tant que la convention n'est pas signée (`regle_dossier` refuse tout après).
CREATE FUNCTION regle_code_dossier() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=ugp,pg_temp AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.code := attribuer_code(NEW.org_id, 'dossier', NEW.code, 'DOS', NEW.id, NULL);
  ELSIF NEW.code IS DISTINCT FROM OLD.code THEN
    IF OLD.signe THEN PERFORM refuser('CODE_FIGE'); END IF;
    NEW.code := attribuer_code(NEW.org_id, 'dossier', NEW.code, 'DOS', NEW.id, NULL);
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER z_code BEFORE INSERT OR UPDATE ON dossier FOR EACH ROW EXECUTE FUNCTION regle_code_dossier();

-- Un don : celui né d'un dossier porte le code du dossier (déjà inscrit) ; un don créé seul a le sien.
CREATE FUNCTION regle_code_don() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=ugp,pg_temp AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.code := attribuer_code(NEW.org_id, 'don', NEW.code, 'DON', NEW.id, NEW.dossier_id);
  ELSIF NEW.code IS DISTINCT FROM OLD.code THEN
    IF OLD.statut <> 'brouillon' THEN PERFORM refuser('CODE_FIGE'); END IF;
    NEW.code := attribuer_code(NEW.org_id, 'don', NEW.code, 'DON', NEW.id, NEW.dossier_id);
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER z_code BEFORE INSERT OR UPDATE ON don FOR EACH ROW EXECUTE FUNCTION regle_code_don();

CREATE FUNCTION regle_code_projet() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=ugp,pg_temp AS $$
BEGIN
  IF TG_OP = 'INSERT' OR NEW.code IS DISTINCT FROM OLD.code THEN
    NEW.code := attribuer_code(NEW.org_id, 'projet', NEW.code, 'PRJ', NEW.id, NULL);
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER z_code BEFORE INSERT OR UPDATE ON projet FOR EACH ROW EXECUTE FUNCTION regle_code_projet();

-- ---------- RLS, droits ----------
-- Le site lit le compteur (pour montrer le code suivant) et n'écrit jamais : seul le déclencheur écrit, par le rôle
-- propriétaire. Hors contexte (rôle propriétaire seul, jamais `ugp_app`) l'écriture reste permise : c'est le cas
-- des chargements de démonstration et des essais.
DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['compteur_code','code_attribue'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON %I FROM PUBLIC, ugp_app', t);
    EXECUTE format('GRANT SELECT ON %I TO ugp_app', t);
    EXECUTE format('CREATE POLICY lire ON %I FOR SELECT USING (org_id = app_org())', t);
    EXECUTE format('CREATE POLICY creer ON %I FOR INSERT WITH CHECK (app_org() IS NULL OR org_id = app_org())', t);
  END LOOP;
  CREATE POLICY modifier ON compteur_code FOR UPDATE USING (app_org() IS NULL OR org_id = app_org())
    WITH CHECK (app_org() IS NULL OR org_id = app_org());
END $$;

REVOKE EXECUTE ON FUNCTION attribuer_code(uuid, text, text, text, uuid, uuid), code_suivant(uuid, text, smallint)
  FROM PUBLIC;

