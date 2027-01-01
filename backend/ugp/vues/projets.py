"""Projets, allocations et jalons (plan, §8, lot 5).

Changer le ministère d'un projet demande une confirmation : la clé étrangère composite propage
ensuite le nouveau ministère à tout ce qui dépend du projet (jalons, PTBA, décaissements, pièces).
"""
from collections import defaultdict

from django.db.models import F, Max, Q, Sum
from django.shortcuts import get_object_or_404
from rest_framework import serializers
from rest_framework.decorators import api_view, permission_classes
from rest_framework.response import Response

from ..acces import SessionComplete, roles, selon_methode
from ..erreurs import reponse as erreur
from ..feu import charger
from ..feu import feu as calculer_feu
from ..liste import lister
from ..models import (
    Composante,
    ComposanteVue,
    Decaissement,
    Domaine,
    DonVue,
    Entite,
    Jalon,
    Projet,
    ProjetDon,
    ProjetVue,
)
from ..montants import verifier_montant

GESTION = roles("gestionnaire", centrale=True)
SAISIE = roles("gestionnaire", "responsable_entite", "point_focal")
ROLES_SAISIE = ("gestionnaire", "responsable_entite", "point_focal")
ETAPES = ["identification", "financement", "passation", "execution", "reception", "cloture"]
EN_EXECUTION = ETAPES[3:]  # atteintes seulement une fois le projet mis en place
STATUTS = ["actif", "suspendu", "clos", "annule"]
FILTRES_PROJETS = {"etape": ("choix", "etape", ETAPES), "statut": ("choix", "statut", STATUTS)}
TRIS = {"code": "code", "intitule": "intitule", "fin": "date_fin", "etape": "etape", "statut": "statut",
        "avancement": [F("taux_physique").desc(nulls_last=True)],
        # un projet sans financement connu passe après les autres, pas en tête
        "depense": [F("taux_financier").desc(nulls_last=True)]}
TRIS_CALCULES = ("avancement", "depense")
RECHERCHE = ("code", "intitule", "responsable")


def entite_valide(valeur):
    if not Entite.objects.filter(pk=valeur).exists():  # RLS : son organisation seulement
        raise serializers.ValidationError("Entité inconnue.")
    return valeur


class ProjetLecture(serializers.ModelSerializer):
    entite_nom = serializers.SerializerMethodField()
    domaine_nom = serializers.SerializerMethodField()
    taux_manquant = serializers.SerializerMethodField()
    feu = serializers.SerializerMethodField()

    class Meta:
        model = ProjetVue
        fields = ["id", "entite_id", "entite_nom", "code", "intitule", "description", "domaine_id", "domaine_nom",
                  "responsable", "date_debut", "date_fin", "etape", "statut", "alloue", "paye",
                  "taux_financier", "taux_physique", "taux_manquant", "feu", "activites", "activites_terminees",
                  "activites_sans_composante", "programme", "programmation", "realise_plan", "taux_acquis",
                  "taux_execution"]

    def get_entite_nom(self, projet):
        return self.context["entites"].get(projet.entite_id, "")

    def get_domaine_nom(self, projet):
        return self.context["domaines"].get(projet.domaine_id, "")

    def get_taux_manquant(self, projet):
        """`alloue` est vide dans deux cas : rien n'est réparti, ou un taux de change manque."""
        return projet.alloue is None and projet.id in self.context["finances"]

    def get_feu(self, projet):
        return calculer_feu(projet, donnees=self.context["donnees_feu"]).en_json()

    def to_representation(self, projet):
        rendu = super().to_representation(projet)
        if "jalons" in self.context:
            rendu["jalons"] = self.context["jalons"].get(projet.id, [])
        return rendu


def _contexte(projets, avec_jalons=False):
    """Ce que chaque ligne lirait seule, lu en une fois pour la page."""
    donnees = charger(projets)
    contexte = {"donnees_feu": donnees, "finances": {a.projet_id for a in donnees["allocations"]},
                "entites": dict(Entite.objects.values_list("id", "nom")),
                "domaines": dict(Domaine.objects.values_list("id", "nom"))}
    if avec_jalons:
        contexte["jalons"], lecture = defaultdict(list), JalonLecture()
        for jalon in Jalon.objects.filter(projet_id__in=[p.id for p in projets]).order_by("date_prevue", "id"):
            contexte["jalons"][jalon.projet_id].append(lecture.to_representation(jalon))
    return contexte


def _lire(id):
    vue = get_object_or_404(ProjetVue, pk=id)
    return ProjetLecture(vue, context=_contexte([vue])).data


