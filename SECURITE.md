# Durcissement — preuves (plan, §11)

Chaque ligne du tableau du §11 a sa preuve. Les tests cités sont dans `backend/tests/` et tournent à
chaque `./backend/verifier.sh`. Pour rejouer une preuve seul :

```bash
cd backend
UGP_ROLE=proprietaire uv run pytest -q tests/test_lot11.py
```

| Menace | Parade | Preuve |
|---|---|---|
| Lire les données d'un autre ministère | RLS | `test_lot11.py::test_un_autre_ministere_recoit_404` (7 adresses, chaque fois 200 pour l'Eau et 404 pour la Santé), `::test_une_autre_organisation_reçoit_404`, `::test_ecrire_chez_l_autre_est_refuse` ; les 27 tables et 5 vues sont relues sous `ugp_app` par `test_lot1.py::test_chaque_modele_se_lit_sous_ugp_app` |
| Injection SQL | requêtes paramétrées, tris fermés | `test_lot11.py::test_aucune_requete_sql_n_est_composee_en_texte` (aucun `f"…"`, `%` ni `.format()` dans un `execute` ; seul `psycopg.sql.Identifier` sert à nommer une table), `::test_un_tri_hors_liste_fermee_donne_422` (11 listes) |
| Vol de session | cookies `HttpOnly`, `Secure`, `SameSite`, 30 minutes | `test_lot11.py::test_les_reglages_de_session_sont_ceux_du_plan` ; `check --deploy` sous `DEBUG=0` : « System check identified no issues » |
| Requête forgée | jeton CSRF, y compris à la connexion | `test_noyau.py::test_connexion_exige_le_jeton_csrf` |
| Script injecté | React, aucun `dangerouslySetInnerHTML`, CSP | `test_lot11.py::test_un_texte_piege_revient_comme_du_texte` (la charge revient en JSON, jamais en HTML) ; en-tête CSP dans `infra/nginx.conf`. Côté interface : à refaire au lot 3 |
| Essais de mot de passe | limites, double facteur | `test_noyau.py::test_tentatives_limitees_par_compte`, `test_lot2.py::test_la_limite_compte_aussi_les_connexions_reussies`, `test_noyau.py::test_double_facteur_exige_puis_active` |
| Fichier piégé | §8.3 | `test_lot5.py::test_faux_pdf_refuse`, `::test_fichier_trop_gros_refuse`, `::test_le_nom_d_origine_ne_sort_pas_du_dossier`, `::test_purger_fichiers_efface_les_orphelins_de_plus_de_24_h` |
| Double paiement | verrous, états | `test_lot7.py::test_double_clic_sur_paye` ; et en base : `plan/sql/verifier.sh` (deux demandes simultanées, une seule passe) |
| Fraude interne | séparation des tâches, audit | `test_lot7.py::test_le_createur_ne_signe_pas`, `::test_signature_dans_le_desordre_est_refusee`, `test_lot6.py::test_le_preparateur_ne_peut_pas_approuver`, `test_lot2.py::test_l_audit_est_lisible_par_l_administrateur_et_le_decideur`, `::test_la_chaine_d_audit_est_intacte` |
| Secret publié | `gitleaks`, `.env` ignoré | `test_lot11.py::test_aucun_fichier_env_n_est_versionne` ; job `secrets` de `.github/workflows/ci.yml` |
| Dépendance vulnérable | `uvx pip-audit`, `npm audit`, chaque semaine | job `dependances` de `.github/workflows/ci.yml` (cron du lundi) |

## Traçabilité : qui a fait quoi, qui s'est connecté

Le journal d'audit est écrit **par la base** (déclencheurs `auditer()`, chaîne d'empreintes SHA-256) : ce qui
suit ne le duplique pas, il le rend lisible et le relie aux connexions. Migration `0024_historique_connexions`
(`sql/27_historique_connexions.sql`).

