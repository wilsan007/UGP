-- Historique par objet et journal des connexions (demande du 01/01/2027).
--
-- « Qui a fait quoi et quand » : le journal d'audit le tient déjà, par table et par ligne, chaîné par empreinte.
-- On ne le recopie pas : on apprend à le lire pour UN projet et UNE tâche, sous la portée de celui qui lit.
-- « Qui s'est connecté, quand, d'où, combien de temps, et ce qu'il a fait » : chaque écriture d'audit retient
-- désormais la session qui l'a produite ; la session dit l'adresse, l'appareil, le début, la fin et le nombre
-- de requêtes. Les lectures sensibles (exports, pièces, audit) s'écrivent dans le même journal.
--
-- Exécuté par ugp_owner, search_path = ugp.

-- ---------- 1. L'audit retient la session de chaque écriture ----------
ALTER TABLE journal_audit ADD COLUMN session_id uuid;
CREATE INDEX ON journal_audit (session_id);

-- Le périmètre de la requête : le contexte posé par le middleware (`ouvrir_contexte`).
CREATE FUNCTION app_ip() RETURNS text LANGUAGE sql STABLE AS
  $$ SELECT NULLIF(current_setting('app.ip', true), '') $$;
CREATE FUNCTION app_session() RETURNS uuid LANGUAGE sql STABLE AS
  $$ SELECT NULLIF(current_setting('app.session_id', true), '')::uuid $$;

DROP FUNCTION ouvrir_contexte(uuid, text);
CREATE FUNCTION ouvrir_contexte(p_user uuid, p_ip text, p_session uuid DEFAULT NULL) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ugp, pg_temp AS $$
DECLARE u utilisateur; genre text;
BEGIN
  SELECT * INTO u FROM utilisateur WHERE id=p_user AND is_active;
  -- la même règle que 19_isolation.sql : une entité ou une organisation suspendue n'ouvre aucun contexte
  SELECT e.type INTO genre FROM entite e JOIN organisation o ON o.id=e.org_id
   WHERE e.id=u.entite_id AND e.org_id=u.org_id AND e.actif AND o.actif;
  IF genre IS NULL THEN
    PERFORM set_config(k,'',true) FROM unnest(ARRAY['app.org_id','app.user_id','app.entite_id','app.role',
                                                   'app.portee','app.ip','app.session_id']) k;
    RETURN false; END IF;
  PERFORM set_config('app.org_id',u.org_id::text,true), set_config('app.user_id',u.id::text,true),
    set_config('app.entite_id',u.entite_id::text,true), set_config('app.role',u.role,true),
    set_config('app.portee',CASE genre WHEN 'centrale' THEN 'centrale' ELSE 'entite' END,true),
    set_config('app.ip',COALESCE(p_ip,''),true),
    set_config('app.session_id',COALESCE(p_session::text,''),true);
  RETURN true;
END $$;

-- La chaîne d'empreintes reste vérifiable : une ligne d'avant la session (session_id NULL) s'empreint
-- exactement comme hier (neuf champs) ; une ligne d'après en ajoute un dixième.
CREATE OR REPLACE FUNCTION empreinte_audit(prec bytea, l journal_audit) RETURNS bytea LANGUAGE sql IMMUTABLE AS $$
  SELECT sha256(prec || convert_to((jsonb_build_array(l.org_id, extract(epoch FROM l.survenu_le),
    l.acteur_id, l.adresse_ip, l.action, l.table_nom, l.objet_id, l.avant, l.apres)
    || CASE WHEN l.session_id IS NULL THEN '[]'::jsonb ELSE jsonb_build_array(l.session_id) END)::text, 'UTF8')) $$;

