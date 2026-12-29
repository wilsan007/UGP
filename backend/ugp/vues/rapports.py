"""Mises à jour trimestrielles : saisie, soumission, validation (plan, §7.1, §8, lot 8).

Un rapport n'entre dans les chiffres qu'une fois **validé** : `v_activite` ne lit que les rapports `valide`.
Un pourcentage qui baisse est accepté, mais il demande un commentaire.
"""
from decimal import Decimal

from django.db.models import Q
from django.shortcuts import get_object_or_404
from rest_framework import serializers
from rest_framework.decorators import api_view, permission_classes
from rest_framework.response import Response

from ..acces import SessionComplete, roles
from ..erreurs import reponse as erreur
from ..liste import lister
from ..models import Projet, Rapport, RapportActivite

SAISIE_ENTITE = ("gestionnaire", "responsable_entite", "point_focal")
VALIDEUR = roles("gestionnaire", "decideur", centrale=True)
TRIS = {"recent": ["-annee", "-trimestre", "projet_id"], "projet": ["projet_id", "-annee", "-trimestre"]}


def _saisit(request, rapport):
    return request.user.role in SAISIE_ENTITE and request.user.entite_id == rapport.entite_id


class RapportLecture(serializers.ModelSerializer):
    class Meta:
        model = Rapport
        fields = ["id", "projet_id", "annee", "trimestre", "statut", "avancement_global", "realisations",
                  "difficultes", "motif", "cree_par", "soumis_le", "decide_par", "decide_le"]


class RapportActiviteLecture(serializers.ModelSerializer):
    class Meta:
        model = RapportActivite
        fields = ["id", "cle_activite", "realise", "commentaire"]


class RapportSaisie(serializers.Serializer):
    id = serializers.UUIDField()
    projet_id = serializers.UUIDField()
    annee = serializers.IntegerField(min_value=2000, max_value=2100)
    trimestre = serializers.IntegerField(min_value=1, max_value=4)
    avancement_global = serializers.DecimalField(max_digits=5, decimal_places=2, required=False,
                                                 coerce_to_string=True)
    realisations = serializers.CharField(max_length=4000, allow_blank=True, required=False)
    difficultes = serializers.CharField(max_length=4000, allow_blank=True, required=False)


class LigneActivite(serializers.Serializer):
    cle_activite = serializers.UUIDField()
    realise = serializers.DecimalField(max_digits=5, decimal_places=2, coerce_to_string=True)
    commentaire = serializers.CharField(max_length=2000, allow_blank=True, required=False)


class RapportModification(serializers.Serializer):
    avancement_global = serializers.DecimalField(max_digits=5, decimal_places=2, required=False,
                                                 coerce_to_string=True)
    realisations = serializers.CharField(max_length=4000, allow_blank=True, required=False)
    difficultes = serializers.CharField(max_length=4000, allow_blank=True, required=False)
    activites = LigneActivite(many=True, required=False)


def dernier_valide(projet_id, annee, trimestre):
    """Le dernier rapport validé avant ce trimestre : c'est lui qui donne les « avant » de l'écran."""
    return (Rapport.objects.filter(projet_id=projet_id, statut="valide")
            .filter(Q(annee__lt=annee) | Q(annee=annee, trimestre__lt=trimestre))
            .order_by("-annee", "-trimestre").first())


def avant(projet_id, annee, trimestre):
    rapport_precedent = dernier_valide(projet_id, annee, trimestre)
    if rapport_precedent is None:
        return {"avancement_global": "0.00", "activites": {}}
    return {"avancement_global": str(rapport_precedent.avancement_global),
            "activites": {str(ligne.cle_activite): str(ligne.realise)
                          for ligne in RapportActivite.objects.filter(rapport_id=rapport_precedent.id)}}


@api_view(["GET", "POST"])
@permission_classes([SessionComplete])
def rapports(request):
    if request.method == "GET":
        requete = Rapport.objects.all()
        if request.query_params.get("projet"):
            requete = requete.filter(projet_id=request.query_params["projet"])
        if request.query_params.get("annee"):
            try:
                requete = requete.filter(annee=int(request.query_params["annee"]))
            except ValueError:
                raise serializers.ValidationError({"annee": ["Année invalide."]}) from None
        return Response(lister(request, requete, RapportLecture, TRIS))
    saisie = RapportSaisie(data=request.data)
    saisie.is_valid(raise_exception=True)
    projet = get_object_or_404(Projet, pk=saisie.validated_data["projet_id"])
    if not (request.user.role in SAISIE_ENTITE and request.user.entite_id == projet.entite_id):
        return erreur(403, "ACCES_REFUSE")
    donnees = saisie.validated_data
    nouveau = Rapport(id=donnees["id"], org_id=projet.org_id, entite_id=projet.entite_id,
                      projet_id=projet.id, annee=donnees["annee"], trimestre=donnees["trimestre"],
                      avancement_global=donnees.get("avancement_global", 0),
                      realisations=donnees.get("realisations", ""),
                      difficultes=donnees.get("difficultes", ""), cree_par=request.user.pk)
    nouveau.save(force_insert=True)  # un seul rapport par projet, année et trimestre
    return Response(RapportLecture(Rapport.objects.get(pk=nouveau.id)).data, 201)


