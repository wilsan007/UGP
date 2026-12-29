"""Exports Excel (plan, §8.4) : mêmes filtres que l'écran, 5 000 lignes au plus."""
from decimal import Decimal

from django.shortcuts import get_object_or_404
from rest_framework.decorators import api_view, permission_classes

from ..acces import SessionComplete
from ..erreurs import reponse
from ..export import classeur
from ..models import ActiviteVue, Decaissement, DonVue, ProjetVue, Ptba
from ..totaux import totaux

ENTETES_PTBA = ["N°", "Activité", "Responsable", "Don", "Devise", "Trimestre début", "Trimestre fin",
                "Budget prévu", "Engagé", "Décaissé", "Reste", "% dépensé", "% réalisé"]


@api_view(["GET"])
@permission_classes([SessionComplete])
def exports(request, liste):
    if liste == "ptba":
        return _ptba(request)
    if liste == "dons":
        return _dons()
    if liste == "projets":
        return _projets()
    if liste == "decaissements":
        return _decaissements(request)
    return reponse(404, "INTROUVABLE")


ENTETES_DONS = ["Code", "Intitulé", "Devise", "Montant", "Reçu", "Réparti", "Engagé", "Payé", "Fin", "État"]
ENTETES_PROJETS = ["Code", "Intitulé", "Étape", "Statut", "Alloué", "Payé", "Avancement (%)",
                   "Dépensé (%)"]
ENTETES_DEC = ["Numéro", "Objet", "Bénéficiaire", "Devise", "Montant", "Date", "État"]


def _dons():
    lignes = [[don.code, don.intitule, don.devise, don.montant, don.recu, don.alloue, don.engage, don.paye,
               don.date_fin_courante, don.statut] for don in DonVue.objects.order_by("code")]
    return classeur("Dons", ENTETES_DONS, lignes, "dons.xlsx")


def _projets():
    lignes = [[projet.code, projet.intitule, projet.etape, projet.statut, projet.alloue, projet.paye,
               projet.taux_physique, projet.taux_financier] for projet in ProjetVue.objects.order_by("code")]
    return classeur("Projets", ENTETES_PROJETS, lignes, "projets.xlsx")


def _decaissements(request):
    """Mêmes filtres que l'écran : ?statut= et ?projet=."""
    requete = Decaissement.objects.all()
    if request.query_params.get("statut"):
        requete = requete.filter(statut=request.query_params["statut"])
    if request.query_params.get("projet"):
        requete = requete.filter(projet_id=request.query_params["projet"])
    dons = {don.id: don for don in DonVue.objects.all()}
    lignes = [[ligne.numero, ligne.objet, ligne.beneficiaire,
               dons[ligne.don_id].devise if ligne.don_id in dons else "", ligne.montant,
               ligne.date_operation, ligne.statut]
              for ligne in requete.order_by("-date_operation", "numero")]
    return classeur("Décaissements", ENTETES_DEC, lignes, "decaissements.xlsx")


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