CREATE OR REPLACE FUNCTION auditer() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ugp, pg_temp AS $$
DECLARE l journal_audit; a jsonb; b jsonb; secrets text[] := '{password,last_login}';
BEGIN
  IF TG_OP <> 'INSERT' THEN a := to_jsonb(OLD) - secrets; END IF;
  IF TG_OP <> 'DELETE' THEN b := to_jsonb(NEW) - secrets; END IF;
  IF a = b THEN RETURN NULL; END IF;
  l.org_id := (COALESCE(b, a)->>'org_id')::uuid;
  PERFORM pg_advisory_xact_lock(hashtextextended('ugp:'||l.org_id, 0)); -- un écrivain à la fois
  l.survenu_le := clock_timestamp(); l.acteur_id := app_user();
  l.adresse_ip := app_ip();
  l.session_id := app_session();
  l.action := TG_OP; l.table_nom := TG_TABLE_NAME; l.objet_id := (COALESCE(b, a)->>'id')::uuid;
  l.avant := a; l.apres := b;
  SELECT empreinte INTO l.precedent FROM journal_audit WHERE org_id=l.org_id ORDER BY id DESC LIMIT 1;
  l.precedent := COALESCE(l.precedent, ''::bytea);
  l.empreinte := empreinte_audit(l.precedent, l);
  INSERT INTO journal_audit (org_id,survenu_le,acteur_id,adresse_ip,action,table_nom,objet_id,avant,apres,precedent,empreinte,session_id)
  VALUES (l.org_id,l.survenu_le,l.acteur_id,l.adresse_ip,l.action,l.table_nom,l.objet_id,l.avant,l.apres,l.precedent,l.empreinte,l.session_id);
  RETURN NULL;
END $$;

-- Une lecture qui compte (un export, une pièce téléchargée, le journal lui-même) s'ajoute au même journal,
-- dans la même chaîne : `action` vaut alors « SELECT ». Seule cette fonction écrit une lecture ; la table
-- reste fermée en écriture à ugp_app.
CREATE FUNCTION journaliser_lecture(p_table text, p_objet uuid DEFAULT NULL, p_details jsonb DEFAULT NULL)
RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER SET search_path = ugp, pg_temp AS $$
DECLARE l journal_audit;
BEGIN
  IF app_org() IS NULL THEN PERFORM refuser('CONTEXTE_FERME'); END IF;
  l.org_id := app_org();
  PERFORM pg_advisory_xact_lock(hashtextextended('ugp:'||l.org_id, 0));
  l.survenu_le := clock_timestamp(); l.acteur_id := app_user(); l.adresse_ip := app_ip(); l.session_id := app_session();
  l.action := 'SELECT'; l.table_nom := p_table; l.objet_id := p_objet; l.apres := p_details;
  SELECT empreinte INTO l.precedent FROM journal_audit WHERE org_id=l.org_id ORDER BY id DESC LIMIT 1;
  l.precedent := COALESCE(l.precedent, ''::bytea);
  l.empreinte := empreinte_audit(l.precedent, l);
  INSERT INTO journal_audit (org_id,survenu_le,acteur_id,adresse_ip,action,table_nom,objet_id,avant,apres,precedent,empreinte,session_id)
  VALUES (l.org_id,l.survenu_le,l.acteur_id,l.adresse_ip,l.action,l.table_nom,l.objet_id,l.avant,l.apres,l.precedent,l.empreinte,l.session_id)
  RETURNING id INTO l.id;
  RETURN l.id;
END $$;

-- ---------- 2. Le journal des connexions ----------
-- Une ligne par session ouverte, une ligne par tentative refusée. La clé de session et le courriel saisi
-- ne sont jamais gardés en clair : leur empreinte sha256 seulement.
CREATE TABLE session_utilisateur (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid REFERENCES organisation, -- NULL : tentative sur un courriel qui n'existe pas
  utilisateur_id uuid,
  cle_empreinte char(64),              -- sha256 de la clé de session Django
  courriel_empreinte char(64),         -- sha256 du courriel saisi, pour une tentative refusée
  debut timestamptz NOT NULL DEFAULT now(),
  derniere_activite timestamptz NOT NULL DEFAULT now(),
  fin timestamptz,
  ferme_par text CHECK (ferme_par IN ('deconnexion', 'expiration')),
  adresse_ip text,
  agent text NOT NULL DEFAULT '',
  resultat text NOT NULL CHECK (resultat IN ('reussie', 'refusee')),
  motif text NOT NULL DEFAULT '',
  nb_requetes integer NOT NULL DEFAULT 0 CHECK (nb_requetes >= 0),
  CONSTRAINT session_refus_sans_duree CHECK (resultat = 'reussie' OR (fin IS NULL AND cle_empreinte IS NULL
                                                                      AND nb_requetes = 0)),
  CONSTRAINT session_reussie_avec_organisation CHECK (resultat <> 'reussie' OR org_id IS NOT NULL),
  CONSTRAINT session_duree CHECK (fin IS NULL OR fin >= debut)
);
CREATE INDEX ON session_utilisateur (org_id, debut DESC);
CREATE INDEX ON session_utilisateur (utilisateur_id, debut DESC);

