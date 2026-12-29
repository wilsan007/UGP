"""Dons, donateurs, avenants, versements, obligations (plan, §8, lot 4).

Un don signé ne se modifie plus : la base refuse (`DON_FIGE_PASSER_PAR_UN_AVENANT`), l'écran propose
donc un avenant. Un encaissement ne se réécrit pas non plus : on ajoute une régularisation motivée.
"""
from decimal import Decimal

from django.db.models import Max
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import serializers
from rest_framework.decorators import api_view, permission_classes
from rest_framework.response import Response

from ..acces import roles, selon_methode
from ..erreurs import reponse
from ..liste import lister
from ..models import Document, Don, Donateur, DonAvenant, DonObligation, DonVue, Versement
from ..montants import montant_positif, verifier_montant

GESTION = roles("gestionnaire", centrale=True)
TYPES_DONATEUR = ["bilateral", "multilateral", "fondation", "ong", "prive", "autre"]
NATURES = ["financier", "en_nature"]
ETATS_DON = ["actif", "suspendu", "clos", "annule"]
TRIS_DONS = {"code": "code", "intitule": "intitule", "montant": "-montant", "recu": "-recu",
             "alloue": "-alloue", "engage": "-engage", "paye": "-paye", "fin": "date_fin_courante",
             "statut": "statut"}


class DonateurLecture(serializers.ModelSerializer):
    class Meta:
        model = Donateur
        fields = ["id", "code", "nom", "type", "pays", "contact", "actif"]


class DonateurSaisie(serializers.ModelSerializer):
    id = serializers.UUIDField()
    code = serializers.CharField(max_length=30)
    nom = serializers.CharField(max_length=200)
    type = serializers.ChoiceField(choices=TYPES_DONATEUR)
    pays = serializers.CharField(max_length=2, allow_null=True, required=False)
    contact = serializers.CharField(max_length=200, allow_blank=True, required=False)

    class Meta:
        model = Donateur
        fields = ["id", "code", "nom", "type", "pays", "contact", "actif"]


class DonateurModification(serializers.ModelSerializer):
    code = serializers.CharField(max_length=30, required=False)
    nom = serializers.CharField(max_length=200, required=False)
    type = serializers.ChoiceField(choices=TYPES_DONATEUR, required=False)
    pays = serializers.CharField(max_length=2, allow_null=True, required=False)
    contact = serializers.CharField(max_length=200, allow_blank=True, required=False)

    class Meta:
        model = Donateur
        fields = ["code", "nom", "type", "pays", "contact", "actif"]


@api_view(["GET", "POST"])
@permission_classes([selon_methode(GESTION)])
def donateurs(request):
    if request.method == "GET":
        tris = {"code": "code", "nom": "nom", "type": "type"}
        return Response(lister(request, Donateur.objects.all(), DonateurLecture, tris, ("code", "nom")))
    saisie = DonateurSaisie(data=request.data)
    saisie.is_valid(raise_exception=True)
    Donateur(org_id=request.user.org_id, **saisie.validated_data).save(force_insert=True)
    return Response(DonateurLecture(Donateur.objects.get(pk=saisie.validated_data["id"])).data, 201)


@api_view(["PATCH"])
@permission_classes([GESTION])
def donateur(request, id):
    cible = get_object_or_404(Donateur, pk=id)  # RLS : organisation seule
    saisie = DonateurModification(data=request.data, partial=True)
    saisie.is_valid(raise_exception=True)
    champs = list(saisie.validated_data)
    for champ in champs:
        setattr(cible, champ, saisie.validated_data[champ])
    if champs:
        cible.save(update_fields=champs)
    return Response(DonateurLecture(Donateur.objects.get(pk=id)).data)


class DonLecture(serializers.ModelSerializer):
    class Meta:
        model = DonVue
        fields = "__all__"


class DonSaisie(serializers.ModelSerializer):
    id = serializers.UUIDField()  # choisi par l'écran : un double clic donne 409, jamais un doublon
    code = serializers.CharField(max_length=30)
    intitule = serializers.CharField(max_length=300)
    donateur_id = serializers.UUIDField()
    nature = serializers.ChoiceField(choices=NATURES, required=False)
    devise = serializers.CharField(max_length=3)
    montant_initial = montant_positif()
    date_signature = serializers.DateField(required=False, allow_null=True)
    date_debut = serializers.DateField()
    date_fin = serializers.DateField()

    class Meta:
        model = Don
        fields = ["id", "code", "intitule", "donateur_id", "nature", "devise", "montant_initial",
                  "date_signature", "date_debut", "date_fin"]

    def validate(self, donnees):
        verifier_montant(donnees["montant_initial"], donnees["devise"], "montant_initial")
        if not Donateur.objects.filter(pk=donnees["donateur_id"]).exists():  # RLS : son organisation seule
            raise serializers.ValidationError({"donateur_id": ["Donateur inconnu."]})
        return donnees


