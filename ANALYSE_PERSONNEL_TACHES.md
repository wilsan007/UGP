# Personnel, charge, tâches et vues : ce qu'on reprend des projets existants

Analyse du 30/12/2026, sur la lecture du code. **Rien n'est codé.** Elle complète
[ANALYSE_CYCLE_FINANCEMENT.md](ANALYSE_CYCLE_FINANCEMENT.md), qui traite le financement et les marchés.

Versions lues : Compta `integration/plan6-b` (e18cf82), TOMOTO `main` (5c43a3f), Wadashaqayn `main` (e23dfeb),
UGP `lot-14-dossiers` et la copie de travail `suivi-taches`.

## 1. Le constat

- **UGP ne connaît pas les personnes.** Le responsable d'un projet, d'une activité du PTBA et d'une tâche est un texte
  libre. Tant que c'est le cas, on ne peut calculer ni « mes tâches » ni une charge.
- **Compta est la meilleure source pour les tâches, les vues et la charge.** Son tableau des tâches vient déjà de
  Wadashaqayn, avec des règles déplacées dans la base.
- **Wadashaqayn apporte l'organisation** : hiérarchie, activités récurrentes, liens entre congés, tâches et alertes.
- **TOMOTO n'a pas de module du personnel** : aucune table d'employés, de missions ni de tâches. Il sert aux droits, aux
  circuits, aux marchés et aux échéances.

Technique : TOMOTO se reprend presque tel quel (Django, React). Compta et Wadashaqayn reposent sur Supabase et Tailwind :
on reprend les calculs et les règles, on réécrit les écrans avec les composants d'UGP.

## 2. À reprendre

Priorité : **1** indispensable, **2** utile ensuite, **3** plus tard.

### Personnel

| # | Élément | Source | Priorité | Adaptation |
|---|---|---|:-:|---|
| P1 | Fiche d'un agent : nom, fonction, service, entité, heures par semaine, actif | Compta `employees`, Wadashaqayn `employees` | 1 | Sans salaire, numéro social ni adresse |
| P2 | Lien facultatif entre agent et compte | Wadashaqayn `employees.user_id` | 1 | Un agent peut ne pas avoir de compte |
| P3 | Services et supérieur hiérarchique | Wadashaqayn `departments`, `manager_id` | 2 | L'entité d'UGP reste le niveau supérieur |
| P4 | Équipe d'un projet, avec les rôles | Compta `70_project_members.sql` | 1 | Lot 15 (`projet_membre`) ; Compta a la table et les requêtes, mais aucun écran : à créer |
| P5 | Absences : période et motif simple | Compta `263_absence_registry.sql` | 2 | Une ligne par jour et par agent ; sans soldes ni paie |
| P6 | Import de la liste du personnel | UGP, import Excel existant | 1 | Un type d'import de plus |
| P7 | Organigramme | Wadashaqayn `OrganizationChart` | 3 | Demande P3 |
| P8 | Compétences | Wadashaqayn `employee_skills` | 3 | Seulement pour proposer un remplaçant |

### Assignation et charge

| # | Élément | Source | Priorité | Adaptation |
|---|---|---|:-:|---|
| C1 | Une tâche confiée à une ou plusieurs personnes | Compta `project_task_assignees` | 1 | Remplace le texte `tache.responsable` |
| C2 | Date de début et heures estimées d'une tâche | Compta `project_tasks` | 1 | Sans elles, pas de charge |
| C3 | Charge par personne et par période : capacité, prévu, surcharge, sans responsable | Compta `lib/resourceUsage.ts` | 1 | Fonction pure et testée ; voir les réglages au §5 |
| C4 | Écran de charge, avec le détail par projet | Compta `ResourceUsageView` | 1 | Réécrit avec la `Grille` d'UGP |
| C5 | Avertissement au moment d'assigner | Compta `AssigneeSelect` | 1 | Sur le calcul C3, pas sur celui de `useWorkloadAlert` (10 tâches ou 40 h, sans période) |
| C6 | Pas d'assignation à un absent | Compta `264_absence_guards.sql` | 2 | Demande P5 |
| C7 | Remplaçants proposés, du moins chargé au plus chargé | Compta `417_l17_reaffectation_previsionnel.sql` | 3 | Conçu pour l'atelier : reprendre la règle |
| C8 | Capacité différente selon la période | Compta `708_capacite_ressource.sql` | 3 | Temps partiel, détachement |
| C9 | Temps réellement passé | Compta `project_time_entries` | 3 | À décider (§6) ; sans minuteur |

