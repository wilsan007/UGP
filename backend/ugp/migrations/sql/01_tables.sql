-- Schéma métier. Exécuté par ugp_owner (migration Django), search_path = ugp.
-- Règles : montants NUMERIC(20,2), jamais de float ; statuts fermés par CHECK ; toute table
-- métier porte org_id ; toute table rattachée à un projet porte aussi entite_id, tenue exacte
-- par une clé étrangère composite.

CREATE TABLE devise (
  code char(3) PRIMARY KEY CHECK (code ~ '^[A-Z]{3}$'),
  nom text NOT NULL, decimales smallint NOT NULL DEFAULT 2 CHECK (decimales IN (0,2)));

CREATE TABLE organisation (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), nom text NOT NULL,
  devise_reference char(3) NOT NULL REFERENCES devise);

CREATE TABLE entite (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), org_id uuid NOT NULL REFERENCES organisation,
  code text NOT NULL, nom text NOT NULL,
  type text NOT NULL CHECK (type IN ('centrale','ministere','agence')),
  actif boolean NOT NULL DEFAULT true,
  UNIQUE (org_id, code), UNIQUE (id, org_id));
CREATE UNIQUE INDEX uq_une_centrale ON entite (org_id) WHERE type='centrale';

-- Hors RLS (la connexion doit lire le compte avant de connaître l'organisation).
CREATE TABLE utilisateur (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  password varchar(128) NOT NULL, last_login timestamptz,
  courriel text NOT NULL CHECK (courriel = lower(courriel)) UNIQUE,
  nom_complet text NOT NULL, fonction text NOT NULL DEFAULT '',
  org_id uuid NOT NULL, entite_id uuid NOT NULL,
  role text NOT NULL CHECK (role IN
    ('administrateur','gestionnaire','decideur','responsable_entite','point_focal','lecteur')),
  is_active boolean NOT NULL DEFAULT true, doit_changer_mdp boolean NOT NULL DEFAULT true,
  langue char(2) NOT NULL DEFAULT 'fr' CHECK (langue IN ('fr','en')),
  cree_le timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (entite_id, org_id) REFERENCES entite (id, org_id));

CREATE TABLE domaine (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), org_id uuid NOT NULL REFERENCES organisation,
  code text NOT NULL, nom text NOT NULL, actif boolean NOT NULL DEFAULT true,
  UNIQUE (org_id, code), UNIQUE (id, org_id));

CREATE TABLE besoin (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), org_id uuid NOT NULL,
  domaine_id uuid NOT NULL, annee_debut smallint NOT NULL, annee_fin smallint NOT NULL,
  intitule text NOT NULL, source text NOT NULL,
  montant numeric(20,2) NOT NULL CHECK (montant > 0), -- en devise de référence
  actif boolean NOT NULL DEFAULT true,
  CHECK (annee_fin >= annee_debut),
  FOREIGN KEY (domaine_id, org_id) REFERENCES domaine (id, org_id));

CREATE TABLE taux_change (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), org_id uuid NOT NULL REFERENCES organisation,
  devise char(3) NOT NULL REFERENCES devise, date_taux date NOT NULL,
  taux numeric(20,10) NOT NULL CHECK (taux > 0), -- 1 unité de devise = taux × devise de référence
  source text NOT NULL, UNIQUE (org_id, devise, date_taux));

CREATE TABLE donateur (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), org_id uuid NOT NULL REFERENCES organisation,
  code text NOT NULL, nom text NOT NULL,
  type text NOT NULL CHECK (type IN ('bilateral','multilateral','fondation','ong','prive','autre')),
  pays char(2), contact text NOT NULL DEFAULT '', actif boolean NOT NULL DEFAULT true,
  UNIQUE (org_id, code), UNIQUE (id, org_id));

