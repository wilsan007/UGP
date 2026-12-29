"""Référentiels : domaines, entités, taux de change, besoins de financement (plan, §5, §8, lot 9).

Les taux manquent ? L'écran des besoins le dit (« taux manquant ») et renvoie vers l'écran des taux :
un montant sans taux n'est jamais zéro (plan, §2 règle 2).
"""
from decimal import Decimal

from django.shortcuts import get_object_or_404
from rest_framework import serializers
from rest_framework.decorators import api_view, permission_classes
from rest_framework.response import Response

from ..acces import roles, selon_methode
from ..dates import aujourdhui
from ..liste import lister
from ..models import Besoin, Devise, Domaine, DomaineVue, DonVue, Entite, Organisation, TauxChange
from ..montants import verifier_montant

REFERENTIEL = roles("administrateur", "gestionnaire", centrale=True)
BESOINS = roles("administrateur", "gestionnaire", "decideur", centrale=True)
TYPES_ENTITE = ["centrale", "ministere", "agence"]


def _actifs(request, modele):
    """`?actif=1` : seulement ce qu'un formulaire peut encore proposer."""
    requete = modele.objects.all()
    return requete.filter(actif=True) if request.query_params.get("actif") == "1" else requete


class DomaineLecture(serializers.ModelSerializer):
    class Meta:
        model = Domaine
        fields = ["id", "code", "nom", "actif"]


class DomaineSaisie(serializers.ModelSerializer):
    id = serializers.UUIDField()
    code = serializers.CharField(max_length=20)
    nom = serializers.CharField(max_length=200)

    class Meta:
        model = Domaine
        fields = ["id", "code", "nom", "actif"]


class DomaineModification(serializers.ModelSerializer):
    code = serializers.CharField(max_length=20, required=False)
    nom = serializers.CharField(max_length=200, required=False)

    class Meta:
        model = Domaine
        fields = ["code", "nom", "actif"]


@api_view(["GET", "POST"])
@permission_classes([selon_methode(REFERENTIEL)])
def domaines(request):
    if request.method == "GET":
        tris = {"code": "code", "nom": "nom"}
        return Response(lister(request, _actifs(request, Domaine), DomaineLecture, tris, ("code", "nom")))
    saisie = DomaineSaisie(data=request.data)
    saisie.is_valid(raise_exception=True)
    Domaine(org_id=request.user.org_id, **saisie.validated_data).save(force_insert=True)
    return Response(DomaineLecture(Domaine.objects.get(pk=saisie.validated_data["id"])).data, 201)


@api_view(["PATCH"])
@permission_classes([REFERENTIEL])
def domaine(request, id):
    cible = get_object_or_404(Domaine, pk=id)
    saisie = DomaineModification(data=request.data, partial=True)
    saisie.is_valid(raise_exception=True)
    champs = list(saisie.validated_data)
    for champ in champs:
        setattr(cible, champ, saisie.validated_data[champ])
    if champs:
        cible.save(update_fields=champs)
    return Response(DomaineLecture(Domaine.objects.get(pk=id)).data)


class EntiteLecture(serializers.ModelSerializer):
    class Meta:
        model = Entite
        fields = ["id", "code", "nom", "type", "actif"]


class EntiteSaisie(serializers.ModelSerializer):
    id = serializers.UUIDField()
    code = serializers.CharField(max_length=20)
    nom = serializers.CharField(max_length=200)
    type = serializers.ChoiceField(choices=TYPES_ENTITE)

    class Meta:
        model = Entite
        fields = ["id", "code", "nom", "type", "actif"]


class EntiteModification(serializers.ModelSerializer):
    code = serializers.CharField(max_length=20, required=False)
    nom = serializers.CharField(max_length=200, required=False)

    class Meta:
        model = Entite
        fields = ["code", "nom", "actif"]


@api_view(["GET", "POST"])
@permission_classes([selon_methode(REFERENTIEL)])
def entites(request):
    if request.method == "GET":
        tris = {"code": "code", "nom": "nom", "type": "type"}
        return Response(lister(request, _actifs(request, Entite), EntiteLecture, tris, ("code", "nom")))
    saisie = EntiteSaisie(data=request.data)
    saisie.is_valid(raise_exception=True)
    Entite(org_id=request.user.org_id, **saisie.validated_data).save(force_insert=True)
    return Response(EntiteLecture(Entite.objects.get(pk=saisie.validated_data["id"])).data, 201)


