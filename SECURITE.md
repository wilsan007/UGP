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

## En-têtes de production

Posés par `infra/nginx.conf` (§11) : `Content-Security-Policy`, `X-Frame-Options: DENY`,
`Permissions-Policy`, `Strict-Transport-Security`, `Referrer-Policy`, `X-Content-Type-Options`.
Django les double quand il le peut : `XFrameOptionsMiddleware`, `SECURE_CONTENT_TYPE_NOSNIFF`,
`SECURE_REFERRER_POLICY`, `SECURE_HSTS_SECONDS`, `SECURE_HSTS_PRELOAD`.

Vérifié : `manage.py check --deploy --database default` sous `DEBUG=0` ne signale rien.

## Limites connues (plan, §6.6)

- Qui possède le mot de passe de `ugp_owner` ou du serveur peut tout modifier, audit compris :
  copier chaque nuit la dernière empreinte d'audit **hors du serveur** (lot 12).
- La table `utilisateur` n'a pas de RLS (il faut la lire avant la connexion) : un déclencheur protège
  ses écritures, les écrans la lisent par `v_utilisateur`.
- Le changement de mot de passe n'est pas dans l'audit en base : il est dans le journal technique.
- Les secrets du double facteur sont en clair en base : la sauvegarde doit être chiffrée.
- La signature est une trace d'approbation interne, pas une signature électronique qualifiée.

## Ce qui n'est pas encore prouvé ici

- **L'interface** (lot 3 et écrans des lots 4 à 10) : CSP, `axe-core`, clavier, 375 px.
- **La relecture par une autre personne** (§11.2) : elle reste à faire.
- **`gitleaks` localement** : le job de CI n'est pas rejoué sur cette machine.