CREATE TABLE don (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), org_id uuid NOT NULL,
  code text NOT NULL, intitule text NOT NULL, donateur_id uuid NOT NULL,
  nature text NOT NULL DEFAULT 'financier' CHECK (nature IN ('financier','en_nature')),
  devise char(3) NOT NULL REFERENCES devise,
  montant_initial numeric(20,2) NOT NULL CHECK (montant_initial > 0),
  date_signature date, date_debut date NOT NULL, date_fin date NOT NULL,
  statut text NOT NULL DEFAULT 'brouillon'
    CHECK (statut IN ('brouillon','actif','suspendu','clos','annule')),
  cree_par uuid NOT NULL REFERENCES utilisateur, cree_le timestamptz NOT NULL DEFAULT now(),
  CHECK (date_fin >= date_debut),
  CHECK (statut IN ('brouillon','annule') OR date_signature IS NOT NULL),
  UNIQUE (org_id, code), UNIQUE (id, org_id),
  FOREIGN KEY (donateur_id, org_id) REFERENCES donateur (id, org_id));

-- Un avenant porte la nouvelle valeur ; on ne modifie jamais un don actif.
CREATE TABLE don_avenant (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), org_id uuid NOT NULL, don_id uuid NOT NULL,
  numero smallint NOT NULL CHECK (numero > 0), date_avenant date NOT NULL,
  montant numeric(20,2) NOT NULL CHECK (montant > 0), date_fin date NOT NULL,
  motif text NOT NULL CHECK (motif <> ''), cree_par uuid NOT NULL REFERENCES utilisateur,
  cree_le timestamptz NOT NULL DEFAULT now(), UNIQUE (don_id, numero),
  FOREIGN KEY (don_id, org_id) REFERENCES don (id, org_id));

CREATE TABLE don_obligation (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), org_id uuid NOT NULL, don_id uuid NOT NULL,
  intitule text NOT NULL, echeance date NOT NULL, remplie_le date,
  FOREIGN KEY (don_id, org_id) REFERENCES don (id, org_id));

CREATE TABLE versement (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), org_id uuid NOT NULL, don_id uuid NOT NULL,
  numero smallint NOT NULL CHECK (numero > 0),
  -- une erreur d'encaissement se corrige par une ligne « regularisation » négative, jamais en réécrivant
  nature text NOT NULL DEFAULT 'versement' CHECK (nature IN ('versement','regularisation')),
  date_prevue date NOT NULL, montant_prevu numeric(20,2) NOT NULL,
  date_recue date, montant_recu numeric(20,2), motif text NOT NULL DEFAULT '',
  CHECK (CASE nature WHEN 'versement' THEN montant_prevu > 0 AND (montant_recu IS NULL OR montant_recu > 0)
         ELSE montant_prevu = 0 AND montant_recu IS NOT NULL AND montant_recu < 0 AND motif <> '' END),
  reference text NOT NULL DEFAULT '', UNIQUE (don_id, numero),
  CHECK ((date_recue IS NULL) = (montant_recu IS NULL)),
  FOREIGN KEY (don_id, org_id) REFERENCES don (id, org_id));

CREATE TABLE projet (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), org_id uuid NOT NULL, entite_id uuid NOT NULL,
  code text NOT NULL, intitule text NOT NULL, description text NOT NULL DEFAULT '',
  domaine_id uuid NOT NULL, responsable text NOT NULL,
  date_debut date NOT NULL, date_fin date NOT NULL,
  etape text NOT NULL DEFAULT 'identification' CHECK (etape IN
    ('identification','financement','passation','execution','reception','cloture')),
  statut text NOT NULL DEFAULT 'actif' CHECK (statut IN ('actif','suspendu','clos','annule')),
  cree_par uuid NOT NULL REFERENCES utilisateur, cree_le timestamptz NOT NULL DEFAULT now(),
  CHECK (date_fin >= date_debut),
  UNIQUE (org_id, code), UNIQUE (id, entite_id, org_id),
  FOREIGN KEY (entite_id, org_id) REFERENCES entite (id, org_id),
  FOREIGN KEY (domaine_id, org_id) REFERENCES domaine (id, org_id));

CREATE TABLE projet_don (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), org_id uuid NOT NULL, entite_id uuid NOT NULL,
  projet_id uuid NOT NULL, don_id uuid NOT NULL,
  montant_alloue numeric(20,2) NOT NULL CHECK (montant_alloue >= 0), -- devise du don ; 0 = allocation retirée
  UNIQUE (projet_id, don_id),
  FOREIGN KEY (projet_id, entite_id, org_id) REFERENCES projet (id, entite_id, org_id) ON UPDATE CASCADE,
  FOREIGN KEY (don_id, org_id) REFERENCES don (id, org_id));

