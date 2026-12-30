# Indicateurs (KPI) proposés pour le tableau de bord

30/12/2026. **Choix codé le 30/12/2026** : Engagé, et six points de vigilance (projets à surveiller, versements en
retard, argent menacé à l'échéance, dossiers bloqués ou pressés, délai de paiement, résultats atteints). Les jalons en
retard et les activités payées plus que réalisées restent dans les raisons du feu. « Disponible à dépenser » est
écarté : c'est une déduction. À l'écran, « Engagé » s'appelle « En cours de paiement » et « Dépensé » « Décaissé ». Les tableaux ci-dessous décrivent l'état **avant** ce code. Liste tirée du [plan](PLAN_IMPLEMENTATION.md) (§1, les cinq
questions de l'administration) et des colonnes réellement présentes dans la base (migrations jusqu'à `0016`).

**Qui :** Dir = décideur, Ges = gestionnaire central, Min = ministère (responsable, point focal).
**État :** ✔ déjà à l'écran · ◐ données en base, à calculer ou à remonter · ✘ donnée absente.
**P1** = à faire en premier.

Règles gardées : une ligne par devise, total converti seulement si tous les taux existent, prêts jamais
additionnés aux dons, un ministère ne voit que son périmètre.

## 1. Combien a été accordé, reçu, dépensé ?

| P | Indicateur | Définition | Source | État | Qui |
|---|---|---|---|---|---|
| | Accordé, Reçu, Dépensé | Montant des dons en vigueur ; versements reçus ; décaissements **payés** | `v_don` | ✔ | Dir, Ges, Min |
| P1 | Engagé | Décaissements en signature ou signés, pas encore payés | `v_don.engage` | ◐ | Dir, Ges |
| P1 | Disponible à dépenser | reçu − engagé − payé (§7.4). C'est aussi une déduction, mais de trois chiffres | `v_don` | ◐ | Ges, Min |
| P1 | Versements en retard | Prévus, date passée, non reçus : nombre, montant, ancienneté | `versement.date_prevue`, `date_recue` | ◐ (alerte de nuit seulement) | Ges |
| P1 | Consommation contre temps écoulé | % payé du don à côté du % de la durée de la convention écoulée | `v_don`, `date_debut`, `date_fin_courante` | ◐ | Dir, Ges |
| P1 | Argent menacé à l'échéance | Conventions finissant dans moins de 12 mois, avec leur solde non payé | `v_don` | ◐ (le feu regarde 90 jours, sans montant) | Dir, Ges |
| | Accordé non réparti | montant − alloué aux projets | `v_don.alloue` | ◐ | Ges |
| | Évolution sur l'année | Reçu et payé cumulés par mois | `versement.date_recue`, `decaissement.paye_le` | ◐ (demande un graphique) | Dir |

## 2. Où en est chaque projet ?

| P | Indicateur | Définition | Source | État | Qui |
|---|---|---|---|---|---|
| | Avancement, % dépensé, feu et raisons | §7.4 et §7.5, projet par projet | `v_projet` | ✔ | tous |
| P1 | Projets rouges, orange, verts | Compte en tête d'écran, chaque chiffre menant à la liste | feu | ◐ | Dir |
| P1 | Jalons en retard | Nombre et jours de retard | `jalon` | ◐ (dans les raisons du feu) | Ges, Min |
| P1 | Payé plus que réalisé | Activités payées bien au-delà de leur réalisé, avec le montant d'écart | `v_activite.paye`, `attendu` | ◐ (dans le feu) | Dir, Ges |
| P1 | Résultats atteints | Dernière mesure validée contre la cible en vigueur ; indicateurs sans mesure | `v_indicateur` | ◐ | Dir, Min |
| | Taux d'exécution et réalisé du PTBA | §7.4, année en cours | `v_activite` | ✔ | Ges, Min |
| | PTBA non approuvés | Liste | `ptba` | ✔ | Ges, Min |
| | Mises à jour à l'heure | Part des rapports envoyés dans les 30 jours après le trimestre | `rapport.soumis_le` | ◐ | Ges |
| | Conditions non levées | Conditions de l'accord en retard, par projet | `tache.condition`, `don_obligation` | ◐ | Ges, Min |
| | Tâches en retard ou renvoyées | Nombre par ministère | `tache` | ◐ (sur l'écran Projets) | Ges, Min |

## 3. Les décaissements respectent-ils le PTBA, la convention et les signatures ?

| P | Indicateur | Définition | Source | État | Qui |
|---|---|---|---|---|---|
| | Ce qui attend ce compte | Signatures, paiements, validations | « À faire » | ✔ | tous |
| P1 | Délai de paiement | Jours médians entre l'envoi et le paiement, et demandes les plus anciennes en attente | `decaissement.soumis_le`, `paye_le` | ◐ | Dir, Ges |
| | Attente par signataire | Jours médians à chaque rang du circuit | `signature.signe_le` | ◐ | Dir |
| | Délai de réponse du bailleur | Jours entre la demande d'accord et la réponse, par bailleur | `avis_bailleur` | ◐ | Ges |
| | Dérogations | Nombre et montant de l'année, par contrôle | `derogation` | ◐ | Dir |
| | Rejets et annulations | Part des demandes rejetées ou annulées | `decaissement.statut` | ◐ | Ges |

## 4. Quels domaines manquent de financement ?

| P | Indicateur | Définition | Source | État | Qui |
|---|---|---|---|---|---|
| | Besoin, mobilisé, reste, % couvert par domaine | Onglet « À venir » | `v_domaine` | ✔ | Dir, Ges |
| | Besoins sans aucune requête | Besoins exprimés qu'aucun dossier ne porte | `besoin`, `dossier.besoin_id` | ◐ | Dir, Ges |
| | Poids de chaque bailleur | Part du plus gros bailleur dans l'accordé | `v_don` | ◐ (les barres donnent les montants) | Dir |

## 5. Où en est chaque dossier de financement ?

| P | Indicateur | Définition | Source | État | Qui |
|---|---|---|---|---|---|
| | Dossiers par étape | Prêts et dons séparés | `dossier` | ✔ | Dir, Ges |
| P1 | Dossiers bloqués | Sans mouvement depuis 30 jours, avec « chez qui » | `dossier.depuis`, `chez` | ◐ (dans « À faire » du gestionnaire) | Dir |
| P1 | Dates limites proches | Signature ou entrée en vigueur dans moins de 60 jours | `dossier.date_limite` | ◐ | Dir, Ges |
| | Délai requête → entrée en vigueur | Durée médiane, et par étape | `dossier_evenement.date_evenement` | ◐ (peu de sens avec peu de dossiers) | Dir |
| | Taux d'aboutissement | Dossiers entrés en vigueur sur dossiers terminés | `dossier.statut` | ◐ | Dir |

## Ce qu'on ne peut pas encore mesurer

| Indicateur | Ce qui manque |
|---|---|
| Marchés en retard, délai de passation, contrats et tranches à payer, prévision de paiements par mois | Lot 18 (consultations, contrats, tranches) |
| Conventions de partenariat en attente | Lot 19 |
| Demandes de fonds adressées au bailleur, rejetées | Lot 20 |
| Charge du personnel, surcharges | Lot 21 |
| Solde réel du compte du projet | Hors périmètre (pas de comptabilité ni de rapprochement) |

## Conseil

Ne pas tout mettre sur l'écran. Premier lot proposé, les **P1** : une ligne « argent » (accordé, reçu,
engagé, dépensé, disponible), une ligne « alertes » (projets rouges, versements en retard, argent menacé à
l'échéance, dossiers bloqués), puis les résultats et le délai de paiement. Le reste va sur les écrans de détail
ou dans le rapport de synthèse.
