# De l'activité validée au paiement : ce qui existe, ce qu'on reprend, ce qu'on crée

Écrit le 30/12/2026, d'après le circuit décrit par le responsable du projet. Sources lues sans rien y modifier :
TOMOTO, branche `main` (`5c43a3f`) ; Compta, `integration/plan6-b` (`e18cf82`). Aucun code écrit.
Complète [ANALYSE_PERSONNEL_TACHES.md](ANALYSE_PERSONNEL_TACHES.md) et [ANALYSE_CYCLE_FINANCEMENT.md](ANALYSE_CYCLE_FINANCEMENT.md).

## 1. Le constat

- **UGP commence trop tard.** Aujourd'hui une activité approuvée mène droit à la demande de décaissement. Le TDR,
  l'appel d'offres, les offres, le contrat et les livrables n'existent pas ; le bénéficiaire est un texte libre.
- **TOMOTO couvre le milieu** : seuils, plan de passation, avis du bailleur, contrat, avenants, garanties, prévisions.
- **Trois maillons ne sont dans aucun des projets lus** : le TDR, les offres reçues avec leur évaluation, les livrables
  avec leurs tranches de paiement. Ils sont à créer. (Les demandes d'achat de Compta n'ont pas d'offres reçues.)

## 2. Le circuit, étape par étape

Chaque étape ouvre **sa tâche** : un responsable, une échéance, un document attendu.

| # | Étape | Chez qui | Document qui la termine | UGP | TOMOTO |
|---|---|---|---|:-:|---|
| 1 | Activité approuvée dans le PTBA | Décideur | PTBA approuvé | ✔ | |
| 2 | TDR rédigé, montant estimé | Ministère | TDR | ✘ | ✘ à créer |
| 3 | Avis de non-objection sur le TDR | Bailleur | Réponse du bailleur | ✘ | `AvisNonObjection` |
| 4 | Choix de la procédure selon le montant | Automatique | | ✘ | `MethodePassation` |
| 5a | **5 millions FDJ ou plus** : dossier visé par la commission des marchés | Commission | Décision de la commission | ✘ | ✘ à créer |
| 5b | **Moins de 5 millions** : procédure interne, sans commission | Ministère | | ✘ | ✘ à créer |
| 6 | Appel d'offres publié, avec sa date limite (**dans les deux cas**) | Ministère | Avis publié | ✘ | Dates de `LignePassation` |
| 7 | Toutes les offres reçues, enregistrées | Ministère | Chaque offre, avec sa date | ✘ | ✘ à créer |
| 8 | Évaluation, choix du mieux-disant | Ministère ou commission | Procès-verbal | ✘ | ✘ à créer |
| 9 | Avis du bailleur sur le choix ou le contrat, si la convention l'exige | Bailleur | Réponse | ✘ | `AvisNonObjection` |
| 10 | Contrat signé : durée, calendrier, livrables, tranches | Ministère et titulaire | Contrat signé | ✘ | `Contrat`, `AvenantContrat` |
| 11 | Livrable remis, puis accepté | Titulaire, puis ministère | Livrable et PV d'acceptation | ✘ | ✘ à créer |
| 12 | Demande de décaissement de la tranche | Ministère | Facture | ✔ | |
| 13 | Avis de non-objection sur le paiement | Bailleur | Réponse | ✘ | `AvisNonObjection` |
| 14 | Validation du financement extérieur, puis du décideur | Centrale | Signatures | ✔ | |
| 15 | Paiement | Centrale | Référence de paiement | ✔ | |

Les étapes 11 à 15 recommencent pour chaque tranche, 3 ou 4 en général.

## 3. Les règles que la base doit garantir

1. **Seuil** : converti en francs au taux connu à la date du TDR. Sans taux, l'étape est refusée, jamais estimée.
2. **Offre retenue au-dessus du seuil** alors que la procédure était interne : contrat refusé, retour à la commission.
3. **Fractionnement** : plusieurs consultations sous le seuil pour une même activité, dont la somme l'atteint, déclenchent une alerte.
4. **Offres** : aucun montant saisi avant la date limite. Une offre en retard est enregistrée « hors délai » et non évaluée.
5. **Mieux-disant** : note technique et note financière, avec des poids fixés **avant** l'ouverture. Retenir une autre offre
   que la première exige un motif. « Mieux-disant » n'est pas « moins cher ».
6. **Tranches** : leur somme égale le montant du contrat, au franc près. Une tranche ne se paie qu'une fois, et seulement
   si ses livrables sont acceptés. Une avance de démarrage est une tranche sans livrable, signalée comme telle.
7. **Paiement** : bénéficiaire, devise et activité viennent du contrat ; ils ne se ressaisissent pas.
8. **Tâches** : c'est l'étape qui ferme la tâche, jamais l'inverse. Déposer le document et finir l'étape sont un seul geste.

## 4. Ce qu'on reprend de TOMOTO, côté finances

Priorité : **1** indispensable au circuit, **2** utile ensuite, **3** plus tard.

| # | Élément | Source TOMOTO | Prio. | Ce que cela apporte à UGP |
|---|---|---|:-:|---|
| F1 | Seuils par devise et par période | `marches/plan.py`, `MethodePassation` | 1 | Le seuil de 5 millions se règle sans toucher au code |
| F2 | Avis de non-objection : demande, réponse, pièces, ancienneté | `marches/avis.py` | 1 | Un seul mécanisme pour TDR, choix, contrat et paiement |
| F3 | Plan de passation : dates prévues et réelles | `LignePassation`, `EtapeAvancement` | 1 | Le retard d'un appel d'offres se voit |
| F4 | Contrat, avenants numérotés, garanties, alertes d'échéance | `marches/contrats.py` | 1 | Échéancier et fin de contrat surveillés |
| F5 | **Argent réservé par un contrat signé** | `budget/engagements.py`, `Engagement` | 1 | Voir §5 : le trou le plus important d'aujourd'hui |
| F6 | Liste des fournisseurs, consultants et bénéficiaires | `referentiels/models.py`, `Tiers` | 1 | Fin du texte libre ; historique par titulaire |
| F7 | Paiement par étape avec avancement qui ne recule pas, soumis et certifié par deux personnes | `marches/decomptes.py` | 1 | Modèle des livrables acceptés |
| F8 | Facture en double refusée | contrôle `PIE-DOUBLON` | 1 | UGP n'enregistre pas le numéro de facture |
| F9 | Paiement direct par le bailleur | `decaissements/models.py`, `TypeDemande` | 1 | Voir §5 : impossible à enregistrer aujourd'hui |
| F10 | Prévisions mois par mois | `tresorerie/services.py` (`projection`) | 2 | Calculées depuis les tranches : quand demander l'argent |
| F11 | Demandes de fonds : soumise, acceptée, rejetée, reprise | `decaissements/services.py` | 2 | Lot 20 |
| F12 | Date limite de décaissement, distincte de la fin de convention | `Accord` | 2 | Payer après la clôture, si l'accord le permet |
| F13 | Avances à justifier, avec délai et relance | `avances/services.py` | 2 | Missions, ateliers, avances de démarrage |
| F14 | Retenue de garantie et date de libération | `marches/retenues.py` | 2 | Travaux surtout |
| F15 | Reste d'un contrat reporté sur l'année suivante | `marches/reliquat.py` | 2 | Contrats à cheval sur deux PTBA |
| F16 | Décaissé par mois, cumul et comparaison au prévu | `niveau4_reporting/decaissements/moteur.py` | 2 | En tableaux et barres, comme le demande le plan |
| F17 | Liste de contrôle avant paiement, réglable | `tresorerie/models.py`, `ChecklistOP` | 2 | Pièces exigées selon le type d'achat |
| F18 | Montant en toutes lettres sur le bordereau | `core/lettres.py` | 2 | Petit ajout |
| F19 | Catégories de dépenses, plafond et part financée | `Categorie`, `RegleFinancementCategorie` | 3 | Si vos conventions en contiennent |
| F20 | Suivi du compte désigné et solde du relevé | `suivi_conventions/`, `SoldeReleve` | 3 | Après le lot 15 |
| F21 | Dépense partagée entre plusieurs bailleurs | `financements/cles.py` | 3 | UGP lie une activité à un seul don |

**À laisser dans TOMOTO** : écritures, journaux, plan comptable, rapprochement bancaire, chèques et caisse, taxes,
oppositions, commissions bancaires, formulaires propres à la BAD, au FED et au FIDA.

## 5. Deux trous dans UGP aujourd'hui

- **Un contrat signé ne réserve rien.** « Engagé » ne compte que les décaissements en signature ou signés. On peut donc
  signer deux contrats de 8 millions sur une activité de 10 millions sans alerte avant le paiement. F5 le corrige.
- **Un paiement direct est refusé.** Le contrôle `FONDS_RECUS`, sans dérogation, exige que l'argent soit arrivé. Or, en
  paiement direct, le bailleur paie le titulaire sans passer par l'administration. F9 enregistre la réception et le paiement ensemble.

## 6. Exemple

Étude estimée à 12 millions FDJ, 4 tranches. Le montant passe le seuil : la commission intervient.

| Tranche | Livrable | Part | Montant |
|---|---|--:|--:|
| 1 | Rapport de démarrage | 20 % | 2 400 000 |
| 2 | Rapport intermédiaire | 30 % | 3 600 000 |
| 3 | Rapport provisoire | 30 % | 3 600 000 |
| 4 | Rapport final accepté | 20 % | 2 400 000 |
| | **Contrat** | **100 %** | **12 000 000** |

À la signature, 12 millions sont réservés sur l'activité. À chaque livrable accepté, une tâche « demander le décaissement »
s'ouvre avec le montant, le bénéficiaire et l'activité déjà remplis.

## 7. À confirmer

| Question | Par défaut |
|---|---|
| Exactement 5 millions : commission ou non ? | Commission |
| L'avis du bailleur sur un paiement vient-il avant la signature du financement extérieur ? | **Tranché le 30/12/2026** : avant |
| Cet avis est-il exigé pour chaque paiement ? | Réglé par convention : toujours, au-dessus d'un montant, ou jamais |
| « Financement extérieur » est-il l'étape 2 actuelle (gestionnaire central) ? | Oui |
| Délai minimal d'un appel d'offres, nombre minimal d'offres ? | Aucun imposé ; la date limite se saisit |
| Poids technique et financier ? | Saisis pour chaque consultation |
| Quels achats se passent de TDR ou d'appel d'offres (salaires, missions, gré à gré) ? | Dispense motivée, accordée par le décideur |

Le seuil et les étapes viennent de vous : les textes officiels sur les marchés publics n'ont pas été vérifiés.
