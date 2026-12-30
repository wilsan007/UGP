"""Passation (plan, §7.7, lot 18a) : la consultation d'un achat, les offres reçues, le choix du mieux-disant.

La procédure — commission des marchés ou procédure interne — **découle du seuil** : montant converti au taux connu à
la date du TDR, comparé au seuil en vigueur ce jour-là. La base la pose, l'écran la lit. Aucune offre ne s'enregistre
avant la date limite ; une offre reçue après est « hors délai » et n'est pas évaluée.
"""
from django.db.models import Max
from django.shortcuts import get_object_or_404
from rest_framework import serializers
from rest_framework.decorators import api_view, permission_classes
from rest_framework.response import Response

from ..acces import roles, selon_methode
from ..liste import lister
from ..models import Consultation, ConsultationVue, Offre, OffreVue, Projet

SAISIE_ENTITE = ("gestionnaire", "responsable_entite", "point_focal")
TRI = {"numero": ["numero"], "intitule": "intitule"}


class ConsultationLecture(serializers.ModelSerializer):
    class Meta:
        model = ConsultationVue
        fields = ["id", "projet_id", "cle_activite", "numero", "intitule", "montant_estime", "devise", "date_tdr",
                  "procedure", "publie_le", "date_limite", "poids_technique", "poids_financier", "statut",
                  "montant_reference", "offres", "offres_evaluees"]


class OffreLecture(serializers.ModelSerializer):
    class Meta:
        model = OffreVue
        fields = ["id", "consultation_id", "soumissionnaire", "montant", "devise", "recue_le", "hors_delai",
                  "note_technique", "note_financiere", "note_totale", "retenue", "motif"]


class ConsultationSaisie(serializers.Serializer):
    id = serializers.UUIDField()
    projet_id = serializers.UUIDField()
    cle_activite = serializers.UUIDField()
    intitule = serializers.CharField(max_length=300)
    montant_estime = serializers.DecimalField(max_digits=20, decimal_places=2, min_value=1)
    devise = serializers.CharField(max_length=3)
    date_tdr = serializers.DateField()


class ConsultationModification(serializers.Serializer):
    intitule = serializers.CharField(max_length=300, required=False)
    publie_le = serializers.DateField(required=False, allow_null=True)
    date_limite = serializers.DateField(required=False, allow_null=True)
    poids_technique = serializers.IntegerField(min_value=0, max_value=100, required=False, allow_null=True)
    poids_financier = serializers.IntegerField(min_value=0, max_value=100, required=False, allow_null=True)


class OffreSaisie(serializers.Serializer):
    id = serializers.UUIDField()
    soumissionnaire = serializers.CharField(max_length=300)
    montant = serializers.DecimalField(max_digits=20, decimal_places=2, min_value=1)
    devise = serializers.CharField(max_length=3)
    recue_le = serializers.DateField()


class OffreModification(serializers.Serializer):
    note_technique = serializers.DecimalField(max_digits=5, decimal_places=2, min_value=0, max_value=100,
                                               required=False, allow_null=True)
    retenue = serializers.BooleanField(required=False)
    motif = serializers.CharField(max_length=1000, allow_blank=True, required=False)


def _lire(id):
    return ConsultationLecture(get_object_or_404(ConsultationVue, pk=id)).data

@api_view(["GET", "POST"])
@permission_classes([selon_methode(roles(*SAISIE_ENTITE))])
def consultations(request):
    """Les consultations d'un projet (`?projet=`), ou une consultation neuve : sa procédure suit le seuil."""
    if request.method == "GET":
        requete = ConsultationVue.objects.all()
        if request.query_params.get("projet"):
            requete = requete.filter(projet_id=request.query_params["projet"])
        return Response(lister(request, requete, ConsultationLecture, TRI, ("intitule",)))
    saisie = ConsultationSaisie(data=request.data)
    saisie.is_valid(raise_exception=True)
    donnees = saisie.validated_data
    projet = get_object_or_404(Projet, pk=donnees["projet_id"])
    numero = 1 + (Consultation.objects.filter(projet_id=projet.id).aggregate(m=Max("numero"))["m"] or 0)
    consultation_creee = Consultation(id=donnees["id"], org_id=projet.org_id, entite_id=projet.entite_id,
                                      projet_id=projet.id, cle_activite=donnees["cle_activite"], numero=numero,
                                      intitule=donnees["intitule"], montant_estime=donnees["montant_estime"],
                                      devise=donnees["devise"], date_tdr=donnees["date_tdr"], procedure="interne",
                                      statut="ouverte", cree_par=request.user.pk)
    consultation_creee.save(force_insert=True)  # la base pose la procédure d'après le seuil converti
    return Response(_lire(consultation_creee.id), 201)


@api_view(["GET", "PATCH"])
@permission_classes([selon_methode(roles(*SAISIE_ENTITE))])
def consultation(request, id):
    """Une consultation et ses offres ; on y fixe l'appel d'offres (dates) et les poids, avant l'ouverture."""
    cible = get_object_or_404(Consultation, pk=id)
    if request.method == "PATCH":
        saisie = ConsultationModification(data=request.data, partial=True)
        saisie.is_valid(raise_exception=True)
        for champ, valeur in saisie.validated_data.items():
            setattr(cible, champ, valeur)
        if saisie.validated_data:
            cible.save(update_fields=list(saisie.validated_data))  # POIDS_FIGES : la base tranche
    offres = OffreVue.objects.filter(consultation_id=id).order_by("-note_totale", "soumissionnaire")
    return Response(_lire(id) | {"offres_detail": OffreLecture(offres, many=True).data})


@api_view(["POST"])
@permission_classes([roles(*SAISIE_ENTITE)])
def consultation_offre(request, id):
    """Enregistrer une offre reçue : à partir de la date limite seulement. En retard, elle est hors délai."""
    consultation_lue = get_object_or_404(Consultation, pk=id)
    saisie = OffreSaisie(data=request.data)
    saisie.is_valid(raise_exception=True)
    offre_creee = Offre(org_id=consultation_lue.org_id, entite_id=consultation_lue.entite_id,
                        projet_id=consultation_lue.projet_id, consultation_id=consultation_lue.id,
                        par=request.user.pk, **saisie.validated_data)
    offre_creee.save(force_insert=True)  # OFFRE_AVANT_OUVERTURE, OFFRE_HORS_DELAI : la base tranche
    return Response(OffreLecture(OffreVue.objects.get(pk=offre_creee.pk)).data, 201)


@api_view(["PATCH"])
@permission_classes([roles(*SAISIE_ENTITE)])
def offre(request, id):
    """Noter une offre, la retenir. Le mieux-disant est la meilleure note totale ; un autre choix se motive."""
    cible = get_object_or_404(Offre, pk=id)
    saisie = OffreModification(data=request.data, partial=True)
    saisie.is_valid(raise_exception=True)
    for champ, valeur in saisie.validated_data.items():
        setattr(cible, champ, valeur)
    if saisie.validated_data:
        cible.save(update_fields=list(saisie.validated_data))
    return Response(OffreLecture(OffreVue.objects.get(pk=id)).data)

