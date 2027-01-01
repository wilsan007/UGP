# Suivi de reprise — UGP

Ce qui est fait, ce qui reste, et où le travail s'est arrêté. Le détail des lots est dans
[PLAN_IMPLEMENTATION.md](PLAN_IMPLEMENTATION.md) (§11).

**Pour reprendre :** ouvrir une session Claude dans ce dossier et écrire « continue ».
[CLAUDE.md](CLAUDE.md) lui fait lire ce fichier.

## En cours

**Mise en ligne du 01/01/2027** (demande du responsable du projet : « commiter et pousser et deployer ») : faite.
- [x] Commit `f5c0259` sur `main`, poussé ; 559 tests serveur, 588 tests d'interface, types, lint, construction, gitleaks
- [x] Sauvegarde de Supabase (schéma `ugp`) : `~/Sauvegardes/ugp/supabase-2027-01-01-avant-0018-0024.dump`, restaurée sur une base
  jetable (retirer les lignes `pg_attver`, propres à Supabase) ; migrations répétées sur cette copie avant l'original
- [x] `0018` à `0024` jouées sur Supabase : comptes de lignes inchangés (9 projets, 146 documents, 72 décaissements,
  2 286 lignes d'audit), chaîne d'audit intacte
- [x] Render (`ugp.onrender.com`, encore dans l'Ohio) : déploiement `dep-dcrt9v8jo6nc73bmmcrg` en service ; `/api/sante` répond
- [ ] **Changer les mots de passe de `backend/.env.supabase`** : ils se sont affichés en clair dans une session de Claude le 01/01 ;
  puis mettre à jour `DATABASE_URL` sur Render
- [ ] Vérifier à l'écran en ligne (connexion, tableau de bord, un projet)
- Les lignes « sur accord » ou « Non commité » plus bas sur `0018` à `0024` sont dépassées

**Historique par objet et journal des connexions** (01/01/2027, demande du responsable du projet) : « qui a fait
quoi et quand » pour chaque projet et chaque tâche, et journal de qui s'est connecté, quand, d'où, combien de
temps, et ce qu'il a fait. La base écrit déjà tout (`journal_audit`, chaîné) ; on l'expose sans le dupliquer.
- [x] Migration `0024_historique_connexions` (`sql/27_historique_connexions.sql`) : `journal_audit.session_id`,
      `app_session()`, `app_ip()`, `ouvrir_contexte` à trois paramètres (règle de `19_isolation` : entité et
      organisation actives), `empreinte_audit` compatible avec l'ancienne chaîne, `journaliser_lecture`,
      `session_utilisateur` + `v_session`, `journal_requete`, `historique_projet` / `historique_tache`
      (`SECURITY DEFINER`, bornées par `app_voit`)
- [x] Connexion : `ouvrir_session`, `journaliser_refus`, `toucher_session`, `fermer_session` ; middleware :
      session dans le contexte, comptage au plus une fois par 30 s
- [x] API : `/api/projets/<id>/historique`, `/api/taches/<id>/historique` (curseur `?avant=`),
      `/api/connexions`, `/api/connexions/<id>/requetes` ; lectures sensibles (exports, pièces, audit) journalisées
- [x] Interrupteur `TRACE_DETAILLEE` (toutes les requêtes, 7 jours) + commandes `purger_journaux`, `revoir_audit`
      (revue annuelle)
- [x] Interface : onglet « Historique » de la fiche projet, section « Historique » de la fiche tâche, écran
      « Connexions » de l'administration, libellés de champs
- [x] Tests serveur (14) et interface (3), `SECURITE.md`, `SUIVI.md` ; 554 tests serveur (hors
      `test_actions_financement.py`, autre session), 588 tests d'interface, types, lint, `verifier.sh` vert
- [x] **Essai réel** (base neuve, `migrate`, `amorcer`, `donnees_demo`, vrai `runserver`, vrais cookies) : parcours
      complet vert ; il a révélé **deux défauts**, corrigés et couverts par des tests —
      (1) un refus de connexion tenté depuis un navigateur **déjà connecté** était annulé par le `rollback` de sa
      propre requête (401) : le refus s'écrit maintenant **après** la transaction (`_ecrire_refus`) ;
      (2) la limite par compte (8/h) comptait aussi les `GET /api/connexion` (clé vide, partagée) : huit visites
      de la page de connexion bloquaient la connexion de **tout le monde** pendant une heure (`ParCompte` ne
      compte plus que les envois avec un courriel)
- [ ] Lancer `0024` sur `ugp-db` et en ligne (Supabase, Render) : sur accord seulement
- [ ] `revoir_audit` chaque année, et `purger_journaux` chaque nuit avec `clearsessions` (plan, §11)

**Vitesse** (01/01/2027, demande du responsable du projet) : mesurée sur base jetable (500 projets, 20 000 décaissements). **Non commité**
- [x] Erreur du tableau de bord : `0019` était dans le code sans être jouée sur `ugp-db` ; jouée par l'autre session, 14 comptes vérifiés
- [x] Migration `0020_vitesse` : deux index sur `decaissement`, `avancement_projet` sans conversion inutile. Tableau de bord 0,35-1,35 s → 0,16-0,23 s
- [x] Liste des projets 450-500 ms → 32-57 ms (on compte et on choisit la page sur `projet`, `liste.py`) ; export des décaissements 2 à 3 fois plus rapide
- [x] Interface : écrans chargés à la demande (`routes.tsx`), nginx compresse et met `/assets/` en cache : 817 ko → 182 ko au premier chargement
- [x] 144 réponses de l'API comparées avant/après : identiques (sauf `last_login`) ; 525 tests serveur (dont `test_vitesse.py`), 578 tests d'interface, types, lint
- [x] `0020` jouée sur `ugp-db`, données inchangées ; sauvegarde d'avant, restauration essayée : `~/Sauvegardes/ugp/ugp-db-2027-01-01-avant-0020.dump`
- [x] Tous les modules mesurés, passation (18a) et contrats (18b) compris, avec 5 000 tâches, 14 000 pièces et 60 000 lignes
  d'audit : pièces jointes 1 s → 30 ms, tableau de bord 2 s → 0,35-0,45 s, export des tâches 3 s → 0,5 s, alertes de nuit d'un
  ministère 508 → 7 requêtes ; créer, signer, noter : sous 25 ms. Cause principale : la compilation JIT de PostgreSQL, coupée (`settings.py`)
- [x] Migration `0021_vitesse_pieces` (trois index sur `document`), jouée sur `ugp-db`, données inchangées ; sauvegarde d'avant,
  restauration essayée : `~/Sauvegardes/ugp/ugp-db-2027-01-01-avant-0021.dump`. 245 réponses comparées : identiques (sauf `last_login`) ; 528 tests serveur
- [x] `ugp/sessions.py` : session prolongée en un aller-retour au lieu de trois ; gunicorn : 4 fils par processus (`GUNICORN_THREADS`)
- [ ] **Render est dans l'Ohio, Supabase en Irlande** : avec 90 ms simulés, une page prend 1,3 à 2,8 s ; avec 25 ms (Francfort), 0,4 à
  1,2 s. Service `ugp-francfort` créé (01/01) ; il attend les deux secrets du responsable : [BASCULE_FRANCFORT.md](BASCULE_FRANCFORT.md)
- Rust écarté : 85 à 98 % du temps des pages lentes était dans PostgreSQL
- [ ] En ligne (Supabase, Render), `0018` à `0021` : sur accord
- [ ] À la fusion de `correctifs-controle` (`0020_correctifs_controle`) et de `lot-18b-contrat` (`0019_contrat`) : remettre les migrations en une seule suite

**Lot 18b, le contrat** (01/01/2027, sur accord ; copie `.claude/worktrees/lot-18b-contrat`, branche `lot-18b-contrat`,
commit `73076be`, **migration `0019`**) : l'offre retenue devient un contrat, qui réserve le budget de son activité.
- [x] Base : `tiers`, `contrat` (brouillon, puis signé), `contrat_avenant`, `livrable`, `tranche`, `garantie` ; le
  contrat naît de l'offre retenue (montant et devise viennent d'elle), une offre retenue qui atteint le seuil après
  une procédure interne retourne à la commission, la somme des tranches ne dépasse jamais le contrat et l'égale à la
  signature, un avenant porte le montant total et ne descend pas sous les tranches, un livrable s'accepte après
  remise et l'acceptation ne se retire pas, `decaissement.tranche_id` borné (une tranche, un paiement)
- [x] `v_activite` : l'engagé d'une activité compte ce que réservent ses contrats signés, sans compter deux fois une
  tranche déjà en décaissement
- [x] API : `/api/tiers`, `/api/contrats` (liste, création, détail, signature), `…/avenants`, `…/livrables`,
  `…/tranches`, `…/garanties`, `/api/livrables/<id>`, `/api/tranches/<id>` ; écran d'audit et traductions
- [x] Tests serveur (7), `verifier.sh` vert (ruff compris), types et tests d'interface verts ; trois tests de
  `test_regles_decidees.py` échouent le 1er janvier (rapport du 4e trimestre de l'année en cours, pas commencé)
- [ ] Écran du contrat : onglet du projet, tranches, livrables, avenants
- [ ] 18c, paiement : décaissement né d'une tranche, facture en double refusée, prévisions par mois
- [ ] Fusion dans `main` après le multi-tenant : `0019` à faire dépendre de `0018` (relevé aussi par le contrôle)

**Contrôle des lots finis** (01/01/2027, demande du responsable du projet) : essais sur une copie et des bases jetables, code non modifié.
514 tests serveur sur 515 (l'échec vient de la copie, sans git), 577 tests d'interface ; paiements et créations simultanés justes ; tableau de bord 0,6 s
avec 500 projets et 20 000 décaissements. Corrigé le 01/01 sur accord, branche `correctifs-controle` (copie
`.claude/worktrees/correctifs-controle`), **migration `0021`**, commité, ni fusionné ni joué sur une base :
- [x] `convertir` ne lit que les taux de son organisation (profite aussi à `regle_contrat` du 18b)
- [x] Offres (18a) : toutes notées avant le choix, rien ne change après ; dates figées dès la première offre ; dates et devise contrôlées ;
  une offre et l'état d'une consultation ne se réécrivent plus en SQL direct
- [x] Un indicateur ne prend que la composante de son projet
- [x] Part sous le PTBA approuvé : laissé tel quel, le plan le prévoit (§7.2 quinquies) et le paiement reste bloqué (`CONTROLE_ALLOCATION`)
- [x] Suite serveur jouée sur la branche, puis sur une copie réunissant `main` en cours, 18b et correctifs
- [x] Règles tranchées par le responsable (01/01), même branche, **migration `0022`** (plan, §5 et §7.7). Sous 5 millions : point focal et unité de gestion
  (`gestionnaire` de la centrale) approuvent le classement, seule la meilleure note se retient. À partir de 5 millions : décision de la Commission nationale
  enregistrée, puis confirmée par une autre personne. Dans les deux cas : publication, 3 offres à temps au moins (`seuil_passation.offres_min`), sinon annulation motivée
- [x] Paiements, règles de TOMOTO : qui crée, modifie ou soumet ne signe ni ne paie ; pas de paiement avant la dernière signature ; convention active exigée, pas l'étape du projet
- [x] 516 tests serveur sur 519 (les trois du 1er janvier) ; 564 sur 566 sur une copie réunissant `main` en cours, 18b et cette branche
- [x] **Procédure d'appel d'offres complète** (01/01, demande du responsable), même branche, **migration `0023`**, commité, ni fusionné ni joué : TDR ou DAO, avis publié,
  offres avec leur fichier et procès-verbaux obligatoires ; achat découpé signalé, avec justificatif obligatoire ; chaque étape est une tâche du projet, confiée à un agent ;
  un paiement désigne son appel d'offres ou dit pourquoi il n'en relève pas. Écrans : onglet « Marchés » du projet, page d'un appel d'offres, tâches, équipe, décaissements
- [x] 532 tests serveur sur 535 (les trois du 1er janvier), 586 tests d'interface, types, lint, construction ; parcours réel sur base jetable (sombre, clair, 1280 et 375 px).
  Copie réunissant `main` en cours, 18b et cette branche : 590 tests d'interface ; serveur : tout passe une fois `test_contrat.py` adapté, sauf les clés du 18b (ligne suivante)
- [ ] À la fusion, une seule suite : … → `0021_vitesse_pieces` → `0019_contrat` (à renuméroter) → `0021_correctifs_controle` → `0022` → `0023`
- [ ] 18b, à la fusion : borner à l'organisation ses clés vers `utilisateur` (`test_tenants.py`) ; dans `test_contrat.py`, choisir une offre par `choisir()` de
  `test_passation.py` (trois offres, deux accords) ; garder les deux listes dans `messages.py`, `test_lot1.py`, `Audit.tsx`
- [ ] Avant de jouer `0021` en ligne : vérifier qu'aucun indicateur n'y porte sur la composante d'un autre projet (0 sur `ugp-db`)
- [ ] 18c : facture en double **bloquante**, comme `PIE-DOUBLON` de TOMOTO
- [ ] Découpage réparti sur plusieurs activités : pas détecté

**Multi-tenant étanche et tenant « PIP 2025 »** (01/01/2027, demande du responsable du projet) : un tenant = une ligne
`organisation` (la RLS par `org_id` existait déjà) ; plusieurs bailleurs par tenant et par projet. Migration `0018`. **Non commité**
- [x] Isolation : comptes et secrets du double facteur sous RLS, clés étrangères bornées à l'organisation, suspension
  d'un tenant, droits inutiles retirés au rôle du site ; nom du tenant affiché dans l'en-tête et « Mon compte »
- [x] Commandes `creer_organisation`, `suspendre_organisation` (rôle propriétaire, aucune route web), `charger_portefeuille`
- [x] Portefeuille : documents du tenant, conventions et flux annuels, `/api/portefeuille`, écran Financements > Dons du PIP
- [x] 515 tests serveur (dont `test_tenants.py`), 576 tests d'interface, types, lint, construction ; étapes de `verifier.sh`
  jouées (serveur réel compris) ; portefeuille vu sur base jetable (sombre, 1280 et 375 px)
- [x] Corrigé (01/01) : le tableau de bord d'un tenant avec portefeuille répondait « Une valeur saisie n'est pas valable »
  (pièces sans rattachement comptées dans `trois_temps.py`) ; test ajouté, lectures de l'API essayées avec les comptes PIP
- [x] `0017` et `0018` jouées sur `ugp-db` : données d'avant inchangées ; tenant créé et chargé (65 conventions, 12 bailleurs,
  2 documents) ; sauvegarde d'avant, restauration essayée : `~/Sauvegardes/ugp/ugp-db-2027-01-01-avant-0017-0018.dump`.
  Comptes `admin.pip@ugp.local`, `gestion.pip@ugp.local`
- [x] Sur `ugp-db` seulement (01/01, demande du responsable) : les 14 comptes ont le mot de passe de `admin@ugp.local` (empreinte
  copiée ; le clair n'est écrit nulle part). `backend/.tenant-pip2025.txt` ne sert plus. Empreintes d'avant :
  `~/Sauvegardes/ugp/empreintes-comptes-2027-01-01.json`. À ne pas faire en ligne : un seul mot de passe annule la séparation des signatures
- [x] Mots et tableaux communs à tous les tenants (01/01, demande du responsable) : le tableau de bord compte les dons du PIP dans
  ses cases (Accordé, Décaissé) et ses répartitions, tant que l'organisation n'a aucun don signé enregistré ; Reçu et En cours de
  paiement y sont « non renseignés ». Écran « Dons du PIP » : mêmes cases et anneaux, un pourcentage à chaque montant. Les prêts du
  fichier ne sont plus montrés (gardés en base). Reste à décaisser = accordé - décaissé ; part de chacun sur les barres
- [x] Colonnes Début, Fin, UGP en charge, Agence d'exécution et Décaissements cumulés (01/01, demande du responsable ; migration
  `0019_suivi_don`) : le fichier ne les donne pas, elles se saisissent (« Compléter » sur un don du PIP ; « UGP et agence d'exécution »
  sur un don signé). Le cumul corrige le reste à décaisser, et le tableau de bord sur « Tout l'historique » ; refusé au-dessus de l'accordé
  ou sous le décaissé du fichier. Tests serveur et 578 tests d'interface passés ; vu sur base jetable (sombre, 1440 et 375 px)
- [x] `0019_suivi_don` jouée sur `ugp-db` (données inchangées) ; sauvegarde d'avant, restauration essayée :
  `~/Sauvegardes/ugp/ugp-db-2027-01-01-avant-0019.dump`
- [ ] **Le lot 18b a aussi un `0019` (`0019_contrat`)** : à renuméroter après `0019_suivi_don` à la fusion
- [ ] Remplir ces colonnes pour les 45 dons du PIP : les documents ne donnent pas ces valeurs
- [ ] À vérifier à la source : ligne 54 du PIP (prêt « filière agro-alimentaires », 240 DJF) ; sous-total Éducation supérieur de
  408 756 000 DJF à ses lignes
- [ ] Conventions du PIP à transformer en dons et projets : il manque dates, ministère, responsable
- [ ] En ligne (Supabase, Render) : sur accord seulement

**Ministère de l'Eau → de l'Environnement** (30/12, demande du responsable du projet : le ministère de l'Eau n'existe
pas) : le domaine « Eau et assainissement » et les codes `P-EAU-*` restent. Comptes : `focal.env@demo.dj`, `resp.env@demo.dj`
- [x] Démonstration, tests (492 serveur, 573 interface) et base `ugp-db` ; sauvegarde d'avant :
  `~/Sauvegardes/ugp/ugp-db-2026-12-30-avant-environnement.dump`
- [x] En ligne (sur accord) : Supabase renommée (9 projets, 146 documents, 72 décaissements inchangés), code poussé sur
  `main` ; sauvegarde d'avant (restauration non essayée) : `~/Sauvegardes/ugp/supabase-2026-12-30-avant-environnement.dump`

**Pourcentages au tableau de bord** (30/12, demande du responsable du projet) : les anneaux paraissent sur toute
période, et trois taux s'ajoutent (avancement réel, plan de l'année exécuté, projets en alerte). Vu à l'écran sur base
jetable (1024 px, sombre) ; 492 tests serveur, 573 tests d'interface, types, lint, construction. Commité et poussé sur `main`

**Pourcentages sur le reçu** (30/12, demande du responsable du projet) : les anneaux « En cours de paiement » et
« Décaissé » se rapportent au montant reçu (celui du « Reçu » reste sur l'accordé) ; ils ne paraissent que sur « Tout
l'historique ». 573 tests d'interface, types, lint, construction. Commité et poussé sur `main`

**Mise en ligne et vue de l'administrateur** (30/12, demande du responsable du projet) : commit `4ae1134` poussé et
déployé sur Render (tableau de bord : vigilance, période ; lot 18a côté serveur).
- [x] L'administrateur voit dans « À faire » tout ce qui attend chacun, en lecture seule (plan, §10.2) ; 492 tests
  serveur, 573 tests d'interface, types, lint, construction
- [x] `0017` jouée sur Supabase : données inchangées (9 projets, 146 documents, 72 décaissements, 2 283 lignes
  d'audit) ; sauvegarde d'avant (restauration non essayée) : `~/Sauvegardes/ugp/supabase-2026-12-30-avant-0017.dump`
- [x] `0017` jouée sur `ugp-db` (01/01/2027, avec `0018`)
- [ ] Poser le seuil des marchés (5 000 000) sur les bases déjà amorcées : sans lui, aucune consultation ne se crée
- [ ] Vu à l'écran en ligne avec le compte administrateur

**Lot 18, 18a : la consultation (appel d'offres et offres reçues)** (30/12, sur accord ; migration `0017`, tables
`seuil_passation`, `consultation`, `offre`) : de l'activité approuvée au choix du mieux-disant.
- [x] Base : seuil daté (posé à l'amorçage : 5 000 000), la **procédure découle du seuil** — montant converti au taux
  de la date du TDR, taux absent : refus ; offre refusée avant la date limite ; offre en retard « hors délai » et non
  évaluée ; note financière au prorata de la moins chère ; note totale pondérée ; mieux-disant = meilleure note, un
  autre choix se motive ; un seul choix par consultation ; poids figés dès qu'une offre est enregistrée
- [x] API : `/api/consultations` (liste par projet, création), `/api/consultations/<id>` (détail et offres, dates et
  poids), `/api/consultations/<id>/offres`, `/api/offres/<id>` (note, choix)
- [x] Tests serveur (4) ; audit et catalogue des messages complétés
- [x] Écran de la consultation : fait sur la branche `correctifs-controle` (01/01)
- [ ] 18b, contrat : titulaires, contrat, avenants, garanties, livrables, tranches, budget réservé
- [ ] 18c, paiement : décaissement né d'une tranche, facture en double refusée, prévisions par mois
- [x] `0017` jouée sur `ugp-db` (01/01/2027)

**Déploiement Render raté** (30/12) : service `srv-dcqafbrrjlhs73fnijfg`, déploiement `dep-dcqakfg473hc73af0r8g`
- [x] Render connecté, journaux lus. Cause : **aucune variable d'environnement** sur le service (`SECRET_KEY` manque au démarrage)
- [x] Huit variables non secrètes posées sur Render (30/12, sur accord, sans déployer)
- [ ] `SECRET_KEY` et `DATABASE_URL` à saisir par le responsable
- [x] `0016` jouée sur Supabase (30/12, sur accord) : données inchangées (9 projets, 146 documents, 72 décaissements,
  2 283 lignes d'audit) ; sauvegarde d'avant (schéma `ugp`, restauration non essayée) :
  `~/Sauvegardes/ugp/supabase-2026-12-30-avant-0016.dump`
- [ ] Redéployer et vérifier `/api/sante`
- À régler ensuite : pas de disque (pièces jointes perdues à chaque déploiement), 512 Mo trop peu pour ClamAV

**Tableau de bord : onglets sans rechargement, case « reste » retirée, liste des KPI** (30/12, demande du responsable du projet)
- [x] Onglets : la page ne se rechargeait pas, elle remontait en haut ; corrigé (`resetScroll: false`, aussi sur
  les onglets des fiches et de l'administration), avec un test
- [x] Case « Reste à recevoir » retirée du tableau de bord et de `/api/tableau-de-bord` (la fiche d'un don la garde) ; plan §10.2
- [x] Vu à l'écran (base jetable, sombre, 375, 768, 1280 px) ; 475 tests serveur, 564 tests d'interface, types, lint, construction. **Non commité**
- [x] KPI proposés : [KPI_TABLEAU_DE_BORD.md](KPI_TABLEAU_DE_BORD.md)
- [x] KPI choisis et affichés (30/12, sur demande) : case « Engagé » et six points de vigilance ; libellés des cases : « En cours de paiement », « Décaissé », « du montant accordé » (les deux premiers aussi sur la fiche d'un don, la liste des dons et l'onglet Financements d'un projet)
  (`backend/ugp/vigilance.py`, `frontend/src/ecrans/tableau/Vigilance.tsx`) ; aucune migration ; le tableau de bord
  reste sous 15 requêtes ; 480 tests serveur, 572 tests d'interface, types, lint, construction ; vu sur base jetable
  (1280 px sombre, 375 px sombre et clair). **Non commité**
- [ ] La démonstration n'a aucun indicateur de résultat ni délai de paiement mesurable : ces deux points y sont vides

**Période des cases du tableau de bord** (30/12, demande du responsable du projet) : 5 ans par défaut, année de départ
ajustable jusqu'à tout l'historique ; on compte les mouvements de la période (choix du responsable)
- [x] API `?depuis=AAAA` sur `/api/tableau-de-bord` (sans paramètre : tout l'historique, comme le rapport imprimé)
- [x] Sélecteur « Période des montants » à l'écran, tests ; l'anneau ne reste que sur « Tout l'historique »
- [x] 573 tests d'interface, types, lint, construction ; vu sur base jetable (sombre, écran étroit). **Non commité**
- [ ] Tests serveur : 481 sur 482 sur une copie sans le travail « passation » d'une autre session ; à rejouer
  dans le dossier quand il est fini (là, tout échoue à la mise en place)

**Lot 17, reste : les indicateurs de résultats** (30/12, sur accord ; migration `0016`, tables `indicateur` et
`mesure`) : le départ est figé, la cible se révise par une ligne datée (jamais sur place), le mesuré s'entre avec la
mise à jour trimestrielle — et seule une mise à jour **validée** compte.
- [x] Base : `indicateur`, `mesure`, `v_indicateur` (cible en vigueur, dernière mesure validée), règles (départ figé,
  cible en ajout seul, mesure seulement sur une mise à jour brouillon ou rejetée), RLS, audit
- [x] API : `GET`/`POST /api/indicateurs`, `PATCH /api/indicateurs/<id>` (libellé, unité), `POST …/cibles` (ligne
  datée) ; la page d'un trimestre et la mise à jour portent `indicateurs` (départ, cible, mesure validée, valeur)
- [x] Interface : onglet « Résultats » de la fiche projet (liste, « Nouvel indicateur », « Réviser la cible ») ;
  saisie des valeurs dans le formulaire trimestriel
- [x] Tests serveur (4) ; 475 tests serveur, 572 tests d'interface, types, lint, construction ; CI verte (30/12)
- [x] Afficher les indicateurs dans la lecture d'une mise à jour (écran en lecture seule) : la valeur du trimestre,
      avec le repère départ / cible / dernière mesure validée
- [x] Tests d'interface : onglet Résultats (liste, ajout, révision de cible, lecteur en lecture seule) et mise à jour
      trimestrielle (saisie partie avec elle, valeur refusée si ce n'est pas un nombre, lecture)
- [x] `0016` jouée sur `ugp-db` (30/12) : données inchangées (8 projets, 86 documents, 1 827 lignes d'audit),
  `migrate --check` juste ; sauvegarde d'avant :
  `~/Sauvegardes/ugp/ugp-db-2026-12-30-avant-0016.dump`. Vérifié par requêtes : `/api/indicateurs` et
  `/api/rapports/modele` en 200

**Tableau dynamique des tâches : la tâche et ses actions** (30/12, demande du responsable du projet) : comme le
tableau dynamique de Compta, chaque ligne porte ses deux parties — la tâche, puis ses actions : les étapes du
circuit lues dans la tâche (ouverte, échangée, pièce déposée) et des actions libres, cochées une à une avec leur
poids, dont l'avancement découle. Migration `0015`, table `tache_action`.
- [x] Base : `tache_action` (RLS `app_suit`, audit, numéro et geste par déclencheur, refus sur tâche fermée) ; une
  action ne termine pas la tâche : seule sa pièce le fait
- [x] API : `circuit`, `actions` et `avancement` dans la lecture d'une tâche ; `GET`/`POST /api/taches/<id>/actions`,
  `PATCH` (cocher, poids, libellé) et `DELETE` d'une action
- [x] Interface : colonnes « Avancement » et « Actions » du tableau (circuit + cases à cocher), section Actions de
  la fiche (ajouter, cocher, retirer)
- [x] Tests (4 serveur, 5 interface), plan amendé (§7.2 ter)
- [x] `0015` jouée sur `ugp-db` (30/12) : données inchangées (8 projets, 86 documents, 70 décaissements, 1 827 lignes
  d'audit), `migrate --check` juste ; sauvegarde d'avant :
  `~/Sauvegardes/ugp/ugp-db-2026-12-30-avant-0015.dump`. Vérifié par requêtes : `/api/taches` et `/api/taches/bilan`
  en 200. Les 468 tests serveur et 562 tests d'interface passent
- [ ] Vu à l'écran : cocher une action dans le tableau, en ajouter une sur la fiche d'une tâche

**Tâches tirées du PTBA, agencées comme dans Compta** (30/12, demande du responsable du projet) : la gestion des
tâches reprend les activités du plan annuel d'un projet — une tâche par activité, dans l'ordre du PTBA — et les
montre en groupes dépliables, comme le tableau dynamique de Compta. Aucune migration : les tables sont là.
- [x] Serveur : `GET /api/taches/plan?projet=` (dernière version approuvée de chaque année, activité par activité,
  avec sa tâche ; les tâches du projet hors plan) et `POST /api/taches/ptba` (crée les tâches manquantes, sans doublon)
- [x] Interface : groupes dépliables par année (code, intitulé, responsable, échéance, état de la tâche ou
  « à reprendre »), bouton « Reprendre les activités du PTBA » dans le suivi d'un projet
- [x] Tests serveur (3 nouveaux) et interface (3 nouveaux), vérification complète : base, 463 tests serveur,
  557 tests d'interface, types, lint, construction
- [ ] Vu à l'écran sur la démonstration : reprendre le PTBA d'un projet et lire le plan groupé

**Documents protégés et tableau de bord en trois temps** (30/12, demande du responsable du projet, lot 14 ter ; copie de travail
`.claude/worktrees/documents`, branche `lot-14c-documents`, migration `0011` à la suite de `0010`) : codé, vérifié, commité et fusionné dans
`lot-14-dossiers` (30/12).
- [x] Une table par famille de documents (convention, bailleur, partenariat, PTBA, décaissement, TDR, DAO, projet), RLS propre
- [x] API : dépôt et lecture selon la famille, documents d'un projet avec ceux de ses financements
- [x] Besoin émis par un ministère ; part rendue par un projet clos (« réalloué »)
- [x] Tableau de bord : à venir, en cours, clos ; accès aux documents depuis chaque ligne
- [x] Tests (420 serveur, 526 interface), `verifier.sh`, construction ; vu sur base jetable, clair, sombre, 375 px ; plan amendé
- [x] `0011` jouée sur `ugp-db` (30/12) : les 86 documents sont rangés, données inchangées ; sauvegarde d'avant, restauration essayée :
  `~/Sauvegardes/ugp/ugp-db-2026-12-30-avant-0011.dump`. Démonstration non rechargée : ni TDR, ni DAO, ni projet clos
- [ ] Donner un ministère aux 4 besoins déjà saisis (ils sont « nationaux », invisibles des ministères)

**Indicateurs calculés sur les activités planifiées** (29/12, demande du responsable du projet ; session distincte
de celle du lot 14, migration `0008`) : l'avancement était saisi à la main et la démonstration calait la dépense dessus.
- [x] Règles : avancement = activités pondérées par leur importance × part de la convention programmée ; dépense à part
- [x] Migration `0008_avancement` : `composante` (avancée du lot 17), importance et composante d'une activité, vues
- [x] Serveur : API des composantes, PTBA, mises à jour (avancement global calculé), feu, exports, démonstration
- [x] Interface : fiche projet, composantes, PTBA, mise à jour, tableau de bord
- [x] Tests, vérification à l'écran, plan amendé (§4, §7.4, §7.5, §10.2, lot 17)
- [x] **Par ligne d'activité** (30/12, méthode de TOMOTO) : quantité et unité prévues au PTBA, cumul fait saisi au trimestre,
  % calculé par la base, dépense attendue par ligne, alerte « Payé plus que réalisé » par ligne (le projet = la somme)
- [x] `0008` jouée sur `ugp-db` et démonstration rechargée (30/12) : 8 projets, 70 décaissements ; compte administrateur, mots de
  passe et journal d'audit gardés. Sauvegarde d'avant : `~/Sauvegardes/ugp/ugp-db-2026-12-30-avant-0008.dump`

**Suivi des tâches, repris de Compta** (29/12, lot 14 bis ; copie de travail `.claude/worktrees/suivi-taches`, branche
`lot-14b-suivi-taches`, migration `0009`) : fait, commité là-bas. S'y ajoutent, commités aussi (30/12) : le parcours
d'un projet financé sur sources et les douze étapes du dossier avec dates limites (migration `0010`).
- [x] Fusionné dans `lot-14-dossiers` (30/12) : `0009` suit `0008`. `0009` et `0010` jouées sur `ugp-db` (30/12), données inchangées ;
  sauvegarde d'avant : `~/Sauvegardes/ugp/ugp-db-2026-12-30-avant-0009.dump`. La démonstration n'a pas été rechargée : aucune tâche

**Lot 15, conditions de l'accord et mise en place du projet** (30/12 ; copie `.claude/worktrees/suivi-taches`, branche
`lot-14b-suivi-taches`, **migration `0013`**, car `0011` et `0012` sont prises) : codé, vérifié et commité là-bas ;
  puis avis sur le PTBA (comité, bailleur, 15 novembre), **migration `0014`**, codé, vérifié et commité.
  **Fusionné dans `main`** le 30/12 ; `0013` dépend désormais de `0012`.

**Personnel, charge, tâches et vues** (30/12, demande du responsable du projet) : [ANALYSE_PERSONNEL_TACHES.md](ANALYSE_PERSONNEL_TACHES.md).
- [x] Comparer UGP, Compta, TOMOTO et Wadashaqayn ; liste des éléments à reprendre, aucun code
- [x] Accord du responsable (30/12) ; plan amendé : lots 21 (personnel, charge) et 22 (vues), valeurs par défaut au §15
- [ ] Étape 1 (agents, équipe, assignation) : à lancer sur accord (fusion de `0008` à `0010` faite)

**Circuit de l'activité au paiement** (30/12, demande du responsable du projet) : [ANALYSE_CIRCUIT_DECAISSEMENT.md](ANALYSE_CIRCUIT_DECAISSEMENT.md).
- [x] Lire la partie financière de TOMOTO, la comparer au circuit réel (TDR, seuil de 5 millions FDJ, offres, contrat, tranches)
- [x] Plan amendé : §1, §4, §7.2, §7.6, §7.7 (nouveau), lots 16 et 18, §15. Aucun code
- [x] Tranché (30/12) : l'avis du bailleur sur un paiement vient avant la signature du financement extérieur
- [ ] Confirmer le reste du §7 de l'analyse (valeurs par défaut en place)
- [x] **Lot 16, avis du bailleur** (30/12 ; copie `.claude/worktrees/avis-bailleur`, branche `lot-16-avis-bailleur`,
  migration `0012`, car `0011` est prise par `lot-14c-documents`) : codé, vérifié et commité là-bas. 415 tests serveur,
  533 tests d'interface, construction ; vu sur base jetable (accord enregistré, règle d'un don, paiement direct, 375 px)
- [x] Fusionné dans `main` (30/12) : `0012` dépend de `0011`, la gestion centrale dépose la réponse du bailleur dans la
  famille « projet » (`non_objection`) ; chaîne des migrations en ligne : `0011` → `0012` → `0013` → `0014`
- [x] `0012` à `0014` jouées sur `ugp-db` (30/12) : données inchangées (8 projets, 86 documents, 70 décaissements, 1 827
  lignes d'audit), `migrate --check` juste ; sauvegarde d'avant :
  `~/Sauvegardes/ugp/ugp-db-2026-12-30-avant-0012.dump`
- [x] Tableau dynamique réparé (30/12) : il répondait « Une erreur est survenue côté serveur » parce que le code fusionné
  lit `projet_don.avis_ptba` (0014), `projet.reprise_motif` (0013) et `avis_bailleur` (0012), absents de la base de
  développement. Vérifié par requêtes : `/api/projets`, `/api/notifications` en 200
- [ ] Coder le lot 18 : sur accord, après le lot 16

**Élargissement au cycle complet d'un financement** (requête → ratification → unité de gestion → marchés →
co-validation du bailleur) : [ANALYSE_CYCLE_FINANCEMENT.md](ANALYSE_CYCLE_FINANCEMENT.md).
- [x] Comparer UGP, TOMOTO et compta (29/12)
- [x] Prêts tranchés (29/12) : suivis jusqu'à l'entrée en vigueur, exécution réservée aux dons
- [x] Plan amendé : §1, §4, §5, §6.3, §7.1, §7.2 bis, §7.6, §8, §10.2, §11 (lots 14 à 20), §15
- [ ] Confirmer les valeurs par défaut du §15 (ordre Conseil/Parlement, co-validateur, marchés)
- [x] **Lot 14, dossier de financement** (29/12) : migration `0007_dossiers.py`, API `/dossiers`,
  écran Financements (`/dons/dossiers`), alerte de 30 jours, tableau de bord, import, démonstration
- [x] Migration `0007` jouée sur `ugp-db` (29/12) : les 6 dons gardent leur état et leur montant
- [ ] **Lots 16 à 20** : non commencés, à lancer sur accord

La **vague 2** est faite : import Excel/CSV, puis filtres de colonne. Les graphiques sont
**écartés par le plan** (§10.2, « Pas de camembert ») — voir « Ce qui reste à faire ».

### Vague 1 des emprunts à TOMOTO et compta (le fond repris, la forme UGP gardée)

- [x] Contrôle du fichier avant envoi — `shared/fichier/controle.ts` (compta `fileSecurity`)
- [x] Tests de feuille de style : contraste des jetons, conteneur défilant (TOMOTO `tokens.test.ts`)
- [x] Jours et bornes de période en heure locale — `shared/dates.ts` (compta `dateRange`, `dayMath`)
- [ ] Onglet « Rôles et droits », lecture seule (TOMOTO `AccesPage`) — **reporté**, voir plus bas
- [x] Explication du total converti : taux appliqués, devises sans taux (compta `ExplainAmount`)

### Vague 2 des emprunts à TOMOTO et compta

- [x] Import Excel/CSV des donateurs, des dons et des projets (compta `ImportPage`, `importConfig`) —
  `backend/ugp/imports.py`, `backend/ugp/vues/imports.py`, `frontend/src/shared/tableur/`
- [x] Filtres de colonne (TOMOTO `shared/liste/Filtre.tsx`) : `filtre.<colonne>` dans l'adresse, la
  demande et le classeur — `backend/ugp/liste.py` (`filtrer_colonnes`), listes fermées des dons
  (état, devise), projets (étape, état) et donateurs (type, actif), `shared/liste/Grille.tsx`
- [ ] Graphiques du tableau de bord (TOMOTO `features/tableaux-modules/Graphique.tsx`) — **écarté** :
  le plan §10.2 prescrit des barres horizontales « avec valeurs » et ajoute « Pas de camembert » ;
  les trois répartitions les ont déjà (`Barres`). Rien n'est fait sans amender le plan d'abord.

### Tableau de bord refondu (29/12, non commité)

- [x] Selon le guide `ui_ux_pro_max` (copié dans `SchoolPro.2`), barre du bas inchangée : en-tête en
  panneau, « À faire » en tuiles cliquables avec compteur, chiffres avec l'accordé mis en avant, fiches
  de projet bordées selon le feu avec barres de progression, puces aux couleurs des écrans. Vu à
  375 px et 1280 px, clair et sombre (compte point focal, base jetable). `axe` non rejoué.

### Code à usage unique désactivé, en local (29/12) et sur Render (30/12)

Demandé par le responsable du projet : **ne pas le remettre avant sa demande**, y compris lors d'une mise en production.

- [ ] **À remettre seulement sur sa demande** :
  - Render (service `UGP`, https://ugp.onrender.com) : ôter la variable `DOUBLE_FACTEUR=0`, puis redéployer ;
  - local : retirer `DOUBLE_FACTEUR=0` des configurations de `.claude/launch.json` (non commité), relancer le serveur.
  - Le défaut du code, Fly et `backend/.env` n'ont pas été touchés.

- [x] **Lot 14 bis, suivi des tâches** (29/12, branche `lot-14b-suivi-taches`, copie `.claude/worktrees/suivi-taches`) :
  repris de Compta, une tâche n'est faite qu'avec son document déposé ; migration `0009_suivi_taches.py`, API `/taches`
- [x] Parcours réel d'un projet financé, sur sources officielles : [PARCOURS_PROJET_FINANCE.md](PARCOURS_PROJET_FINANCE.md) (29/12) ;
  « va-et-vient » devient « échanges »
- [x] Corrections 1 et 2 de son §5 (30/12) : douze étapes, dates limites, report, alertes ; migration `0010_dossier_etapes.py`
- [x] Corrections 3 et 4 = **lot 15** (30/12, branche `lot-14b-suivi-taches`) : conditions de l'accord, unité de gestion, compte,
  exécution bloquée tant que le projet n'est pas en place ; migration `0013_mise_en_place.py`, onglets « Conditions » et « Mise en place ».
  `lot-14c-documents` est fusionnée ici (30/12) : `0011` → `0013` → `0014`. Reste `lot-16-avis-bailleur` (`0012`) : à sa fusion, l'insérer
  entre `0011` et `0013`, puis essayer un paiement direct avec une condition « premier versement » ouverte.
  Écrans réunis pas encore revus au navigateur
- [x] **Correction 5, PTBA** (30/12, même branche, migration `0014_avis_ptba.py`) : don signé réparti avant l'entrée en vigueur, adoption par
  le comité, avis du bailleur, alerte du 15 novembre (plan, §7.2 quinquies).
- [ ] Corrections 6 à 8 (marchés, missions, clôture) : à lancer sur accord

## Où le travail s'est arrêté

<!-- etat:debut -->
Dernier changement relevé le 01/01/2027 à 19:38.

- Branche : `main`
- Dernier commit : `f5c0259` du 01/01 19:26, Multi-tenant et tenant PIP 2025, vitesse, codes, financements, historique et connexions (migrations 0018 à 0024)
- Fichiers non commités : 1
- Dernière migration : `0024_historique_connexions.py`
- Fichiers de tests : 44 serveur, 44 interface

Rien en attente : tout est commité.
<!-- etat:fin -->

Ce bloc est réécrit par `sh scripts/etat.sh`, que les hooks de `.claude/settings.json` lancent quand une
réponse de Claude se termine, est interrompue ou échoue. Ne pas le modifier à la main.

## Ce qui est fait

| Lot | Contenu | Serveur | Écran |
|---|---|---|---|
| 0 | Installation, base Docker, fichier d'intégration continue | commité | sans objet |
| 1 | Socle : modèles, listes, `amorcer`, `donnees_demo` | commité | sans objet |
| 2 | Comptes, réinitialisation, codes de secours, audit | commité | page « Mon compte » |
| 3 | Connexion, double facteur, navigation | sans objet | commité |
| 4 | Dons, donateurs, avenants, versements, obligations | commité | commité |
| 5 | Pièces jointes, projets, répartitions, jalons, feu | commité | commité |
| 6 | PTBA, révisions, totaux, export | commité | commité |
| 7 | Décaissements, signatures, dérogations, bordereau | commité | commité |
| 8 | Mises à jour trimestrielles, alertes, cloche | commité | commité |
| 9 | Besoins de financement, taux de change | commité | commité |
| 10 | Tableau de bord, « À faire », rapport imprimé, exports | commité | commité |
| 11 | Durcissement, [SECURITE.md](SECURITE.md), `infra/nginx.conf` | commité | preuves à compléter |
| 14 | Dossier de financement, prêts et dons, jusqu'à l'entrée en vigueur | commité | commité |
| 15 | Conditions de l'accord, équipe et compte du projet, mise en place, avis sur le PTBA | commité | commité |
| 16 | Accord du bailleur avant la signature de la centrale et le paiement, paiement direct | commité | commité |

**Traçabilité (01/01/2027) :** historique par projet et par tâche (`/api/projets/<id>/historique`,
`/api/taches/<id>/historique`, lus dans le journal d'audit — jamais recopiés — et bornés au périmètre du lecteur),
journal des connexions (`session_utilisateur`, écran « Connexions » : compte, début, durée, adresse, appareil,
nombre de requêtes, tentatives refusées), session retenue par chaque écriture d'audit, lectures sensibles
(exports, pièces, audit) écrites dans la même chaîne, trace détaillée éteinte par défaut (`TRACE_DETAILLEE`).
Migration `0024_historique_connexions`. Vérifié : 554 tests serveur et 588 tests d'interface, `typecheck`, `lint`,
`verifier.sh` vert. Non commité. Au dernier contrôle, deux tests d'interface échouent pour une autre raison que
cette tâche — chantier en cours de l'autre session (`PanneauRedimensionnable.tsx` : texte non traduit ; liste des
dossiers refaite).

**`main` rattrape tout** (30/12) : `main` avancée sur `lot-14-dossiers`, puis reçoit `lot-14b-suivi-taches` et
`lot-16-avis-bailleur`. Douze fichiers se sont opposés, tous résolus en gardant les deux apports : les deux champs
de rattachement d'une pièce (`ptba_id`, `avis_id`), les types de documents des deux lots, le dépôt d'une pièce
(avis sur le PTBA, réponse du bailleur, famille), le tableau de bord (nouvelles demandes de signature, et deux
lectures des activités réunies en une), les traductions et le journal d'audit. Vérifié après fusion : base, 460 tests
serveur, 548 tests d'interface, types, lint, construction.

**Dépôt et intégration continue** (30/12) : aucun remote n'existait ; dépôt GitHub `wilsan007/UGP` créé, `origin`
ajouté, les six branches poussées (`main`, `travail-apres-lot-11`, `lot-14-dossiers` et les trois copies de travail).
`.github/workflows/ci.yml` s'exécute à chaque poussée : base (SQL), noyau Django, interface (types, lint, tests,
construction) et secrets (gitleaks) — **vert sur les six branches** (30/12).
- [x] Dépôt **public** : les minutes Actions des dépôts privés du compte sont bloquées (paiement en échec ou plafond
  atteint) et aucun travail ne démarre. gitleaks passé sur les 58 commits avant l'ouverture : aucun secret
- [ ] Facturation GitHub à régler si le dépôt doit redevenir privé : la CI s'arrêterait de nouveau

Fait après le lot 11, commité le 29/12 :

- audit complet, puis correction des 4 défauts graves et des autres (chiffres, dates, saisies,
  connexion, exports), avec tests (`test_graves.py`, `test_audit_suite.py`) ;
- audit avec avant/après et noms, étape de circuit supprimable (`test_audit_circuit.py`) ;
- règles tranchées : PTBA sous l'engagé, projet clos, dérogation figée, double paiement en 409,
  date d'opération jamais future (`test_regles_decidees.py`, plan §7.2) ;
- migrations `0003` à `0006`, jouées sur la base de développement ;
- écran Administration : les sept écrans du plan existent ;
- recette du §13 jouée, puis quatre écarts corrigés (`test_ecarts_recette.py`) ;
- vague 1 des emprunts à TOMOTO et compta, la forme UGP gardée : contrôle des fichiers joints avant
  l'envoi (`shared/fichier/`), tests de feuille de style (contraste des jetons, conteneur
  défilant), jours et bornes de période en heure locale (`shared/dates.ts`), taux appliqués et
  devises sans taux dans `/api/tableau-de-bord` et dans « Montants » ;
- vague 2 : **import Excel/CSV** des donateurs, des dons et des projets — modèle à remplir, contrôle
  sans écriture, import tout ou rien (`backend/ugp/imports.py`, `backend/ugp/vues/imports.py`,
  `frontend/src/shared/tableur/`), bouton « Importer » sur Dons, Projets et Donateurs ; puis
  **filtres de colonne** (`filtre.<colonne>` dans l'adresse, la demande et le classeur) : état et
  devise des dons, étape et état des projets, type et actif des donateurs
  (`backend/ugp/liste.py::filtrer_colonnes`, `shared/liste/Grille.tsx`, 6 tests serveur, 4 tests
  d'interface).

Commité le 29/12 après les filtres : interface (finition, thème, tableau de bord), image et réglages
Fly.io (`Dockerfile`, `fly.toml`, `infra/fly/`), base Supabase, interrupteur `DOUBLE_FACTEUR`,
ventilation des PTBA de démonstration (`backend/ugp/ventilation.py`).

**Avancement calculé (29/12) :** l'avancement d'un projet vient de toutes les activités des PTBA
approuvés, selon leur importance, rapportées à la convention ; la dépense est une mesure à part ; les composantes
(avancées du lot 17) relient convention et PTBA. Fonction `avancement_projet`, plan §7.4 et §7.5. Vérifié : 371 tests
serveur, 506 tests d'interface, `verifier.sh`, construction ; 508 projets lus en 0,22 s. Vu au navigateur en sombre
sur base jetable (tableau de bord, fiche, composantes, PTBA, mise à jour ; fiche à 375 px). Non vus : le thème
clair, la saisie d'un trimestre et l'ajout d'une composante, joués par les tests seulement.

**Fusion de `0008` à `0010` (30/12) :** 401 tests serveur, 521 tests d'interface, `verifier.sh`, `typecheck`, `lint` et construction verts.
Écrans réunis non revus au navigateur.

**Calcul par ligne (30/12) :** dans la même migration `0008`. Seuils d'alerte inchangés (30 % payés, 25 points),
appliqués à chaque activité. Une révision du PTBA relit la quantité faite avec le nouvel objectif. Vérifié : 378 tests
serveur, 509 tests d'interface, `verifier.sh`, construction ; saisie d'un trimestre jouée au navigateur, sombre, clair et 375 px.

**Lot 14 vérifié (29/12) :** 353 tests serveur (en deux moitiés), 504 tests d'interface, `typecheck`, `lint`
et construction verts. Vu au navigateur sur base jetable : liste, fiche, tableau de bord, clair ; liste en
sombre et fiche à 375 px ; signature jouée à l'écran, don créé et activation refusée avant l'entrée en vigueur.
Les étapes 5 à 8 ne sont jouées que par les tests.

**Vérifications précédentes (29/12, 22:45) :** `backend/verifier.sh` vert (328 tests), 490 tests
d'interface, `typecheck`, `lint` et `build` verts ; somme des PTBA de démonstration égale à
l'allocation pour les 8 projets (essai ponctuel, aucun test ne le garde). La CI GitHub n'a jamais tourné.

## Ce qui reste à faire, dans l'ordre

### 0. Ce qui a été reporté de la vague 1
- [ ] **Onglet « Rôles et droits »** (TOMOTO `AccesPage`). Une matrice écrite à la main mentirait :
      le plan §5 laisse « Référentiels, taux, besoins » sans le décideur, alors que `BESOINS`
      (`backend/ugp/vues/referentiels.py`) l'autorise ; et les règles fines (qui signe, qui paie,
      qui annule) vivent dans les vues, pas dans les classes de permission. Il faut d'abord
      déclarer les droits une seule fois côté serveur, **par action**, puis les rendre à l'écran.
- [ ] **Graphiques du tableau de bord** (TOMOTO `Graphique.tsx`). Le plan §10.2 dit : « Répartition
      par donateur, ministère, domaine : barres horizontales triées, avec valeurs. Pas de
      camembert. » Les trois répartitions les ont déjà. **À trancher avant tout code** : garder le
      plan, ou l'amender (par exemple des barres verticales pour l'exécution des PTBA) — c'est une
      décision de l'administration, pas du développeur.

### 1. Mettre le travail à l'abri
- [x] Commiter le travail restant (29/12).
- [ ] `backend/0` : fichier parasite de 53 octets, laissé hors du commit, à supprimer.
- [ ] Créer un dépôt distant, pousser et faire tourner la CI une première fois (aucun `remote` aujourd'hui).

### 2. Terminer le durcissement (lot 11)
- [ ] Mettre à jour `SECURITE.md`, qui dit encore l'interface non prouvée (CSP, `axe`, clavier, 375 px).
- [ ] Essayer la CSP avec l'interface construite, servie par nginx.
- [ ] Faire relire par une personne qui n'a pas écrit le code (§11.2).
- [ ] Remesurer le tableau de bord avec `donnees_charge` (moins d'une seconde) : le serveur a changé depuis la mesure.
- [x] Rejouer `gitleaks`, `pip-audit` et `npm audit` (29/12, rien à signaler).

### 3. Mise en production (lot 12, §12 du plan)
- [ ] **Vérifier l'état de Fly.io** : le README annonce https://ugp.fly.dev, mais le nom n'existait pas
      dans le DNS le 29/12 à 22:45 (`flyctl` non connecté, cause inconnue).
- [ ] **Avant de rouvrir l'adresse** : rétablir le double facteur si `DOUBLE_FACTEUR=0` est encore posé
      (README, « Double facteur suspendu »).
- [ ] Décider du lieu d'hébergement et de la durée d'archivage (à faire avant le reste du lot).
- [ ] Images et composition de production : nginx, gunicorn, base sur réseau interne, conteneur sans `root`.
- [ ] Sauvegarde chiffrée chaque nuit, copiée sur un autre site.
- [ ] Tâches de nuit : sauvegarde, `verifier_audit` avec envoi de l'empreinte hors serveur,
      `clearsessions`, `purger_fichiers`, `alertes`.
- [ ] Surveillance et alertes.
- [ ] Essayer une vraie analyse ClamAV (remplacée par un espion dans les tests).
- [ ] **Critère de fin :** une restauration complète sur une machine vide, chronométrée et notée.

### 4. Recette (lot 13, §13 du plan)
- [ ] Automatiser les 16 scénarios avec Playwright (aucun test de bout en bout aujourd'hui).
- [x] Les jouer une première fois au navigateur (29/12, Claude ; le 15 est partiel).
- [ ] Les jouer avec de vrais agents et des données fictives.

### Petits manques connus
- Pas de bouton pour désactiver un domaine.
- Une preuve est jointe au projet, pas à un trimestre (demanderait une migration).
- Une annulation de décaissement apparaît sans date dans l'historique.
- Le clic sur une ligne « À faire » n'a pas été essayé dans un navigateur.
- `plan/sql` garde l'ancien défaut de signature : il est en lecture seule, la migration `0003` le corrige.

### À confirmer avec l'administration
Les questions du §15 du plan (signataires, devise, taux, langues, valeur des signatures…) ont une
valeur par défaut en place et ne bloquent rien avant le lot 12.

## Repères pour reprendre

```bash
cd backend && UGP_ROLE=proprietaire uv run python manage.py migrate
```

```bash
./backend/verifier.sh
```

```bash
cd frontend && npm run typecheck && npm run lint && npm test && npm run build
```

- Port 8000 pris par un autre projet (TOMOTO) : voir le [README](README.md) pour le port 8001.
- Ne pas modifier `plan/`. Ne rien pousser ni déployer sans accord.
- N'arrêter aucun conteneur ni programme qu'on n'a pas lancé ; `ugp-db` est la base de développement.
