# Suivi des dons : plan de réalisation

Pour un développeur junior ou un agent. Suivez les lots dans l'ordre. Chaque lot dit quoi faire, quoi tester et quand il est fini.

**Le plus délicat est déjà écrit et testé.** Ne le réécrivez pas, copiez-le :

| Dossier | Contenu | Vérifier |
|---|---|---|
| [plan/sql](plan/sql/) | Rôles, 27 tables, RLS, règles métier, audit, tests | `plan/sql/verifier.sh` |
| [plan/noyau](plan/noyau/) | Projet Django : connexion, double facteur, contexte RLS, erreurs, premier écran d'API, tests | `plan/noyau/verifier.sh` |

Les deux scripts créent une base jetable dans Docker et la suppriment. Le reste (autres points d'API, écrans, déploiement) est décrit ici mais n'est pas encore écrit.

**Sommaire** : [1 But](#1-but-et-périmètre) · [2 Règles absolues](#2-règles-à-ne-jamais-enfreindre) · [3 Choix techniques](#3-choix-techniques) · [4 Données](#4-modèle-de-données) · [5 Rôles](#5-rôles-et-droits) · [6 Sécurité de la base](#6-sécurité-de-la-base-rls) · [7 Règles métier](#7-règles-métier) · [8 API](#8-api) · [9 Tests](#9-tests) · [10 Écrans](#10-écrans) · [11 Lots](#11-lots-de-travail) · [12 Production](#12-production) · [13 Recette](#13-recette-finale) · [14 Agent](#14-consignes-pour-un-agent) · [15 À confirmer](#15-à-confirmer-avec-ladministration)

---

## 1. But et périmètre

Une administration centrale (Affaires étrangères ou Finances) suit chaque **financement extérieur** depuis la requête adressée au bailleur, puis les **dons** reçus et les projets qu'ils financent, menés en interne ou par d'autres ministères. Elle doit savoir :

1. combien a été accordé, reçu, dépensé, et ce qu'il reste à recevoir ;
2. où en est chaque projet ;
3. si chaque décaissement respecte le PTBA et la convention, avec les signatures ;
4. quels domaines manquent de financement ;
5. où en est chaque dossier de financement, chez qui il attend et depuis quand.

**Sept écrans** : Tableau de bord, Financements (dossiers et dons), Projets, PTBA, Décaissements, Besoins de financement, Administration.

**Amendé le 29/12/2026** ([analyse](ANALYSE_CYCLE_FINANCEMENT.md)). Entrent dans le périmètre, dans les limites des lots 14 à 20 : le dossier de financement avant le don, l'accord du bailleur sur un décaissement, l'équipe et le compte d'un projet, ses composantes et résultats, le suivi des marchés et des conventions de partenariat, le suivi des demandes de fonds.

**Amendé le 30/12/2026** ([personnel et tâches](ANALYSE_PERSONNEL_TACHES.md), [circuit de paiement](ANALYSE_CIRCUIT_DECAISSEMENT.md)). Entrent aussi : le TDR, l'appel d'offres, les offres reçues, le contrat avec ses livrables et ses tranches (lots 16 et 18), le personnel, sa charge et les vues des tâches (lots 21 et 22). Restent dehors : paie, soldes de congés, messagerie, minuteur.

**Prêts : suivis jusqu'à l'entrée en vigueur seulement** (requête, étude, négociation, signature, ratification). Un prêt ne crée ni don, ni allocation, ni PTBA, ni décaissement, et n'entre dans aucun total des dons.

**Hors périmètre, à refuser même si cela semble utile** : exécution et remboursement des prêts, comptabilité, journaux, rapprochement bancaire, fiscalité, décomptes de travaux. Une tranche de contrat se paie par un décaissement ordinaire, avec ses contrôles et ses signatures.

### Glossaire

| Mot | Sens |
|---|---|
| Don | Somme accordée par un donateur, avec une convention. |
| Dossier | Demande de financement, prêt ou don, de la requête à l'entrée en vigueur. |
| Entrée en vigueur | Date à partir de laquelle la convention produit ses effets, une fois ratifiée si la loi l'exige. |
| Accord du bailleur | Avis de non-objection : sa réponse écrite, exigée avant de payer ou de signer un marché. |
| DAO | Dossier d'appel d'offres. |
| TDR | Termes de référence : ce qu'on attend d'un achat ou d'une prestation, écrit avant l'appel d'offres. |
| Mieux-disant | Offre la mieux notée, technique et prix ensemble. Pas forcément la moins chère. |
| Titulaire | Fournisseur, consultant ou bénéficiaire qui a signé le contrat. |
| Tranche | Part du contrat payée quand ses livrables sont acceptés. |
| Avenant | Document qui change le montant ou la date de fin d'un don signé. |
| Versement | Argent envoyé par le donateur. Il peut être prévu ou reçu. |
| Allocation | Part d'un don réservée à un projet. |
| Entité | L'administration centrale, un ministère ou une agence. |
| Composante | Part de la convention consacrée à un grand volet du projet. Les PTBA s'en déduisent. |
| Importance | Poids d'une activité dans l'avancement, de 1 à 10, sans rapport avec son budget. |
| Avancement | Travail fait, compté sur les activités. À ne pas confondre avec la dépense, comptée en argent. |
| PTBA | Plan de travail et budget annuel : un par projet et par année. |
| Engagé | Décaissement en cours de signature ou signé, pas encore payé. |
| Dérogation | Autorisation motivée de passer outre un contrôle précis. |
| RLS | *Row Level Security* : PostgreSQL filtre lui-même les lignes que chacun peut voir. |

---

## 2. Règles à ne jamais enfreindre

1. **Un montant n'est jamais un `float` ni un `number` JavaScript.** `NUMERIC` en base, `Decimal` en Python, texte dans le JSON, `decimal.js` à l'écran.
2. **On n'additionne jamais deux devises** sans taux de change. Taux absent : afficher « taux manquant », jamais zéro.
3. **Le serveur web se connecte avec `ugp_app`**, jamais avec `ugp_owner` ni `postgres`.
4. **On ne désactive jamais la RLS**, même « pour tester ».
5. **On n'écrit pas de filtre `org_id` ou `entite_id` à la main** dans une vue. Si une ligne interdite apparaît, la politique est fausse : corrigez-la. Seule exception : la table `utilisateur`, lue par la vue `v_utilisateur`.
6. **On ne supprime rien.** On annule, on clôt ou on désactive. Seule exception : une ligne d'un PTBA en brouillon.
7. **Une règle vraie en base n'est pas recopiée** en Python ou en TypeScript. L'écran peut griser un bouton ; la base décide.
8. **Aucun secret dans le dépôt**, aucune donnée réelle dans les tests ou les captures.
9. **Un test échoue avant le correctif, puis passe.** On n'affaiblit jamais un test pour le rendre vert.
10. **Une migration déjà jouée en production ne change plus.** On en ajoute une autre.
11. **Aucun texte affiché en dur** dans un composant : tout passe par le fichier de traduction.

---

## 3. Choix techniques

| Sujet | Choix | Raison |
|---|---|---|
| Base | PostgreSQL 16 | RLS, déclencheurs, vues qui subissent la RLS |
| Serveur | Python 3.12, Django 5.2 LTS, DRF | Même base que TOMOTO, dont les écrans sont repris |
| Interface | React 19, Vite, TypeScript, TanStack Router et Query | Même base que TOMOTO et CHU |
| Design | « Azure Bloom » (SchoolPro, repris dans CHU) | Demandé |
| Double facteur | `django-otp` | Bibliothèque connue, rien à inventer |
| Cache des tentatives | Table PostgreSQL | Évite un service de plus |
| PDF | Page d'impression et « Enregistrer en PDF » | Aucune dépendance |
| Tâche de nuit | `cron` et une commande Django | Suffisant pour une alerte par jour |

**Pourquoi les règles sont dans la base.** Une vue oubliée, un script ou un import passerait à côté d'une règle écrite en Python. Personne ne passe à côté d'un déclencheur.

### Arborescence cible

```
UGP/
├── PLAN_IMPLEMENTATION.md
├── plan/                    référence testée, ne pas modifier après le lot 1
├── backend/                 copie de plan/noyau
│   ├── config/              réglages, adresses
│   ├── ugp/
│   │   ├── contexte.py  acces.py  erreurs.py  messages.py  controles.py
│   │   ├── models.py        tous en managed = False
│   │   ├── vues/            un fichier par écran
│   │   ├── management/commands/
│   │   └── migrations/sql/
│   └── tests/
├── frontend/src/
│   ├── app/                 cadre, dock, routes
│   ├── shared/              repris de TOMOTO
│   ├── styles/              repris de CHU
│   └── ecrans/              un dossier par écran
└── infra/                   docker-compose, nginx, sauvegarde
```

### Fichiers à reprendre

Sources, **en lecture seule** :

- `TOMOTO` = `/Users/awalehosman/Projects/TOMOTO/.claude/worktrees/audit-corrections/frontend/src`
- `CHU` = `/Users/awalehosman/Projects/CHU DJIBOUTI/CHU-DJIBOUTI`. La copie locale est en retard : lisez toujours `origin/main`.

| Source | Destination | À faire |
|---|---|---|
| TOMOTO `shared/api/client.ts`, `erreurs.ts`, `telecharger.ts` | `shared/api/` | Mettre `BASE = "/api"`. Retirer le hors-ligne (`repli`, `surServeurInjoignable`). |
| TOMOTO `shared/money/montant.ts` et son test | `shared/money/` | Tel quel |
| TOMOTO `shared/liste/` et ses tests | `shared/liste/` | Tel quel |
| TOMOTO `shared/formulaire/`, `gabarits/`, `ui/` et leurs tests | `shared/` | Retirer les textes comptables |
| TOMOTO `shared/session/` | `shared/session/` | Réécrire `types.ts` et `droits.ts` d'après `/api/moi` |
| TOMOTO `app/Dock.tsx`, `dock.css`, `MiseEnPage.tsx`, `PagesSpeciales.tsx` | `app/` | Sept tuiles, sans sous-modules |
| CHU `packages/design-system/tokens.css`, `fonts.css`, `fonts/` | `styles/` | Tel quel |
| CHU `apps/portal/src/styles/base.css`, `components.css` | `styles/` | Retirer les règles médicales |
| CHU `apps/portal/src/icons.tsx`, `theme.ts` | `shared/ui/` | Garder les icônes utiles |

Copier un fichier de CHU (les guillemets sont obligatoires sous zsh) :

```bash
git -C "/Users/awalehosman/Projects/CHU DJIBOUTI/CHU-DJIBOUTI" show 'origin/main:packages/design-system/tokens.css' > frontend/src/styles/tokens.css
```

**À ne pas reprendre :** le noyau Python de TOMOTO (lié à la comptabilité ; `plan/noyau` le remplace), la signature électronique de `compta` (simple texte, sans valeur de preuve), `shared/horsligne`.

---

## 4. Modèle de données

Le détail exact est dans [01_tables.sql](plan/sql/01_tables.sql). Lisez-le en entier avant de commencer.

```
organisation ─ entite ─ utilisateur
donateur ─ don ─┬─ don_avenant, don_obligation, versement
                └─ projet_don ─ projet ─┬─ jalon
                                        ├─ ptba ─ ptba_activite ─ decaissement ─┬─ signature
                                        └─ rapport ─ rapport_activite           ├─ derogation
domaine ─ besoin                                                                └─ document
```

| Table | Rôle | À savoir |
|---|---|---|
| `don` | Un don | Figé dès qu'il est actif : on passe par un avenant. |
| `don_avenant` | Nouvelle valeur du don | Porte le montant **total** et la date de fin, pas la différence. |
| `versement` | Prévu puis reçu | Un reçu ne se réécrit pas. Erreur : ligne `regularisation` négative et motivée. |
| `projet_don` | Allocation | Un don vers plusieurs projets ; un projet avec plusieurs dons. 0 = retirée. |
| `ptba` | Une version du plan annuel | Une seule version approuvée par projet et par an. |
| `ptba_activite` | Une ligne du PTBA | `cle` reste **identique** d'une version à l'autre : c'est elle qui relie les dépenses. Quantité et unité prévues facultatives (« 20 forages »). |
| `rapport` | Mise à jour trimestrielle | Seul un rapport **validé** compte dans les chiffres. |
| `circuit_etape` | Signataires dans l'ordre | De 1 à 6 étapes. |
| `decaissement_etape` | Copie du circuit | Changer le circuit ne touche pas les demandes en cours. |
| `journal_audit` | Qui a fait quoi | Rempli par la base, personne ne peut y écrire. |

**Tables ajoutées par les lots 14 à 20** (migrations nouvelles ; `plan/sql` ne change pas) :

| Table | Lot | À savoir |
|---|---|---|
| `dossier` | 14 | `nature` prêt ou don. Un dossier de don donne au plus **un** don. |
| `dossier_evenement` | 14 | Étapes et échanges, en ajout seul. L'étape courante s'en déduit. |
| `projet_membre`, `compte_projet` | 15 | L'équipe et le comité, avec leur fonction ; le compte, quatre derniers caractères seulement. Les conditions sont des `tache`. |
| `avis_bailleur` | 16 | Demande et réponse, sur un TDR, un choix, un contrat, un avenant ou un décaissement. Décidé, il est figé : après un refus, on redemande. Migration `0012` : sur un décaissement seulement ; les autres objets viennent avec le lot 18. |
| `composante` | 17, **avancée au 29/12/2026** | Découpe la part d'un don dans un projet (migration `0008`). Montant 0 : retirée. |
| `indicateur`, `mesure` | 17 | Une cible se révise par une ligne datée, jamais sur place. |
| `seuil_passation`, `tiers` | 18 | Seuil daté, jamais codé en dur ; liste des titulaires. |
| `ptba_avis` | 16 | Adoption par le comité ou avis d'un bailleur sur une version du PTBA. Ajout seul, avec son document. |
| `consultation`, `consultation_etape`, `offre` | 18 | Une par achat, liée à une activité du PTBA par sa `cle`. Étapes en ajout seul. |
| `contrat`, `contrat_avenant`, `livrable`, `tranche` | 18 | Le contrat réserve le budget. `decaissement.tranche_id` : une tranche, un paiement. |
| `agent`, `tache_agent`, `absence` | 21 | Personnel sans salaire ni numéro social ; un compte est facultatif. |
| `convention_partenariat` | 19 | Circuit propre, distinct de celui des décaissements. |
| `demande_fonds` | 20 | Une demande rejetée se reprend par une nouvelle, liée à l'ancienne. |
| `document_convention`, `document_bailleur`, `document_partenariat`, `document_ptba`, `document_tdr`, `document_dao`, `document_decaissement`, `document_projet` | 14 ter | Une table par famille, avec sa propre RLS (§6.3). `document` reste le registre des fichiers : la base y calcule la famille d'après le type et le rattachement, et range la pièce elle-même. |
| `besoin.entite_id`, `projet_don.montant_rendu` | 14 ter | Le ministère qui exprime le besoin (vide : besoin national). Ce qu'un projet clos ou annulé a rendu à un don, compté par la base. |

Trois vues donnent les totaux : `v_don`, `v_activite`, `v_projet`. `v_domaine` donne les besoins. **Lisez les totaux dans ces vues ; ne les recalculez pas.**

**Pourquoi `entite_id` est répété** dans chaque table d'un projet : la RLS filtre sans jointure. Une clé étrangère composite garantit qu'il correspond toujours au projet, et le propage si le projet change de ministère.

### Pièges de Django avec ce modèle

- Les modèles sont en `managed = False`. `manage.py inspectdb <table>` donne un brouillon, à corriger :
  - les clés composites y sont **fausses** (`to_field='projet_id'`) : remplacez ces `ForeignKey` par de simples `UUIDField` (`projet_id`, `don_id`, …) ;
  - les montants des vues y sont en `(10, 5)` : mettez `max_digits=20, decimal_places=2` ;
  - la clé `id` d'une vue doit avoir `primary_key=True`.
- Django envoie **toutes** les colonnes du modèle. Ne déclarez pas celles que la base remplit (`cree_le`), et donnez aux autres le même défaut que le SQL (`statut="brouillon"`).
- Les déclencheurs changent des colonnes (`numero`, `cree_par`, `empreinte`). Après un `save()`, faites `refresh_from_db()` avant de répondre.
- `id = UUIDField(primary_key=True, default=uuid4)` : utilisez `save(force_insert=True)` pour créer.
- Pour une transition, écrivez `save(update_fields=["statut"])`. Sinon Django renvoie toutes les colonnes et la base peut refuser.

---

## 5. Rôles et droits

| Rôle | Entité | En bref |
|---|---|---|
| `administrateur` | Centrale | Comptes, circuit, audit |
| `gestionnaire` | Centrale | Dons, projets, 2ᵉ signature, paiement, validation des rapports |
| `decideur` | Centrale | Approuve PTBA et dérogations, dernière signature |
| `responsable_entite` | Ministère | Saisit et signe pour son ministère |
| `point_focal` | Ministère | Saisit |
| `lecteur` | Les deux | Lit |

| Action | admin | gestionnaire | décideur | responsable | point focal | lecteur |
|---|:-:|:-:|:-:|:-:|:-:|:-:|
| Voir tous les projets | ✔ | ✔ | ✔ | les siens | les siens | selon son entité |
| Gérer comptes et circuit | ✔ | | | | | |
| Dons, versements, avenants, projets, allocations | | ✔ | | | | |
| Composantes d'un projet | | ✔ | | lit les siennes | lit les siennes | selon son entité |
| Référentiels, taux, besoins | ✔ | ✔ | | | | |
| Dossiers de financement et leurs étapes | | ✔ | | lit les siens | lit les siens | selon son entité |
| Enregistrer la réponse du bailleur | | ✔ | | | | |
| Préparer et soumettre un PTBA | | interne | | ✔ | ✔ | |
| Approuver ou rejeter un PTBA | | | ✔ | | | |
| Noter l'adoption d'un PTBA par le comité | | ✔ | | ✔ | ✔ | |
| Noter l'avis du bailleur sur un PTBA | | ✔ | | | | |
| Remplir la mise à jour trimestrielle | | interne | | ✔ | ✔ | |
| Valider la mise à jour | | ✔ | ✔ | | | |
| Créer et soumettre un décaissement | | interne | | ✔ | ✔ | |
| Signer | | étape 2 | étape 3 | étape 1 | | |
| Accorder une dérogation | | | ✔ | | | |
| Marquer payé | | ✔ | | | | |
| Annuler un paiement | | | ✔ | | | |
| Lire l'audit | ✔ | | ✔ | | | |

« interne » : seulement pour un projet mené par la centrale elle-même.

**La base est un peu plus large que ce tableau** : elle laisse les trois rôles de la centrale écrire dans les dons et les projets. L'API doit donc appliquer le tableau avec `@permission_classes([roles("gestionnaire", centrale=True)])`. Écrivez un test par case interdite.

**Projet interne et circuit.** L'étape 1 du circuit fourni attend un `responsable_entite` du même ministère. Pour un projet mené par la centrale, créez un compte `responsable_entite` rattaché à la centrale.

**Séparation des tâches, garantie par la base :** le créateur d'une demande ne la signe pas et ne la marque pas payée ; une personne signe une seule fois ; celui qui prépare un PTBA ne l'approuve pas ; celui qui demande une dérogation ne l'accorde pas.

---

## 6. Sécurité de la base (RLS)

### 6.1 Deux rôles PostgreSQL

| Rôle | Sert à | RLS |
|---|---|---|
| `ugp_owner` | Migrations, amorçage, tests | La contourne |
| `ugp_app` | Toutes les requêtes du site | La subit |

`manage.py check --database default` refuse un autre rôle que `ugp_app`. Le serveur doit lancer cette commande **avant** de démarrer.

### 6.2 Le contexte d'une requête

```
1. SessionMiddleware + AuthenticationMiddleware : qui est connecté ?
2. ContexteMiddleware ouvre une transaction
3. SELECT ouvrir_contexte(utilisateur, ip)   ← la base relit organisation, entité et rôle
4. écriture ? SELECT verrou_ecriture()
5. la vue s'exécute ; la RLS filtre tout
6. réponse ≥ 400 → tout est annulé ; sinon validé
7. fin de transaction → le contexte disparaît
```

Sans contexte, `app_org()` vaut `NULL` et **aucune ligne** ne sort. Le défaut est la fermeture.

Les réglages sont locaux à la transaction. C'est ce qui permet de réutiliser une connexion sans fuite d'un utilisateur à l'autre. Ne remplacez jamais `set_config(…, true)` par `false`.

### 6.3 Qui voit quoi

| Données | Centrale | Ministère |
|---|---|---|
| Projets et tout ce qui en dépend | Tous | Les siens |
| Dons, avenants, versements | Tous | Ceux qui financent un de ses projets |
| Allocations d'un don partagé | Toutes | La sienne seulement |
| Besoins de financement | Tous | Ceux qu'il a exprimés |
| Dossiers de financement | Tous | Ceux où il est le ministère demandeur |
| Audit | Administrateur, décideur | Non |

Un ministère voit donc le montant total d'un don partagé, mais pas les autres projets financés. Pour un ministère, `alloue`, `engage` et `paye` de `v_don` portent **sur ses projets**. L'écran doit l'écrire : « Votre part ».

**Documents, par famille** (lot 14 ter). Une pièce se lit si, et seulement si, sa ligne se lit dans la table de sa famille ; elle se dépose si cette table l'accepte.

| Famille | Contenu | Lecture | Dépôt |
|---|---|---|---|
| `convention` | Convention, avenant, texte officiel, avis juridique, entrée en vigueur | Centrale ; ministère demandeur ou financé | Gestionnaire central |
| `bailleur` | Requête, évaluation, approbation, correspondance, rapport au bailleur | Centrale ; ministère demandeur, ou financé par le don | Gestionnaire central |
| `partenariat` | Convention d'un projet avec un partenaire | Centrale ; ministère du projet | Responsable du ministère, ou gestionnaire pour un projet interne ; pas le point focal |
| `ptba`, `projet` | Plan annuel signé ; preuves et rapports | Centrale ; ministère du projet | Saisie du ministère |
| `decaissement` | Facture, PV de réception, et toute pièce jointe à une demande | Centrale ; ministère du projet | Saisie du ministère |
| `tdr`, `dao` | Termes de référence, dossier d'appel d'offres | Comme `projet`, **sauf le rôle `lecteur`** | Saisie du ministère |

### 6.4 Accès simultanés

- Deux demandes sur le même don passent l'une après l'autre (`FOR UPDATE` sur le don). `plan/sql/verifier.sh` lance deux demandes en parallèle et vérifie qu'une seule passe.
- `verrou_ecriture()` limite à une écriture à la fois par organisation. C'est volontaire : l'audit est une chaîne, et cela évite les interblocages. Conséquence : **aucun traitement long dans une requête d'écriture** (pas d'envoi de courriel, pas d'appel externe).

### 6.5 Ajouter une table plus tard

1. `org_id` obligatoire ; `projet_id` + `entite_id` si elle dépend d'un projet, avec la clé étrangère composite et `ON UPDATE CASCADE`.
2. `ENABLE` **et** `FORCE ROW LEVEL SECURITY`.
3. Politiques séparées pour lire, créer, modifier.
4. `REVOKE ALL`, puis accorder le strict nécessaire. Jamais `DELETE` sans raison écrite.
5. Déclencheur `zz_audit`.
6. Une vue : `WITH (security_invoker=true)`, sinon elle contourne la RLS.
7. Une fonction `SECURITY DEFINER` : `SET search_path = ugp, pg_temp`, et elle ne rend jamais à un ministère un chiffre des autres.
8. Un test d'isolation. Le test 8 de [04_tests.sql](plan/sql/04_tests.sql) échoue si la RLS est oubliée.

### 6.6 Limites connues, à dire à l'administration

- Qui possède le mot de passe de `ugp_owner` ou du serveur peut tout modifier, audit compris. Parade : copier chaque nuit la dernière empreinte d'audit **hors du serveur** (lot 12).
- La table `utilisateur` se lit sans contexte, car il faut la lire avant la connexion ; dans un contexte, la RLS n'y montre que l'organisation (migration `0018`). Un déclencheur protège ses écritures ; les écrans la lisent par `v_utilisateur`.
- Une organisation est un tenant (01/01/2027). Une clé étrangère vers une table à `org_id` porte toujours `org_id` : son contrôle ignore la RLS. Une organisation se crée et se suspend par commande, jamais par le site.
- Le changement de mot de passe n'apparaît pas dans l'audit en base ; il doit aller dans le journal technique.
- Les secrets du double facteur sont en clair en base (fonctionnement de `django-otp`). La sauvegarde doit donc être chiffrée.
- La signature prouve qui a approuvé, quand et quel contenu exact. **Ce n'est pas une signature électronique qualifiée au sens juridique.**

---

## 7. Règles métier

### 7.1 États

| Objet | Transitions permises |
|---|---|
| Dossier | en cours → en vigueur, refusé, abandonné (motif) |
| Don | brouillon → actif, annulé · actif ↔ suspendu · actif, suspendu → clos |
| PTBA | brouillon → soumis → approuvé ou rejeté · approuvé → remplacé (automatique) |
| Rapport | brouillon → soumis → validé ou rejeté · rejeté → soumis |
| Décaissement | brouillon → en signature → signé → payé · rejet par un signataire · annulé (motif) |
| Dérogation | demandée → accordée ou refusée |

Un PTBA rejeté ne se corrige pas : on crée la version suivante, copie de la précédente avec les mêmes `cle`. Pour réviser un PTBA approuvé : même chose. L'ancienne version reste consultable.

### 7.2 Contrôles d'un décaissement

La fonction `controler_decaissement(id)` rend cette liste. L'écran l'affiche ; la soumission l'exige.

| Contrôle | Question | Dérogation |
|---|---|:-:|
| `PROJET_ACTIF` | Le projet est-il actif ? | non |
| `ACTIVITE_PTBA` | L'activité est-elle au PTBA approuvé de l'année ? | non |
| `BUDGET_ACTIVITE` | Reste-t-il assez de budget sur l'activité ? | **oui** |
| `CONVENTION_ACTIVE` | La convention est-elle active ? | non |
| `PERIODE_CONVENTION` | La date est-elle dans la période, avenants compris ? | non |
| `ALLOCATION` | L'allocation du projet suffit-elle ? | non |
| `FONDS_RECUS` | L'argent a-t-il été reçu du donateur ? | non |
| `PIECES` | Y a-t-il une facture, une preuve ou un procès-verbal ? | non |
| `RAPPORT_EN_RETARD` | La mise à jour du dernier trimestre est-elle validée (30 jours de délai) ? | **oui** |

Une activité non prévue au PTBA n'a **pas** de dérogation : il faut réviser le PTBA. Une dérogation vaut pour un contrôle, un décaissement, un montant, un bénéficiaire et un objet : augmenter le montant, ou changer le bénéficiaire ou l'objet, exige un nouvel accord.

Règles tranchées après les écrans (migration `0006_regles_decidees`) :
- **PTBA** : un budget sous l'engagé est refusé dès la soumission, et de nouveau à l'approbation.
- **Projet clos ou annulé** : plus aucune répartition (ni hausse), jalon, PTBA ou mise à jour trimestrielle. Restent possibles la baisse d'une part, qui rend l'argent au don, et le rejet de ce qui attendait une décision.
- **Double paiement** : 409, comme tout état dépassé.
- **Date d'opération d'un décaissement** : jamais après aujourd'hui (heure de Djibouti), à la création comme à la correction.
- **Écran Administration** : l'administrateur a tout, le décideur lit l'audit.

**Accord du bailleur (lot 16), pour les dons seulement.** Une convention peut exiger l'accord du bailleur, à partir d'un montant donné ou toujours. L'avis porte sur la demande soumise, donc figée. Il est demandé après la signature du ministère : la centrale (financement extérieur) ne signe qu'une fois l'accord obtenu (tranché le 30/12/2026). En dernier rempart, **la base refuse aussi le paiement** (`ACCORD_BAILLEUR_MANQUANT`) tant qu'un avis obtenu, avec sa pièce, ne porte pas sur elle. Un refus est motivé. Sans dérogation.

### 7.2 bis Parcours d'un dossier

Amendé le 30/12/2026 d'après [PARCOURS_PROJET_FINANCE.md](PARCOURS_PROJET_FINANCE.md), migration `0010`.

| Rang | Étape | Chez qui, en général | Pièce exigée |
|---|---|---|---|
| 1 | Visa des Finances (conformité au programme d'investissement et à la dette) | Centrale | |
| 2 | Requête | Centrale, puis bailleur | Lettre de requête |
| 3 | Préparation | Ministère et bailleur | |
| 4 | Évaluation | Bailleur | |
| 5 | Négociation | Centrale et bailleur | |
| 6 | Approbation du bailleur | Bailleur | Décision |
| 7 | Signature | Gouvernement | Convention |
| 8 | Conseil des ministres | Gouvernement | |
| 9 | Parlement | Parlement | Loi de ratification |
| 10 | Promulgation | Présidence | |
| 11 | Preuve juridique que l'accord engage l'État | Centrale | Avis juridique ou certificat |
| 12 | Entrée en vigueur | Bailleur | Notification |

- **Date limite.** L'approbation peut fixer celle de la signature ; la signature, celle de l'entrée en vigueur. Elle vient du bailleur et se saisit, jamais de délai codé en dur. La seconde remplace la première.
- **Après la date limite**, l'étape visée est refusée (`DATE_LIMITE_DEPASSEE`), selon la date de l'événement. Il faut d'abord noter un **report** : nouvelle date et motif. Un report sert aussi à inscrire une date oubliée.
- Un retour avant l'approbation, ou à l'approbation, efface la date limite.
- Un dossier ouvert avant la migration garde son étape ; les étapes ajoutées avant elle s'affichent « non renseignée ».
- Chaque événement est daté, porte son auteur, et dit **chez qui** le dossier se trouve. Un retour en arrière est un événement de plus, motivé.
- On ne franchit une étape que si les précédentes sont franchies ou « non requises ». « Non requise » se motive et ne vaut que hors requête, signature et entrée en vigueur.
- La pièce du tableau est exigée si l'étape est franchie.
- Une date d'événement n'est jamais future, ni antérieure à celle de l'étape précédente.
- À la signature d'un dossier de **don**, le don est créé en brouillon, avec le montant et la devise de la convention. Un dossier de **prêt** n'en crée jamais.
- **Un don ne devient actif que si son dossier est en vigueur**, sinon `CONVENTION_NON_EN_VIGUEUR`. Un don sans dossier (don ancien, importé, ou hors ratification) exige un motif écrit. Les dons présents avant la migration reçoivent le motif « antérieur aux dossiers » et ne changent pas d'état.
- Une fois la convention signée, on ne revient qu'à la **signature**, pour la corriger : le don en brouillon suit. Sinon on abandonne le dossier, et son don est annulé avec lui.
- Les valeurs d'un don né d'un dossier (montant, devise, dates, bailleur) ne se saisissent pas : elles viennent de la convention. Le don porte le code du dossier.

Le Conseil des ministres précède le Parlement : confirmé par la loi n° 17/AN/23/9ème L.

### 7.2 ter Suivi des tâches

- Une tâche se rattache à un projet (et, au besoin, à une activité du PTBA) **ou** à un dossier de financement. Elle a un responsable, une échéance et, si on l'écrit, le document attendu.
- États : à faire, en cours, à corriger, **faite**, annulée. Ils se déduisent des événements : échange, faite, renvoyée, annulée. L'historique est en ajout seul.
- **Une tâche n'est faite que si un document a été déposé pour elle.** La base refuse sinon (`PREUVE_ABSENTE`). À l'écran, déposer le document et terminer sont un seul geste.
- Renvoyer pour correction revient à la gestion centrale, au décideur ou au responsable du ministère, avec un motif. Le document renvoyé reste lisible mais ne prouve plus rien : il en faut un nouveau.
- La preuve d'une tâche de projet est déposée par le ministère qui le mène ; celle d'un dossier, par la gestion centrale.
- Une tâche montre **ses deux parties**, comme le tableau dynamique de Compta : son **circuit** — les étapes lues dans ses événements : ouverte, échangée, pièce déposée — et ses **actions** libres (migration `0015`, table `tache_action`), cochées une à une avec leur poids, dont l'avancement se déduit. Une action ne termine rien : seule la pièce déposée fait la tâche faite ; une tâche close n'en prend plus (`TACHE_FERMEE`).
- Le suivi **ne change aucun chiffre** : ni l'avancement, ni le feu, ni les montants.

### 7.2 quater Conditions de l'accord et mise en place du projet

Une condition est une tâche (§7.2 ter) qui porte en plus **ce qu'elle bloque**. Elle est remplie quand son document est déposé.

| Rattachement | À remplir | Ce que la base refuse tant qu'elle est ouverte |
|---|---|---|
| Dossier | Avant l'entrée en vigueur | Franchir l'étape « Entrée en vigueur » |
| Dossier | Avant le premier versement | Noter un versement reçu sur le don |
| Dossier | Engagement daté | Rien : une alerte 30 et 7 jours avant, puis le retard |
| Projet | Avant l'exécution | Passer aux étapes « Exécution », « Réception » ou « Clôture » |

- Le blocage est `CONDITIONS_NON_REMPLIES`. Ce qu'une condition bloque ne change pas après sa création.
- Une condition d'accord s'écrit, se corrige et se prouve par la gestion centrale. **Annuler une condition**, y compris un préalable de projet, revient à la centrale, avec un motif (levée par le bailleur, par exemple).
- Une condition arrivée après ce qu'elle devait bloquer est refusée (`CONDITION_TROP_TARD`). Après l'entrée en vigueur, un dossier n'accepte plus que des conditions et leurs preuves.
- **Un projet n'entre en exécution** que s'il a un coordonnateur en fonction, un compte ouvert et tous ses préalables remplis. L'onglet « Mise en place » dit d'avance ce qui manque.
- Un projet ancien s'inscrit directement en exécution avec un **motif écrit**, à la saisie comme à l'import. Les projets déjà en exécution avant la migration `0013` y restent.
- **Équipe et comité de pilotage** : un nom, une fonction, un mandat. **Compte** : les quatre derniers caractères seulement, jamais le numéro entier.

### 7.2 quinquies Avis sur le PTBA

Ordre : préparer → soumettre → adoption par le comité de pilotage → avis du bailleur → approbation par le décideur, **en dernier**. Un plan « approuvé » reste le seul sur lequel on paie : aucune dépense ne précède donc ces avis.

- **Comité de pilotage** : son adoption est attendue dès qu'un président a été désigné dans « Mise en place ». L'unité ou la gestion centrale la note. Sans elle : `PTBA_NON_ADOPTE`.
- **Bailleur** : attendu si « L'accord exige l'avis du bailleur sur chaque PTBA » est coché sur la part du don, et si le plan emploie ce don. Un avis par don. La gestion centrale le note, sur un plan déjà adopté. Sans avis favorable : `PTBA_SANS_AVIS_BAILLEUR`.
- Un avis arrive **avec son document** (déposés ensemble, ou rien), sa date et, s'il est défavorable, un motif. Il ne se réécrit pas : le dernier rendu compte, une objection peut donc être levée.
- Le décideur peut rejeter sans attendre. Une **révision** repasse par les mêmes avis.
- Si l'accord n'exige rien et qu'aucun comité n'est désigné, rien ne change.
- **Avant l'entrée en vigueur** : un don né d'une convention signée se répartit déjà, pour préparer le premier plan. Rien ne se paie (`CONVENTION_ACTIVE`), et il ne couvre encore aucun besoin. Tant qu'il est réparti, sa devise ne change pas et son dossier ne s'abandonne pas (`DON_REPARTI`) : ramener d'abord les parts à zéro.

### 7.3 Signature

1. À la soumission, la base copie le circuit et calcule une **empreinte** SHA-256 du contenu et des pièces.
2. Le signataire coche « conforme au PTBA » et « conforme à la convention », ou rejette avec un motif.
3. L'écran renvoie l'empreinte affichée. Si elle diffère : `CONTENU_MODIFIE`.
4. La base relit le compte (rôle, entité, actif) et impose elle-même le nom, la fonction et l'heure.
5. La dernière signature passe la demande à « signé ». Un seul rejet la ferme.

### 7.4 Formules

| Chiffre | Formule |
|---|---|
| Montant du don | Dernier avenant, sinon montant initial |
| Reste à recevoir | montant − reçu |
| Disponible du don | reçu − engagé − payé |
| Non réparti | montant − alloué |
| Reste d'une activité | budget − engagé − payé |
| % dépensé d'une activité | payé ÷ budget |
| % réalisé d'une activité | Dernier rapport **validé** de l'année : quantité faite ÷ quantité prévue au PTBA (méthode de TOMOTO), 100 % seulement si tout est fait ; sans quantité prévue, le pourcentage déclaré |
| Dépense attendue d'une activité | budget × % réalisé, comparée à son décaissé **sur la même ligne** |
| Total % réalisé du PTBA | Σ(% réalisé × importance) ÷ Σ importance, **par devise** |
| Taux d'exécution du PTBA | Σ payé ÷ Σ budget, **par devise** |
| Réalisé des activités planifiées | Σ(% réalisé × importance) ÷ Σ importance, sur **toutes** les activités des PTBA approuvés du projet |
| Convention programmée | Σ budget des PTBA approuvés ÷ part de convention allouée, 100 % au plus |
| **Avancement du projet** | réalisé des activités planifiées × convention programmée |
| **% dépensé du projet** | Σ payé ÷ part de convention allouée |
| Dépense attendue du projet | somme des lignes : Σ(budget × % réalisé) ÷ part de convention allouée |
| Avancement d'une composante | les mêmes formules, sur ses activités et son montant |
| À financer (domaine) | max(0, besoin − dons alloués aux projets du domaine) |
| Conversion | montant × dernier taux connu à la date ; taux absent → vide |

**Avancement et dépense, deux mesures distinctes** (amendé le 29/12/2026). L'avancement compte des activités, la dépense compte de l'argent : deux activités de même importance peuvent avoir des budgets très différents. Une seule fonction SQL, `avancement_projet`, donne ces chiffres partout.
- L'avancement ne se saisit pas : le ministère donne le % de chaque activité, la base calcule le reste à l'envoi et à la validation de la mise à jour.
- Ce que les PTBA approuvés ne couvrent pas encore compte pour 0. Approuver le plan d'une année nouvelle peut donc faire bouger l'avancement, à la hausse ou à la baisse.
- Si un don est découpé en composantes, chaque activité qu'il finance se rattache à l'une d'elles à la soumission, et les PTBA ne dépassent pas son montant.
- Taux de change absent sur un projet à plusieurs devises : le chiffre reste vide, jamais estimé.

Un % dépensé peut dépasser 100 après une dérogation : affichez-le tel quel.

**PTBA à plusieurs devises :** une ligne de total par devise. Si tous les taux existent, ajoutez un total en devise de référence.

### 7.5 Feu d'un projet

| Couleur | Condition |
|---|---|
| Rouge | Date de fin dépassée et projet encore actif, **ou** jalon en retard de plus de 14 jours, **ou** dépensé > 100 % |
| Orange | Jalon en retard, **ou** une **activité** d'un PTBA approuvé payée à 30 % ou plus et payée − réalisée ≥ 25 points (jugée ligne par ligne, l'activité est nommée), **ou** mise à jour du trimestre manquante, **ou** convention qui finit dans moins de 90 jours |
| Vert | Aucun de ces cas |

Une seule fonction Python, `feu(projet)`, qui rend la couleur **et la liste des raisons**. Seuils en constantes nommées. La couleur est toujours accompagnée d'un mot.

### 7.6 Alertes de la nuit

| Alerte | Destinataires | Clé (évite les doublons) |
|---|---|---|
| Convention qui finit dans 90, 30, 7 jours | Gestionnaires | `CONV:<don>:<jours>` |
| Obligation du don à échéance dans 30, 7 jours ou dépassée | Gestionnaires | `OBL:<id>:<palier>` |
| Versement prévu non reçu | Gestionnaires | `VERS:<id>` |
| Mise à jour trimestrielle à remplir | Ministère | `RAP:<projet>:<année>:<trimestre>` |
| PTBA de l'année absent | Ministère, gestionnaires | `PTBA:<projet>:<année>` |
| Signature en attente depuis 3 jours | Signataire de l'étape | `SIGN:<demande>:<rang>` |
| Dossier sans événement depuis 30 jours | Gestionnaires | `DOSS:<dossier>:<événement>` |
| Date limite de signature ou d'entrée en vigueur dans 60, 30, 7 jours ou dépassée | Gestionnaires | `LIMITE:<dossier>:<date>:<palier>` |
| PTBA de l'année suivante à envoyer au bailleur avant le 15 novembre (45, 15, 7 jours avant, puis dépassé), si l'accord exige son avis | Ministère, gestionnaires | `PTBA_SUIVANT:<projet>:<année>:<palier>` |
| Condition à remplir dans 30 ou 7 jours | Comme une tâche | `TACHE:<tâche>:j<palier>:<événement>` |
| Tâche en retard, ou renvoyée | Celui chez qui elle attend ; la centrale si c'est au-dehors | `TACHE:<tâche>:<motif>:<événement>` |

Avec le lot 16 : avis du bailleur sans réponse depuis 15 jours (`AVIS_BAILLEUR`), à la gestion centrale. Avec les lots 18 et 21 : date limite d'un appel d'offres, livrable attendu, contrat ou garantie qui finit, livrable accepté sans demande de paiement.

La commande `alertes` parcourt les comptes actifs. Pour chacun : une transaction, `ouvrir(utilisateur.pk)`, puis insertion de **ses** alertes avec `ON CONFLICT DO NOTHING`. Chacun ne peut ainsi recevoir que ce qu'il a le droit de voir. Modèle dans [test_noyau.py](plan/noyau/tests/test_noyau.py).

### 7.7 De l'activité au paiement

Amendé le 30/12/2026 ; détail et exemple dans l'[analyse](ANALYSE_CIRCUIT_DECAISSEMENT.md).

Activité approuvée → TDR → accord du bailleur → procédure selon le montant → appel d'offres → offres → choix → contrat → livrable accepté → décaissement de la tranche.

- **Seuil : 5 000 000 FDJ ou équivalent**, dans `seuil_passation`. À partir du seuil, la commission des marchés vise le dossier ; en dessous, la procédure est interne. **Il y a un appel d'offres dans les deux cas.** Conversion au taux connu à la date du TDR ; taux absent : refus.
- Une offre retenue qui atteint le seuil après une procédure interne ne donne pas de contrat : retour à la commission. Plusieurs consultations sous le seuil pour une même activité, dont la somme l'atteint, déclenchent une alerte.
- Toutes les offres reçues sont enregistrées. Aucun montant avant la date limite ; une offre en retard est « hors délai » et non évaluée.
- Le mieux-disant est la meilleure note totale, avec des poids fixés avant l'ouverture. Un autre choix se motive.
- Le contrat signé **réserve** le budget de l'activité : l'engagé compte alors le reste des contrats, sans compter deux fois une tranche déjà en décaissement.
- La somme des tranches égale le montant du contrat, avenants compris. Une tranche se paie une fois, livrables acceptés. Une avance est une tranche sans livrable, signalée.
- Le bénéficiaire, la devise et l'activité du décaissement viennent du contrat. Une même facture d'un même titulaire ne se paie pas deux fois.
- **Paiement direct** par le bailleur : réception et paiement s'enregistrent ensemble, pour que `FONDS_RECUS` reste vrai.
- Chaque étape ouvre une tâche (lot 14 bis) avec responsable, échéance et document attendu. L'étape ferme la tâche, jamais l'inverse.
- Se passer de TDR ou d'appel d'offres exige une dispense motivée du décideur.

---

## 8. API

Tout est sous `/api`, en JSON, avec session par cookie et jeton CSRF. Tout est fermé par défaut (`SessionComplete`).

| Adresse | Méthodes | Qui | Remarque |
|---|---|---|---|
| `/sante` | GET | public | fait |
| `/connexion` | GET, POST | public | fait |
| `/deconnexion`, `/moi`, `/moi/mot-de-passe`, `/moi/double-facteur` | | connecté | fait |
| `/dons`, `/dons/<id>` | GET, POST, PATCH | gestionnaire pour écrire | GET et POST faits |
| `/dons/<id>/etat` | POST `{etat}` | gestionnaire | « actif » exige une pièce `convention` |
| `/dons/<id>/avenants`, `/versements`, `/obligations` | GET, POST | gestionnaire | |
| `/versements/<id>/reception` | POST | gestionnaire | date, montant, référence |
| `/dossiers`, `/dossiers/<id>` | GET, POST, PATCH | gestionnaire pour écrire | lot 14 ; filtres nature, étape, chez qui |
| `/dossiers/<id>/evenements` | GET, POST | gestionnaire | lot 14 ; ajout seul |
| `/taches`, `/taches/<id>`, `/taches/bilan`, `/taches/activites` | GET, POST, PATCH | saisie de l'entité, gestionnaire central | lot 14 bis ; filtres état, chez qui, retard |
| `/taches/<id>/evenements` | GET, POST | idem, et décideur pour renvoyer | lot 14 bis ; ajout seul |
| `/donateurs`, `/domaines`, `/entites`, `/taux`, `/besoins` | GET, POST, PATCH | selon §5 | `/taux` : pas de PATCH |
| `/projets`, `/projets/<id>` | GET, POST, PATCH | gestionnaire pour écrire | |
| `/projets/<id>/allocations`, `/jalons` | GET, POST, PATCH | gestionnaire ; jalons : ministère | |
| `/projets/<id>/composantes`, `/composantes/<id>` | GET, POST, PATCH | gestionnaire pour écrire | montant 0 : retirée |
| `/ptba?projet=&annee=` | GET, POST | saisie | |
| `/ptba/<id>` | GET | tous | activités et totaux par devise |
| `/ptba/<id>/activites` | POST, PATCH, DELETE | saisie | brouillon seulement |
| `/ptba/<id>/soumission`, `/decision`, `/revision` | POST | selon §5 | |
| `/rapports`, `/rapports/<id>` | GET, POST, PATCH | saisie | |
| `/rapports/<id>/soumission`, `/decision` | POST | selon §5 | |
| `/decaissements`, `/decaissements/<id>` | GET, POST, PATCH | saisie | |
| `/decaissements/<id>/controles` | GET | tous | §7.2 |
| `/decaissements/<id>/soumission`, `/signature`, `/paiement`, `/annulation` | POST | selon §5 | |
| `/decaissements/<id>/avis` | POST | gestionnaire de la centrale | demande d'accord au bailleur ; la réponse passe par `/documents` (`non_objection`), avec sa lettre |
| `/decaissements/<id>/derogations`, `/derogations/<id>/decision` | POST | selon §5 | |
| `/documents`, `/documents/<id>` | POST, GET | selon la famille (§6.3) | §8.3 ; `filtre.famille`, et `dossier_projet=<id>` : les pièces d'un projet et de ses financements |
| `/tableau-de-bord` | GET | tous | chiffres selon la RLS |
| `/notifications`, `/notifications/<id>/lue` | GET, POST | soi-même | |
| `/utilisateurs`, `/circuit`, `/audit` | | administrateur | audit : décideur aussi |
| `/exports/<liste>.xlsx` | GET | tous | §8.4 |

### 8.1 Conventions

- **Liste** : `?page=1&q=&tri=`. 50 lignes par page. Réponse `{lignes, total}`. `tri` vient d'une **liste fermée** de colonnes.
- **Création** : l'écran choisit l'`id` (UUID) **une seule fois à l'ouverture du formulaire**. Un double clic donne 409, jamais un doublon.
- **Action** : un verbe métier est un `POST` sur une sous-adresse, pas un `PATCH` de `statut`.
- **Serializer** : liste explicite de champs en écriture. Jamais `"__all__"`. Refusez `statut`, `cree_par`, `org_id`, `entite_id` venant du client ; `entite_id` se lit sur le projet.
- **Montant** : positif, pas plus de décimales que la devise (0 pour le franc de Djibouti). La base n'en contrôle que deux : c'est à l'API de vérifier.

### 8.2 Erreurs

Toujours `{code, message, champ}`. [erreurs.py](plan/noyau/ugp/erreurs.py) traduit déjà les refus de la base.

| Statut | Quand |
|---|---|
| 401 | Pas connecté |
| 403 | Rôle insuffisant, RLS, séparation des tâches |
| 404 | N'existe pas **ou** appartient à un autre (on ne dit pas lequel) |
| 409 | Déjà existant, état dépassé, contenu modifié |
| 422 | Saisie ou règle métier |
| 429 | Trop de tentatives |
| 503 | Base occupée, réessayer |

Un nouveau code dans `03_regles.sql` sans texte dans `messages.py` fait échouer un test.

### 8.3 Fichiers joints

1. Taille ≤ 10 Mo. Types : PDF, JPEG, PNG, XLSX, DOCX.
2. Le type se lit dans les **premiers octets**, jamais dans le nom ni l'en-tête envoyé.
3. Le nom sur le disque est l'UUID. Le nom d'origine ne sert qu'à l'affichage.
4. Dossier hors de la racine web, droits `0700`.
5. SHA-256 calculé par le serveur.
6. Analyse antivirus (ClamAV) avant l'enregistrement en production. Antivirus indisponible : refus.
7. Ordre : écrire le fichier, puis la ligne. Si la transaction échoue, effacer le fichier.
8. Téléchargement : lire la ligne `document` (la RLS décide), puis envoyer avec `Content-Disposition: attachment` et `X-Content-Type-Options: nosniff`.

### 8.4 Exports Excel

`openpyxl`, 5 000 lignes au plus, mêmes filtres que l'écran. Montants en cellules numériques avec la devise dans une colonne à part. **Toute cellule de texte commençant par `=`, `+`, `-`, `@`, tabulation ou retour chariot est précédée d'une apostrophe** : sinon Excel exécute une formule saisie par quelqu'un d'autre.

---

## 9. Tests

| Niveau | Outil | Ce qu'il prouve |
|---|---|---|
| Base | `plan/sql/verifier.sh` | RLS, plafonds, signatures, audit, accès simultanés |
| API | `pytest` sous le rôle `ugp_app` | Droits, erreurs, parcours |
| Écran | `vitest`, Testing Library, `axe-core` | Affichage, saisie, accessibilité |
| Bout en bout | Playwright | Les parcours du §13 |

### Comment marchent les tests d'API

- La base s'appelle `test_ugp` et existe déjà. `conftest.py` refuse de tourner si le nom ne commence pas par `test_`.
- `UGP_ROLE=proprietaire` ouvre la session avec `ugp_owner`. Chaque test passe ensuite sous `ugp_app`. Sans cela, les tests passeraient **même si la RLS était cassée**.
- Utilisez `Client` et `connecter("focal.sante")` de `conftest.py`, pas `APIClient` : ils effacent le contexte entre deux requêtes.
- Pour préparer une donnée interdite à `ugp_app` : `RESET ROLE; …; SET LOCAL ROLE ugp_app`.

### Tests obligatoires pour chaque point d'API

1. Non connecté : 401 ou 403.
2. Autre ministère : 404 en lecture, 403, 404 ou 422 en écriture.
3. Autre organisation : idem.
4. Rôle insuffisant : 403.
5. Cas normal.
6. Rejeu de la même demande : 409, une seule ligne en base.
7. Chaque refus métier : le bon `code`.

---

## 10. Écrans

### 10.1 Règles de design

- Couleurs, espacements et polices : **uniquement** les variables de `tokens.css`. Aucune couleur écrite dans un composant.
- `--brand` (azur) = action. `--accent` (violet) = marque. **Rouge, orange, vert = états seulement**, toujours avec un mot.
- Une teinte par écran, portée par sa tuile dans le dock.
- Barre de tuiles en bas ; panneau de recherche avec Ctrl/⌘ + K.
- Zones cliquables de 44 px au moins. Focus visible. Tout au clavier.
- Sous 760 px, les tableaux deviennent des cartes (`table.stacked`).
- Thèmes clair et sombre.
- Montants alignés à droite, police `--font-data`, chiffres de largeur fixe, devise toujours visible.

**Quatre états sur chaque écran :** chargement (squelette), vide (une phrase et l'action suivante), erreur (message du serveur et « Réessayer »), données.

### 10.2 Contenu

**Tableau de bord**
- Quatre chiffres : « Accordé », « Reçu », « En cours de paiement » (l'engagé) et « Décaissé » (le payé) ; l'anneau du reçu donne sa part « du montant accordé », ceux de l'en cours et du décaissé leur part « du montant reçu » (30/12/2026). Ces cases suivent une période au choix, cinq ans par défaut (`?depuis=`) : accordé = dons signés depuis, reçu et décaissé = mouvements faits depuis, en cours de paiement = à ce jour ; les anneaux paraissent sur toute période. Dessous, trois taux du jour (30/12/2026) : avancement réel moyen des projets en cours, part du PTBA de l'année payée, part des projets en alerte. Par devise, avec un total converti si les taux existent. Le reste à recevoir (accordé − reçu) n'a plus de case sur le tableau de bord (30/12/2026) ; la fiche d'un don le garde.
- **Points de vigilance** (30/12/2026, [KPI](KPI_TABLEAU_DE_BORD.md)), chacun avec ses trois cas les plus pressants et leur lien : projets critiques et à surveiller ; versements prévus, passés, non reçus ; argent non payé des conventions finies ou finissant dans les 365 jours ; dossiers sans mouvement depuis 30 jours ou à 60 jours de leur date limite ; délai médian de l'envoi au paiement sur douze mois (un paiement daté avant son envoi ne compte pas) et demandes en attente ; cibles de résultats atteintes et indicateurs sans mesure validée.
- Trois onglets, à la suite dans le rapport imprimé (lot 14 ter) :
  - **À venir** : par domaine, besoin, mobilisé et reste à mobiliser ; par ministère, besoins, requêtes de dons et de prêts (jamais additionnés) ; la liste des requêtes et des besoins.
  - **En cours** : mobilisé, reçu, décaissé ; projets avec nom, ministère, étape, feu et raisons, mobilisé, décaissé, % dépensé, % avancement.
  - **Clos** : mobilisé, décaissé, réalloué (rendu aux dons après la fermeture), reste à réallouer, projet par projet.
- Chaque projet et chaque requête mène à ses documents, avec leur nombre.
- Répartition par donateur, ministère, domaine : barres horizontales triées, avec valeurs. Pas de camembert.
- PTBA : taux d'exécution (argent) et réalisé (activités), liste des PTBA non approuvés.
- « À faire » : ce qui attend **cet** utilisateur (signatures, validations, saisies). L'administrateur, qui ne valide ni ne saisit rien, y voit tout ce qui attend chacun, en lecture seule (30/12/2026).
- Dossiers en cours, par étape, prêts et dons séparés (lot 14).
- Bouton « Rapport de synthèse » : page d'impression.

**Financements** (l'ancien écran Dons, avec deux vues : Dossiers et Dons)
- Dossiers : intitulé, bailleur, prêt ou don, montant demandé, étape, chez qui, jours d'attente. Trié par attente.
- Fiche d'un dossier : frise des douze étapes, date limite et temps restant avec un mot pour chaque état, historique des échanges, pièces, lien vers le don.
- Prêts et dons ne s'additionnent jamais dans un même chiffre.

**Dons**
- Liste : code, donateur, intitulé, montant, reçu, réparti, dépensé, fin, état.
- Fiche : chiffres clés, puis onglets Répartition, Versements, Avenants, Obligations, Documents.
- Pour un ministère : libellé « Votre part ».

**Projets**
- Liste avec feu, ou frise des dates (une barre par projet, ses jalons).
- Fiche : étape, deux barres (avancement, dépensé), activités terminées sur planifiées, dépense attendue, convention programmée, prochaine échéance, difficultés du dernier rapport validé, financements, composantes, jalons, mises à jour, documents.
- Formulaire trimestriel **sur une page** : % par activité (l'avancement global est calculé), réalisations, difficultés, preuves.

**PTBA**
- Choix du projet, de l'année, de la version. Bandeau d'état.

| N° | Activité | Responsable | Don | Trimestre | Budget prévu | Décaissé | Dépense attendue | Reste | % dépensé | % réalisé | État |
|---|---|---|---|---|---|---|---|---|---|---|

- Sous l'intitulé : la composante et l'importance.
- Ligne de total (§7.4). « Reste » tient compte de l'engagé : montrez l'engagé au survol et au clavier.
- État d'une ligne : Non commencé (0 %), En cours, Terminé (100 %), En retard (trimestre de fin passé et < 100 %).
- Brouillon : modification dans le tableau. Révision : lignes ajoutées, modifiées et retirées signalées en texte.

**Décaissements**
- Liste avec filtre « À signer par moi ».
- Création en trois étapes : activité ; montant, bénéficiaire et pièces ; contrôles et envoi.
- Fiche : contrôles en ✔/✘ **avec texte**, frise des signatures (fait, en attente, à venir), pièces, historique.
- Signature : montant, bénéficiaire et pièces visibles **avant** les deux cases. Cases jamais cochées d'avance.

**Besoins de financement** (centrale)
- Par domaine : besoin, acquis, à financer, % couvert. Trié par « à financer ». Détail : besoins et projets.

**Administration** (administrateur)
- Comptes, entités, domaines, donateurs, taux, circuit, audit (avec « Vérifier l'intégrité »).

---

## 11. Lots de travail

Règle pour tous les lots : une branche par lot, commits courts, tests verts, relecture par une autre personne, puis fusion. Ne commencez pas un lot si le précédent n'est pas fini.

**Un lot est fini quand :** ses critères sont vrais ; tous les tests passent, y compris les anciens ; `ruff`, `tsc` et `eslint` ne signalent rien ; les écrans ont été vus en clair, en sombre et à 375 px ; aucune règle du §2 n'est enfreinte.

### Lot 0 — Installer

**Prérequis :** Docker, Python 3.12, [uv](https://docs.astral.sh/uv/), Node 24, Git.

1. Vérifiez que la référence marche sur votre machine :

```bash
./plan/sql/verifier.sh
```

```bash
./plan/noyau/verifier.sh
```

2. `git init`, puis copiez le noyau :

```bash
cp -R plan/noyau backend
```

3. Créez `infra/docker-compose.yml` : service `ugp-db`, image `postgres:16`, port **`127.0.0.1:55600:5432`** (d'autres projets occupent déjà 5432 et 554xx), volume nommé, mot de passe lu dans `infra/.env`.
4. Créez les bases `ugp` et `test_ugp`, puis jouez `plan/sql/00_roles.sql` **dans chacune** en superutilisateur.
5. Donnez un mot de passe aux deux rôles avec `\password ugp_app` et `\password ugp_owner`.
6. Dans `test_ugp` : `GRANT CREATE ON DATABASE test_ugp TO ugp_owner;` (les tests recréent le schéma).
7. Copiez `backend/.env.example` en `backend/.env` et remplissez-le.
8. Migrez :

```bash
cd backend && UGP_ROLE=proprietaire uv run python manage.py migrate && UGP_ROLE=proprietaire uv run python manage.py createcachetable
```

9. Écrivez l'intégration continue : `plan/sql/verifier.sh`, `backend/verifier.sh`, puis l'interface (`tsc`, `eslint`, `vitest`, `build`), et une recherche de secrets (`gitleaks`).

`backend/verifier.sh` lit `../sql` : remplacez ce chemin par `../plan/sql`.

**Fini quand :** un clone neuf passe l'intégration continue ; `manage.py check --database default` passe avec `ugp_app` et échoue avec `ugp_owner`.

### Lot 1 — Socle

1. Lisez les trois fichiers SQL et `contexte.py`. Expliquez à quelqu'un le trajet d'une requête (§6.2).
2. Déclarez tous les modèles dans `models.py` (§4, pièges), y compris les vues, puis `makemigrations` : la migration ne doit contenir que des `CreateModel` en `managed: False`.
3. Écrivez `lister(request, requete, serializer, tris, recherche)` : pagination, tri fermé, recherche.
4. Commande `amorcer` : devises, une organisation, l'entité centrale, le circuit à trois étapes et un premier administrateur au mot de passe provisoire affiché une fois. Refuse de tourner s'il existe déjà une organisation.
5. Commande `donnees_demo` : 6 dons, 8 projets, 4 ministères fictifs, 3 devises. Refuse de tourner si `DEBUG` est faux.

**Tests :** chaque modèle se lit sous `ugp_app` ; un tri inconnu donne 422 ; `amorcer` lancé deux fois échoue proprement.

**Fini quand :** la démonstration se charge sur une base vide.

### Lot 2 — Comptes

1. `/utilisateurs` : créer, modifier, désactiver. Mot de passe provisoire généré par le serveur, montré une fois.
2. Réinitialisation par l'administrateur : nouveau mot de passe provisoire et suppression du second facteur. Pas de lien « mot de passe oublié » dans cette version.
3. À la désactivation : l'accès tombe dès la requête suivante (déjà testé).
4. Codes de secours : 10 codes `django_otp.plugins.otp_static`, montrés une fois. Acceptez-les à la connexion.
5. Écrivez dans le journal technique : connexion, échec, changement de mot de passe, réinitialisation. Jamais le mot de passe, le code ni le courriel saisi.

**Tests :** un administrateur ne change pas son propre rôle ; un gestionnaire ne crée pas de compte ; un code de secours ne sert qu'une fois ; la 9ᵉ tentative en une heure sur un même compte donne 429.

**Attention :** la limite compte toutes les tentatives, même réussies, et permet à un tiers de bloquer un collègue. C'est un choix accepté ; l'administrateur peut vider le compteur.

### Lot 3 — Cadre de l'interface

1. Projet Vite React TypeScript strict dans `frontend/`. Proxy `/api` vers `127.0.0.1:8000`.
2. Copiez les fichiers du §3, leurs tests, puis faites-les passer.
3. Pages : connexion, code, changement de mot de passe, activation du second facteur (QR code dessiné **sur place** : le secret ne part jamais vers un service externe).
4. Après la connexion, appelez `/api/moi` et suivez `etape` : `MOT_DE_PASSE_A_CHANGER`, `DOUBLE_FACTEUR_REQUIS` ou rien.
5. Dock à sept tuiles selon le rôle, recherche Ctrl/⌘ + K, thème, page introuvable, bandeau hors réseau.
6. Session expirée : retour à la connexion puis à la page demandée. N'acceptez qu'un chemin interne, jamais une adresse complète.

**Fini quand :** toute la connexion se fait au clavier, et `axe-core` ne trouve rien.

### Lot 4 — Dons

1. API et écrans : donateurs, dons, avenants, versements, obligations.
2. `PATCH /dons/<id>` en brouillon seulement.
3. Régularisation : bouton « Corriger » sur un versement reçu, motif obligatoire.
4. Activation : refusée sans convention jointe. Faites la pièce jointe au lot 5 et branchez ce contrôle à ce moment.

**Tests :** montant avec trop de décimales ; don actif non modifiable ; avenant sous le montant réparti ; ministère qui ne voit que « sa part ».

### Lot 5 — Documents et projets

1. Fichiers joints (§8.3), avec les tests : faux PDF, fichier trop gros, nom `../../x`, document d'un autre ministère.
2. Commande `purger_fichiers` : efface les fichiers sans ligne en base, vieux de plus de 24 h.
3. Projets, allocations, jalons.
4. Fonction `feu()` avec un test par ligne du §7.5.
5. Frise des projets.
6. Changement de ministère d'un projet : la base propage tout. Demandez confirmation, avec le nom des deux ministères.

**Fini quand :** un don peut être créé, signé, activé et réparti sur deux projets de deux ministères, et chaque ministère ne voit que le sien.

### Lot 6 — PTBA

1. API : création, activités, soumission, décision, révision.
2. Révision : `version + 1`, activités copiées **avec la même `cle`**.
3. Écran-tableau (§10.2). Déplacement au clavier entre les cellules.
4. Totaux calculés par le serveur, par devise.
5. Export Excel du tableau.

**Tests :** deux devises dans un même PTBA ; révision qui baisse un budget sous l'engagé ; dépense faite en version 1 visible en version 2 ; préparateur qui tente d'approuver.

**Fini quand :** le total affiché est égal à un calcul fait à la main sur les données de démonstration.

### Lot 7 — Décaissements

1. Création en trois étapes, contrôles affichés avant l'envoi.
2. Soumission, signature, rejet, paiement, annulation, dérogation.
3. Fiche avec frise des signatures et historique.
4. Le corps d'une signature : `{approuve, conforme_ptba, conforme_convention, motif, empreinte}`. Rien d'autre n'est accepté.
5. Bordereau imprimable : contenu, contrôles, signataires, dates, empreinte.

**Tests :** chaque contrôle du §7.2, un par un ; signature dans le désordre ; créateur qui signe ; dérogation puis hausse du montant ; deux signatures envoyées en même temps ; double clic sur « Payé ».

**Fini quand :** le parcours complet marche avec quatre comptes différents, et chaque raccourci essayé est refusé avec un message clair.

### Lot 8 — Mises à jour trimestrielles et alertes

1. Formulaire d'une page, prérempli avec les % du dernier rapport validé.
2. Le rapport suit le trimestre civil. Un % qui baisse est accepté mais demande un commentaire.
3. Écran de validation : valeurs avant et après.
4. Commande `alertes` (§7.6), cloche et liste « À faire ».

**Tests :** un rapport soumis ne change aucun chiffre avant sa validation ; `alertes` lancée deux fois ne crée rien de plus ; dates des quatre trimestres, délai de 30 jours, 1ᵉʳ janvier.

### Lot 9 — Besoins de financement

1. Domaines, besoins, taux de change (source obligatoire).
2. Écran par domaine à partir de `v_domaine`.
3. Taux manquant : message et lien vers l'écran des taux.

**Tests :** un ministère n'y accède pas ; un taux manquant ne donne pas zéro.

### Lot 10 — Tableau de bord et exports

1. `/tableau-de-bord` : un seul appel, moins de 15 requêtes SQL (écrivez le test avec `django_assert_max_num_queries`).
2. Écran, page d'impression, exports Excel.
3. Le rapport imprimé porte la date, le périmètre (« Tous les ministères » ou le nom du ministère) et la date des taux.

**Tests :** les totaux du tableau de bord sont égaux à la somme des listes ; le tableau d'un ministère ne contient aucun chiffre d'un autre ; formule Excel neutralisée.

**Fini quand :** réponse en moins d'une seconde avec 200 dons, 500 projets et 20 000 décaissements fictifs. Si c'est plus lent, lisez `EXPLAIN ANALYZE` **sous `ugp_app`** avant d'ajouter un index.

### Lot 11 — Durcissement

1. Passez la liste ci-dessous et notez une preuve pour chaque ligne.
2. Faites relire par une personne qui n'a pas écrit le code.

| Menace | Parade | Preuve |
|---|---|---|
| Lire les données d'un autre ministère | RLS | Essayer chaque adresse avec l'`id` d'un autre |
| Injection SQL | Requêtes paramétrées, tris fermés | Aucune chaîne formatée dans une requête |
| Vol de session | Cookies `HttpOnly`, `Secure`, `SameSite`, 30 minutes | En-têtes en production |
| Requête forgée | Jeton CSRF, y compris à la connexion | Test fourni |
| Script injecté | React, aucun `dangerouslySetInnerHTML`, CSP | `<script>` dans chaque champ texte |
| Essais de mot de passe | Limites, double facteur | Test fourni |
| Fichier piégé | §8.3 | Tests du lot 5 |
| Double paiement | Verrous, états | Test simultané |
| Fraude interne | Séparation des tâches, audit | Tests SQL |
| Secret publié | `gitleaks`, `.env` ignoré | Intégration continue |
| Dépendance vulnérable | `uvx pip-audit`, `npm audit`, chaque semaine | Rapport |

En-têtes à poser dans nginx :

```
Content-Security-Policy: default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'
X-Frame-Options: DENY
Permissions-Policy: camera=(), microphone=(), geolocation=()
```

`'unsafe-inline'` ne vaut que pour les styles, car React en pose sur les éléments. Jamais pour les scripts.

### Lot 12 — Mise en production

Voir §12. **Fini quand** une restauration complète a été faite sur une machine vide, chronométrée et notée.

### Lot 13 — Recette

Voir §13, avec de vrais agents de l'administration et des données fictives.

### Lots 14 à 22 — Le cycle complet d'un financement

À faire **avant** la recette (lot 13). Sources : TOMOTO, branche `audit-corrections`, en lecture seule ; compta pour les règles seulement, car sa technique est différente. Détail des reprises dans l'[analyse](ANALYSE_CYCLE_FINANCEMENT.md). Chaque table suit le §6.5.

### Lot 14 — Dossier de financement

1. Migration `0007` : `dossier`, `dossier_evenement`, `document.dossier_id` (une pièce a toujours **un seul** rattachement), `don.dossier_id` et `don.sans_dossier_motif`. Règles du §7.2 bis par déclencheurs.
2. API `/dossiers` et `/dossiers/<id>/evenements`, export et filtres comme les autres listes.
3. Écran Financements, fiche avec frise, saisie d'un événement avec sa pièce.
4. Alerte des dossiers sans mouvement, bloc du tableau de bord, « À faire ».
5. Import Excel des dons : le motif « sans dossier » est exigé.
6. Données de démonstration : un dossier par étape, un prêt en vigueur, un dossier avec deux allers-retours.

**Tests :** étape sautée ; étape « non requise » sans motif ; date future ; pièce absente ; événement modifié ou supprimé ; don activé avant l'entrée en vigueur ; prêt qui tente de créer un don ; second don sur un dossier ; ministère qui ne voit que ses dossiers ; dons existants inchangés après la migration.

**Fini quand :** un dossier de don va de la requête à l'entrée en vigueur avec un aller-retour, son don s'active, et un prêt suit le même chemin sans apparaître dans aucun total des dons.

### Lot 14 bis — Suivi des tâches

Demandé le 29/12/2026, d'après la gestion de projet de compta (`803_pm_preuve_obligatoire_action.sql`). Migration `0009` : `tache`, `tache_evenement`, `document.tache_id`. Écran : onglet « Suivi des tâches » sur Projets, sur la fiche d'un projet et sur celle d'un dossier. Ne sont pas repris : kanban, messagerie, minuteur, sous-tâches. **Fini quand :** la base refuse une tâche faite sans document, même en SQL direct.

### Lot 14 ter — Documents par famille, tableau de bord en trois temps

Demandé le 30/12/2026. Migration `0011` : les huit tables de documents (§4, §6.3), `besoin.entite_id`, `projet_don.montant_rendu`, vues `v_document` et `v_projet_don`. **Fini quand :** en SQL direct, un ministère ne lit aucune table de documents d'un autre, un `lecteur` ne lit ni TDR ni DAO, et une pièce ne se range pas dans une autre famille que la sienne.

### Lot 15 — Mise en place du projet

**Fait le 30/12/2026**, migration `0013`, règles du §7.2 quater. Équipe avec rôles, compte du projet, obligations « préalables ». **Fini quand :** la base refuse l'étape « exécution » sans responsable désigné, sans compte, ou avec une condition préalable non remplie.

### Lot 16 — Accord du bailleur

`avis_bailleur`, repris de `marches/avis.py` et ouvert aux TDR et aux décaissements ; exigence et seuil réglés par don. Paiement direct (§7.7). **Fini quand :** un paiement sans l'accord exigé est refusé par la base, même en SQL direct. L'avis sur le **PTBA** est fait à part (30/12/2026, migration `0014`, §7.2 quinquies).

Fait le 30/12/2026 pour les décaissements (migration `0012`). Règles fixées en codant :

- L'exigence se fixe à l'envoi en signature. Alléger la règle du don ne libère pas une demande déjà envoyée ; la durcir touche tout ce qui n'est pas payé.
- Le seuil est compris : à ce montant, l'accord est exigé.
- La réponse, accord ou refus, exige la lettre du bailleur ; un refus exige aussi son motif. Qui a créé la demande n'enregistre pas la réponse.
- La centrale peut rejeter une demande sans attendre le bailleur.
- Paiement direct : la base écrit elle-même la réception avec le paiement, et son annulation avec celle du paiement.
- Reste pour le lot 18 : l'avis sur un TDR, un choix, un contrat ou un avenant.

### Lot 17 — Composantes et résultats

Composantes : **faites le 29/12/2026** avec le calcul de l'avancement (§7.4). Indicateurs : **faits le 30/12/2026** (migration `0016`) — le départ est figé, la cible se révise par une ligne datée, le mesuré s'entre avec la mise à jour trimestrielle ; `v_indicateur` ne lit que les mises à jour validées. **Fini quand :** seule une mise à jour validée compte dans les résultats.

### Lot 18 — De l'appel d'offres à la tranche payée

Règles du §7.7. Demande le lot 16 et le lot 14 bis.

1. **18a, consultation** : TDR, seuil, commission, appel d'offres, offres reçues, évaluation, procès-verbal. Seuils et dates repris de `marches/plan.py` ; TDR, offres et évaluation à créer.
2. **18b, contrat** : titulaires, contrat, avenants, garanties, livrables, tranches, budget réservé. Repris de `marches/contrats.py` et de `budget/engagements.py`.
3. **18c, paiement** : décaissement né d'une tranche, facture en double refusée, prévisions par mois.

**Fini quand :** un achat de 12 millions FDJ passe par la commission et se paie en quatre tranches, un achat de 3 millions suit la procédure interne, et chaque raccourci est refusé par la base.

### Lot 19 — Conventions de partenariat

Partenaire, montant, circuit de validation, avenants. **Fini quand :** un décaissement au titre d'une convention non validée est refusé.

### Lot 20 — Demandes de fonds et invitations

Suivi des demandes adressées au bailleur ; invitation par courriel, envoyée hors de la requête d'écriture (§6.4). **Fini quand :** une demande rejetée se reprend sans perdre son historique.

### Lot 21 — Personnel et charge

Agents, équipe d'un projet (avec le lot 15), assignation des tâches, heures estimées, absences, charge par personne et par semaine. Reprises : P1 à P6 et C1 à C6 de l'[analyse](ANALYSE_PERSONNEL_TACHES.md). **Fini quand :** une surcharge se voit avant d'assigner, et un ministère ne voit que ses agents.

### Lot 22 — Vues des tâches

Mes tâches, kanban, calendrier, Gantt, d'après Compta (règles reprises, écrans réécrits avec les jetons d'UGP). **Fini quand :** chaque vue montre les mêmes tâches, en clair, en sombre, au clavier et à 375 px.

---

## 12. Production

### Installation

```
Internet ─ HTTPS ─ nginx ─┬─ interface (fichiers)
                          └─ /api ─ gunicorn (ugp_app) ─ PostgreSQL (réseau interne)
```

- La base n'est **jamais** ouverte sur Internet.
- `DEBUG=0`. `SECRET_KEY` d'au moins 50 caractères, propre à ce serveur.
- `DATABASE_OWNER_URL` absent du serveur web : l'application refuse de démarrer s'il est présent.
- Un seul proxy devant : `NUM_PROXIES=1`. nginx doit poser `X-Forwarded-For` et `X-Forwarded-Proto` lui-même. **Gunicorn n'écoute que sur le réseau interne**, sinon ces en-têtes se falsifient.
- `DB_SSLMODE=verify-full` si la base est sur une autre machine.
- Conteneur sans `root`, système de fichiers en lecture seule, sauf le dossier des fichiers joints.
- Lieu d'hébergement : à valider par l'administration (données de l'État).

### Démarrage du serveur

```bash
python manage.py check --deploy --database default --fail-level ERROR && gunicorn config.wsgi --workers 3 --timeout 60
```

### Mise à jour

1. Sauvegarde.
2. Migration avec `ugp_owner`, depuis une tâche à part.
3. Nouvelle version du serveur.
4. `/api/sante`, puis une connexion.
5. Problème : revenir à la version précédente. Une migration doit donc rester compatible avec elle : on ajoute d'abord, on retire à la version suivante.

### Sauvegarde

- Chaque nuit : `pg_dump -Fc` avec `ugp_owner` (avec `ugp_app`, la RLS donnerait une sauvegarde **vide ou en erreur**), plus le dossier des fichiers.
- Chiffrée (`age`), copiée sur un autre site. Clé de déchiffrement gardée **ailleurs**.
- Conservation : 30 jours, 12 mois, puis selon la règle d'archivage de l'administration.
- Une restauration d'essai **chaque trimestre**, suivie de `verifier_audit`. Une sauvegarde jamais restaurée ne compte pas.
- `00_roles.sql` se joue avant toute restauration : `pg_dump` ne contient pas les rôles.

### Tâches de nuit

| Heure | Tâche |
|---|---|
| 01:00 | Sauvegarde |
| 02:00 | `verifier_audit` par organisation, puis envoi de la dernière empreinte hors du serveur |
| 03:00 | `clearsessions`, `purger_fichiers` |
| 05:00 | `alertes` |

`verifier_audit` se lance avec `ugp_owner` : sous `ugp_app`, sans contexte, la fonction ne voit aucune ligne et répondrait à tort que tout va bien.

### Surveillance

Alerte si : `/api/sante` échoue deux minutes ; erreurs 500 ; disque > 80 % ; sauvegarde absente depuis 26 h ; chaîne d'audit rompue ; certificat à moins de 21 jours ; plus de 50 connexions refusées en dix minutes.

### Incident

1. Prévenir le responsable désigné. Noter l'heure.
2. Compte compromis : le désactiver.
3. Doute général : fermer l'accès dans nginx. **Ne rien effacer.**
4. Copier la base et les journaux, puis chercher la cause.
5. Changer les secrets concernés.

---

## 13. Recette finale

Chaque ligne se joue dans un vrai navigateur, avec le bon compte. Automatisez-les avec Playwright.

1. Le gestionnaire crée un don de 1 000 000 USD, joint la convention et l'active.
2. Il enregistre un versement reçu de 400 000 et répartit 600 000 au projet Santé, 300 000 au projet Eau.
3. Il tente de répartir 200 000 de plus : refus « La répartition dépasse le montant du don ».
4. Le point focal Santé se connecte : il voit un projet et « Votre part : 600 000 ». Il ouvre l'adresse du projet Eau : introuvable.
5. Il prépare le PTBA et le soumet. Il ne peut pas l'approuver. Le décideur l'approuve.
6. Il demande 50 000 sur une activité de 40 000 : refus. Il demande une dérogation. Le décideur l'accorde.
7. La demande est signée par les trois personnes, dans l'ordre. Un essai dans le désordre est refusé.
8. Le gestionnaire la marque payée. Les chiffres changent dans la fiche, le PTBA et le tableau de bord, partout de la même façon.
9. Le ministère remplit la mise à jour. Les % ne changent qu'après validation.
10. Une révision du PTBA est approuvée. La version 1 reste consultable et les dépenses sont conservées.
11. Un avenant prolonge le don. La nouvelle date s'applique aux contrôles.
12. L'écran des besoins montre le bon reste à financer.
13. L'administrateur retrouve chaque action dans l'audit et vérifie l'intégrité.
14. Le rapport de synthèse s'imprime et l'export Excel s'ouvre sans avertissement.
15. Tout est refait au téléphone (375 px) et au clavier seul.
16. Un compte est désactivé pendant sa session : il perd l'accès au clic suivant.

---

## 14. Consignes pour un agent

1. Lisez ce plan en entier, puis les fichiers de `plan/`, avant d'écrire du code.
2. Un seul lot à la fois. À la fin, donnez la sortie réelle des tests, pas un résumé optimiste.
3. Une règle manque ou se contredit : **arrêtez-vous et demandez**. N'inventez pas une règle d'argent ou de droits.
4. Une politique RLS vous gêne : la vue ou le test a probablement tort. Ne passez jamais par `ugp_owner` pour contourner.
5. Ne modifiez aucun autre projet de la machine. N'arrêtez aucun conteneur que vous n'avez pas créé.
6. Ne vous connectez à aucune base de production.
7. N'ajoutez pas de dépendance si dix lignes suffisent. Sinon, justifiez-la.
8. Ne poussez et ne déployez rien sans accord.

### Erreurs fréquentes

| Symptôme | Cause probable |
|---|---|
| Toutes les listes sont vides | Contexte non ouvert : `ContexteMiddleware` absent, ou commande sans `ouvrir()` |
| `permission denied for table` | Droits par défaut absents : `00_roles.sql` non joué dans **cette** base |
| `new row violates row-level security` | Mauvais rôle ou mauvaise entité : vérifiez `/api/moi` |
| Tests verts mais fuite en vrai | Tests lancés sous `ugp_owner` sans `SET LOCAL ROLE` |
| `current transaction is aborted` | Erreur SQL attrapée dans une vue : laissez-la remonter |
| `ENREGISTRER_AVANT_DE_SOUMETTRE` | `save()` sans `update_fields=["statut"]` |
| `numero` vide dans la réponse | `refresh_from_db()` oublié |
| 403 sur tous les POST | Jeton CSRF absent : appeler d'abord `GET /api/connexion` |
| `CONTROLE_RAPPORT_EN_RETARD` en démonstration | Projet ancien sans rapport validé : ajoutez-le aux données |

---

## 15. À confirmer avec l'administration

Rien ne bloque le début : la valeur par défaut est déjà en place.

| Question | Par défaut |
|---|---|
| Quelle importance donner à chaque activité ? | 1 pour toutes ; le ministère la règle de 1 à 10 dans le PTBA |
| Qui découpe la convention en composantes ? | Le gestionnaire central |
| Qui signe, et dans quel ordre ? | Responsable du ministère, gestionnaire central, décideur |
| Rythme des mises à jour ? | Trimestriel, 30 jours de délai |
| Un décaissement exige-t-il que les fonds soient reçus ? | Oui, sans dérogation |
| Le budget d'une activité peut-il être dépassé ? | Oui, avec dérogation |
| Le ministère voit-il le montant total d'un don partagé ? | Oui, mais pas les autres projets |
| Suit-on les dons en nature ? | La fiche existe (`en_nature`, valeur estimée), sans suivi des biens |
| Devise de référence ? | Franc de Djibouti |
| Source officielle des taux ? | Saisie manuelle avec source |
| Liste des dons, projets, ministères et besoins ? | Données fictives |
| Un exemple réel de PTBA ? | Colonnes du §10.2 |
| Valeur juridique des signatures ? | Trace d'approbation interne |
| Hébergement et durée d'archivage ? | À décider avant le lot 12 |
| Langues ? | Français ; anglais prévu dans le compte |
| Suit-on les prêts ? | **Tranché le 29/12/2026** : oui, jusqu'à l'entrée en vigueur |
| Conseil des ministres avant le Parlement ? | **Confirmé** : oui (loi n° 17/AN/23/9ème L) |
| Le visa des Finances précède-t-il chaque requête ? | Oui, « non requis » avec motif sinon ; le texte lu date de 2001 |
| Un projet payé seulement en direct par le bailleur a-t-il un compte ? | Oui, à inscrire (compte désigné ou du Trésor) : exigé avant l'exécution |
| Quels accords exigent l'avis du bailleur sur le PTBA ? | Aucun tant que la case n'est pas cochée sur la part du don |
| Date limite d'envoi du PTBA suivant ? | Le 15 novembre, pour tous les accords |
| Qui lève une condition ? | La gestion centrale, avec un motif |
| Toutes les conventions sont-elles ratifiées ? | Non : étape « non requise », avec motif |
| Qui donne le dernier accord sur un décaissement de don ? | Le bailleur, si la convention l'exige ; réponse saisie avec sa pièce |
| Jusqu'où suivre les marchés ? | **Tranché le 30/12/2026** : du TDR au paiement par tranche ; ni décompte de travaux ni comptabilité |
| Exactement 5 millions FDJ : commission des marchés ? | Oui |
| L'accord du bailleur sur un paiement précède-t-il la signature du financement extérieur ? | **Tranché le 30/12/2026** : oui |
| « Financement extérieur » est-il l'étape 2 du circuit ? | Oui, le gestionnaire central |
| Délai et nombre minimal d'offres ? | Aucun imposé ; date limite saisie |
| Quels achats se passent de TDR ou d'appel d'offres ? | Dispense motivée du décideur |
| Heures par semaine, jours ouvrés, jours fériés ? | À donner avant le lot 21 |
| Suit-on le temps réellement passé ? | Non, heures estimées seulement |
| Un compte de simple lecture voit-il les TDR et les DAO ? | Non |
| Qui dépose une convention avec un partenaire ? | Le responsable du ministère, pas le point focal |
| Un ministère lit-il les échanges avec le bailleur ? | Oui, pour ses propres demandes et les dons qui le financent |
| Que veut dire « réalloué » ? | La part qu'un projet fermé a rendue à ses dons, libre pour un autre projet |
