# Suivi de reprise — UGP

Ce qui est fait, ce qui reste, et où le travail s'est arrêté. Le détail des lots est dans
[PLAN_IMPLEMENTATION.md](PLAN_IMPLEMENTATION.md) (§11).

**Pour reprendre :** ouvrir une session Claude dans ce dossier et écrire « continue ».
[CLAUDE.md](CLAUDE.md) lui fait lire ce fichier.

## En cours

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
- [ ] `0017` pas jouée sur `ugp-db`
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
- [ ] Écran de la consultation : onglet du projet, appels d'offres, offres, choix
- [ ] 18b, contrat : titulaires, contrat, avenants, garanties, livrables, tranches, budget réservé
- [ ] 18c, paiement : décaissement né d'une tranche, facture en double refusée, prévisions par mois
- [ ] `0017` à jouer sur `ugp-db` : sauvegarde d'abord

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
Dernier changement relevé le 30/12/2026 à 23:14.

- Branche : `main`
- Dernier commit : `0aeb2e4` du 30/12 18:12, Tableau de bord : pourcentages sur toute période et trois taux (avancement, plan de l'année, alertes)
- Fichiers non commités : 11
- Dernière migration : `0017_passation.py`
- Fichiers de tests : 39 serveur, 42 interface

Derniers fichiers touchés (là où le travail en était) :

- 30/12 23:14 `frontend/src/ecrans/administration/administration.test.tsx`
- 30/12 23:11 `frontend/src/ecrans/ptba/ptba.test.tsx`
- 30/12 23:11 `frontend/src/ecrans/projets/projets.test.tsx`
- 30/12 23:11 `frontend/src/ecrans/decaissements/decaissements.test.tsx`
- 30/12 23:11 `frontend/src/test/projets.ts`
- 30/12 23:11 `frontend/src/test/tableau.ts`
- 30/12 23:11 `frontend/src/test/ptba.ts`
- 30/12 23:11 `frontend/src/test/decaissements.ts`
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