@api_view(["PATCH"])
@permission_classes([REFERENTIEL])
def entite(request, id):
    cible = get_object_or_404(Entite, pk=id)
    saisie = EntiteModification(data=request.data, partial=True)
    saisie.is_valid(raise_exception=True)
    champs = list(saisie.validated_data)
    for champ in champs:
        setattr(cible, champ, saisie.validated_data[champ])
    if champs:
        cible.save(update_fields=champs)
    return Response(EntiteLecture(Entite.objects.get(pk=id)).data)


class TauxLecture(serializers.ModelSerializer):
    class Meta:
        model = TauxChange
        fields = ["id", "devise", "date_taux", "taux", "source"]


class TauxSaisie(serializers.ModelSerializer):
    id = serializers.UUIDField()
    devise = serializers.CharField(max_length=3)
    date_taux = serializers.DateField()
    taux = serializers.DecimalField(max_digits=20, decimal_places=10, coerce_to_string=True)
    source = serializers.CharField(max_length=200)

    class Meta:
        model = TauxChange
        fields = ["id", "devise", "date_taux", "taux", "source"]

    def validate_taux(self, valeur):
        if valeur <= 0:
            raise serializers.ValidationError("Le taux doit être positif.")
        return valeur

    def validate_devise(self, valeur):
        if not Devise.objects.filter(pk=valeur).exists():
            raise serializers.ValidationError("Devise inconnue.")
        return valeur


@api_view(["GET", "POST"])
@permission_classes([selon_methode(REFERENTIEL)])
def taux(request):
    """`/taux` n'a pas de PATCH : un taux faux se corrige par un taux plus récent, daté et sourcé."""
    if request.method == "GET":
        tris = {"recent": ["-date_taux", "devise"], "devise": ["devise", "-date_taux"]}
        return Response(lister(request, TauxChange.objects.all(), TauxLecture, tris, ("devise", "source")))
    saisie = TauxSaisie(data=request.data)
    saisie.is_valid(raise_exception=True)
    TauxChange(org_id=request.user.org_id, **saisie.validated_data).save(force_insert=True)
    return Response(TauxLecture(TauxChange.objects.get(pk=saisie.validated_data["id"])).data, 201)


def _ministeres(besoins):
    """Les noms d'une page, en une requête."""
    return {"entites": dict(Entite.objects.filter(pk__in={b.entite_id for b in besoins if b.entite_id})
                            .values_list("id", "nom"))}


class BesoinLecture(serializers.ModelSerializer):
    entite_nom = serializers.SerializerMethodField()

    def get_entite_nom(self, besoin):
        return self.context["entites"].get(besoin.entite_id)

    class Meta:
        model = Besoin
        fields = ["id", "domaine_id", "entite_id", "entite_nom", "annee_debut", "annee_fin", "intitule", "source",
                  "montant", "actif"]


def _ministere(valeur):
    """Le ministère qui exprime le besoin. Vide : un besoin national."""
    if valeur is not None and not Entite.objects.filter(pk=valeur).exists():  # RLS : son organisation seulement
        raise serializers.ValidationError("Ministère inconnu.")
    return valeur


class BesoinSaisie(serializers.ModelSerializer):
    id = serializers.UUIDField()
    entite_id = serializers.UUIDField(required=False, allow_null=True)
    intitule = serializers.CharField(max_length=300)
    source = serializers.CharField(max_length=200)
    montant = serializers.DecimalField(max_digits=20, decimal_places=2, coerce_to_string=True)
    annee_debut = serializers.IntegerField(min_value=2000, max_value=2100)
    annee_fin = serializers.IntegerField(min_value=2000, max_value=2100)

    class Meta:
        model = Besoin
        fields = ["id", "domaine_id", "entite_id", "annee_debut", "annee_fin", "intitule", "source", "montant"]

    def validate_entite_id(self, valeur):
        return _ministere(valeur)

    def validate(self, donnees):
        if donnees["annee_fin"] < donnees["annee_debut"]:
            raise serializers.ValidationError({"annee_fin": ["L'année de fin précède le début."]})
        if not Domaine.objects.filter(pk=donnees["domaine_id"]).exists():
            raise serializers.ValidationError({"domaine_id": ["Domaine inconnu."]})
        reference = Organisation.objects.first()  # RLS : son organisation seulement
        verifier_montant(donnees["montant"], reference.devise_reference, "montant")
        return donnees