class DonModification(serializers.ModelSerializer):
    """Tous les champs sont facultatifs ; la base refuse un don qui n'est plus en brouillon."""

    code = serializers.CharField(max_length=30, required=False)
    intitule = serializers.CharField(max_length=300, required=False)
    donateur_id = serializers.UUIDField(required=False)
    nature = serializers.ChoiceField(choices=NATURES, required=False)
    devise = serializers.CharField(max_length=3, required=False)
    montant_initial = serializers.DecimalField(max_digits=20, decimal_places=2, required=False,
                                               coerce_to_string=True)
    date_signature = serializers.DateField(required=False, allow_null=True)
    date_debut = serializers.DateField(required=False)
    date_fin = serializers.DateField(required=False)

    class Meta:
        model = Don
        fields = ["code", "intitule", "donateur_id", "nature", "devise", "montant_initial",
                  "date_signature", "date_debut", "date_fin", "statut"]
        read_only_fields = ["statut"]  # un état change par POST /dons/<id>/etat, jamais par PATCH

    def validate_donateur_id(self, valeur):
        if not Donateur.objects.filter(pk=valeur).exists():
            raise serializers.ValidationError("Donateur inconnu.")
        return valeur


@api_view(["GET", "POST"])
@permission_classes([selon_methode(GESTION)])
def dons(request):
    if request.method == "GET":
        return Response(lister(request, DonVue.objects.all(), DonLecture, TRIS_DONS, ("code", "intitule")))
    saisie = DonSaisie(data=request.data)
    saisie.is_valid(raise_exception=True)
    # aucun filtre ni contrôle d'organisation ici : la RLS et les déclencheurs s'en chargent
    Don(org_id=request.user.org_id, cree_par=request.user.pk, **saisie.validated_data).save(force_insert=True)
    return Response(DonLecture(get_object_or_404(DonVue, pk=saisie.validated_data["id"])).data, 201)


@api_view(["GET", "PATCH"])
@permission_classes([selon_methode(GESTION)])
def don(request, id):
    vue = get_object_or_404(DonVue, pk=id)
    if request.method == "GET":
        return Response(DonLecture(vue).data)
    saisie = DonModification(data=request.data, partial=True)
    saisie.is_valid(raise_exception=True)
    champs = list(saisie.validated_data)
    cible = Don.objects.get(pk=vue.pk)
    for champ in champs:
        setattr(cible, champ, saisie.validated_data[champ])
    if champs:
        verifier_montant(cible.montant_initial, cible.devise, "montant_initial")
        cible.save(update_fields=champs)
    return Response(DonLecture(DonVue.objects.get(pk=id)).data)


@api_view(["POST"])
@permission_classes([GESTION])
def don_etat(request, id):
    """brouillon → actif (convention jointe obligatoire), actif ↔ suspendu, → clos, brouillon → annule."""
    vue = get_object_or_404(DonVue, pk=id)
    etat = str(request.data.get("etat", ""))
    if etat not in ETATS_DON:
        raise serializers.ValidationError({"etat": ["État inconnu."]})
    cible = Don.objects.get(pk=vue.pk)
    if etat == "actif" and cible.statut == "brouillon" and not Document.objects.filter(
            don_id=cible.id, type="convention").exists():
        return reponse(422, "CONVENTION_ABSENTE", "etat")
    cible.statut = etat
    cible.save(update_fields=["statut"])  # les transitions interdites sont refusées par la base
    return Response(DonLecture(DonVue.objects.get(pk=id)).data)


class AvenantLecture(serializers.ModelSerializer):
    class Meta:
        model = DonAvenant
        fields = ["id", "numero", "date_avenant", "montant", "date_fin", "motif"]


class AvenantSaisie(serializers.ModelSerializer):
    id = serializers.UUIDField()
    date_avenant = serializers.DateField()
    montant = montant_positif()
    date_fin = serializers.DateField()
    motif = serializers.CharField(max_length=500)

    class Meta:
        model = DonAvenant
        fields = ["id", "date_avenant", "montant", "date_fin", "motif"]


@api_view(["GET", "POST"])
@permission_classes([selon_methode(GESTION)])
def don_avenants(request, id):
    """Un avenant porte la valeur TOTALE du don (montant et date de fin), pas la différence."""
    vue = get_object_or_404(DonVue, pk=id)
    if request.method == "GET":
        return Response(AvenantLecture(DonAvenant.objects.filter(don_id=id).order_by("numero"), many=True).data)
    saisie = AvenantSaisie(data=request.data)
    saisie.is_valid(raise_exception=True)
    verifier_montant(saisie.validated_data["montant"], vue.devise, "montant")
    numero = 1 + (DonAvenant.objects.filter(don_id=id).aggregate(m=Max("numero"))["m"] or 0)
    avenant = DonAvenant(org_id=vue.org_id, don_id=id, numero=numero, cree_par=request.user.pk,
                         **saisie.validated_data)
    avenant.save(force_insert=True)
    return Response(AvenantLecture(avenant).data, 201)


class VersementLecture(serializers.ModelSerializer):
    class Meta:
        model = Versement
        fields = ["id", "numero", "nature", "date_prevue", "montant_prevu", "date_recue", "montant_recu",
                  "motif", "reference"]


