# Du besoin à la clôture : ce qu'UGP couvre, ce qui manque, ce qu'on peut reprendre

Analyse du 29/12/2026, sur la lecture du code d'UGP, de TOMOTO et de compta. Les **prêts**
sont tranchés le même jour : suivis jusqu'à l'entrée en vigueur. Le [plan](PLAN_IMPLEMENTATION.md) est amendé
en conséquence (lots 14 à 20, soit A à G ci-dessous). **Rien n'est codé.**

> **Le §2 est remplacé par [PARCOURS_PROJET_FINANCE.md](PARCOURS_PROJET_FINANCE.md)**, établi sur des textes officiels.

## 1. Le constat

UGP commence trop tard. Il connaît le don **signé** et ce qui suit : versements, PTBA, décaissements, rapports.
Tout ce qui précède (requête, étude, négociation, ratification) et la mise en place de l'unité de gestion
n'existent pas. Trois faits vérifiés dans la base :

- **Un don devient actif avec une simple date de signature** (`01_tables.sql`, `regle_don`). On peut donc le
  répartir, enregistrer des fonds reçus et payer sans trace de ratification ni d'entrée en vigueur.
- **L'étape d'un projet est une liste libre** de six valeurs. On passe d'« identification » à « clôture » sans
  condition, sans pièce et sans date (`regle_projet` ne contrôle pas `etape`).
- **Le bailleur ne valide rien** : les trois signataires d'un décaissement sont tous nationaux.

## 2. Le parcours complet, étape par étape

✔ couvert · ◐ en partie · ✘ absent

| # | Étape | UGP | Ce qui manque | Où le prendre |
|---|---|:-:|---|---|
| 1 | Besoin exprimé | ✔ | Le lien entre un besoin et une requête | UGP (`besoin`) |
| 2 | Requête de financement au bailleur | ✘ | Date, montant demandé, lettre, réponse | À créer |
| 3 | Étude, évaluation, allers-retours | ✘ | Échanges datés : qui attend qui, depuis quand | À créer, sur le modèle des avis de TOMOTO |
| 4 | Accord de principe, négociation | ✘ | Montant négocié, version du projet de convention | À créer |
| 5 | Signature de la convention | ◐ | Une date et une pièce ; pas de signataires | UGP (`don`, `document`) |
| 6 | Conseil des ministres, Parlement, promulgation | ✘ | Dates, références des textes, pièces | À créer |
| 7 | Entrée en vigueur, conditions préalables | ◐ | Les obligations existent mais ne bloquent rien | UGP (`don_obligation`) + dates de l'`Accord` de TOMOTO |
| 8 | Unité de gestion et équipe désignées | ✘ | `responsable` est un simple texte | compta (`project_members`) |
| 9 | Ouverture du compte | ✘ | Banque, type, numéro masqué | TOMOTO (`CompteBancaire`) |
| 10 | Premiers fonds reçus | ✔ | | UGP (`versement`) |
| 11 | Montage : composantes | ✘ | Projet → composante → activité | TOMOTO (axe hiérarchique), en table simple |
| 12 | Résultats attendus | ✘ | Indicateur, départ, cible, mesuré | TOMOTO (`IndicateurPhysique`) |
| 13 | PTBA | ✔ | Le rattachement à une composante | UGP |
| 14 | Conventions de partenariat | ✘ | Partenaire, montant, circuit de validation, avenants | TOMOTO (`Contrat`, `Circuit`) |
| 15 | Appels d'offres, DAO | ✘ | Plan de passation, méthode, calendrier, attribution | TOMOTO (`marches`) |
| 16 | Avis de non-objection du bailleur | ✘ | Demande, réponse, pièces, blocage | TOMOTO (`AvisNonObjection`) |
| 17 | Décaissement, signatures nationales | ✔ | Le lien avec un marché ou une convention | UGP |
| 18 | Co-validation du bailleur (dons) | ✘ | L'accord du bailleur avant le paiement | Avis de TOMOTO + contrôles d'UGP |
| 19 | Demande de fonds au bailleur | ✘ | Préparée, soumise, acceptée ou rejetée | TOMOTO (`DemandeRetrait`), très allégé |
| 20 | Suivi trimestriel, feu, alertes | ✔ | La mesure des résultats | UGP |
| 21 | Clôture | ◐ | Rapport final, solde rendu, compte fermé | UGP (`statut`) |

« DOI » est lu ici comme **DAO**, dossier d'appel d'offres. À corriger si c'est autre chose.

## 3. Ce qui se reprend, et à quel prix

Les spécialités sont l'inverse de ce qu'on pourrait croire : **TOMOTO** porte la finance des bailleurs et les
marchés ; **compta** porte les tâches, l'équipe et l'invitation.

### TOMOTO : même technique qu'UGP (Django, React, TanStack)

Source : la branche `audit-corrections`, déjà utilisée par le plan. La branche principale n'a pas ces écrans.

| À reprendre | Effort | Adaptation |
|---|---|---|
| Avis de non-objection (`marches/avis.py`, 223 lignes) | Faible | L'ouvrir à d'autres objets que le marché |
| Plan de passation et ses étapes (`marches/plan.py`, `PlanPage`, `LignePage`) | Moyen | Retirer les catégories comptables |
| Contrats, avenants, garanties (`marches/contrats.py`, `ContratPage`) | Moyen | Sert aussi aux conventions de partenariat |
| Circuit par type d'objet (`Circuit`, `EtapeCircuit`) | Moyen | UGP n'a qu'un circuit, réservé aux décaissements |
| Indicateurs, réalisations, révision d'une cible (`IndicateurPhysique`, `RealisationPhysique`, `RevisionObjectif`) | Faible | Ajouter la valeur de départ |
| Comptes bancaires (`CompteBancaire`) | Faible | Une fiche, sans rapprochement |
| Demandes de fonds (`decaissements`) | Élevé | Lié au grand livre : reprendre les états, pas le code |