-- Ouvre la session d'un compte qui vient de s'authentifier (double facteur compris).
CREATE FUNCTION ouvrir_session(p_user uuid, p_cle text, p_ip text, p_agent text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ugp, pg_temp AS $$
DECLARE u utilisateur; nouvel uuid;
BEGIN
  SELECT * INTO u FROM utilisateur WHERE id = p_user AND is_active;
  IF u.id IS NULL THEN PERFORM refuser('UTILISATEUR_INCONNU'); END IF;
  INSERT INTO session_utilisateur (org_id, utilisateur_id, cle_empreinte, adresse_ip, agent, resultat)
  VALUES (u.org_id, u.id, encode(sha256(convert_to(COALESCE(p_cle, ''), 'UTF8')), 'hex'),
          p_ip, left(COALESCE(p_agent, ''), 300), 'reussie')
  RETURNING id INTO nouvel;
  RETURN nouvel;
END $$;

-- Une tentative refusée : le compte est retrouvé par son courriel s'il existe, sinon la ligne reste sans
-- organisation (elle ne porte alors qu'une empreinte de courriel et une adresse).
CREATE FUNCTION journaliser_refus(p_courriel text, p_ip text, p_agent text, p_motif text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ugp, pg_temp AS $$
DECLARE u utilisateur; saisi text; nouvel uuid;
BEGIN
  saisi := lower(btrim(COALESCE(p_courriel, '')));
  SELECT * INTO u FROM utilisateur WHERE courriel = saisi;
  INSERT INTO session_utilisateur (org_id, utilisateur_id, courriel_empreinte, adresse_ip, agent, resultat, motif)
  VALUES (u.org_id, u.id, encode(sha256(convert_to(saisi, 'UTF8')), 'hex'),
          p_ip, left(COALESCE(p_agent, ''), 300), 'refusee', left(COALESCE(p_motif, ''), 60))
  RETURNING id INTO nouvel;
  RETURN nouvel;
END $$;

-- Prolonge la session : au plus une écriture par 30 secondes, pas une par page.
CREATE FUNCTION toucher_session(p_id uuid, p_nb integer) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = ugp, pg_temp AS $$
  UPDATE session_utilisateur SET derniere_activite = now(), nb_requetes = GREATEST(nb_requetes, p_nb)
  WHERE id = p_id AND resultat = 'reussie' AND fin IS NULL AND org_id = app_org()
    AND derniere_activite <= now() - interval '30 seconds'
$$;

-- Ferme la session à la déconnexion. Le compte et l'organisation viennent du contexte, pas de l'appelant.
CREATE FUNCTION fermer_session(p_id uuid, p_nb integer, p_par text DEFAULT 'deconnexion') RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = ugp, pg_temp AS $$
  UPDATE session_utilisateur SET fin = now(), derniere_activite = now(),
    nb_requetes = GREATEST(nb_requetes, p_nb),
    ferme_par = CASE WHEN p_par IN ('deconnexion', 'expiration') THEN p_par ELSE 'deconnexion' END
  WHERE id = p_id AND resultat = 'reussie' AND fin IS NULL AND org_id = app_org()
$$;

-- Ce que lit l'écran des connexions. La durée s'arrête à la dernière activité (ou à la déconnexion) ;
-- `expiree` dit qu'une session jamais fermée a dépassé les 30 minutes d'inactivité.
CREATE VIEW v_session WITH (security_invoker = true) AS
SELECT s.id, s.org_id, s.utilisateur_id, s.debut, s.derniere_activite, s.fin, s.ferme_par,
       s.adresse_ip, s.agent, s.resultat, s.motif, s.nb_requetes,
       (s.resultat = 'reussie' AND s.fin IS NULL
        AND s.derniere_activite < now() - interval '30 minutes') AS expiree,
       (CASE WHEN s.resultat <> 'reussie' THEN 0
             ELSE GREATEST(0, extract(epoch FROM (COALESCE(s.fin, s.derniere_activite) - s.debut)))::integer
        END) AS duree_secondes
FROM session_utilisateur s;

ALTER TABLE session_utilisateur ENABLE ROW LEVEL SECURITY;
ALTER TABLE session_utilisateur FORCE ROW LEVEL SECURITY;
REVOKE ALL ON session_utilisateur, v_session FROM PUBLIC, ugp_app;
GRANT SELECT ON session_utilisateur, v_session TO ugp_app;
-- Les lectures restent à la centrale : l'administrateur et le décideur. Les tentatives sur un courriel
-- inconnu (org_id NULL) ne portent aucune donnée d'organisation : elles se lisent aussi.
CREATE POLICY lire ON session_utilisateur FOR SELECT USING (
  app_centrale() AND app_role() IN ('administrateur', 'decideur')
  AND (org_id = app_org() OR org_id IS NULL));


-- ---------- 3. L'historique d'un projet et d'une tâche ----------
-- L'audit est écrit par ligne, avec l'identifiant de la ligne touchée. « L'histoire d'un projet » réunit donc
-- ce projet et tout ce qui s'y rattache : ses jalons, son PTBA, ses pièces, ses tâches et leurs échanges.
-- Fonctions SECURITY DEFINER : elles lisent le journal (que la RLS ferme hors de la centrale) mais **après**
-- avoir vérifié que l'objet est dans le périmètre du lecteur (`app_voit`). Hors de ce périmètre : 404.
-- Une table neuve qui porte `projet_id` s'ajoute ici, dans la liste des `objets`.
CREATE FUNCTION historique_projet(p_id uuid, p_limite integer DEFAULT 50, p_avant bigint DEFAULT NULL)
RETURNS TABLE (id bigint, survenu_le timestamptz, acteur_id uuid, adresse_ip text, action text, table_nom text,
               objet_id uuid, avant jsonb, apres jsonb, session_id uuid)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ugp, pg_temp AS $$
#variable_conflict use_column
DECLARE o uuid; e uuid;
BEGIN
  SELECT p.org_id, p.entite_id INTO o, e FROM projet p WHERE p.id = p_id;
  IF o IS NULL OR NOT app_voit(o, e) THEN PERFORM refuser('INTROUVABLE'); END IF;
  RETURN QUERY
  WITH objets AS (
    SELECT p_id AS oid
    UNION SELECT x.id FROM jalon x WHERE x.projet_id = p_id
    UNION SELECT x.id FROM composante x WHERE x.projet_id = p_id
    UNION SELECT x.id FROM ptba x WHERE x.projet_id = p_id
    UNION SELECT x.id FROM ptba_activite x WHERE x.projet_id = p_id
    UNION SELECT x.id FROM projet_don x WHERE x.projet_id = p_id
    UNION SELECT x.id FROM projet_membre x WHERE x.projet_id = p_id
    UNION SELECT x.id FROM compte_projet x WHERE x.projet_id = p_id
    UNION SELECT x.id FROM indicateur x WHERE x.projet_id = p_id
    UNION SELECT x.id FROM mesure x WHERE x.projet_id = p_id
    UNION SELECT x.id FROM rapport x WHERE x.projet_id = p_id
    UNION SELECT x.id FROM rapport_activite x WHERE x.projet_id = p_id
    UNION SELECT x.id FROM consultation x WHERE x.projet_id = p_id
    UNION SELECT x.id FROM offre x WHERE x.projet_id = p_id
    UNION SELECT x.id FROM avis_bailleur x WHERE x.projet_id = p_id
    UNION SELECT x.id FROM ptba_avis x WHERE x.projet_id = p_id
    UNION SELECT x.id FROM decaissement x WHERE x.projet_id = p_id
    UNION SELECT x.id FROM document x WHERE x.projet_id = p_id
    UNION SELECT x.id FROM tache x WHERE x.projet_id = p_id
    UNION SELECT x.id FROM tache_evenement x JOIN tache t ON t.id = x.tache_id WHERE t.projet_id = p_id
    UNION SELECT x.id FROM tache_action x JOIN tache t ON t.id = x.tache_id WHERE t.projet_id = p_id
  )
  SELECT j.id, j.survenu_le, j.acteur_id, j.adresse_ip, j.action, j.table_nom, j.objet_id, j.avant, j.apres,
         j.session_id
  FROM journal_audit j
  WHERE j.org_id = o AND j.objet_id IN (SELECT oid FROM objets)
    AND (p_avant IS NULL OR j.id < p_avant)
  ORDER BY j.id DESC
  LIMIT GREATEST(1, LEAST(COALESCE(p_limite, 50), 200));
END $$;


CREATE FUNCTION historique_tache(p_id uuid, p_limite integer DEFAULT 50, p_avant bigint DEFAULT NULL)
RETURNS TABLE (id bigint, survenu_le timestamptz, acteur_id uuid, adresse_ip text, action text, table_nom text,
               objet_id uuid, avant jsonb, apres jsonb, session_id uuid)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ugp, pg_temp AS $$
#variable_conflict use_column
DECLARE o uuid; e uuid;
BEGIN
  SELECT t.org_id, t.entite_id INTO o, e FROM tache t WHERE t.id = p_id;
  IF o IS NULL OR NOT app_voit(o, e) THEN PERFORM refuser('INTROUVABLE'); END IF;
  RETURN QUERY
  WITH objets AS (
    SELECT p_id AS oid
    UNION SELECT x.id FROM tache_evenement x WHERE x.tache_id = p_id
    UNION SELECT x.id FROM tache_action x WHERE x.tache_id = p_id
    UNION SELECT x.id FROM document x WHERE x.tache_id = p_id
  )
  SELECT j.id, j.survenu_le, j.acteur_id, j.adresse_ip, j.action, j.table_nom, j.objet_id, j.avant, j.apres,
         j.session_id
  FROM journal_audit j
  WHERE j.org_id = o AND j.objet_id IN (SELECT oid FROM objets)
    AND (p_avant IS NULL OR j.id < p_avant)
  ORDER BY j.id DESC
  LIMIT GREATEST(1, LEAST(COALESCE(p_limite, 50), 200));
END $$;

-- ---------- 4. La trace détaillée (interrupteur, 7 jours) ----------
-- Éteinte par défaut : une ligne par requête ne se garde pas en permanence. Allumée pour une enquête
-- (`TRACE_DETAILLEE=1`), elle dit tout ce qu'un compte a demandé, page par page.
CREATE TABLE journal_requete (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  org_id uuid, utilisateur_id uuid, session_id uuid,
  survenu_le timestamptz NOT NULL DEFAULT now(),
  methode text NOT NULL, chemin text NOT NULL, statut integer,
  duree_ms integer, adresse_ip text
);
CREATE INDEX ON journal_requete (org_id, id);
CREATE INDEX ON journal_requete (survenu_le);

CREATE FUNCTION tracer_requete(p_methode text, p_chemin text, p_statut integer, p_duree_ms integer)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = ugp, pg_temp AS $$
  INSERT INTO journal_requete (org_id, utilisateur_id, session_id, methode, chemin, statut, duree_ms, adresse_ip)
  VALUES (app_org(), app_user(), app_session(), p_methode, left(p_chemin, 300), p_statut,
          GREATEST(0, COALESCE(p_duree_ms, 0)), app_ip())
$$;

ALTER TABLE journal_requete ENABLE ROW LEVEL SECURITY;
ALTER TABLE journal_requete FORCE ROW LEVEL SECURITY;
REVOKE ALL ON journal_requete FROM PUBLIC, ugp_app;
GRANT SELECT ON journal_requete TO ugp_app;
CREATE POLICY lire ON journal_requete FOR SELECT USING (
  app_centrale() AND app_role() IN ('administrateur', 'decideur') AND org_id = app_org());

-- ---------- 5. Droits d'exécution ----------
GRANT EXECUTE ON FUNCTION ouvrir_contexte(uuid,text,uuid), app_ip(), app_session(),
  journaliser_lecture(text,uuid,jsonb), ouvrir_session(uuid,text,text,text),
  journaliser_refus(text,text,text,text), toucher_session(uuid,integer), fermer_session(uuid,integer,text),
  historique_projet(uuid,integer,bigint), historique_tache(uuid,integer,bigint),
  tracer_requete(text,text,integer,integer) TO ugp_app;