class VersementSaisie(serializers.ModelSerializer):
    id = serializers.UUIDField()
    date_prevue = serializers.DateField()
    montant_prevu = montant_positif()

    class Meta:
        model = Versement
        fields = ["id", "date_prevue", "montant_prevu"]


class ReceptionSaisie(serializers.Serializer):
    date_recue = serializers.DateField()
    montant_recu = montant_positif()
    reference = serializers.CharField(max_length=100, allow_blank=True, required=False)


class RegularisationSaisie(serializers.Serializer):
    montant = montant_positif()  # ce qu'on retire : la ligne créée est négative
    motif = serializers.CharField(max_length=500)
    date_recue = serializers.DateField(required=False, allow_null=True)


@api_view(["GET", "POST"])
@permission_classes([selon_methode(GESTION)])
def don_versements(request, id):
    vue = get_object_or_404(DonVue, pk=id)
    if request.method == "GET":
        return Response(VersementLecture(Versement.objects.filter(don_id=id).order_by("numero"), many=True).data)
    saisie = VersementSaisie(data=request.data)
    saisie.is_valid(raise_exception=True)
    verifier_montant(saisie.validated_data["montant_prevu"], vue.devise, "montant_prevu")
    numero = 1 + (Versement.objects.filter(don_id=id).aggregate(m=Max("numero"))["m"] or 0)
    versement = Versement(org_id=vue.org_id, don_id=id, numero=numero, **saisie.validated_data)
    versement.save(force_insert=True)
    return Response(VersementLecture(versement).data, 201)


@api_view(["POST"])
@permission_classes([GESTION])
def versement_reception(request, id):
    """Constat d'encaissement : un seul, définitif. Se tromper se corrige par une régularisation."""
    versement = get_object_or_404(Versement, pk=id)
    saisie = ReceptionSaisie(data=request.data)
    saisie.is_valid(raise_exception=True)
    vue = get_object_or_404(DonVue, pk=versement.don_id)
    verifier_montant(saisie.validated_data["montant_recu"], vue.devise, "montant_recu")
    versement.date_recue = saisie.validated_data["date_recue"]
    versement.montant_recu = saisie.validated_data["montant_recu"]
    versement.reference = saisie.validated_data.get("reference", "")
    versement.save(update_fields=["date_recue", "montant_recu", "reference"])
    return Response(VersementLecture(versement).data)


@api_view(["POST"])
@permission_classes([GESTION])
def versement_regularisation(request, id):
    """Ajoute une ligne négative motivée : `RECU_INFERIEUR_AUX_ENGAGEMENTS` si l'argent est déjà engagé."""
    origine = get_object_or_404(Versement, pk=id)
    saisie = RegularisationSaisie(data=request.data)
    saisie.is_valid(raise_exception=True)
    vue = get_object_or_404(DonVue, pk=origine.don_id)
    verifier_montant(saisie.validated_data["montant"], vue.devise, "montant")
    jour = saisie.validated_data.get("date_recue") or timezone.localdate()
    numero = 1 + (Versement.objects.filter(don_id=origine.don_id).aggregate(m=Max("numero"))["m"] or 0)
    ligne = Versement(org_id=vue.org_id, don_id=origine.don_id, numero=numero, nature="regularisation",
                      date_prevue=jour, montant_prevu=Decimal("0"), date_recue=jour,
                      montant_recu=-saisie.validated_data["montant"], motif=saisie.validated_data["motif"])
    ligne.save(force_insert=True)
    return Response(VersementLecture(ligne).data, 201)


class ObligationLecture(serializers.ModelSerializer):
    class Meta:
        model = DonObligation
        fields = ["id", "intitule", "echeance", "remplie_le"]


class ObligationSaisie(serializers.ModelSerializer):
    id = serializers.UUIDField()
    intitule = serializers.CharField(max_length=300)
    echeance = serializers.DateField()

    class Meta:
        model = DonObligation
        fields = ["id", "intitule", "echeance"]


class ObligationModification(serializers.Serializer):
    remplie_le = serializers.DateField(allow_null=True)


@api_view(["GET", "POST"])
@permission_classes([selon_methode(GESTION)])
def don_obligations(request, id):
    vue = get_object_or_404(DonVue, pk=id)
    if request.method == "GET":
        return Response(ObligationLecture(DonObligation.objects.filter(don_id=id).order_by("echeance"),
                                          many=True).data)
    saisie = ObligationSaisie(data=request.data)
    saisie.is_valid(raise_exception=True)
    DonObligation(org_id=vue.org_id, don_id=id, **saisie.validated_data).save(force_insert=True)
    return Response(ObligationLecture(DonObligation.objects.get(pk=saisie.validated_data["id"])).data, 201)


@api_view(["PATCH"])
@permission_classes([GESTION])
def obligation(request, id):
    cible = get_object_or_404(DonObligation, pk=id)
    saisie = ObligationModification(data=request.data, partial=True)
    saisie.is_valid(raise_exception=True)
    cible.remplie_le = saisie.validated_data.get("remplie_le")
    cible.save(update_fields=["remplie_le"])
    return Response(ObligationLecture(cible).data)