class BesoinModification(serializers.ModelSerializer):
    entite_id = serializers.UUIDField(required=False, allow_null=True)
    intitule = serializers.CharField(max_length=300, required=False)
    source = serializers.CharField(max_length=200, required=False)
    montant = serializers.DecimalField(max_digits=20, decimal_places=2, required=False, coerce_to_string=True)
    annee_debut = serializers.IntegerField(min_value=2000, max_value=2100, required=False)
    annee_fin = serializers.IntegerField(min_value=2000, max_value=2100, required=False)

    class Meta:
        model = Besoin
        fields = ["entite_id", "annee_debut", "annee_fin", "intitule", "source", "montant", "actif"]

    def validate_entite_id(self, valeur):
        return _ministere(valeur)


@api_view(["GET", "POST"])
@permission_classes([selon_methode(REFERENTIEL)])
def besoins(request):
    if request.method == "GET":
        tris = {"domaine": ["domaine_id", "-annee_debut"], "montant": "-montant"}
        requete = Besoin.objects.all()
        if request.query_params.get("domaine"):
            requete = requete.filter(domaine_id=request.query_params["domaine"])
        return Response(lister(request, requete, BesoinLecture, tris, ("intitule", "source"), _ministeres))
    saisie = BesoinSaisie(data=request.data)
    saisie.is_valid(raise_exception=True)
    Besoin(org_id=request.user.org_id, **saisie.validated_data).save(force_insert=True)
    cree = Besoin.objects.get(pk=saisie.validated_data["id"])
    return Response(BesoinLecture(cree, context=_ministeres([cree])).data, 201)


@api_view(["PATCH"])
@permission_classes([REFERENTIEL])
def besoin(request, id):
    cible = get_object_or_404(Besoin, pk=id)
    saisie = BesoinModification(data=request.data, partial=True)
    saisie.is_valid(raise_exception=True)
    champs = list(saisie.validated_data)
    for champ in champs:
        setattr(cible, champ, saisie.validated_data[champ])
    if champs:
        if cible.annee_fin < cible.annee_debut:
            raise serializers.ValidationError({"annee_fin": ["L'année de fin précède le début."]})
        reference = Organisation.objects.first()
        verifier_montant(cible.montant, reference.devise_reference, "montant")
        cible.save(update_fields=champs)
    cible.refresh_from_db()
    return Response(BesoinLecture(cible, context=_ministeres([cible])).data)


class DomaineBesoinLecture(serializers.ModelSerializer):
    a_financer = serializers.SerializerMethodField()

    class Meta:
        model = DomaineVue
        fields = ["id", "code", "nom", "besoin", "acquis", "a_financer", "taux_couverture"]

    def get_a_financer(self, domaine):
        """GREATEST ignore les NULL : sans taux, le reste à financer est inconnu, pas « tout le besoin »."""
        return None if domaine.acquis is None else str(domaine.a_financer)


@api_view(["GET"])
@permission_classes([BESOINS])
def besoins_par_domaine(request):
    """`v_domaine` : besoin, acquis, reste à financer. `acquis` vide = un taux manque, jamais zéro."""
    domaines_vus = list(DomaineVue.objects.all())
    domaines_vus.sort(key=lambda d: (d.a_financer is None, -(d.a_financer or Decimal(0))))
    lignes = DomaineBesoinLecture(domaines_vus, many=True).data
    # un taux daté de demain ne convertit rien aujourd'hui : la vue l'ignore, la liste aussi
    connues = set(TauxChange.objects.filter(date_taux__lte=aujourdhui()).values_list("devise", flat=True))
    utilisees = set(DonVue.objects.values_list("devise", flat=True)) - {
        Organisation.objects.first().devise_reference}
    manquantes = sorted(utilisees - connues)
    return Response({"lignes": lignes, "total": len(lignes), "taux_manquants": manquantes})

