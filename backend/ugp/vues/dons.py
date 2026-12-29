"""Dons : liste, fiche, avenants, versements, obligations (plan, §8 et lot 4)."""
from django.shortcuts import get_object_or_404
from rest_framework import serializers
from rest_framework.decorators import api_view, permission_classes
from rest_framework.response import Response

from ..acces import SessionComplete
from ..models import Don, DonVue


class DonLecture(serializers.ModelSerializer):
    class Meta:
        model = DonVue
        fields = "__all__"


class DonSaisie(serializers.ModelSerializer):
    id = serializers.UUIDField()  # choisi par le client : rejouer l'envoi donne 409, jamais un doublon

    class Meta:
        model = Don
        fields = ["id", "code", "intitule", "donateur_id", "nature", "devise", "montant_initial",
                  "date_signature", "date_debut", "date_fin"]


@api_view(["GET", "POST"])
@permission_classes([SessionComplete])
def dons(request):
    if request.method == "GET":
        return Response(DonLecture(DonVue.objects.order_by("code")[:200], many=True).data)
    saisie = DonSaisie(data=request.data)
    saisie.is_valid(raise_exception=True)
    # aucun filtre ni contrôle d'organisation ici : la RLS et les déclencheurs s'en chargent
    Don(org_id=request.user.org_id, cree_par=request.user.pk, **saisie.validated_data).save(force_insert=True)
    return Response(DonLecture(get_object_or_404(DonVue, pk=saisie.validated_data["id"])).data, 201)


@api_view(["GET"])
@permission_classes([SessionComplete])
def don(request, id):
    return Response(DonLecture(get_object_or_404(DonVue, pk=id)).data)
