"""Exports Excel (plan, §8.4) : mêmes filtres que l'écran, 5 000 lignes au plus."""
from decimal import Decimal

from django.shortcuts import get_object_or_404
from rest_framework.decorators import api_view, permission_classes

from ..acces import SessionComplete
from ..erreurs import reponse
from ..export import classeur
from ..models import ActiviteVue, Ptba
from ..totaux import totaux

ENTETES_PTBA = ["N°", "Activité", "Responsable", "Don", "Devise", "Trimestre début", "Trimestre fin",
                "Budget prévu", "Engagé", "Décaissé", "Reste", "% dépensé", "% réalisé"]


@api_view(["GET"])
@permission_classes([SessionComplete])
def exports(request, liste):
    if liste == "ptba":
        return _ptba(request)
    return reponse(404, "INTROUVABLE")


def _ptba(request):
    courant = get_object_or_404(Ptba, pk=request.query_params.get("ptba"))
    activites = list(ActiviteVue.objects.filter(ptba_id=courant.id).order_by("numero"))
    lignes = [[a.numero, a.intitule, a.responsable, str(a.don_id), a.devise, a.trimestre_debut,
               a.trimestre_fin, a.budget, a.engage, a.paye, a.reste, a.taux_depense, a.realise]
              for a in activites]
    for total in totaux(activites):  # une ligne de total par devise, jamais une somme de devises
        lignes.append(["", "TOTAL", "", "", total["devise"], "", "", Decimal(total["budget"]),
                       Decimal(total["engage"]), Decimal(total["paye"]), Decimal(total["reste"]),
                       Decimal(total["taux_execution"]) if total["taux_execution"] else None,
                       Decimal(total["realise"]) if total["realise"] else None])
    return classeur("PTBA", ENTETES_PTBA, lignes, f"ptba-{courant.annee}-v{courant.version}.xlsx")
