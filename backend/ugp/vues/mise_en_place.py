"""Mise en place d'un projet (plan, §7.2 quater, lot 15) : équipe, comité de pilotage, compte, préalables.

Ces vues disent ce qui manque ; c'est la base qui refuse l'exécution (14_mise_en_place.sql).
"""
import uuid

from django.db import transaction
from django.db.models import Q
from django.shortcuts import get_object_or_404
from rest_framework import serializers
from rest_framework.decorators import api_view, permission_classes
from rest_framework.response import Response

from ..acces import SessionComplete, roles, selon_methode
from ..dates import aujourdhui
from ..models import CompteProjet, Projet, ProjetMembre, Tache

SAISIE = selon_methode(roles("gestionnaire", "responsable_entite", "point_focal"))  # la RLS dit de quel projet
FONCTIONS = ("coordonnateur", "finances", "passation", "suivi_evaluation", "technique", "comite_president",
             "comite_membre")
# La liste habituelle (PARCOURS_PROJET_FINANCE.md, §2) : chacun ajoute ou annule selon son accord.
PREALABLES = [
    ("Acte de création de l'unité de gestion", "Décret ou arrêté signé"),
    ("Acte de création du comité de pilotage", "Arrêté signé"),
    ("Manuel de procédures", "Manuel approuvé"),
]


def _dates(donnees, cible, debut, fin):
    """La fin ne précède pas le début, que l'une ou l'autre vienne de la saisie ou de la ligne déjà écrite."""
    d, f = (donnees.get(champ, getattr(cible, champ, None)) for champ in (debut, fin))
    if d and f and f < d:
        raise serializers.ValidationError({fin: ["La fin précède le début."]})
    return donnees


class MembreModification(serializers.ModelSerializer):
    nom = serializers.CharField(max_length=200)
    fonction = serializers.ChoiceField(choices=FONCTIONS)
    date_debut = serializers.DateField()
    date_fin = serializers.DateField(required=False, allow_null=True)

    class Meta:
        model = ProjetMembre
        fields = ["nom", "fonction", "date_debut", "date_fin"]

    def validate(self, donnees):
        return _dates(donnees, self.instance, "date_debut", "date_fin")


class MembreSaisie(MembreModification):
    id = serializers.UUIDField()

    class Meta(MembreModification.Meta):
        fields = ["id", *MembreModification.Meta.fields]


class CompteModification(serializers.ModelSerializer):
    intitule = serializers.CharField(max_length=200)
    banque = serializers.CharField(max_length=200)
    numero_fin = serializers.RegexField(r"^[0-9A-Z]{4}$", error_messages={
        "invalid": "Écrivez seulement les quatre derniers caractères du compte."})
    ouvert_le = serializers.DateField()
    ferme_le = serializers.DateField(required=False, allow_null=True)

    class Meta:
        model = CompteProjet
        fields = ["intitule", "banque", "numero_fin", "ouvert_le", "ferme_le"]

    def validate(self, donnees):
        return _dates(donnees, self.instance, "ouvert_le", "ferme_le")


class CompteSaisie(CompteModification):
    id = serializers.UUIDField()
    devise = serializers.CharField(max_length=3)

    class Meta(CompteModification.Meta):
        fields = ["id", "devise", *CompteModification.Meta.fields]


def _liste(request, id, modele, saisie_de, ordre):
    projet = get_object_or_404(Projet, pk=id)
    if request.method == "GET":
        lignes = saisie_de(modele.objects.filter(projet_id=projet.id).order_by(*ordre), many=True).data
        return Response({"lignes": lignes, "total": len(lignes)})
    saisie = saisie_de(data=request.data)
    saisie.is_valid(raise_exception=True)
    ligne = modele(org_id=projet.org_id, entite_id=projet.entite_id, projet_id=projet.id, cree_par=request.user.pk,
                   **saisie.validated_data)
    ligne.save(force_insert=True)
    return Response(saisie_de(ligne).data, 201)


def _modifier(request, id, modele, modification_de, lecture_de):
    cible = get_object_or_404(modele, pk=id)
    saisie = modification_de(cible, data=request.data, partial=True)
    saisie.is_valid(raise_exception=True)
    for champ, valeur in saisie.validated_data.items():
        setattr(cible, champ, valeur)
    if saisie.validated_data:
        cible.save(update_fields=list(saisie.validated_data))
    return Response(lecture_de(cible).data)


@api_view(["GET", "POST"])
@permission_classes([SAISIE])
def membres(request, id):
    return _liste(request, id, ProjetMembre, MembreSaisie, ("date_fin", "fonction", "nom"))


@api_view(["PATCH"])
@permission_classes([SAISIE])
def membre(request, id):
    return _modifier(request, id, ProjetMembre, MembreModification, MembreSaisie)


@api_view(["GET", "POST"])
@permission_classes([SAISIE])
def comptes(request, id):
    return _liste(request, id, CompteProjet, CompteSaisie, ("ouvert_le", "intitule"))


@api_view(["PATCH"])
@permission_classes([SAISIE])
def compte(request, id):
    return _modifier(request, id, CompteProjet, CompteModification, CompteSaisie)


@api_view(["GET"])
@permission_classes([SessionComplete])
def mise_en_place(request, id):
    """Ce que la base exigera au passage en exécution, dit d'avance."""
    projet, jour = get_object_or_404(Projet, pk=id), aujourdhui()
    prealables = Tache.objects.filter(projet_id=id, condition="execution").exclude(statut="annulee")
    etat = {
        "coordonnateur": ProjetMembre.objects.filter(
            Q(date_fin__isnull=True) | Q(date_fin__gte=jour), projet_id=id, fonction="coordonnateur",
            date_debut__lte=jour).exists(),
        "compte": CompteProjet.objects.filter(
            Q(ferme_le__isnull=True) | Q(ferme_le__gt=jour), projet_id=id, ouvert_le__lte=jour).exists(),
        "prealables": prealables.count(),
        "prealables_ouverts": prealables.exclude(statut="faite").count(),
    }
    prete = etat["coordonnateur"] and etat["compte"] and etat["prealables_ouverts"] == 0
    return Response(etat | {"prete": prete, "reprise_motif": projet.reprise_motif})


class ListeSaisie(serializers.Serializer):
    responsable = serializers.CharField(max_length=200)
    echeance = serializers.DateField()


@api_view(["POST"])
@permission_classes([SAISIE])
def prealables(request, id):
    """Ouvre d'un geste les préalables habituels qui manquent encore."""
    projet = get_object_or_404(Projet, pk=id)
    saisie = ListeSaisie(data=request.data)
    saisie.is_valid(raise_exception=True)
    presents = set(Tache.objects.filter(projet_id=id, condition="execution").values_list("intitule", flat=True))
    nouveaux = [(intitule, piece) for intitule, piece in PREALABLES if intitule not in presents]
    with transaction.atomic():
        for intitule, piece in nouveaux:
            Tache(id=uuid.uuid4(), org_id=projet.org_id, entite_id=projet.entite_id, projet_id=projet.id,
                  condition="execution", intitule=intitule, piece_attendue=piece, cree_par=request.user.pk,
                  **saisie.validated_data).save(force_insert=True)
    return Response({"ajoutes": len(nouveaux)}, 201)