| Menace | Parade | Preuve |
|---|---|---|
| Relire l'historique d'un projet hors de son ministère | `historique_projet` / `historique_tache` sont `SECURITY DEFINER` mais vérifient `app_voit` avant de lire le journal ; hors périmètre : 404 | `test_historique.py::test_l_historique_est_borne_au_perimetre_du_lecteur`, `::test_l_historique_d_une_tache_suit_ses_echanges` |
| « Ce n'est pas moi » | chaque écriture d'audit porte l'auteur **relu en base**, l'instant, l'adresse et la session (`journal_audit.session_id`, entré dans l'empreinte) | `test_historique.py::test_chaque_ecriture_d_audit_retient_sa_session`, `::test_l_historique_d_un_projet_dit_qui_a_fait_quoi_et_quand` |
| Session qui ne laisse aucune trace | `session_utilisateur` : connexion, dernière activité, fin, adresse, appareil, nombre de requêtes ; la durée s'arrête à la déconnexion (ou à la dernière activité) | `test_historique.py::test_le_journal_des_connexions_dit_qui_quand_d_ou`, `::test_la_deconnexion_ferme_la_session` |
| Lire les connexions hors de la centrale | RLS : `administrateur` et `decideur` de la centrale seulement ; DRF `AUDIT` | `test_historique.py::test_le_journal_des_connexions_est_reserve_a_la_centrale` |
| Tentatives de mot de passe sans trace | chaque refus (identifiants, code requis, code refusé) s'écrit dans `session_utilisateur` (`resultat = 'refusee'`) | `test_historique.py::test_une_tentative_refusee_est_notee_sans_le_courriel` |
| Courriel ou clé de session recopiés en clair | seules les empreintes SHA-256 sont gardées ; le mot de passe et le code ne sont jamais écrits | `test_historique.py::test_une_tentative_refusee_est_notee_sans_le_courriel` |
| Export ou pièce lus sans laisser de trace | `journaliser_lecture` écrit `action = 'SELECT'` dans le même journal, dans la même chaîne | `test_historique.py::test_une_lecture_sensible_s_ecrit_dans_la_chaine` |
| Journal des sessions modifiable par le site | `ugp_app` n'a que `SELECT` ; les écritures passent par `ouvrir_session`, `journaliser_refus`, `toucher_session`, `fermer_session`, `tracer_requete` (`SECURITY DEFINER`, bornées par `app_org()`) | droits révoqués dans la migration ; `test_tenants.py::test_toute_table_d_organisation_est_sous_rls_forcee` |
| Requêtes tracées en permanence (volume, vie privée) | éteint par défaut ; `TRACE_DETAILLEE=1` l'allume pour une enquête, 7 jours au plus | `test_historique.py::test_la_trace_detaille_s_allume_a_la_demande` |
| La page de connexion bloquée pour tout le monde par la limite par compte | la limite par compte (8/h) ne compte que les envois **avec** un courriel ; le jeton CSRF (`GET /api/connexion`) n'est borné que par l'adresse (30/min) | `test_lot2.py::test_la_page_de_connexion_reste_joignable_apres_huit_visites` |

Rétention : le journal d'audit ne s'efface pas ; `purger_journaux` efface `journal_requete` au-delà de 7 jours
et `session_utilisateur` au-delà de 12 mois. `revoir_audit` (revue annuelle) vérifie la chaîne de chaque
organisation, compte écritures, lectures sensibles, connexions et refus, et affiche la dernière empreinte à
copier hors du serveur (lot 12).

## En-têtes de production

Posés par `infra/nginx.conf` (§11) : `Content-Security-Policy`, `X-Frame-Options: DENY`,
`Permissions-Policy`, `Strict-Transport-Security`, `Referrer-Policy`, `X-Content-Type-Options`.
Django les double quand il le peut : `XFrameOptionsMiddleware`, `SECURE_CONTENT_TYPE_NOSNIFF`,
`SECURE_REFERRER_POLICY`, `SECURE_HSTS_SECONDS`, `SECURE_HSTS_PRELOAD`.

Vérifié : `manage.py check --deploy --database default` sous `DEBUG=0` ne signale rien.

## Limites connues (plan, §6.6)

- Qui possède le mot de passe de `ugp_owner` ou du serveur peut tout modifier, audit compris :
  copier chaque nuit la dernière empreinte d'audit **hors du serveur** (lot 12).
- La table `utilisateur` et les seconds facteurs sont sous RLS depuis la migration `0018` : dès qu'un contexte est ouvert,
  ceux des autres organisations disparaissent. Avant la connexion, sans contexte, ils restent lisibles du rôle du site
  (il faut lire le compte pour vérifier son mot de passe). Étanchéité prouvée par `test_tenants.py`, table par table.
- Les pièces jointes de toutes les organisations sont dans un même dossier, sous leur UUID : la ligne en base décide qui
  lit. Ni les fichiers ni la base ne sont chiffrés avec une clé propre à chaque organisation.
- Le changement de mot de passe n'est pas dans l'audit en base : il est dans le journal technique.
- Les secrets du double facteur sont en clair en base : la sauvegarde doit être chiffrée.
- La signature est une trace d'approbation interne, pas une signature électronique qualifiée.
- **Connexions et trace détaillée** (`session_utilisateur`, `journal_requete`) ne sont pas chaînées par empreinte :
  seul le journal d'audit l'est. Un `ugp_owner` peut donc les effacer sans que `verifier_audit` le voie — mais
  chaque écriture d'audit renvoie à sa session (`session_id`), qui elle est dans la chaîne.
- **Adresse IP et appareil** sont des données personnelles : ils ne se lisent qu'en centrale
  (`administrateur`, `decideur`), et `purger_journaux` efface les sessions au-delà de 12 mois. La durée de
  conservation reste à confirmer avec le responsable.
- Les tentatives sur un **courriel inconnu** (`org_id` nul) ne portent qu'une empreinte de courriel et une
  adresse ; elles se lisent par l'administrateur ou le décideur de n'importe quelle organisation.

## Ce qui n'est pas encore prouvé ici

- **L'interface** (lot 3 et écrans des lots 4 à 10) : CSP, `axe-core`, clavier, 375 px.
- **La relecture par une autre personne** (§11.2) : elle reste à faire.
- **`gitleaks` localement** : le job de CI n'est pas rejoué sur cette machine.