### Tâches et projets

| # | Élément | Source | Priorité | Adaptation |
|---|---|---|:-:|---|
| T1 | Tâche faite seulement avec sa preuve | Compta `803` | fait | Lot 14 bis, à fusionner |
| T2 | Étapes d'une tâche, avec leur poids | Compta `task_actions`, `800` | 2 | |
| T3 | Priorité et état « bloquée », avec la raison | Compta | 1 | UGP dit déjà chez qui la tâche attend |
| T4 | « B commence après A », sans boucle, avec report automatique | Compta `802_pm_dependances.sql` | 2 | Entre tâches d'un même projet |
| T5 | Une tâche ne sort pas des dates de son projet | Compta `801_pm_bornes_de_dates.sql` | 2 | |
| T6 | Activités récurrentes qui créent leurs tâches | Wadashaqayn `operational_*`, `operational-instantiator` | 2 | Rapports, audits, PTBA ; à joindre aux tâches de nuit |
| T7 | Modèles de tâches par type de projet | Wadashaqayn `task_templates` | 3 | |
| T8 | Risques d'une tâche | Wadashaqayn `task_risks` | 3 | |

### Contrôle et gestion (TOMOTO)

| # | Élément | Source | Priorité | Adaptation |
|---|---|---|:-:|---|
| G1 | Droits d'une personne **sur un projet** | `habilitations/models.py` | 2 | S'ajoute à la RLS par entité, ne la remplace pas |
| G2 | Circuit par type d'objet, avec seuil de montant | `controles/models.py` (`Circuit`, `EtapeCircuit`) | 2 | UGP n'en a qu'un, pour les décaissements |
| G3 | Accord du bailleur | `marches/models.py` (`AvisNonObjection`) | 1 | Lot 16 |
| G4 | Échéances périodiques créées toutes seules, rappel puis escalade | `niveau3_config/services/calendrier.py` | 2 | Se marie avec T6 : un seul mécanisme |
| G5 | Marchés, contrats, avenants, garanties | `marches/` | 2 | Lot 18 |
| G6 | Compte bancaire du projet | `financements/models.py` | 1 | Lot 15 |
| G7 | Cible d'un indicateur révisée à une date | `moteur/models.py` (`RevisionObjectif`) | 2 | Lot 17 |

La partie finances de TOMOTO (F1 à F21) et le circuit TDR → contrat → paiement ont leur propre analyse :
[ANALYSE_CIRCUIT_DECAISSEMENT.md](ANALYSE_CIRCUIT_DECAISSEMENT.md).

## 3. Les 19 vues de Compta

| Vue | Décision | Pourquoi |
|---|---|---|
| Tableau | **Reprendre** | La liste du lot 14 bis existe ; ajouter personnes, dates, étapes |
| Mes tâches | **Reprendre** | Par identifiant : Compta compare le nom écrit |
| Kanban | **Reprendre** | Glisser vers « Faite » doit demander le document |
| Gantt | **Reprendre** | UGP n'a qu'une frise des projets ; `ganttModel.ts` se récupère |
| Calendrier | **Reprendre** | Tâches, jalons, obligations et absences ensemble |
| Charge des personnes | **Reprendre** | C3 et C4 |
| Points d'attention | **Compléter l'existant** | Feu et « À faire » existent ; ajouter sans responsable, bloquée, surcharge |
| Dossiers de documents | **Reprendre** | Les pièces d'un projet et de ses tâches au même endroit |
| Activité récente | Ensuite | L'audit et les événements existent ; il manque un fil par projet |
| Tableau croisé | Ensuite | Personnes × états |
| Avancement restant (burndown) | Ensuite, à réécrire | Compta date une tâche finie par son échéance, pas par son achèvement réel |
| Chronologie | Fondre dans le calendrier | Liste « aujourd'hui, à venir, passé » |
| Notifications | Déjà là | La cloche |
| Graphiques | Ne pas reprendre | Le plan §10.2 impose des barres avec valeurs, déjà en place |
| Carte mentale, blocs, grand écran | Ne pas reprendre | Mêmes données, aucune information nouvelle |
| Messagerie, documents rédigés | Ne pas reprendre | Hors du besoin ; les échanges datés d'une tâche suffisent |

