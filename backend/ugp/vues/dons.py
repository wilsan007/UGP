"""Dons, donateurs, avenants, versements, obligations (plan, §8, lot 4).

Un don signé ne se modifie plus : la base refuse (`DON_FIGE_PASSER_PAR_UN_AVENANT`), l'écran propose
donc un avenant. Un encaissement ne se réécrit pas non plus : on ajoute une régularisation motivée.
"""
import uuid
from decimal import Decimal

from django.db.models import Max, Q, Sum
from django.shortcuts import get_object_or_404
from rest_framework import serializers
from rest_framework.decorators import api_view, permission_classes
from rest_framework.response import Response

from ..acces import roles, selon_methode
from ..dates import aujourdhui, date_passee
from ..erreurs import reponse
from ..liste import lister
from ..models import (
    Decaissement,
    Devise,
    Document,
    Don,
    Donateur,
    DonAvenant,
    DonObligation,
    DonVue,
    Entite,
    Organisation,
    Projet,
    ProjetDon,
    Versement,
)
from ..montants import montant_positif, verifier_montant

GESTION = roles("gestionnaire", centrale=True)
# un référentiel : l'administrateur le tient aussi (les dons eux-mêmes restent au gestionnaire)
TIENT_DONATEURS = roles("administrateur", "gestionnaire", centrale=True)
TYPES_DONATEUR = ["bilateral", "multilateral", "fondation", "ong", "prive", "autre"]
NATURES = ["financier", "en_nature"]
ETATS_DON = ["actif", "suspendu", "clos", "annule"]
# Les filtres de colonne de la liste des dons, et ceux des donateurs : listes fermées (voir ugp/liste.py).
FILTRES_DONS = {"statut": ("choix", "statut", ("brouillon", *ETATS_DON)), "devise": ("devise", "devise")}
FILTRES_DONATEURS = {"type": ("choix", "type", TYPES_DONATEUR), "actif": ("booleen", "actif")}
TRIS_DONS = {"code": "code", "intitule": "intitule", "montant": "-montant", "recu": "-recu",
             "alloue": "-alloue", "engage": "-engage", "paye": "-paye", "debut": "date_debut",
             "fin": "date_fin_courante", "statut": "statut"}

RECHERCHE = ("code", "intitule")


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
@permission_classes([selon_methode(TIENT_DONATEURS)])
def donateurs(request):
    if request.method == "GET":
        tris = {"code": "code", "nom": "nom", "type": "type"}
        requete = Donateur.objects.all()
        if request.query_params.get("actif") == "1":  # le choix d'un donateur dans un formulaire
            requete = requete.filter(actif=True)
        return Response(lister(request, requete, DonateurLecture, tris, ("code", "nom"), filtres=FILTRES_DONATEURS))
    saisie = DonateurSaisie(data=request.data)
    saisie.is_valid(raise_exception=True)
    Donateur(org_id=request.user.org_id, **saisie.validated_data).save(force_insert=True)
    return Response(DonateurLecture(Donateur.objects.get(pk=saisie.validated_data["id"])).data, 201)


@api_view(["PATCH"])
@permission_classes([TIENT_DONATEURS])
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


@api_view(["GET"])
def devises(request):
    """Les devises connues et leurs décimales : l'écran écrit et vérifie les montants avec elles."""
    return Response({"lignes": list(Devise.objects.order_by("code").values("code", "nom", "decimales")),
                     "reference": Organisation.objects.first().devise_reference})  # RLS : la sienne


def _donateurs_de(dons):
    """Le nom des donateurs d'une page, lu en une requête."""
    ids = {don.donateur_id for don in dons}
    return {"donateurs": dict(Donateur.objects.filter(pk__in=ids).values_list("id", "nom"))}


def _lire(don):
    return DonLecture(don, context=_donateurs_de([don])).data


class DonLecture(serializers.ModelSerializer):
    donateur_nom = serializers.SerializerMethodField()

    def get_donateur_nom(self, don):
        return self.context["donateurs"].get(don.donateur_id, "")

    class Meta:
        model = DonVue
        fields = "__all__"


def _verifier_dates(debut, fin):
    if fin < debut:
        raise serializers.ValidationError({"date_fin": ["La fin précède le début du don."]})


