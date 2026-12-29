-- Dossier de financement (plan, §7.2 bis, lot 14). Exécuté par ugp_owner après 07_regles_decidees.sql,
-- search_path = ugp. Un dossier va de la requête à l'entrée en vigueur, pour un prêt comme pour un don.
-- Ce qui lui arrive s'écrit dans `dossier_evenement`, en ajout seul ; son état s'en déduit, par déclencheur.

-- L'ordre des étapes. Conseil des ministres avant Parlement : valeur par défaut, à confirmer (§15).
CREATE FUNCTION rang_etape(e text) RETURNS int LANGUAGE sql IMMUTABLE AS $$
  SELECT array_position(ARRAY['requete','evaluation','negociation','signature','conseil','parlement',
                              'promulgation','entree_vigueur'], e) $$;

ALTER TABLE besoin ADD CONSTRAINT uq_besoin_org UNIQUE (id, org_id);

CREATE TABLE dossier (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), org_id uuid NOT NULL,
  entite_id uuid NOT NULL, -- le ministère demandeur
  code text NOT NULL CHECK (code <> ''), intitule text NOT NULL CHECK (intitule <> ''),
  nature text NOT NULL CHECK (nature IN ('don','pret')),
  donateur_id uuid NOT NULL, besoin_id uuid,
  devise char(3) NOT NULL REFERENCES devise,
  montant_demande numeric(20,2) NOT NULL CHECK (montant_demande > 0),
  -- Tenu par les déclencheurs, jamais par l'application :
  etape text NOT NULL DEFAULT 'requete' CHECK (rang_etape(etape) IS NOT NULL), -- la prochaine à franchir
  chez text NOT NULL DEFAULT 'centrale'
    CHECK (chez IN ('ministere','centrale','bailleur','gouvernement','parlement','presidence')),
  statut text NOT NULL DEFAULT 'en_cours' CHECK (statut IN ('en_cours','en_vigueur','refuse','abandonne')),
  signe boolean NOT NULL DEFAULT false, -- une signature a eu lieu, même si on y revient
  depuis date NOT NULL, -- date du dernier événement, sinon de l'ouverture
  evenements smallint NOT NULL DEFAULT 0,
  cree_par uuid NOT NULL REFERENCES utilisateur, cree_le timestamptz NOT NULL DEFAULT now(),
  UNIQUE (org_id, code), UNIQUE (id, org_id), UNIQUE (id, entite_id, org_id),
  FOREIGN KEY (entite_id, org_id) REFERENCES entite (id, org_id),
  FOREIGN KEY (donateur_id, org_id) REFERENCES donateur (id, org_id),
  FOREIGN KEY (besoin_id, org_id) REFERENCES besoin (id, org_id));

-- ---------- Pièces d'un dossier ----------
ALTER TABLE document ADD COLUMN dossier_id uuid,
  ADD CONSTRAINT document_dossier_fk FOREIGN KEY (dossier_id, org_id) REFERENCES dossier (id, org_id),
  ADD CONSTRAINT uq_document_dossier UNIQUE (id, dossier_id);
DO $$ DECLARE c text; BEGIN -- un seul rattachement : don, projet OU dossier
  SELECT conname INTO STRICT c FROM pg_constraint
   WHERE conrelid='document'::regclass AND contype='c' AND pg_get_constraintdef(oid) LIKE '%num_nonnulls(don_id, projet_id)%';
  EXECUTE format('ALTER TABLE document DROP CONSTRAINT %I', c);
  SELECT conname INTO STRICT c FROM pg_constraint
   WHERE conrelid='document'::regclass AND contype='c' AND pg_get_constraintdef(oid) LIKE '%pv_reception%';
  EXECUTE format('ALTER TABLE document DROP CONSTRAINT %I', c);
END $$;
ALTER TABLE document
  ADD CONSTRAINT document_un_rattachement CHECK (num_nonnulls(don_id, projet_id, dossier_id) = 1),
  ADD CONSTRAINT document_type_ferme CHECK (type IN
    ('convention','avenant','preuve','facture','pv_reception','ptba','rapport','autre',
     'requete','evaluation','texte_officiel','entree_vigueur'));

