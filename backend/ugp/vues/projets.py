"""Projets, allocations et jalons (plan, §8, lot 5).

Changer le ministère d'un projet demande une confirmation : la clé étrangère composite propage
ensuite le nouveau ministère à tout ce qui dépend du projet (jalons, PTBA, décaissements, pièces).
"""
from django.shortcuts import get_object_or_404
from rest_framework import serializers
from rest_framework.decorators import api_view, permission_classes
from rest_framework.response import Response

from ..acces import SessionComplete, roles, selon_methode
from ..erreurs import reponse as erreur
from ..feu import feu as calculer_feu
from ..liste import lister
from ..models import Domaine, DonVue, Entite, Jalon, Projet, ProjetDon, ProjetVue
from ..montants import verifier_montant

GESTION = roles("gestionnaire", centrale=True)
SAISIE = roles("gestionnaire", "responsable_entite", "point_focal")
ROLES_SAISIE = ("gestionnaire", "responsable_entite", "point_focal")
ETAPES = ["identification", "financement", "passation", "execution", "reception", "cloture"]
STATUTS = ["actif", "suspendu", "clos", "annule"]
TRIS = {"code": "code", "intitule": "intitule", "fin": "date_fin", "etape": "etape", "statut": "statut",
        "avancement": "-taux_physique", "depense": "-taux_financier"}


def entite_valide(valeur):
    if not Entite.objects.filter(pk=valeur).exists():  # RLS : son organisation seulement
        raise serializers.ValidationError("Entité inconnue.")
    return valeur


class ProjetLecture(serializers.ModelSerializer):
    feu = serializers.SerializerMethodField()

    class Meta:
        model = ProjetVue
        fields = ["id", "entite_id", "code", "intitule", "description", "domaine_id", "responsable",
                  "date_debut", "date_fin", "etape", "statut", "alloue", "paye", "taux_financier",
                  "taux_physique", "feu"]

    def get_feu(self, projet):
        return calculer_feu(projet).en_json()


class ProjetSaisie(serializers.ModelSerializer):
    id = serializers.UUIDField()
    code = serializers.CharField(max_length=30)
    intitule = serializers.CharField(max_length=300)
    description = serializers.CharField(max_length=2000, allow_blank=True, required=False)
    entite_id = serializers.UUIDField()
    domaine_id = serializers.UUIDField()
    responsable = serializers.CharField(max_length=200)
    date_debut = serializers.DateField()
    date_fin = serializers.DateField()
    etape = serializers.ChoiceField(choices=ETAPES, required=False)

    class Meta:
        model = Projet
        fields = ["id", "entite_id", "code", "intitule", "description", "domaine_id", "responsable",
                  "date_debut", "date_fin", "etape"]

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
        return Response(lister(request, ProjetVue.objects.all(), ProjetLecture, TRIS,
                               ("code", "intitule", "responsable")))
    saisie = ProjetSaisie(data=request.data)
    saisie.is_valid(raise_exception=True)
    Projet(org_id=request.user.org_id, cree_par=request.user.pk, **saisie.validated_data).save(force_insert=True)
    return Response(ProjetLecture(get_object_or_404(ProjetVue, pk=saisie.validated_data["id"])).data, 201)


@api_view(["GET", "PATCH"])
@permission_classes([selon_methode(GESTION)])
def projet(request, id):
    vue = get_object_or_404(ProjetVue, pk=id)
    if request.method == "GET":
        return Response(ProjetLecture(vue).data)
    saisie = ProjetModification(data=request.data, partial=True)
    saisie.is_valid(raise_exception=True)
    donnees = dict(saisie.validated_data)
    cible = Projet.objects.get(pk=vue.pk)
    if "entite_id" in donnees and donnees["entite_id"] != cible.entite_id and not request.data.get("confirmer"):
        ancienne, nouvelle = Entite.objects.get(pk=cible.entite_id), Entite.objects.get(pk=donnees["entite_id"])
        return Response({"code": "CONFIRMATION_REQUISE", "champ": "entite_id",
                         "message": f"Le projet passera de {ancienne.nom} à {nouvelle.nom}. Confirmez."}, 422)
    champs = list(donnees)
    for champ in champs:
        setattr(cible, champ, donnees[champ])
    if champs:
        cible.save(update_fields=champs)  # la clé étrangère composite propage le ministère à tout le projet
    return Response(ProjetLecture(ProjetVue.objects.get(pk=id)).data)


class AllocationLecture(serializers.ModelSerializer):
    class Meta:
        model = ProjetDon
        fields = ["id", "projet_id", "don_id", "montant_alloue"]


class AllocationSaisie(serializers.ModelSerializer):
    id = serializers.UUIDField()
    don_id = serializers.UUIDField()
    montant_alloue = serializers.DecimalField(max_digits=20, decimal_places=2, coerce_to_string=True)

    class Meta:
        model = ProjetDon
        fields = ["id", "don_id", "montant_alloue"]


class AllocationModification(serializers.Serializer):
    montant_alloue = serializers.DecimalField(max_digits=20, decimal_places=2, coerce_to_string=True)


def _ligne_allocation(allocation, don):
    return dict(AllocationLecture(allocation).data) | {"don_code": don.code if don else None,
                                                       "devise": don.devise if don else None}


@api_view(["GET", "POST"])
@permission_classes([selon_methode(GESTION)])
def projet_allocations(request, id):
    projet = get_object_or_404(Projet, pk=id)
    if request.method == "GET":
        cache, lignes = {}, []
        for allocation in ProjetDon.objects.filter(projet_id=projet.id).order_by("id"):
            if allocation.don_id not in cache:
                cache[allocation.don_id] = DonVue.objects.filter(pk=allocation.don_id).first()
            lignes.append(_ligne_allocation(allocation, cache[allocation.don_id]))
        return Response({"lignes": lignes, "total": len(lignes)})
    saisie = AllocationSaisie(data=request.data)
    saisie.is_valid(raise_exception=True)
    vue = DonVue.objects.filter(pk=saisie.validated_data["don_id"]).first()  # RLS : ses dons seulement
    if vue is None:
        raise serializers.ValidationError({"don_id": ["Don inconnu."]})
    verifier_montant(saisie.validated_data["montant_alloue"], vue.devise, "montant_alloue", strict=False)
    allocation = ProjetDon(org_id=projet.org_id, entite_id=projet.entite_id, projet_id=projet.id,
                           **saisie.validated_data)
    allocation.save(force_insert=True)
    return Response(_ligne_allocation(allocation, vue), 201)


@api_view(["PATCH"])
@permission_classes([GESTION])
def allocation(request, id):
    cible = get_object_or_404(ProjetDon, pk=id)
    saisie = AllocationModification(data=request.data)
    saisie.is_valid(raise_exception=True)
    vue = DonVue.objects.filter(pk=cible.don_id).first()
    verifier_montant(saisie.validated_data["montant_alloue"], vue.devise, "montant_alloue", strict=False)
    cible.montant_alloue = saisie.validated_data["montant_alloue"]  # 0 = allocation retirée
    cible.save(update_fields=["montant_alloue"])
    return Response(_ligne_allocation(cible, vue))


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