class DonSaisie(serializers.ModelSerializer):
    id = serializers.UUIDField()  # choisi par l'écran : un double clic donne 409, jamais un doublon
    # vide : la base l'attribue (DON-AAAA-0001) ; le gestionnaire peut proposer le sien
    code = serializers.CharField(max_length=30, required=False, allow_blank=True, default="")
    intitule = serializers.CharField(max_length=300)
    donateur_id = serializers.UUIDField()
    nature = serializers.ChoiceField(choices=NATURES, required=False)
    devise = serializers.CharField(max_length=3)
    montant_initial = montant_positif()
    date_signature = serializers.DateField(required=False, allow_null=True)
    date_debut = serializers.DateField()
    date_fin = serializers.DateField()
    # facultatif ici : la base l'exige à l'activation (`DON_SANS_DOSSIER`)
    sans_dossier_motif = serializers.CharField(max_length=500, required=False, allow_blank=True)
    ugp = serializers.CharField(max_length=200, required=False, allow_blank=True)
    agence_execution = serializers.CharField(max_length=200, required=False, allow_blank=True)

    class Meta:
        model = Don
        fields = ["id", "code", "intitule", "donateur_id", "nature", "devise", "montant_initial",
                  "date_signature", "date_debut", "date_fin", "sans_dossier_motif", "ugp", "agence_execution"]

    def validate(self, donnees):
        verifier_montant(donnees["montant_initial"], donnees["devise"], "montant_initial")
        _verifier_dates(donnees["date_debut"], donnees["date_fin"])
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
    sans_dossier_motif = serializers.CharField(max_length=500, required=False, allow_blank=True)
    # ces quatre-là se règlent encore sur un don signé : un avenant ne les dit pas
    ugp = serializers.CharField(max_length=200, required=False, allow_blank=True)
    agence_execution = serializers.CharField(max_length=200, required=False, allow_blank=True)
    accord_bailleur = serializers.ChoiceField(choices=["jamais", "seuil", "toujours"], required=False)
    accord_seuil = serializers.DecimalField(max_digits=20, decimal_places=2, required=False, allow_null=True,
                                            coerce_to_string=True)

    class Meta:
        model = Don
        fields = ["code", "intitule", "donateur_id", "nature", "devise", "montant_initial",
                  "date_signature", "date_debut", "date_fin", "sans_dossier_motif", "accord_bailleur", "accord_seuil",
                  "ugp", "agence_execution", "statut"]
        read_only_fields = ["statut"]  # un état change par POST /dons/<id>/etat, jamais par PATCH

    def validate_donateur_id(self, valeur):
        if not Donateur.objects.filter(pk=valeur).exists():
            raise serializers.ValidationError("Donateur inconnu.")
        return valeur


@api_view(["GET", "POST"])
@permission_classes([selon_methode(GESTION)])
def dons(request):
    if request.method == "GET":
        requete = DonVue.objects.all()
        if request.query_params.get("actif") == "1":  # les dons qu'on peut encore répartir
            # un don signé se répartit avant son entrée en vigueur : le premier PTBA se prépare alors
            requete = requete.filter(Q(statut="actif") | Q(statut="brouillon", dossier_id__isnull=False))
        return Response(lister(request, requete, DonLecture, TRIS_DONS, RECHERCHE,
                               contexte=_donateurs_de, filtres=FILTRES_DONS))
    saisie = DonSaisie(data=request.data)
    saisie.is_valid(raise_exception=True)
    # aucun filtre ni contrôle d'organisation ici : la RLS et les déclencheurs s'en chargent
    Don(org_id=request.user.org_id, cree_par=request.user.pk, **saisie.validated_data).save(force_insert=True)
    return Response(_lire(get_object_or_404(DonVue, pk=saisie.validated_data["id"])), 201)


@api_view(["GET", "PATCH"])
@permission_classes([selon_methode(GESTION)])
def don(request, id):
    vue = get_object_or_404(DonVue, pk=id)
    if request.method == "GET":
        return Response(_lire(vue))
    saisie = DonModification(data=request.data, partial=True)
    saisie.is_valid(raise_exception=True)
    champs = list(saisie.validated_data)
    cible = Don.objects.get(pk=vue.pk)
    for champ in champs:
        setattr(cible, champ, saisie.validated_data[champ])
    if {"accord_bailleur", "accord_seuil"} & set(champs):
        if cible.accord_bailleur != "seuil":
            cible.accord_seuil = None
        elif cible.accord_seuil is None or cible.accord_seuil <= 0:
            raise serializers.ValidationError({"accord_seuil": ["Indiquez à partir de quel montant."]})
        else:
            verifier_montant(cible.accord_seuil, cible.devise, "accord_seuil")
        champs = list({*champs, "accord_seuil"})
    if champs:
        verifier_montant(cible.montant_initial, cible.devise, "montant_initial")
        _verifier_dates(cible.date_debut, cible.date_fin)
        cible.save(update_fields=champs)
    return Response(_lire(DonVue.objects.get(pk=id)))