-- ---------- Ce qui arrive au dossier ----------
CREATE TABLE dossier_evenement (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), org_id uuid NOT NULL, entite_id uuid NOT NULL,
  dossier_id uuid NOT NULL, numero smallint NOT NULL,
  genre text NOT NULL CHECK (genre IN ('franchie','non_requise','echange','retour','refuse','abandonne')),
  etape text NOT NULL CHECK (rang_etape(etape) IS NOT NULL),
  chez text NOT NULL CHECK (chez IN ('ministere','centrale','bailleur','gouvernement','parlement','presidence')),
  date_evenement date NOT NULL,
  note text NOT NULL DEFAULT '', reference text NOT NULL DEFAULT '', document_id uuid,
  -- La convention : à la signature seulement.
  montant numeric(20,2) CHECK (montant > 0), devise char(3) REFERENCES devise, date_debut date, date_fin date,
  par uuid NOT NULL REFERENCES utilisateur, cree_le timestamptz NOT NULL DEFAULT now(),
  CHECK (genre = 'franchie' OR note <> ''),
  CHECK (num_nonnulls(montant, devise, date_debut, date_fin) =
         CASE WHEN genre='franchie' AND etape='signature' THEN 4 ELSE 0 END),
  CHECK (date_fin >= date_debut),
  UNIQUE (dossier_id, numero),
  FOREIGN KEY (dossier_id, entite_id, org_id) REFERENCES dossier (id, entite_id, org_id) ON UPDATE CASCADE,
  FOREIGN KEY (document_id, dossier_id) REFERENCES document (id, dossier_id));

-- ---------- Le don et son dossier ----------
-- Le défaut ne sert qu'aux dons déjà là : ils ne changent pas d'état et ne passent par aucun déclencheur.
ALTER TABLE don ADD COLUMN dossier_id uuid UNIQUE,
  ADD COLUMN sans_dossier_motif text NOT NULL DEFAULT 'Don antérieur aux dossiers de financement',
  ADD CONSTRAINT don_dossier_fk FOREIGN KEY (dossier_id, org_id) REFERENCES dossier (id, org_id),
  ADD CONSTRAINT don_dossier_ou_motif CHECK (dossier_id IS NULL OR sans_dossier_motif = '');
ALTER TABLE don ALTER COLUMN sans_dossier_motif SET DEFAULT '';

-- ---------- Règles ----------
CREATE FUNCTION regle_dossier() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=ugp,pg_temp AS $$
BEGIN
  IF TG_OP='INSERT' THEN
    NEW.cree_par:=app_user(); NEW.etape:='requete'; NEW.chez:='centrale'; NEW.statut:='en_cours';
    NEW.signe:=false; NEW.evenements:=0; NEW.depuis:=(now() AT TIME ZONE 'Africa/Djibouti')::date;
    RETURN NEW; END IF;
  IF pg_trigger_depth()>1 THEN RETURN NEW; END IF; -- `suite_evenement`, seul à tenir l'état
  IF OLD.statut<>'en_cours' THEN PERFORM refuser('DOSSIER_FERME'); END IF;
  IF OLD.signe THEN PERFORM refuser('DOSSIER_FIGE'); END IF;
  IF (NEW.org_id,NEW.nature,NEW.cree_par,NEW.cree_le) IS DISTINCT FROM (OLD.org_id,OLD.nature,OLD.cree_par,OLD.cree_le)
  THEN PERFORM refuser('DOSSIER_FIGE'); END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER regle BEFORE INSERT OR UPDATE ON dossier FOR EACH ROW EXECUTE FUNCTION regle_dossier();

CREATE FUNCTION regle_evenement() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=ugp,pg_temp AS $$
DECLARE d dossier; piece text; attendue text;
BEGIN
  SELECT * INTO d FROM dossier WHERE id=NEW.dossier_id FOR UPDATE;
  IF d.id IS NULL OR NOT app_gere(d.org_id) THEN PERFORM refuser('INTROUVABLE'); END IF;
  NEW.org_id:=d.org_id; NEW.entite_id:=d.entite_id; NEW.par:=app_user(); NEW.cree_le:=now();
  NEW.numero:=d.evenements+1;
  IF d.statut<>'en_cours' THEN PERFORM refuser('DOSSIER_FERME'); END IF;
  IF NEW.date_evenement > (now() AT TIME ZONE 'Africa/Djibouti')::date THEN PERFORM refuser('DATE_FUTURE'); END IF;
  IF d.evenements>0 AND NEW.date_evenement<d.depuis THEN PERFORM refuser('DATE_AVANT_LA_PRECEDENTE'); END IF;
  IF NEW.genre<>'franchie' AND btrim(NEW.note)='' THEN PERFORM refuser('MOTIF_OBLIGATOIRE'); END IF;
  IF NEW.genre='retour' THEN
    IF rang_etape(NEW.etape)>=rang_etape(d.etape) THEN PERFORM refuser('RETOUR_IMPOSSIBLE'); END IF;
    -- une convention signée ne se renégocie pas : on corrige la signature, ou on abandonne le dossier
    IF d.signe AND rang_etape(NEW.etape)<rang_etape('signature') THEN PERFORM refuser('CONVENTION_DEJA_SIGNEE'); END IF;
  ELSIF NEW.etape<>d.etape THEN PERFORM refuser('ETAPE_DOSSIER_NON_COURANTE');
  ELSIF NEW.genre='non_requise' AND NEW.etape IN ('requete','signature','entree_vigueur') THEN
    PERFORM refuser('ETAPE_OBLIGATOIRE');
  ELSIF NEW.genre='franchie' THEN
    attendue := CASE NEW.etape WHEN 'requete' THEN 'requete' WHEN 'signature' THEN 'convention'
                               WHEN 'parlement' THEN 'texte_officiel' WHEN 'entree_vigueur' THEN 'entree_vigueur' END;
    SELECT type INTO piece FROM document WHERE id=NEW.document_id AND dossier_id=d.id;
    IF attendue IS NOT NULL AND piece IS DISTINCT FROM attendue THEN PERFORM refuser('PIECE_ETAPE_ABSENTE'); END IF;
    IF NEW.etape='signature' THEN
      IF num_nonnulls(NEW.montant,NEW.devise,NEW.date_debut,NEW.date_fin)<4 THEN PERFORM refuser('CONVENTION_INCOMPLETE'); END IF;
      IF d.nature='don' AND EXISTS (SELECT 1 FROM don WHERE org_id=d.org_id AND code=d.code AND dossier_id IS DISTINCT FROM d.id)
      THEN PERFORM refuser('CODE_DON_DEJA_PRIS'); END IF;
    END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER regle BEFORE INSERT ON dossier_evenement FOR EACH ROW EXECUTE FUNCTION regle_evenement();