def _verifier_dates(debut, fin):
    if fin < debut:
        raise serializers.ValidationError({"date_fin": ["La fin précède le début du projet."]})


class ProjetSaisie(serializers.ModelSerializer):
    id = serializers.UUIDField()
    # vide : la base l'attribue (PRJ-AAAA-0001) ; le gestionnaire peut proposer le sien
    code = serializers.CharField(max_length=30, required=False, allow_blank=True, default="")
    intitule = serializers.CharField(max_length=300)
    description = serializers.CharField(max_length=2000, allow_blank=True, required=False)
    entite_id = serializers.UUIDField()
    domaine_id = serializers.UUIDField()
    responsable = serializers.CharField(max_length=200)
    date_debut = serializers.DateField()
    date_fin = serializers.DateField()
    etape = serializers.ChoiceField(choices=ETAPES, required=False)
    reprise_motif = serializers.CharField(max_length=500, required=False, allow_blank=True)

    class Meta:
        model = Projet
        fields = ["id", "entite_id", "code", "intitule", "description", "domaine_id", "responsable",
                  "date_debut", "date_fin", "etape", "reprise_motif"]

    def validate_entite_id(self, valeur):
        return entite_valide(valeur)

    def validate_domaine_id(self, valeur):
        if not Domaine.objects.filter(pk=valeur).exists():
            raise serializers.ValidationError("Domaine inconnu.")
        return valeur


class ProjetModification(serializers.ModelSerializer):
    code = serializers.CharField(max_length=30, required=False)
    intitule = serializers.CharField(max_length=300, required=False)
    description = serializers.CharField(max_length=2000, allow_blank=True, required=False)
    entite_id = serializers.UUIDField(required=False)
    domaine_id = serializers.UUIDField(required=False)
    responsable = serializers.CharField(max_length=200, required=False)
    date_debut = serializers.DateField(required=False)
    date_fin = serializers.DateField(required=False)
    etape = serializers.ChoiceField(choices=ETAPES, required=False)
    statut = serializers.ChoiceField(choices=STATUTS, required=False)

    class Meta:
        model = Projet
        fields = ["code", "intitule", "description", "entite_id", "domaine_id", "responsable",
                  "date_debut", "date_fin", "etape", "statut"]

    def validate_entite_id(self, valeur):
        return entite_valide(valeur)

    def validate_domaine_id(self, valeur):
        if not Domaine.objects.filter(pk=valeur).exists():
            raise serializers.ValidationError("Domaine inconnu.")
        return valeur


@api_view(["GET", "POST"])
@permission_classes([selon_methode(GESTION)])
def projets(request):
    if request.method == "GET":
        requete = Projet.objects.all()
        if request.query_params.get("domaine"):
            requete = requete.filter(domaine_id=request.query_params["domaine"])
        return Response(lister(request, requete, ProjetLecture, TRIS, RECHERCHE,
                               contexte=lambda lignes: _contexte(
                                   lignes, request.query_params.get("jalons") == "1"),  # la frise
                               filtres=FILTRES_PROJETS, vue=ProjetVue, tris_calcules=TRIS_CALCULES))
    saisie = ProjetSaisie(data=request.data)
    saisie.is_valid(raise_exception=True)
    _verifier_dates(saisie.validated_data["date_debut"], saisie.validated_data["date_fin"])
    Projet(org_id=request.user.org_id, cree_par=request.user.pk, **saisie.validated_data).save(force_insert=True)
    return Response(_lire(saisie.validated_data["id"]), 201)


@api_view(["GET", "PATCH"])
@permission_classes([selon_methode(GESTION)])
def projet(request, id):
    if request.method == "GET":
        return Response(_lire(id))
    cible = get_object_or_404(Projet, pk=id)
    saisie = ProjetModification(data=request.data, partial=True)
    saisie.is_valid(raise_exception=True)
    donnees = dict(saisie.validated_data)
    if "entite_id" in donnees and donnees["entite_id"] != cible.entite_id and not request.data.get("confirmer"):
        ancienne, nouvelle = Entite.objects.get(pk=cible.entite_id), Entite.objects.get(pk=donnees["entite_id"])
        return Response({"code": "CONFIRMATION_REQUISE", "champ": "entite_id",
                         "message": f"Le projet passera de {ancienne.nom} à {nouvelle.nom}. Confirmez."}, 422)
    champs = list(donnees)
    for champ in champs:
        setattr(cible, champ, donnees[champ])
    _verifier_dates(cible.date_debut, cible.date_fin)
    if champs:
        cible.save(update_fields=champs)  # la clé étrangère composite propage le ministère à tout le projet
    return Response(_lire(id))


