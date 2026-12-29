#!/bin/sh
# Réécrit, dans SUIVI.md, le bloc « Où le travail s'est arrêté » à partir de git et des fichiers.
# Usage : sh scripts/etat.sh      (ne lance aucun test, n'écrit que dans SUIVI.md)
# Les hooks de .claude/settings.json le lancent aussi à la fin de chaque réponse de Claude.
set -eu
cd "$(dirname "$0")/.."
export GIT_OPTIONAL_LOCKS=0   # ne pas gêner un « git commit » lancé au même moment

# Les fichiers modifiés ou nouveaux, hors ceux du suivi lui-même, du plus récent au plus ancien.
recents() {
    git -c core.quotepath=off ls-files -mo --exclude-standard -- . \
        ':!SUIVI.md' ':!CLAUDE.md' ':!scripts/etat.sh' ':!.claude' |
        while IFS= read -r f; do [ -f "$f" ] && printf '%s\n' "$f"; done |
        tr '\n' '\0' | xargs -0 ls -td 2>/dev/null | head -8
}

bloc=$(mktemp)
sortie=$(mktemp)
trap 'rm -f "$bloc" "$sortie"' EXIT

{
    echo "Dernier changement relevé le $(date '+%d/%m/%Y à %H:%M')."
    echo
    echo "- Branche : \`$(git rev-parse --abbrev-ref HEAD)\`"
    echo "- Dernier commit : \`$(git log -1 --format='%h')\` du $(git log -1 --format='%ad' --date=format:'%d/%m %H:%M'), $(git log -1 --format='%s')"
    echo "- Fichiers non commités : $(git status --porcelain --untracked-files=all | wc -l | tr -d ' ')"
    echo "- Dernière migration : \`$(ls backend/ugp/migrations/0*.py | tail -1 | xargs basename)\`"
    echo "- Fichiers de tests : $(ls backend/tests/test_*.py | wc -l | tr -d ' ') serveur, $(find frontend/src -name '*.test.ts*' | wc -l | tr -d ' ') interface"
    echo
    liste=$(recents)
    if [ -n "$liste" ]; then
        echo "Derniers fichiers touchés (là où le travail en était) :"
        echo
        printf '%s\n' "$liste" | while IFS= read -r f; do
            echo "- $(date -r "$f" '+%d/%m %H:%M') \`$f\`"
        done
    else
        echo "Rien en attente : tout est commité."
    fi
} > "$bloc"

# Les deux repères doivent être là, une seule fois et dans l'ordre : sinon on ne touche à rien.
awk -v bloc="$bloc" '
    /^<!-- etat:debut -->$/ { print; while ((getline ligne < bloc) > 0) print ligne; debut++; saute = 1; next }
    /^<!-- etat:fin -->$/   { if (saute) fin++; saute = 0 }
    !saute
    END { exit !(debut == 1 && fin == 1) }
' SUIVI.md > "$sortie" || {
    echo "SUIVI.md : repères etat:debut et etat:fin absents, en double ou inversés ; fichier inchangé." >&2
    exit 1
}

# Ne réécrire que si autre chose que l'heure du relevé a changé.
sans_heure() { grep -v '^Dernier changement relevé le ' "$1"; }
[ "$(sans_heure SUIVI.md)" = "$(sans_heure "$sortie")" ] || cat "$sortie" > SUIVI.md

sed -n '/^<!-- etat:debut -->$/,/^<!-- etat:fin -->$/p' SUIVI.md | sed '1d;$d'
