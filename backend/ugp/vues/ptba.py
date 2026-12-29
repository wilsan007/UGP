"""PTBA : version annuelle du plan, ses activités, ses totaux et ses révisions (plan, §7.1, lot 6)."""
import uuid

from django.db.models import Max
from django.shortcuts import get_object_or_404
from rest_framework import serializers
from rest_framework.decorators import api_view, permission_classes
from rest_framework.response import Response

from ..acces import SessionComplete, roles
from ..erreurs import reponse as erreur
from ..liste import lister
from ..models import ActiviteVue, DonVue, Projet, Ptba, PtbaActivite
from ..montants import verifier_montant
from ..totaux import totaux

SAISIE_ENTITE = ("gestionnaire", "responsable_entite", "point_focal")
DECIDEUR = roles("decideur", centrale=True)


def _saisit(request, ptba):
    return request.user.role in SAISIE_ENTITE and request.user.entite_id == ptba.entite_id


class PtbaLecture(serializers.ModelSerializer):
    class Meta:
        model = Ptba
        fields = ["id", "projet_id", "annee", "version", "statut", "motif", "cree_par", "soumis_par",
                  "soumis_le", "decide_par", "decide_le"]


class PtbaSaisie(serializers.Serializer):
    id = serializers.UUIDField()
    projet_id = serializers.UUIDField()
    annee = serializers.IntegerField(min_value=2000, max_value=2100)


class ActiviteLecture(serializers.ModelSerializer):
    class Meta:
        model = ActiviteVue
        fields = ["id", "cle", "numero", "intitule", "responsable", "don_id", "projet_id", "trimestre_debut",
                  "trimestre_fin", "budget", "devise", "engage", "paye", "reste", "taux_depense", "realise"]


class ActiviteSaisie(serializers.ModelSerializer):
    id = serializers.UUIDField()
    intitule = serializers.CharField(max_length=300)
    responsable = serializers.CharField(max_length=200)
    don_id = serializers.UUIDField()
    trimestre_debut = serializers.IntegerField(min_value=1, max_value=4)
    trimestre_fin = serializers.IntegerField(min_value=1, max_value=4)
    budget = serializers.DecimalField(max_digits=20, decimal_places=2, coerce_to_string=True)

    class Meta:
        model = PtbaActivite
        fields = ["id", "intitule", "responsable", "don_id", "trimestre_debut", "trimestre_fin", "budget"]

    def validate(self, donnees):
        if donnees["trimestre_fin"] < donnees["trimestre_debut"]:
            raise serializers.ValidationError({"trimestre_fin": ["Le trimestre de fin précède le début."]})
        vue = DonVue.objects.filter(pk=donnees["don_id"]).first()
        if vue is None:
            raise serializers.ValidationError({"don_id": ["Don inconnu."]})
        verifier_montant(donnees["budget"], vue.devise, "budget")
        return donnees


class ActiviteModification(serializers.ModelSerializer):
    intitule = serializers.CharField(max_length=300, required=False)
    responsable = serializers.CharField(max_length=200, required=False)
    don_id = serializers.UUIDField(required=False)
    trimestre_debut = serializers.IntegerField(min_value=1, max_value=4, required=False)
    trimestre_fin = serializers.IntegerField(min_value=1, max_value=4, required=False)
    budget = serializers.DecimalField(max_digits=20, decimal_places=2, required=False, coerce_to_string=True)

    class Meta:
        model = PtbaActivite
        fields = ["intitule", "responsable", "don_id", "trimestre_debut", "trimestre_fin", "budget"]


def _activites_et_totaux(ptba_id):
    activites = list(ActiviteVue.objects.filter(ptba_id=ptba_id).order_by("numero"))
    return {"activites": ActiviteLecture(activites, many=True).data, "totaux": totaux(activites)}


@api_view(["GET", "POST"])
@permission_classes([SessionComplete])
def ptba(request):
    if request.method == "GET":
        requete = Ptba.objects.all()
        if request.query_params.get("projet"):
            requete = requete.filter(projet_id=request.query_params["projet"])
        if request.query_params.get("annee"):
            try:
                requete = requete.filter(annee=int(request.query_params["annee"]))
            except ValueError:
                raise serializers.ValidationError({"annee": ["Année invalide."]}) from None
        tris = {"version": ["-annee", "-version"], "annee": ["-annee", "version"]}
        return Response(lister(request, requete, PtbaLecture, tris))
    saisie = PtbaSaisie(data=request.data)
    saisie.is_valid(raise_exception=True)
    projet = get_object_or_404(Projet, pk=saisie.validated_data["projet_id"])
    if not (request.user.role in SAISIE_ENTITE and request.user.entite_id == projet.entite_id):
        return erreur(403, "ACCES_REFUSE")
    annee = saisie.validated_data["annee"]
    version = 1 + (Ptba.objects.filter(projet_id=projet.id, annee=annee).aggregate(m=Max("version"))["m"] or 0)
    nouveau = Ptba(id=saisie.validated_data["id"], org_id=projet.org_id, entite_id=projet.entite_id,
                   projet_id=projet.id, annee=annee, version=version, cree_par=request.user.pk)
    nouveau.save(force_insert=True)  # un seul brouillon ou soumis par projet et par an (index unique)
    return Response(PtbaLecture(Ptba.objects.get(pk=nouveau.id)).data, 201)