@api_view(["GET", "PATCH"])
@permission_classes([SessionComplete])
def rapport(request, id):
    courant = get_object_or_404(Rapport, pk=id)
    if request.method == "GET":
        lignes = RapportActivite.objects.filter(rapport_id=id).order_by("cle_activite")
        return Response(dict(RapportLecture(courant).data) | {
            "activites": RapportActiviteLecture(lignes, many=True).data,
            "avant": avant(courant.projet_id, courant.annee, courant.trimestre)})
    if not _saisit(request, courant):
        return erreur(403, "ACCES_REFUSE")
    saisie = RapportModification(data=request.data, partial=True)
    saisie.is_valid(raise_exception=True)
    donnees = dict(saisie.validated_data)
    lignes = donnees.pop("activites", None)
    champs = list(donnees)
    for champ in champs:
        setattr(courant, champ, donnees[champ])
    if champs:
        courant.save(update_fields=champs)  # RAPPORT_FIGE : la base refuse hors brouillon ou rejeté
    if lignes is not None:
        _enregistrer_activites(courant, lignes)
    return Response(RapportLecture(Rapport.objects.get(pk=id)).data)


@api_view(["GET"])
@permission_classes([SessionComplete])
def modele(request):
    """Le formulaire prérempli : les pourcentages du dernier rapport validé (plan, lot 8)."""
    projet = get_object_or_404(Projet, pk=request.query_params.get("projet"))
    try:
        annee = int(request.query_params.get("annee", ""))
        trimestre = int(request.query_params.get("trimestre", ""))
    except ValueError:
        raise serializers.ValidationError({"annee": ["Année et trimestre obligatoires."]}) from None
    valeurs = avant(projet.id, annee, trimestre)
    return Response({"avancement_global": valeurs["avancement_global"],
                     "activites": [{"cle_activite": cle, "realise": realise}
                                   for cle, realise in valeurs["activites"].items()]})


def _enregistrer_activites(courant, lignes):
    """Met à jour les lignes du rapport ; une baisse de pourcentage exige un commentaire."""
    precedents = avant(courant.projet_id, courant.annee, courant.trimestre)["activites"]
    for ligne in lignes:
        cle, realise = str(ligne["cle_activite"]), ligne["realise"]
        commentaire = ligne.get("commentaire", "")
        if realise < Decimal(precedents.get(cle, "0")) and not commentaire.strip():
            raise serializers.ValidationError(
                {"activites": ["Un pourcentage qui baisse demande un commentaire."]})
        existante = RapportActivite.objects.filter(rapport_id=courant.id, cle_activite=cle).first()
        if existante is None:
            RapportActivite(org_id=courant.org_id, entite_id=courant.entite_id, projet_id=courant.projet_id,
                            rapport_id=courant.id, cle_activite=cle, realise=realise,
                            commentaire=commentaire).save(force_insert=True)
        else:
            existante.realise, existante.commentaire = realise, commentaire
            existante.save(update_fields=["realise", "commentaire"])


@api_view(["POST"])
@permission_classes([SessionComplete])
def rapport_soumission(request, id):
    courant = get_object_or_404(Rapport, pk=id)
    if not _saisit(request, courant):
        return erreur(403, "ACCES_REFUSE")
    courant.statut = "soumis"
    courant.save(update_fields=["statut"])
    return Response(RapportLecture(Rapport.objects.get(pk=id)).data)


@api_view(["POST"])
@permission_classes([VALIDEUR])
def rapport_decision(request, id):
    courant = get_object_or_404(Rapport, pk=id)
    decision = str(request.data.get("statut", ""))
    if decision not in ("valide", "rejete"):
        raise serializers.ValidationError({"statut": ["Décision inconnue."]})
    motif = str(request.data.get("motif", "")).strip()
    if decision == "rejete" and not motif:
        return erreur(422, "MOTIF_OBLIGATOIRE", "motif")
    courant.statut, courant.motif = decision, motif
    courant.save(update_fields=["statut", "motif"])  # SEPARATION_DES_TACHES : la base tranche
    return Response(RapportLecture(Rapport.objects.get(pk=id)).data)

