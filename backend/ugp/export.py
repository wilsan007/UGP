"""Exports Excel : 5 000 lignes au plus, montants numériques, formules neutralisées (plan, §8.4)."""
from io import BytesIO

from django.http import HttpResponse
from openpyxl import Workbook

MAX_LIGNES = 5000
DANGEREUX = ("=", "+", "-", "@", "\t", "\r")


def neutraliser(valeur):
    """Une cellule de texte commençant par =, +, -, @, tabulation ou retour chariot est précédée d'une apostrophe.

    Sinon Excel exécuterait une formule saisie par quelqu'un d'autre. Un nombre reste un nombre.
    """
    if isinstance(valeur, str) and valeur.startswith(DANGEREUX):
        return "'" + valeur
    return valeur


def classeur(nom_feuille, entetes, lignes, nom_fichier):
    """Rend une réponse HTTP `.xlsx` téléchargeable."""
    classeur_xlsx = Workbook()
    feuille = classeur_xlsx.active
    feuille.title = nom_feuille[:31]
    feuille.append([neutraliser(valeur) for valeur in entetes])
    for ligne in lignes[:MAX_LIGNES]:
        feuille.append([neutraliser(valeur) for valeur in ligne])
    flux = BytesIO()
    classeur_xlsx.save(flux)
    reponse = HttpResponse(flux.getvalue(),
                           content_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")
    reponse["Content-Disposition"] = f'attachment; filename="{nom_fichier}"'
    reponse["X-Content-Type-Options"] = "nosniff"
    return reponse
