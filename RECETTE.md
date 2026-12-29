# Recette finale (§13 du plan) — 29/12/2026

Jouée par Claude dans un navigateur, sur une base jetable et des données fictives. Les interfaces sont la
version construite, avec la même CSP que `infra/nginx.conf` (servie par Vite, **pas par nginx**).
Rien n'a été corrigé ni poussé pendant la recette. Les écarts 1 à 4 ont été corrigés ensuite, le même jour.

## Résultat des 16 scénarios

| N° | Scénario | Résultat |
|---|---|---|
| 1 | Créer un don, joindre la convention, activer | réussi |
| 2 | Versement reçu et répartition sur deux projets | réussi |
| 3 | Dépasser le montant du don | refusé, bon message |
| 4 | Ce que voit le point focal Santé | réussi (projet Eau introuvable) |
| 5 | PTBA préparé, soumis, approuvé par le décideur | réussi |
| 6 | Dépassement de budget et dérogation | réussi |
| 7 | Trois signatures dans l'ordre, désordre refusé | réussi (refus vérifié par l'API : 422) |
| 8 | Paiement : mêmes chiffres dans la fiche, le PTBA, le tableau de bord | réussi |
| 9 | Mise à jour trimestrielle et validation | réussi. La valeur d'avant validation n'a pas été relevée à l'écran ; un test serveur la couvre |
| 10 | Révision du PTBA, version 1 consultable | réussi |
| 11 | Avenant : la nouvelle date s'applique aux contrôles | réussi |
| 12 | Reste à financer | réussi (93 367 400 et 46 683 700 DJF) |
| 13 | Audit et vérification d'intégrité | réussi, avec l'écart 1 (corrigé depuis) |
| 14 | Rapport imprimé et export Excel | réussi (PDF et fichiers lus) ; **non ouverts dans Excel lui-même** |
| 15 | Téléphone et clavier | **partiel** : 24 écrans en 375 px sans débord ni alerte `axe` ; une demande et une signature au clavier seul. Les 16 scénarios n'ont pas tous été rejoués ainsi |
| 16 | Compte désactivé pendant sa session | réussi |

Contrôles automatisés : SQL vérifié, 293 tests serveur, `check --deploy` sans remarque, `pip-audit` et
`npm audit` sans vulnérabilité, `gitleaks` propre sur l'historique (il ne signale que les deux `.env`,
ignorés par git). Interface : 456 tests à 17:17.

## Écarts

### Corrigés (tests : `backend/tests/test_ecarts_recette.py`, `administration.test.tsx`)

1. **Audit :** le filtre « Avenant » demandait `avenant` au lieu de `don_avenant` ; le filtre « Organisation »,
   d'une table non journalisée, ne trouvait jamais rien non plus. Un test compare la liste aux tables de la base.
2. **Connexion :** bouton « Débloquer » dans Administration → Comptes (administrateur seul), qui vide le compteur.
3. **Excel des projets :** « Alloué (DJF) » et « Payé (DJF) ».
4. **Exports Excel :** libellés de l'écran à la place des codes.

### Ouverts

5. **Aucun test Playwright**, alors que le §13 demande d'automatiser ces scénarios.
6. **Aucune recette par de vrais agents.**

## Question tranchée

Une date d'opération future était acceptée pour un décaissement (essai : 15/01/2028). Décision : la saisie
refuse toute date après aujourd'hui, à la création comme à la correction (`test_regles_decidees.py`).