CREATE TABLE jalon (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), org_id uuid NOT NULL, entite_id uuid NOT NULL,
  projet_id uuid NOT NULL, intitule text NOT NULL,
  etape text NOT NULL CHECK (etape IN
    ('identification','financement','passation','execution','reception','cloture')),
  date_prevue date NOT NULL, date_reelle date,
  FOREIGN KEY (projet_id, entite_id, org_id) REFERENCES projet (id, entite_id, org_id) ON UPDATE CASCADE);

CREATE TABLE ptba (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), org_id uuid NOT NULL, entite_id uuid NOT NULL,
  projet_id uuid NOT NULL, annee smallint NOT NULL CHECK (annee BETWEEN 2000 AND 2100),
  version smallint NOT NULL DEFAULT 1 CHECK (version > 0),
  statut text NOT NULL DEFAULT 'brouillon'
    CHECK (statut IN ('brouillon','soumis','approuve','rejete','remplace')),
  motif text NOT NULL DEFAULT '', cree_par uuid NOT NULL REFERENCES utilisateur,
  soumis_par uuid REFERENCES utilisateur, soumis_le timestamptz,
  decide_par uuid REFERENCES utilisateur, decide_le timestamptz,
  CHECK (statut <> 'rejete' OR motif <> ''),
  UNIQUE (projet_id, annee, version), UNIQUE (id, projet_id, entite_id, org_id),
  FOREIGN KEY (projet_id, entite_id, org_id) REFERENCES projet (id, entite_id, org_id) ON UPDATE CASCADE);
CREATE UNIQUE INDEX uq_ptba_approuve ON ptba (projet_id, annee) WHERE statut='approuve';
CREATE UNIQUE INDEX uq_ptba_en_cours ON ptba (projet_id, annee) WHERE statut IN ('brouillon','soumis');

CREATE TABLE ptba_activite (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), org_id uuid NOT NULL, entite_id uuid NOT NULL,
  projet_id uuid NOT NULL, ptba_id uuid NOT NULL,
  cle uuid NOT NULL DEFAULT gen_random_uuid(), -- la MÊME d'une version à l'autre
  numero smallint NOT NULL CHECK (numero > 0), intitule text NOT NULL, responsable text NOT NULL,
  don_id uuid NOT NULL, trimestre_debut smallint NOT NULL, trimestre_fin smallint NOT NULL,
  budget numeric(20,2) NOT NULL CHECK (budget > 0), -- devise du don
  CHECK (trimestre_debut BETWEEN 1 AND 4 AND trimestre_fin BETWEEN trimestre_debut AND 4),
  UNIQUE (ptba_id, cle), UNIQUE (ptba_id, numero), UNIQUE (id, projet_id, don_id),
  FOREIGN KEY (ptba_id, projet_id, entite_id, org_id)
    REFERENCES ptba (id, projet_id, entite_id, org_id) ON UPDATE CASCADE,
  FOREIGN KEY (projet_id, don_id) REFERENCES projet_don (projet_id, don_id));

CREATE TABLE rapport (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), org_id uuid NOT NULL, entite_id uuid NOT NULL,
  projet_id uuid NOT NULL, annee smallint NOT NULL,
  trimestre smallint NOT NULL CHECK (trimestre BETWEEN 1 AND 4),
  statut text NOT NULL DEFAULT 'brouillon' CHECK (statut IN ('brouillon','soumis','valide','rejete')),
  avancement_global numeric(5,2) NOT NULL DEFAULT 0 CHECK (avancement_global BETWEEN 0 AND 100),
  realisations text NOT NULL DEFAULT '', difficultes text NOT NULL DEFAULT '',
  motif text NOT NULL DEFAULT '', cree_par uuid NOT NULL REFERENCES utilisateur,
  soumis_le timestamptz, decide_par uuid REFERENCES utilisateur, decide_le timestamptz,
  CHECK (statut <> 'rejete' OR motif <> ''),
  UNIQUE (projet_id, annee, trimestre), UNIQUE (id, projet_id, entite_id, org_id),
  FOREIGN KEY (projet_id, entite_id, org_id) REFERENCES projet (id, entite_id, org_id) ON UPDATE CASCADE);