@api_view(["GET"])
@permission_classes([SessionComplete])
def ptba_detail(request, id):
    courant = get_object_or_404(Ptba, pk=id)
    return Response(dict(PtbaLecture(courant).data) | _activites_et_totaux(courant.id))


@api_view(["POST"])
@permission_classes([SessionComplete])
def ptba_activites(request, id):
    courant = get_object_or_404(Ptba, pk=id)
    if not _saisit(request, courant):
        return erreur(403, "ACCES_REFUSE")
    saisie = ActiviteSaisie(data=request.data)
    saisie.is_valid(raise_exception=True)
    numero = 1 + (PtbaActivite.objects.filter(ptba_id=id).aggregate(m=Max("numero"))["m"] or 0)
    activite = PtbaActivite(org_id=courant.org_id, entite_id=courant.entite_id, projet_id=courant.projet_id,
                            ptba_id=courant.id, numero=numero, **saisie.validated_data)
    activite.save(force_insert=True)  # le déclencheur refuse si le PTBA n'est plus en brouillon
    return Response(ActiviteLecture(ActiviteVue.objects.get(pk=activite.id)).data, 201)


@api_view(["PATCH", "DELETE"])
@permission_classes([SessionComplete])
def activite(request, id):
    cible = get_object_or_404(PtbaActivite, pk=id)
    if not _saisit(request, cible):
        return erreur(403, "ACCES_REFUSE")
    if request.method == "DELETE":
        cible.delete()  # seule exception au « on ne supprime rien » : une ligne de brouillon
        return Response(status=204)
    saisie = ActiviteModification(data=request.data, partial=True)
    saisie.is_valid(raise_exception=True)
    champs = list(saisie.validated_data)
    for champ in champs:
        setattr(cible, champ, saisie.validated_data[champ])
    if champs:
        if cible.trimestre_fin < cible.trimestre_debut:
            raise serializers.ValidationError({"trimestre_fin": ["Le trimestre de fin précède le début."]})
        if {"budget", "don_id"} & set(champs):
            vue = DonVue.objects.filter(pk=cible.don_id).first()
            if vue is None:
                raise serializers.ValidationError({"don_id": ["Don inconnu."]})
            verifier_montant(cible.budget, vue.devise, "budget")
        cible.save(update_fields=champs)
    return Response(ActiviteLecture(ActiviteVue.objects.get(pk=id)).data)


@api_view(["POST"])
@permission_classes([SessionComplete])
def ptba_soumission(request, id):
    courant = get_object_or_404(Ptba, pk=id)
    if not _saisit(request, courant):
        return erreur(403, "ACCES_REFUSE")
    courant.statut = "soumis"
    courant.save(update_fields=["statut"])  # PTBA_SANS_ACTIVITE, PTBA_DEPASSE_ALLOCATION : la base tranche
    return Response(PtbaLecture(Ptba.objects.get(pk=id)).data)


@api_view(["POST"])
@permission_classes([DECIDEUR])
def ptba_decision(request, id):
    courant = get_object_or_404(Ptba, pk=id)
    decision = str(request.data.get("statut", ""))
    if decision not in ("approuve", "rejete"):
        raise serializers.ValidationError({"statut": ["Décision inconnue."]})
    motif = str(request.data.get("motif", "")).strip()
    if decision == "rejete" and not motif:
        return erreur(422, "MOTIF_OBLIGATOIRE", "motif")
    courant.statut, courant.motif = decision, motif
    courant.save(update_fields=["statut", "motif"])  # PTBA_SOUS_ENGAGE, SEPARATION : la base tranche
    return Response(PtbaLecture(Ptba.objects.get(pk=id)).data)


@api_view(["POST"])
@permission_classes([SessionComplete])
def ptba_revision(request, id):
    """Version suivante : les activités sont copiées avec la MÊME `cle`, les dépenses suivent donc."""
    ancien = get_object_or_404(Ptba, pk=id)
    if not _saisit(request, ancien):
        return erreur(403, "ACCES_REFUSE")
    if ancien.statut in ("brouillon", "soumis"):
        return erreur(422, "TRANSITION_INTERDITE", "statut")
    nouveau = Ptba(id=uuid.uuid4(), org_id=ancien.org_id, entite_id=ancien.entite_id,
                   projet_id=ancien.projet_id, annee=ancien.annee, version=ancien.version + 1,
                   cree_par=request.user.pk)
    nouveau.save(force_insert=True)
    for activite in PtbaActivite.objects.filter(ptba_id=ancien.id).order_by("numero"):
        PtbaActivite(id=uuid.uuid4(), org_id=ancien.org_id, entite_id=ancien.entite_id,
                     projet_id=ancien.projet_id, ptba_id=nouveau.id, cle=activite.cle, numero=activite.numero,
                     intitule=activite.intitule, responsable=activite.responsable, don_id=activite.don_id,
                     trimestre_debut=activite.trimestre_debut, trimestre_fin=activite.trimestre_fin,
                     budget=activite.budget).save(force_insert=True)
    return Response(PtbaLecture(Ptba.objects.get(pk=nouveau.id)).data, 201)