class AllocationLecture(serializers.ModelSerializer):
    class Meta:
        model = ProjetDon
        fields = ["id", "projet_id", "don_id", "montant_alloue", "avis_ptba"]


class AllocationSaisie(serializers.ModelSerializer):
    id = serializers.UUIDField()
    don_id = serializers.UUIDField()
    montant_alloue = serializers.DecimalField(max_digits=20, decimal_places=2, coerce_to_string=True)

    class Meta:
        model = ProjetDon
        fields = ["id", "don_id", "montant_alloue", "avis_ptba"]


class AllocationModification(serializers.Serializer):
    montant_alloue = serializers.DecimalField(max_digits=20, decimal_places=2, coerce_to_string=True)
    avis_ptba = serializers.BooleanField(required=False)


def _lignes_allocations(allocations):
    """Chaque financement avec son don et ce qui en est déjà dépensé sur ce projet, dans la devise du don."""
    dons = DonVue.objects.in_bulk([a.don_id for a in allocations])
    sommes = Decaissement.objects.filter(projet_id__in={a.projet_id for a in allocations}).values(
        "projet_id", "don_id").annotate(
        engage=Sum("montant", filter=Q(statut__in=["en_signature", "signe"])),
        paye=Sum("montant", filter=Q(statut="paye")))
    depenses = {(ligne["projet_id"], ligne["don_id"]): ligne for ligne in sommes}
    lignes = []
    for a in allocations:
        don, depense = dons[a.don_id], depenses.get((a.projet_id, a.don_id), {})
        lignes.append(dict(AllocationLecture(a).data) | {
            "don_code": don.code, "don_intitule": don.intitule, "don_statut": don.statut, "devise": don.devise,
            "engage": f"{depense.get('engage') or 0:.2f}", "paye": f"{depense.get('paye') or 0:.2f}"})
    return sorted(lignes, key=lambda ligne: ligne["don_code"])


@api_view(["GET", "POST"])
@permission_classes([selon_methode(GESTION)])
def projet_allocations(request, id):
    projet = get_object_or_404(Projet, pk=id)
    if request.method == "GET":
        lignes = _lignes_allocations(list(ProjetDon.objects.filter(projet_id=projet.id)))
        return Response({"lignes": lignes, "total": len(lignes)})
    saisie = AllocationSaisie(data=request.data)
    saisie.is_valid(raise_exception=True)
    vue = DonVue.objects.filter(pk=saisie.validated_data["don_id"]).first()  # RLS : ses dons seulement
    if vue is None:
        raise serializers.ValidationError({"don_id": ["Don inconnu."]})
    verifier_montant(saisie.validated_data["montant_alloue"], vue.devise, "montant_alloue", strict=False)
    if ProjetDon.objects.filter(projet_id=projet.id, don_id=vue.id).exclude(pk=saisie.validated_data["id"]).exists():
        raise serializers.ValidationError({"don_id": ["Ce don finance déjà le projet : modifiez sa part."]})
    allocation = ProjetDon(org_id=projet.org_id, entite_id=projet.entite_id, projet_id=projet.id,
                           **saisie.validated_data)
    allocation.save(force_insert=True)
    return Response(_lignes_allocations([allocation])[0], 201)


@api_view(["PATCH"])
@permission_classes([GESTION])
def allocation(request, id):
    cible = get_object_or_404(ProjetDon, pk=id)
    saisie = AllocationModification(data=request.data)
    saisie.is_valid(raise_exception=True)
    vue = DonVue.objects.filter(pk=cible.don_id).first()
    verifier_montant(saisie.validated_data["montant_alloue"], vue.devise, "montant_alloue", strict=False)
    cible.montant_alloue = saisie.validated_data["montant_alloue"]  # 0 = allocation retirée
    cible.avis_ptba = saisie.validated_data.get("avis_ptba", cible.avis_ptba)
    cible.save(update_fields=["montant_alloue", "avis_ptba"])
    return Response(_lignes_allocations([cible])[0])


class ComposanteLecture(serializers.ModelSerializer):
    class Meta:
        model = ComposanteVue
        fields = ["id", "projet_id", "don_id", "don_code", "devise", "numero", "intitule", "montant", "activites",
                  "activites_terminees", "programme", "a_programmer", "engage", "paye", "programmation",
                  "realise_plan", "taux_physique", "taux_financier"]


class ComposanteSaisie(serializers.Serializer):
    id = serializers.UUIDField()
    don_id = serializers.UUIDField()
    intitule = serializers.CharField(max_length=300)
    montant = serializers.DecimalField(max_digits=20, decimal_places=2)


class ComposanteModification(serializers.Serializer):
    intitule = serializers.CharField(max_length=300, required=False)
    montant = serializers.DecimalField(max_digits=20, decimal_places=2, required=False)


