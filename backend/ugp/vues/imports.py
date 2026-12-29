"""Import Excel/CSV : modèle à remplir, contrôle sans écriture, puis import (tout ou rien).

Le fond vient de compta (`ImportPage`, `importConfig`) : on charge un tableur, on contrôle chaque ligne,
on ne garde que si rien n'est refusé. Les règles, elles, sont celles d'UGP : la ligne passe par le
sérialiseur de la saisie puis par les déclencheurs (voir `ugp/imports.py`).
"""
from django.http import HttpResponse
from rest_framework.decorators import api_view, parser_classes, permission_classes
from rest_framework.exceptions import PermissionDenied
from rest_framework.parsers import MultiPartParser
from rest_framework.response import Response

from .. import imports as module
from ..acces import SessionComplete
from ..erreurs import reponse
from ..fichiers import TAILLE_MAX

PERMIS = {"donateurs": ("administrateur", "gestionnaire"), "dons": ("gestionnaire",), "projets": ("gestionnaire",)}
EXTENSIONS = (".xlsx", ".csv")
CLASSEUR = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"


def _permis(request, genre):
    """Rend une réponse si le genre est inconnu ; lève si le rôle n'a pas le droit d'importer ce genre."""
    if genre not in PERMIS:
        return reponse(404, "INTROUVABLE")
    if not request.user.est_centrale or request.user.role not in PERMIS[genre]:
        raise PermissionDenied("ROLE_NON_AUTORISE")
    return None


@api_view(["GET"])
@permission_classes([SessionComplete])
def modele(request, genre):
    refus = _permis(request, genre)
    if refus is not None:
        return refus
    reponse_modele = HttpResponse(module.modele(genre), content_type=CLASSEUR)
    reponse_modele["Content-Disposition"] = f'attachment; filename="{module.TYPES[genre]["modele"]}"'
    reponse_modele["X-Content-Type-Options"] = "nosniff"
    return reponse_modele


@api_view(["POST"])
@parser_classes([MultiPartParser])
@permission_classes([SessionComplete])
def importer(request, genre):
    refus = _permis(request, genre)
    if refus is not None:
        return refus
    fichier = request.FILES.get("fichier")
    if fichier is None:
        return reponse(422, "SAISIE_INVALIDE", "fichier", "Choisissez un fichier.")
    if fichier.size == 0:
        return reponse(422, "SAISIE_INVALIDE", "fichier", "Ce fichier est vide.")
    if fichier.size > TAILLE_MAX:
        return reponse(422, "SAISIE_INVALIDE", "fichier", "Ce fichier dépasse 10 Mo.")
    if not (fichier.name or "").lower().endswith(EXTENSIONS):
        return reponse(422, "SAISIE_INVALIDE", "fichier", "Tableur attendu : un fichier .xlsx ou .csv.")
    try:
        tetes, lignes = module.lire(fichier.read(), fichier.name or "")
    except ValueError as erreur:
        return reponse(422, "SAISIE_INVALIDE", "fichier", str(erreur))
    if request.query_params.get("controler") == "1":  # premier temps : on ne garde qu'un rapport
        return Response(module.controler(genre, tetes, lignes))
    rapport = module.importer(genre, tetes, lignes, request.user)
    if rapport["refus"]:  # le middleware annule la transaction : rien n'est écrit
        return Response({"code": "IMPORT_REFUSE", "message": "Import refusé : rien n'a été écrit.", **rapport}, 422)
    return Response(rapport, 201)