CREATE TABLE rapport_activite (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), org_id uuid NOT NULL, entite_id uuid NOT NULL,
  projet_id uuid NOT NULL, rapport_id uuid NOT NULL, cle_activite uuid NOT NULL,
  realise numeric(5,2) NOT NULL CHECK (realise BETWEEN 0 AND 100),
  commentaire text NOT NULL DEFAULT '', UNIQUE (rapport_id, cle_activite),
  FOREIGN KEY (rapport_id, projet_id, entite_id, org_id)
    REFERENCES rapport (id, projet_id, entite_id, org_id) ON UPDATE CASCADE);

CREATE TABLE circuit_etape (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), org_id uuid NOT NULL REFERENCES organisation,
  rang smallint NOT NULL CHECK (rang BETWEEN 1 AND 6), libelle text NOT NULL,
  cote text NOT NULL CHECK (cote IN ('entite','centrale')),
  role text NOT NULL CHECK (role IN ('gestionnaire','decideur','responsable_entite')),
  UNIQUE (org_id, rang));

CREATE TABLE decaissement (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), org_id uuid NOT NULL, entite_id uuid NOT NULL,
  projet_id uuid NOT NULL, don_id uuid NOT NULL, activite_id uuid NOT NULL,
  numero text NOT NULL, objet text NOT NULL, beneficiaire text NOT NULL,
  montant numeric(20,2) NOT NULL CHECK (montant > 0), date_operation date NOT NULL,
  statut text NOT NULL DEFAULT 'brouillon'
    CHECK (statut IN ('brouillon','en_signature','signe','paye','rejete','annule')),
  empreinte text, cree_par uuid NOT NULL REFERENCES utilisateur,
  cree_le timestamptz NOT NULL DEFAULT now(), soumis_le timestamptz,
  paye_le date, reference_paiement text NOT NULL DEFAULT '', motif_annulation text NOT NULL DEFAULT '',
  CHECK (statut <> 'paye' OR (paye_le IS NOT NULL AND reference_paiement <> '')),
  UNIQUE (org_id, numero), UNIQUE (id, projet_id, entite_id, org_id),
  FOREIGN KEY (projet_id, entite_id, org_id) REFERENCES projet (id, entite_id, org_id) ON UPDATE CASCADE,
  FOREIGN KEY (activite_id, projet_id, don_id) REFERENCES ptba_activite (id, projet_id, don_id));

-- Le circuit est COPIÉ à la soumission : le modifier ensuite ne change pas les demandes en cours.
CREATE TABLE decaissement_etape (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), org_id uuid NOT NULL, entite_id uuid NOT NULL,
  projet_id uuid NOT NULL, decaissement_id uuid NOT NULL,
  rang smallint NOT NULL, libelle text NOT NULL, cote text NOT NULL, role text NOT NULL,
  UNIQUE (decaissement_id, rang),
  FOREIGN KEY (decaissement_id, projet_id, entite_id, org_id)
    REFERENCES decaissement (id, projet_id, entite_id, org_id) ON UPDATE CASCADE);

CREATE TABLE signature (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), org_id uuid NOT NULL, entite_id uuid NOT NULL,
  projet_id uuid NOT NULL, decaissement_id uuid NOT NULL, rang smallint NOT NULL,
  utilisateur_id uuid NOT NULL REFERENCES utilisateur, nom text NOT NULL, fonction text NOT NULL,
  approuve boolean NOT NULL, conforme_ptba boolean NOT NULL, conforme_convention boolean NOT NULL,
  motif text NOT NULL DEFAULT '', empreinte text NOT NULL, adresse_ip inet,
  signe_le timestamptz NOT NULL DEFAULT now(),
  CHECK (approuve OR motif <> ''),
  CHECK (NOT approuve OR (conforme_ptba AND conforme_convention)),
  UNIQUE (decaissement_id, rang), UNIQUE (decaissement_id, utilisateur_id),
  FOREIGN KEY (decaissement_id, projet_id, entite_id, org_id)
    REFERENCES decaissement (id, projet_id, entite_id, org_id) ON UPDATE CASCADE);

