"""Indicateurs de résultats (plan, §4 et §7.4, lot 17).

Trois valeurs, trois vies : le **départ**, figé à la création ; la **cible**, qui se révise par une ligne datée —
jamais sur place ; le **mesuré**, qui arrive avec la mise à jour trimestrielle. Seule une mise à jour **validée**
compte dans les résultats : `v_indicateur` ne lit que les rapports `valide`.
"""
from django.db.models import Max
from django.shortcuts import get_object_or_404
from rest_framework import serializers
from rest_framework.decorators import api_view, permission_classes
from rest_framework.response import Response

from ..acces import roles, selon_methode
from ..liste import lister
from ..models import Indicateur, IndicateurVue, Mesure, Projet

SAISIE_ENTITE = ("gestionnaire", "responsable_entite", "point_focal")
TRI = {"numero": ["numero"], "intitule": "intitule"}


class IndicateurLecture(serializers.ModelSerializer):
    class Meta:
        model = IndicateurVue
        fields = ["id", "projet_id", "composante_id", "numero", "intitule", "unite", "depart",
                  "cible", "cible_le", "mesure", "annee_mesure", "trimestre_mesure"]


class IndicateurSaisie(serializers.Serializer):
    id = serializers.UUIDField()
    projet_id = serializers.UUIDField()
    composante_id = serializers.UUIDField(required=False, allow_null=True)
    intitule = serializers.CharField(max_length=300)
    unite = serializers.CharField(max_length=40, required=False, allow_blank=True)
    depart = serializers.DecimalField(max_digits=20, decimal_places=2)


class IndicateurModification(serializers.Serializer):
    intitule = serializers.CharField(max_length=300, required=False)
    unite = serializers.CharField(max_length=40, required=False, allow_blank=True)


class CibleSaisie(serializers.Serializer):
    id = serializers.UUIDField()
    date_effet = serializers.DateField()
    valeur = serializers.DecimalField(max_digits=20, decimal_places=2)


def _lire(id):
    return IndicateurLecture(get_object_or_404(IndicateurVue, pk=id)).data


@api_view(["GET", "POST"])
@permission_classes([selon_methode(roles(*SAISIE_ENTITE))])
def indicateurs(request):
    """La liste des indicateurs d'un projet (`?projet=`) ou d'un seul, puis la création d'un indicateur."""
    if request.method == "GET":
        requete = IndicateurVue.objects.all()
        if request.query_params.get("projet"):
            requete = requete.filter(projet_id=request.query_params["projet"])
        return Response(lister(request, requete, IndicateurLecture, TRI, ("intitule",)))
    saisie = IndicateurSaisie(data=request.data)
    saisie.is_valid(raise_exception=True)
    donnees = saisie.validated_data
    projet = get_object_or_404(Projet, pk=donnees["projet_id"])
    numero = 1 + (Indicateur.objects.filter(projet_id=projet.id).aggregate(m=Max("numero"))["m"] or 0)
    indicateur_cree = Indicateur(id=donnees["id"], org_id=projet.org_id, entite_id=projet.entite_id,
                                 projet_id=projet.id, composante_id=donnees.get("composante_id"), numero=numero,
                                 intitule=donnees["intitule"], unite=donnees.get("unite", ""),
                                 depart=donnees["depart"], cree_par=request.user.pk)
    indicateur_cree.save(force_insert=True)  # la RLS et le déclencheur décident
    return Response(_lire(indicateur_cree.id), 201)


@api_view(["GET", "PATCH"])
@permission_classes([selon_methode(roles(*SAISIE_ENTITE))])
def indicateur(request, id):
    """Un indicateur : son libellé et son unité se corrigent ; son départ et sa place ne bougent plus."""
    cible = get_object_or_404(Indicateur, pk=id)
    if request.method == "PATCH":
        saisie = IndicateurModification(data=request.data, partial=True)
        saisie.is_valid(raise_exception=True)
        for champ, valeur in saisie.validated_data.items():
            setattr(cible, champ, valeur)
        if saisie.validated_data:
            cible.save(update_fields=list(saisie.validated_data))
    return Response(_lire(id))


@api_view(["POST"])
@permission_classes([roles(*SAISIE_ENTITE)])
def indicateur_cible(request, id):
    """Réviser la cible : une ligne datée de plus, jamais un remplacement. La plus récente datée d'aujourd'hui ou
    d'avant est la cible en vigueur."""
    indicateur_lu = get_object_or_404(Indicateur, pk=id)
    saisie = CibleSaisie(data=request.data)
    saisie.is_valid(raise_exception=True)
    donnees = saisie.validated_data
    Mesure(id=donnees["id"], org_id=indicateur_lu.org_id, entite_id=indicateur_lu.entite_id,
           projet_id=indicateur_lu.projet_id, indicateur_id=indicateur_lu.id, genre="cible",
           valeur=donnees["valeur"], date_effet=donnees["date_effet"], par=request.user.pk).save(force_insert=True)
    return Response(_lire(id), 201)