**Ne pas prendre** : écritures, journaux, décomptes et paiements de marché, oppositions, fiscalité, trésorerie.

### compta : autre technique (Supabase, Tailwind)

Ses fichiers ne se copient pas dans UGP. On reprend la règle et on réécrit l'écran.

| À reprendre | Effort | Remarque |
|---|---|---|
| Membres d'un projet avec leur rôle (`project_members`) | Faible | Remplace le champ texte `responsable` |
| Invitation : lien, renvoi, retrait (`TeamPage`, `AcceptInvitationPage`) | Moyen | UGP n'envoie aucun courriel : il faut un serveur d'envoi |
| « Pas de validation sans preuve » (`803_pm_preuve_obligatoire_action.sql`) | Faible | À appliquer aux étapes du dossier |
| Points d'attention (`projectAttention.ts`) | Nul | Les seuils du feu d'UGP sont déjà les mêmes |

**Ne pas prendre** : kanban, chat, carte mentale, minuteur, paie, congés. L'administration centrale suit des
projets, elle ne gère pas les tâches quotidiennes des unités.

**Révisé le 29/12/2026, à la demande du responsable du projet :** le suivi des tâches est repris, avec la preuve
obligatoire (lot 14 bis). Kanban, chat, carte mentale et minuteur restent écartés.

### Pourquoi « importer » n'est pas « copier »

Dans UGP les règles vivent dans PostgreSQL et chaque ministère ne voit que ses lignes. Dans TOMOTO elles vivent
surtout dans des services Python, avec des droits par projet. Chaque reprise demande donc une table, sa
politique de sécurité, ses déclencheurs et ses tests. Les écrans se reprennent plus directement.

## 4. La proposition

### L'idée centrale : le dossier de financement

Un **dossier** naît à la requête et **donne naissance au don** à la signature. Il porte des **étapes** jamais
effacées : date, auteur, pièce, et « chez qui est le dossier » (ministère, centrale, bailleur, gouvernement,
Parlement). Un aller-retour est une étape de plus, pas une correction. On voit ainsi où un dossier attend, et
depuis combien de jours.

```
besoin → DOSSIER ──────────────────────────────► don → projet → PTBA → décaissement
         requête · étude · négociation · signature            │      │        │
         Conseil des ministres · Parlement ·                  │      │        └ accord du bailleur
         promulgation · entrée en vigueur                     │      └ marché, convention → avis
                                                              └ équipe, compte, composantes, résultats
```

### La co-validation du bailleur, pour les dons

1. La demande suit les trois signatures nationales, comme aujourd'hui.
2. Si la convention l'exige, elle attend ensuite l'accord du bailleur.
3. Le gestionnaire enregistre la réponse avec la lettre du bailleur ; un refus est motivé.
4. **La base refuse le paiement** tant que l'accord manque.

L'exigence se règle don par don, avec un seuil de montant possible. Au début le bailleur n'a pas de compte :
sa réponse est saisie et prouvée par une pièce.

### Les écrans restent sept

« Dons » devient « Financements » (dossiers, puis dons). La fiche projet gagne les onglets Équipe et compte,
Composantes et résultats, Marchés, Conventions. Le tableau de bord gagne « Dossiers en cours, par étape ».

### Les lots, dans l'ordre

| Lot | Contenu | Fini quand |
|---|---|---|
| A | Dossier de financement et ses étapes | Un don ne s'active plus sans entrée en vigueur ; les dons existants restent valables |
| B | Conditions préalables, équipe, compte bancaire | Un projet ne passe en exécution qu'avec une équipe et un compte |
| C | Avis du bailleur et co-validation des décaissements | Un paiement sans accord exigé est refusé par la base |
| D | Composantes et résultats attendus | La mise à jour trimestrielle mesure les indicateurs |
| E | Plan de passation, DAO, contrats | Un marché soumis à avis ne se signe pas sans lui |
| F | Conventions de partenariat et leur circuit | Un décaissement se rattache à un marché ou à une convention |
| G | Demandes de fonds au bailleur, invitation par courriel | Une demande rejetée se reprend sans perdre son historique |

Les lots A et C répondent au cœur de la demande. E est le plus gros, et celui où TOMOTO apporte le plus.

## 5. À décider avant de coder

| Question | Proposition par défaut |
|---|---|
| Suit-on aussi les **prêts** ? | **Tranché** : oui, jusqu'à l'entrée en vigueur ; l'exécution reste réservée aux dons |
| Ordre entre Conseil des ministres et Parlement ? | Conseil d'abord (projet de loi), Parlement ensuite ; à confirmer par l'administration |
| Tous les dons passent-ils au Parlement ? | Non : étape « non requise » possible, avec motif |
| Qui est le co-validateur d'un décaissement ? | Le bailleur, en plus des signatures nationales |
| Marchés : suivi ou gestion complète ? | Suivi (calendrier, avis, contrat), sans décomptes ni comptabilité |

Les quatre autres réponses sont inscrites au §15 du plan comme valeurs par défaut, à confirmer.
