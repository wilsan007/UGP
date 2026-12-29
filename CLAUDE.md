# UGP — reprise du travail

@SUIVI.md

Règles de suivi, à appliquer sans qu'on le demande :

1. **Au début d'une session**, lancer `sh scripts/etat.sh` et comparer le résultat avec « En cours »
   dans `SUIVI.md`. Si le travail a avancé sans que le fichier le dise, le corriger d'abord.
2. **Avant de commencer une tâche**, l'écrire dans « En cours » avec ses étapes. Ainsi, une coupure
   (limite d'usage, session fermée) ne fait rien perdre.
3. **À chaque étape finie**, la cocher. **À la fin de la tâche**, mettre à jour « Ce qui est fait » et
   « Ce qui reste à faire », puis relancer `sh scripts/etat.sh`.
4. Une autre session peut travailler dans le même dossier : ne pas reprendre une tâche « En cours »
   dont les fichiers viennent d'être modifiés sans avoir demandé.

Le plan complet et ses règles absolues sont dans `PLAN_IMPLEMENTATION.md`.
