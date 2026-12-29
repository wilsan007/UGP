# Suivi de reprise — UGP

Ce qui est fait, ce qui reste, et où le travail s'est arrêté. Le détail des lots est dans
[PLAN_IMPLEMENTATION.md](PLAN_IMPLEMENTATION.md) (§11).

**Pour reprendre :** ouvrir une session Claude dans ce dossier et écrire « continue ».
[CLAUDE.md](CLAUDE.md) lui fait lire ce fichier.

## En cours

Rien. La **vague 2** est faite : import Excel/CSV, puis filtres de colonne. Les graphiques sont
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

## Où le travail s'est arrêté

<!-- etat:debut -->
Dernier changement relevé le 29/12/2026 à 22:45.

- Branche : `main`
- Dernier commit : `2a3ed69` du 29/12 22:39, PTBA : ventilation TOMOTO (total conservé au pas de la devise), plan annuel à 5 activités réparties sur l'année, somme des années = allocation du projet
- Fichiers non commités : 87
- Dernière migration : `0006_regles_decidees.py`
- Fichiers de tests : 27 serveur, 38 interface

Derniers fichiers touchés (là où le travail en était) :

- 29/12 22:19 `backend/ugp/vues/exports.py`
- 29/12 22:19 `backend/ugp/vues/dons.py`
- 29/12 22:17 `frontend/src/ecrans/dons/dons.test.tsx`
- 29/12 22:17 `frontend/src/shared/liste/recherche.test.ts`
- 29/12 22:16 `backend/tests/test_filtres.py`
- 29/12 22:15 `backend/ugp/vues/projets.py`
- 29/12 22:15 `backend/ugp/liste.py`
- 29/12 22:14 `frontend/src/ecrans/dons/Donateurs.tsx`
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

**Dernières vérifications (29/12, 22:45) :** `backend/verifier.sh` vert (328 tests), 490 tests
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
