"""Comptes, circuit de signature et journal d'audit (plan, §5, §8, lot 2).

Les comptes se lisent par `v_utilisateur` (jamais par la table, qui porte les mots de passe hachés).
Un mot de passe provisoire est affiché une seule fois ; aucune trace n'en est journalisée.
"""
import logging
import secrets

from django.db import connection
from django.shortcuts import get_object_or_404
from django_otp.plugins.otp_static.models import StaticDevice
from django_otp.plugins.otp_totp.models import TOTPDevice
from rest_framework import serializers
from rest_framework.decorators import api_view, permission_classes
from rest_framework.response import Response

from ..acces import roles
from ..liste import lister
from ..models import CircuitEtape, Entite, JournalAudit, Utilisateur, UtilisateurVue

journal = logging.getLogger("ugp.securite")
ROLES = ["administrateur", "gestionnaire", "decideur", "responsable_entite", "point_focal", "lecteur"]
ADMIN = roles("administrateur", centrale=True)
AUDIT = roles("administrateur", "decideur", centrale=True)
COTES = ["entite", "centrale"]
ROLES_SIGNATAIRES = ["gestionnaire", "decideur", "responsable_entite"]


def entite_valide(valeur):
    if not Entite.objects.filter(pk=valeur).exists():  # la RLS borne déjà à l'organisation
        raise serializers.ValidationError("Entité inconnue.")
    return valeur


class UtilisateurLecture(serializers.ModelSerializer):
    class Meta:
        model = UtilisateurVue
        fields = ["id", "courriel", "nom_complet", "fonction", "entite_id", "role", "is_active", "last_login"]


class UtilisateurSaisie(serializers.ModelSerializer):
    id = serializers.UUIDField()  # choisi par l'écran : un double clic donne 409, jamais un doublon
    courriel = serializers.CharField(max_length=254)  # pas de validateur d'unicité : 409 vient de la base
    role = serializers.ChoiceField(choices=ROLES)
    nom_complet = serializers.CharField(max_length=200)
    fonction = serializers.CharField(max_length=200, allow_blank=True)

    class Meta:
        model = Utilisateur
        fields = ["id", "courriel", "nom_complet", "fonction", "entite_id", "role"]

    def validate_courriel(self, valeur):
        return valeur.strip().lower()  # l'unicité est l'affaire de la base : 23505 donne 409

    def validate_entite_id(self, valeur):
        return entite_valide(valeur)


class UtilisateurModification(serializers.ModelSerializer):
    """Le courriel ne se modifie pas ici : un compte se recrée, l'audit garde l'ancien."""

    role = serializers.ChoiceField(choices=ROLES, required=False)
    nom_complet = serializers.CharField(max_length=200, required=False)
    fonction = serializers.CharField(max_length=200, allow_blank=True, required=False)

    class Meta:
        model = Utilisateur
        fields = ["nom_complet", "fonction", "entite_id", "role", "is_active"]

    def validate_entite_id(self, valeur):
        return entite_valide(valeur)


def _provisoire():
    return secrets.token_urlsafe(12)


@api_view(["GET", "POST"])
@permission_classes([ADMIN])
def utilisateurs(request):
    if request.method == "GET":
        tris = {"courriel": "courriel", "nom": "nom_complet", "role": "role", "entite": "entite_id"}
        return Response(lister(request, UtilisateurVue.objects.all(), UtilisateurLecture, tris,
                               ("courriel", "nom_complet", "fonction")))
    saisie = UtilisateurSaisie(data=request.data)
    saisie.is_valid(raise_exception=True)
    donnees = saisie.validated_data
    mdp = _provisoire()
    u = Utilisateur(id=donnees.pop("id"), org_id=request.user.org_id, doit_changer_mdp=True, **donnees)
    u.set_password(mdp)
    u.save(force_insert=True)
    journal.info("compte %s créé par %s", u.pk, request.user.pk)
    reponse = UtilisateurLecture(UtilisateurVue.objects.get(pk=u.pk)).data
    return Response(dict(reponse) | {"mot_de_passe_provisoire": mdp}, 201)


