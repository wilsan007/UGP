"""Le code que la base attribuerait maintenant : montré dans le formulaire, jamais réservé par l'aperçu.

Seule la création réelle consomme un numéro (`code_suivant`, 25_codes.sql) ; deux créations simultanées en
reçoivent deux différents.
"""
from rest_framework.decorators import api_view, permission_classes
from rest_framework.response import Response

from ..acces import roles
from ..dates import aujourdhui
from ..models import CompteurCode

GESTION = roles("gestionnaire", centrale=True)
PREFIXES = {"dossier": "DOS", "don": "DON", "projet": "PRJ"}


@api_view(["GET"])
@permission_classes([GESTION])
def code_suivant(request):
    genre = request.query_params.get("genre")
    if genre not in PREFIXES:
        return Response({"code": None})
    annee = aujourdhui().year
    dernier = (CompteurCode.objects.filter(prefixe=PREFIXES[genre], annee=annee)
               .values_list("dernier", flat=True).first())
    return Response({"code": f"{PREFIXES[genre]}-{annee}-{(dernier or 0) + 1:04d}"})