## 4. Les interactions entre modules

Dans Wadashaqayn et Compta, l'intérêt vient des liens entre les modules. À reproduire dans UGP :

```
agent ── membre de ──► projet ──► activité du PTBA ──► tâche ──► preuve
  │                                                      ▲
  ├── absence ──► capacité ──► charge ◄── heures estimées ┘
  │                              └──► surcharge ──► point d'attention, notification
  └── supérieur ──► reçoit les alertes de son service
activité récurrente ──► crée les tâches, déjà assignées
```

**Un lien à ne pas reprendre :** dans les deux projets, les tâches finies font avancer le projet. Dans UGP, l'avancement
vient des activités du PTBA et des mises à jour validées (plan §7.4). Une tâche reste une preuve de travail, jamais un
second calcul de l'avancement.

## 5. Pièges trouvés

1. **Capacité de Compta** : 35 h par défaut, semaine du lundi au vendredi, jours fériés non retirés. À régler pour
   Djibouti (jours ouvrés à confirmer avec l'administration).
2. **Wadashaqayn, « Assignation intelligente » et « Planification des capacités »** : ces composants ne sont branchés
   sur aucun écran. Le premier contient des parties factices, et plafonne la charge à 100 % avant de tester si elle
   dépasse 100 % : la surcharge n'y est jamais signalée.
3. **Wadashaqayn, alertes de surcharge** : certaines lisent `capacity_planning`, que rien n'alimente dans le code lu.
4. **Wadashaqayn, identités** : une personne est désignée tantôt par sa fiche, tantôt par son compte, tantôt par son nom.
   UGP doit avoir un seul identifiant : l'agent.
5. **Migrations** : `0008` est non commitée ici ; `0009` et `0010` sont dans la copie `suivi-taches`, en cours de
   modification. Fusionner avant d'ajouter une table.

## 6. À décider

| Question | Proposition par défaut |
|---|---|
| Le plan (§1) refuse la « gestion fine des tâches » et le lot 14 bis écarte le kanban et les sous-tâches. L'amender ? | Oui : tâches, vues et charge entrent ; paie, soldes de congés, messagerie et minuteur restent dehors |
| Qui est dans la liste du personnel ? | La centrale et les unités de gestion ; chaque ministère ne voit que ses agents |
| Suit-on le temps réellement passé ? | Non au début : heures estimées seulement |
| Jours ouvrés, heures par semaine, jours fériés ? | À donner par l'administration |

## 7. Ordre proposé

| Étape | Contenu | Fini quand |
|---|---|---|
| 0 | Fusionner `0008`, puis `0009` et `0010` | Une seule branche, tous les tests verts |
| 1 | P1, P2, P4, P6, C1, C2, T3, G6 | Aucun responsable n'est plus un simple texte |
| 2 | Mes tâches, Kanban, Calendrier, Gantt, Dossiers de documents | Vues en clair, en sombre et à 375 px |
| 3 | C3, C4, C5, puis P5 et C6 | Une surcharge se voit avant d'assigner |
| 4 | T2, T4, T5, T6 et G4 | Une obligation périodique crée sa tâche sans saisie |
| 5 | G3, G5, G2, G1 | Lots 16 à 18 du plan |