@api_view(["GET", "POST"])
@permission_classes([selon_methode(GESTION)])
def projet_composantes(request, id):
    """Le découpage de la convention : ce que chaque composante a de programmé, de réalisé et de payé."""
    projet = get_object_or_404(Projet, pk=id)
    if request.method == "GET":
        lignes = ComposanteLecture(ComposanteVue.objects.filter(projet_id=projet.id).order_by("numero"), many=True).data
        return Response({"lignes": lignes, "total": len(lignes)})
    saisie = ComposanteSaisie(data=request.data)
    saisie.is_valid(raise_exception=True)
    donnees = saisie.validated_data
    if not ProjetDon.objects.filter(projet_id=projet.id, don_id=donnees["don_id"]).exists():
        raise serializers.ValidationError({"don_id": ["Ce don ne finance pas le projet."]})
    verifier_montant(donnees["montant"], DonVue.objects.get(pk=donnees["don_id"]).devise, "montant")
    numero = 1 + (Composante.objects.filter(projet_id=projet.id).aggregate(m=Max("numero"))["m"] or 0)
    Composante(org_id=projet.org_id, entite_id=projet.entite_id, projet_id=projet.id, numero=numero,
               **donnees).save(force_insert=True)
    return Response(ComposanteLecture(ComposanteVue.objects.get(pk=donnees["id"])).data, 201)


@api_view(["PATCH"])
@permission_classes([GESTION])
def composante(request, id):
    cible = get_object_or_404(Composante, pk=id)
    saisie = ComposanteModification(data=request.data)
    saisie.is_valid(raise_exception=True)
    champs = list(saisie.validated_data)
    for champ in champs:
        setattr(cible, champ, saisie.validated_data[champ])
    if "montant" in champs:  # 0 = composante retirée
        verifier_montant(cible.montant, DonVue.objects.get(pk=cible.don_id).devise, "montant", strict=False)
    if champs:
        cible.save(update_fields=champs)
    return Response(ComposanteLecture(ComposanteVue.objects.get(pk=id)).data)


class JalonLecture(serializers.ModelSerializer):
    class Meta:
        model = Jalon
        fields = ["id", "projet_id", "intitule", "etape", "date_prevue", "date_reelle"]


class JalonSaisie(serializers.ModelSerializer):
    id = serializers.UUIDField()
    intitule = serializers.CharField(max_length=300)
    etape = serializers.ChoiceField(choices=ETAPES)
    date_prevue = serializers.DateField()

    class Meta:
        model = Jalon
        fields = ["id", "intitule", "etape", "date_prevue"]


class JalonModification(serializers.ModelSerializer):
    intitule = serializers.CharField(max_length=300, required=False)
    etape = serializers.ChoiceField(choices=ETAPES, required=False)
    date_prevue = serializers.DateField(required=False)
    date_reelle = serializers.DateField(required=False, allow_null=True)

    class Meta:
        model = Jalon
        fields = ["intitule", "etape", "date_prevue", "date_reelle"]


def _saisit_entite(request, entite_id):
    return request.user.role in ROLES_SAISIE and request.user.entite_id == entite_id


@api_view(["GET", "POST"])
@permission_classes([SessionComplete])
def projet_jalons(request, id):
    projet = get_object_or_404(Projet, pk=id)
    if request.method == "GET":
        return Response(JalonLecture(Jalon.objects.filter(projet_id=projet.id).order_by("date_prevue"),
                                     many=True).data)
    if not _saisit_entite(request, projet.entite_id):
        return erreur(403, "ACCES_REFUSE")
    saisie = JalonSaisie(data=request.data)
    saisie.is_valid(raise_exception=True)
    Jalon(org_id=projet.org_id, entite_id=projet.entite_id, projet_id=projet.id,
          **saisie.validated_data).save(force_insert=True)
    return Response(JalonLecture(Jalon.objects.get(pk=saisie.validated_data["id"])).data, 201)


@api_view(["PATCH"])
@permission_classes([SessionComplete])
def jalon(request, id):
    cible = get_object_or_404(Jalon, pk=id)  # RLS : les jalons des projets visibles
    if not _saisit_entite(request, cible.entite_id):
        return erreur(403, "ACCES_REFUSE")
    saisie = JalonModification(data=request.data, partial=True)
    saisie.is_valid(raise_exception=True)
    champs = list(saisie.validated_data)
    for champ in champs:
        setattr(cible, champ, saisie.validated_data[champ])
    if champs:
        cible.save(update_fields=champs)
    return Response(JalonLecture(Jalon.objects.get(pk=id)).data)

