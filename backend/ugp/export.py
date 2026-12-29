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


def classeur(nom_feuille, entetes, lignes, nom_fichier):
    """Rend une réponse HTTP `.xlsx` téléchargeable."""
    classeur_xlsx = Workbook()
    feuille = classeur_xlsx.active
    feuille.title = nom_feuille[:31]
    feuille.append([neutraliser(valeur) for valeur in entetes])
    for ligne in lignes[:MAX_LIGNES]:
        feuille.append([neutraliser(valeur) for valeur in ligne])
    if len(lignes) > MAX_LIGNES:  # une liste coupée sans le dire ferait croire à un total complet
        feuille.append([f"Export limité à {MAX_LIGNES} ligne{'s' if MAX_LIGNES > 1 else ''} sur {len(lignes)} : "
                        "affinez la recherche."])
    flux = BytesIO()
    classeur_xlsx.save(flux)
    reponse = HttpResponse(flux.getvalue(),
                           content_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")
    reponse["Content-Disposition"] = f'attachment; filename="{nom_fichier}"'
    reponse["X-Content-Type-Options"] = "nosniff"
    return reponse
