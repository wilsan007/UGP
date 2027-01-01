"""Exports Excel : 5 000 lignes au plus, montants numériques, formules neutralisées (plan, §8.4)."""
from io import BytesIO

from django.http import HttpResponse
from openpyxl import Workbook
from openpyxl.cell.cell import ILLEGAL_CHARACTERS_RE

MAX_LIGNES = 5000
DANGEREUX = ("=", "+", "-", "@", "\t", "\r")


def neutraliser(valeur):
    """Une cellule de texte commençant par =, +, -, @, tabulation ou retour chariot est précédée d'une apostrophe.

    Sinon Excel exécuterait une formule saisie par quelqu'un d'autre. Un nombre reste un nombre.
    """
    if not isinstance(valeur, str):
        return valeur
    valeur = ILLEGAL_CHARACTERS_RE.sub("", valeur)  # un fichier Excel ne peut pas les contenir
    return "'" + valeur if valeur.startswith(DANGEREUX) else valeur


def classeur(nom_feuille, entetes, lignes, nom_fichier, total=None):
    """Rend une réponse HTTP `.xlsx` téléchargeable. `total` : le compte entier, quand `lignes` est déjà coupée."""
    total = len(lignes) if total is None else total
    classeur_xlsx = Workbook(write_only=True)  # écrit au fil de l'eau : moins de temps et de mémoire
    feuille = classeur_xlsx.create_sheet(nom_feuille[:31])
    feuille.append([neutraliser(valeur) for valeur in entetes])
    for ligne in lignes[:MAX_LIGNES]:
        feuille.append([neutraliser(valeur) for valeur in ligne])
    if total > MAX_LIGNES:  # une liste coupée sans le dire ferait croire à un total complet
        feuille.append([f"Export limité à {MAX_LIGNES} ligne{'s' if MAX_LIGNES > 1 else ''} sur {total} : "
                        "affinez la recherche."])
    flux = BytesIO()
    classeur_xlsx.save(flux)
    reponse = HttpResponse(flux.getvalue(),
                           content_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")
    reponse["Content-Disposition"] = f'attachment; filename="{nom_fichier}"'
    reponse["X-Content-Type-Options"] = "nosniff"
    return reponse