-- L'état du dossier suit l'événement ; la signature d'un DON crée (ou corrige) son don en brouillon.
CREATE FUNCTION suite_evenement() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=ugp,pg_temp AS $$
DECLARE d dossier; fini boolean := NEW.genre='franchie' AND NEW.etape='entree_vigueur';
BEGIN
  UPDATE dossier SET chez=NEW.chez, depuis=NEW.date_evenement, evenements=NEW.numero,
    signe = signe OR (NEW.genre='franchie' AND NEW.etape='signature'),
    statut = CASE WHEN fini THEN 'en_vigueur' WHEN NEW.genre IN ('refuse','abandonne') THEN NEW.genre ELSE statut END,
    etape = CASE WHEN NEW.genre='retour' THEN NEW.etape
                 WHEN NEW.genre IN ('franchie','non_requise') AND NOT fini
                 THEN (ARRAY['requete','evaluation','negociation','signature','conseil','parlement','promulgation',
                             'entree_vigueur'])[rang_etape(NEW.etape)+1] ELSE etape END
   WHERE id=NEW.dossier_id RETURNING * INTO d;
  IF d.nature='don' AND NEW.genre='franchie' AND NEW.etape='signature' THEN
    UPDATE don SET montant_initial=NEW.montant, devise=NEW.devise, date_signature=NEW.date_evenement,
      date_debut=NEW.date_debut, date_fin=NEW.date_fin WHERE dossier_id=d.id;
    IF NOT FOUND THEN
      INSERT INTO don (org_id,code,intitule,donateur_id,devise,montant_initial,date_signature,date_debut,date_fin,cree_par,dossier_id)
      VALUES (d.org_id,d.code,d.intitule,d.donateur_id,NEW.devise,NEW.montant,NEW.date_evenement,NEW.date_debut,NEW.date_fin,NEW.par,d.id);
    END IF;
  ELSIF NEW.genre IN ('refuse','abandonne') THEN
    UPDATE don SET statut='annule' WHERE dossier_id=d.id AND statut='brouillon';
  END IF;
  RETURN NULL;
END $$;
CREATE TRIGGER suite AFTER INSERT ON dossier_evenement FOR EACH ROW EXECUTE FUNCTION suite_evenement();

-- Un don naît d'un dossier par la signature seulement ; ses valeurs sont celles de la convention.
CREATE FUNCTION garde_don_dossier() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=ugp,pg_temp AS $$
DECLARE direct boolean := pg_trigger_depth()=1; -- écrit par l'application, pas par `suite_evenement`
BEGIN
  IF TG_OP='INSERT' THEN
    IF NEW.dossier_id IS NOT NULL AND direct THEN PERFORM refuser('DON_NE_DU_DOSSIER'); END IF;
    RETURN NEW; END IF;
  IF NEW.dossier_id IS DISTINCT FROM OLD.dossier_id THEN PERFORM refuser('RATTACHEMENT_FIGE'); END IF;
  IF direct AND OLD.dossier_id IS NOT NULL
     AND (NEW.donateur_id,NEW.devise,NEW.montant_initial,NEW.date_signature,NEW.date_debut,NEW.date_fin)
         IS DISTINCT FROM (OLD.donateur_id,OLD.devise,OLD.montant_initial,OLD.date_signature,OLD.date_debut,OLD.date_fin)
  THEN PERFORM refuser('DON_FIXE_PAR_LA_CONVENTION'); END IF;
  IF direct AND NEW.statut='annule' AND EXISTS (SELECT 1 FROM dossier WHERE id=OLD.dossier_id AND statut='en_cours')
  THEN PERFORM refuser('DON_SUIT_SON_DOSSIER'); END IF; -- on abandonne le dossier, son don suit
  IF OLD.statut='brouillon' AND NEW.statut='actif' THEN
    IF NEW.dossier_id IS NULL THEN
      IF btrim(NEW.sans_dossier_motif)='' THEN PERFORM refuser('DON_SANS_DOSSIER'); END IF;
    ELSIF NOT EXISTS (SELECT 1 FROM dossier WHERE id=NEW.dossier_id AND statut='en_vigueur')
    THEN PERFORM refuser('CONVENTION_NON_EN_VIGUEUR'); END IF;
  END IF;
  RETURN NEW;