@api_view(["POST"])
@permission_classes([GESTION])
def don_etat(request, id):
    """brouillon → actif (convention jointe obligatoire), actif ↔ suspendu, → clos, brouillon → annule."""
    vue = get_object_or_404(DonVue, pk=id)
    etat = str(request.data.get("etat", ""))
    if etat not in ETATS_DON:
        raise serializers.ValidationError({"etat": ["État inconnu."]})
    cible = Don.objects.get(pk=vue.pk)
    # Un don né d'un dossier a déjà sa convention : la signature du dossier l'exige.
    if etat == "actif" and cible.statut == "brouillon" and not cible.dossier_id and not Document.objects.filter(
            don_id=cible.id, type="convention").exists():
        return reponse(422, "CONVENTION_ABSENTE", "etat")
    cible.statut = etat
    cible.save(update_fields=["statut"])  # les transitions interdites sont refusées par la base
    return Response(_lire(DonVue.objects.get(pk=id)))


@api_view(["GET"])
def don_allocations(request, id):
    """La répartition du don par projet. La RLS ne rend à un ministère que ses propres lignes : sa part."""
    get_object_or_404(DonVue, pk=id)
    allocations = list(ProjetDon.objects.filter(don_id=id))
    projets = Projet.objects.in_bulk([a.projet_id for a in allocations])
    entites = dict(Entite.objects.values_list("id", "nom"))
    sommes = Decaissement.objects.filter(don_id=id).values("projet_id").annotate(
        engage=Sum("montant", filter=Q(statut__in=["en_signature", "signe"])),
        paye=Sum("montant", filter=Q(statut="paye")))
    depenses = {ligne["projet_id"]: ligne for ligne in sommes}
    lignes = []
    for a in allocations:
        projet, depense = projets[a.projet_id], depenses.get(a.projet_id, {})
        lignes.append({"id": a.id, "projet_id": a.projet_id, "projet_code": projet.code,
                       "projet_intitule": projet.intitule, "entite_nom": entites.get(a.entite_id, ""),
                       "montant_alloue": f"{a.montant_alloue:.2f}",
                       "engage": f"{depense.get('engage') or Decimal(0):.2f}",
                       "paye": f"{depense.get('paye') or Decimal(0):.2f}"})
    return Response({"lignes": sorted(lignes, key=lambda x: x["projet_code"]), "total": len(lignes)})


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
    _verifier_dates(vue.date_debut, saisie.validated_data["date_fin"])
    numero = 1 + (DonAvenant.objects.filter(don_id=id).aggregate(m=Max("numero"))["m"] or 0)
    avenant = DonAvenant(org_id=vue.org_id, don_id=id, numero=numero, cree_par=request.user.pk,
                         **saisie.validated_data)
    avenant.save(force_insert=True)
    return Response(AvenantLecture(avenant).data, 201)


class VersementLecture(serializers.ModelSerializer):
    class Meta:
        model = Versement
        fields = ["id", "numero", "nature", "date_prevue", "montant_prevu", "date_recue", "montant_recu",
                  "motif", "reference", "decaissement_id"]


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
    id = serializers.UUIDField(required=False)  # choisi par l'écran : un double envoi ne retire pas deux fois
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
    versement.date_recue = date_passee(saisie.validated_data["date_recue"], "date_recue")
    versement.montant_recu = saisie.validated_data["montant_recu"]
    versement.reference = saisie.validated_data.get("reference", "")
    versement.save(update_fields=["date_recue", "montant_recu", "reference"])
    return Response(VersementLecture(versement).data)


@api_view(["POST"])
@permission_classes([GESTION])
def versement_regularisation(request, id):
    """Ajoute une ligne négative motivée : `RECU_INFERIEUR_AUX_ENGAGEMENTS` si l'argent est déjà engagé."""
    origine = get_object_or_404(Versement, pk=id)
    if origine.date_recue is None:
        return reponse(422, "VERSEMENT_NON_RECU")
    if origine.decaissement_id:  # réception et paiement vont ensemble : l'un ne se corrige pas sans l'autre
        return reponse(422, "VERSEMENT_PAIEMENT_DIRECT")
    saisie = RegularisationSaisie(data=request.data)
    saisie.is_valid(raise_exception=True)
    vue = get_object_or_404(DonVue, pk=origine.don_id)
    verifier_montant(saisie.validated_data["montant"], vue.devise, "montant")
    jour = date_passee(saisie.validated_data.get("date_recue"), "date_recue") or aujourdhui()
    numero = 1 + (Versement.objects.filter(don_id=origine.don_id).aggregate(m=Max("numero"))["m"] or 0)
    ligne = Versement(id=saisie.validated_data.get("id") or uuid.uuid4(), org_id=vue.org_id,
                      don_id=origine.don_id, numero=numero, nature="regularisation",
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
    if "remplie_le" in saisie.validated_data:  # absent = inchangé ; null = effacé exprès
        cible.remplie_le = saisie.validated_data["remplie_le"]
        cible.save(update_fields=["remplie_le"])
    return Response(ObligationLecture(cible).data)