@api_view(["GET", "PATCH"])
@permission_classes([ADMIN])
def utilisateur(request, id):
    vu = get_object_or_404(UtilisateurVue, pk=id)  # RLS : celui de son organisation, rien d'autre
    if request.method == "GET":
        return Response(UtilisateurLecture(vu).data)
    saisie = UtilisateurModification(data=request.data, partial=True)
    saisie.is_valid(raise_exception=True)
    champs = list(saisie.validated_data)
    cible = Utilisateur.objects.get(pk=vu.pk)
    for champ in champs:
        setattr(cible, champ, saisie.validated_data[champ])
    if champs:
        cible.save(update_fields=champs)  # la base refuse un changement de son propre rôle
    return Response(UtilisateurLecture(UtilisateurVue.objects.get(pk=id)).data)


@api_view(["POST"])
@permission_classes([ADMIN])
def reinitialisation(request, id):
    """Nouveau mot de passe provisoire et suppression du second facteur (pas de lien « oublié »)."""
    vu = get_object_or_404(UtilisateurVue, pk=id)
    cible = Utilisateur.objects.get(pk=vu.pk)
    mdp = _provisoire()
    cible.set_password(mdp)
    cible.doit_changer_mdp = True
    cible.save(update_fields=["password", "doit_changer_mdp"])
    TOTPDevice.objects.filter(user=cible).delete()
    StaticDevice.objects.filter(user=cible).delete()
    journal.info("compte %s réinitialisé par %s", cible.pk, request.user.pk)
    return Response({"mot_de_passe_provisoire": mdp})


class CircuitLecture(serializers.ModelSerializer):
    class Meta:
        model = CircuitEtape
        fields = ["id", "rang", "libelle", "cote", "role"]


class CircuitSaisie(serializers.ModelSerializer):
    id = serializers.UUIDField()
    rang = serializers.IntegerField(min_value=1, max_value=6)
    libelle = serializers.CharField(max_length=200)
    cote = serializers.ChoiceField(choices=COTES)
    role = serializers.ChoiceField(choices=ROLES_SIGNATAIRES)

    class Meta:
        model = CircuitEtape
        fields = ["id", "rang", "libelle", "cote", "role"]


class CircuitModification(serializers.ModelSerializer):
    rang = serializers.IntegerField(min_value=1, max_value=6, required=False)
    libelle = serializers.CharField(max_length=200, required=False)
    cote = serializers.ChoiceField(choices=COTES, required=False)
    role = serializers.ChoiceField(choices=ROLES_SIGNATAIRES, required=False)

    class Meta:
        model = CircuitEtape
        fields = ["rang", "libelle", "cote", "role"]


@api_view(["GET", "POST"])
@permission_classes([ADMIN])
def circuit(request):
    if request.method == "GET":
        return Response(CircuitLecture(CircuitEtape.objects.order_by("rang"), many=True).data)
    saisie = CircuitSaisie(data=request.data)
    saisie.is_valid(raise_exception=True)
    CircuitEtape(org_id=request.user.org_id, **saisie.validated_data).save(force_insert=True)
    return Response(CircuitLecture(CircuitEtape.objects.get(pk=saisie.validated_data["id"])).data, 201)


@api_view(["PATCH"])
@permission_classes([ADMIN])
def circuit_etape(request, id):
    etape = get_object_or_404(CircuitEtape, pk=id)  # RLS : seule son organisation est visible
    saisie = CircuitModification(data=request.data, partial=True)
    saisie.is_valid(raise_exception=True)
    champs = list(saisie.validated_data)
    for champ in champs:
        setattr(etape, champ, saisie.validated_data[champ])
    if champs:
        etape.save(update_fields=champs)
    return Response(CircuitLecture(CircuitEtape.objects.get(pk=id)).data)


class AuditLecture(serializers.ModelSerializer):
    class Meta:
        model = JournalAudit
        fields = ["id", "survenu_le", "acteur_id", "adresse_ip", "action", "table_nom", "objet_id"]


@api_view(["GET"])
@permission_classes([AUDIT])
def audit(request):
    tris = {"recent": "-id", "ancien": "id"}
    return Response(lister(request, JournalAudit.objects.all(), AuditLecture, tris))


@api_view(["GET"])
@permission_classes([AUDIT])
def audit_integrite(request):
    """NULL si la chaîne est intacte, sinon l'identifiant de la première ligne altérée."""
    with connection.cursor() as c:
        c.execute("SELECT verifier_audit(app_org())")
        alerte = c.fetchone()[0]
    return Response({"intacte": alerte is None, "premiere_ligne_alteree": alerte})