END $$;
-- après `regle` (ordre alphabétique) : un don signé reste d'abord « figé »
CREATE TRIGGER vigueur BEFORE INSERT OR UPDATE ON don FOR EACH ROW EXECUTE FUNCTION garde_don_dossier();

-- Les pièces d'un dossier fermé ne changent plus.
CREATE FUNCTION garde_piece_dossier() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=ugp,pg_temp AS $$
BEGIN
  IF (SELECT statut FROM dossier WHERE id=NEW.dossier_id FOR UPDATE)<>'en_cours' THEN PERFORM refuser('DOSSIER_FERME'); END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER dossier_ouvert BEFORE INSERT ON document FOR EACH ROW
  WHEN (NEW.dossier_id IS NOT NULL) EXECUTE FUNCTION garde_piece_dossier();

-- ---------- RLS, droits, audit ----------
DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['dossier','dossier_evenement'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON %I FROM PUBLIC, ugp_app', t);
    EXECUTE format('GRANT SELECT, INSERT ON %I TO ugp_app', t);
    EXECUTE format('CREATE POLICY lire ON %I FOR SELECT USING (app_voit(org_id, entite_id))', t);
    EXECUTE format('CREATE POLICY creer ON %I FOR INSERT WITH CHECK (app_gere(org_id))', t);
    EXECUTE format('CREATE TRIGGER zz_audit AFTER INSERT OR UPDATE OR DELETE ON %I FOR EACH ROW EXECUTE FUNCTION auditer()', t);
  END LOOP; END $$;
-- L'état n'est pas dans la liste : l'application ne peut pas l'écrire.
GRANT UPDATE (code, intitule, entite_id, donateur_id, besoin_id, devise, montant_demande) ON dossier TO ugp_app;
CREATE POLICY modifier ON dossier FOR UPDATE USING (app_gere(org_id)) WITH CHECK (app_gere(org_id));

DROP POLICY lire ON document;
CREATE POLICY lire ON document FOR SELECT USING (org_id=app_org() AND
  (app_centrale() OR entite_id = app_entite()
   OR (don_id IS NOT NULL AND EXISTS (SELECT 1 FROM projet_don pd WHERE pd.don_id = document.don_id))
   OR (dossier_id IS NOT NULL AND EXISTS (SELECT 1 FROM dossier x WHERE x.id = document.dossier_id))
   -- la convention reste lisible du ministère que le don finance, même si un autre a fait la requête
   OR (dossier_id IS NOT NULL AND type IN ('convention','entree_vigueur')
       AND EXISTS (SELECT 1 FROM don d WHERE d.dossier_id = document.dossier_id))));

-- Les colonnes nouvelles s'ajoutent à la fin : c'est la seule façon de remplacer une vue sans la détruire.
CREATE OR REPLACE VIEW v_don WITH (security_invoker=true) AS
SELECT d.id, d.org_id, d.code, d.intitule, d.donateur_id, d.nature, d.devise, d.montant_initial, d.date_signature,
  d.date_debut, d.date_fin, d.statut, d.cree_par, d.cree_le,
  don_montant(d.id) AS montant, don_date_fin(d.id) AS date_fin_courante,
  COALESCE((SELECT sum(montant_recu) FROM versement WHERE don_id=d.id),0) AS recu,
  COALESCE((SELECT sum(montant_alloue) FROM projet_don WHERE don_id=d.id),0) AS alloue,
  COALESCE((SELECT sum(montant) FROM decaissement WHERE don_id=d.id AND statut IN ('en_signature','signe')),0) AS engage,
  COALESCE((SELECT sum(montant) FROM decaissement WHERE don_id=d.id AND statut='paye'),0) AS paye,
  d.dossier_id, d.sans_dossier_motif FROM don d;

REVOKE EXECUTE ON FUNCTION rang_etape(text), regle_dossier(), regle_evenement(), suite_evenement(), garde_don_dossier(),
  garde_piece_dossier() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION rang_etape(text) TO ugp_app; -- employée par les CHECK