CREATE TABLE derogation (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), org_id uuid NOT NULL, entite_id uuid NOT NULL,
  projet_id uuid NOT NULL, decaissement_id uuid NOT NULL,
  controle text NOT NULL CHECK (controle IN ('BUDGET_ACTIVITE','RAPPORT_EN_RETARD')),
  motif text NOT NULL CHECK (motif <> ''), demande_par uuid NOT NULL REFERENCES utilisateur,
  montant_vise numeric(20,2) NOT NULL,
  statut text NOT NULL DEFAULT 'demandee' CHECK (statut IN ('demandee','accordee','refusee')),
  decide_par uuid REFERENCES utilisateur, decide_le timestamptz,
  motif_decision text NOT NULL DEFAULT '',
  CHECK (decide_par IS NULL OR decide_par <> demande_par),
  CHECK (statut='demandee' OR (decide_par IS NOT NULL AND motif_decision <> '')),
  UNIQUE (decaissement_id, controle),
  FOREIGN KEY (decaissement_id, projet_id, entite_id, org_id)
    REFERENCES decaissement (id, projet_id, entite_id, org_id) ON UPDATE CASCADE);

-- entite_id nul : document de l'administration centrale (convention d'un don, par exemple).
CREATE TABLE document (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), org_id uuid NOT NULL REFERENCES organisation,
  entite_id uuid, don_id uuid, projet_id uuid, decaissement_id uuid,
  type text NOT NULL CHECK (type IN
    ('convention','avenant','preuve','facture','pv_reception','ptba','rapport','autre')),
  nom text NOT NULL, mime text NOT NULL, taille integer NOT NULL CHECK (taille BETWEEN 1 AND 10485760),
  sha256 char(64) NOT NULL, depose_par uuid NOT NULL REFERENCES utilisateur,
  depose_le timestamptz NOT NULL DEFAULT now(),
  CHECK (num_nonnulls(don_id, projet_id) = 1),
  CHECK (decaissement_id IS NULL OR projet_id IS NOT NULL),
  CHECK ((projet_id IS NULL) = (entite_id IS NULL)),
  FOREIGN KEY (don_id, org_id) REFERENCES don (id, org_id),
  FOREIGN KEY (projet_id, entite_id, org_id) REFERENCES projet (id, entite_id, org_id) ON UPDATE CASCADE,
  FOREIGN KEY (decaissement_id, projet_id, entite_id, org_id)
    REFERENCES decaissement (id, projet_id, entite_id, org_id));

CREATE TABLE notification (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), org_id uuid NOT NULL,
  utilisateur_id uuid NOT NULL REFERENCES utilisateur, type text NOT NULL, cle text NOT NULL,
  message text NOT NULL, lien text NOT NULL DEFAULT '',
  cree_le timestamptz NOT NULL DEFAULT now(), lu_le timestamptz,
  UNIQUE (utilisateur_id, cle)); -- `cle` empêche d'envoyer deux fois la même alerte

CREATE TABLE journal_audit (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, org_id uuid NOT NULL,
  survenu_le timestamptz NOT NULL, acteur_id uuid, adresse_ip text,
  action text NOT NULL, table_nom text NOT NULL, objet_id uuid,
  avant jsonb, apres jsonb, precedent bytea NOT NULL, empreinte bytea NOT NULL);
CREATE INDEX ON journal_audit (org_id, id);

-- Index des clés étrangères les plus lues
CREATE INDEX ON projet (org_id, entite_id);           CREATE INDEX ON projet_don (don_id);
CREATE INDEX ON ptba_activite (cle);                  CREATE INDEX ON versement (don_id);
CREATE INDEX ON decaissement (projet_id, don_id);     CREATE INDEX ON decaissement (activite_id);
CREATE INDEX ON decaissement (org_id, statut);        CREATE INDEX ON document (decaissement_id);
CREATE INDEX ON rapport_activite (cle_activite);      CREATE INDEX ON jalon (projet_id);
