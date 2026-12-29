"""Décaissements : demande, contrôles, signatures, paiement, annulation, dérogation (plan, §7.2, lot 7).

La liste de contrôle n'existe qu'en base (`controler_decaissement`) : l'écran l'affiche, la soumission
l'exige. L'ordre des signatures et la séparation des tâches sont tranchés par les déclencheurs.
"""
import uuid

from django.db import connection
from django.db.models import Max
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import serializers
from rest_framework.decorators import api_view, permission_classes
from rest_framework.response import Response

from ..acces import SessionComplete, roles
from ..contexte import adresse_ip
from ..erreurs import reponse as erreur
from ..liste import lister
from ..models import Decaissement, DecaissementEtape, Derogation, Document, DonVue, PtbaActivite, Signature
from ..montants import verifier_montant

SAISIE_ENTITE = ("gestionnaire", "responsable_entite", "point_focal")
DECIDEUR = roles("decideur", centrale=True)
GESTION = roles("gestionnaire", centrale=True)
CHAMPS_SIGNATURE = {"approuve", "conforme_ptba", "conforme_convention", "motif", "empreinte"}
CONTROLES_DEROGABLES = ["BUDGET_ACTIVITE", "RAPPORT_EN_RETARD"]
TRIS = {"recent": ["-date_operation", "numero"], "numero": "numero", "montant": "-montant",
        "statut": "statut", "date": "date_operation"}


def _saisit(request, decaissement):
    return request.user.role in SAISIE_ENTITE and request.user.entite_id == decaissement.entite_id


class DecaissementLecture(serializers.ModelSerializer):
    class Meta:
        model = Decaissement
        fields = ["id", "numero", "projet_id", "don_id", "activite_id", "objet", "beneficiaire", "montant",
                  "date_operation", "statut", "empreinte", "cree_par", "soumis_le", "paye_le",
                  "reference_paiement", "motif_annulation"]


class DecaissementSaisie(serializers.ModelSerializer):
    id = serializers.UUIDField()  # choisi par l'écran : un double clic donne 409, jamais un doublon
    activite_id = serializers.UUIDField()
    objet = serializers.CharField(max_length=300)
    beneficiaire = serializers.CharField(max_length=300)
    montant = serializers.DecimalField(max_digits=20, decimal_places=2, coerce_to_string=True)
    date_operation = serializers.DateField()

    class Meta:
        model = Decaissement
        fields = ["id", "activite_id", "objet", "beneficiaire", "montant", "date_operation"]


class DecaissementModification(serializers.ModelSerializer):
    objet = serializers.CharField(max_length=300, required=False)
    beneficiaire = serializers.CharField(max_length=300, required=False)
    montant = serializers.DecimalField(max_digits=20, decimal_places=2, required=False, coerce_to_string=True)
    date_operation = serializers.DateField(required=False)

    class Meta:
        model = Decaissement
        fields = ["objet", "beneficiaire", "montant", "date_operation"]


class SignatureSaisie(serializers.Serializer):
    """Le corps d'une signature : ces cinq champs, et rien d'autre (plan, lot 7)."""

    approuve = serializers.BooleanField()
    conforme_ptba = serializers.BooleanField()
    conforme_convention = serializers.BooleanField()
    motif = serializers.CharField(max_length=500, allow_blank=True, required=False)
    empreinte = serializers.CharField(max_length=64)


class PaiementSaisie(serializers.Serializer):
    reference_paiement = serializers.CharField(max_length=100)
    paye_le = serializers.DateField(required=False)


class DerogationLecture(serializers.ModelSerializer):
    class Meta:
        model = Derogation
        fields = ["id", "decaissement_id", "controle", "motif", "montant_vise", "statut", "demande_par",
                  "decide_par", "decide_le", "motif_decision"]


class DerogationSaisie(serializers.ModelSerializer):
    id = serializers.UUIDField()
    controle = serializers.ChoiceField(choices=CONTROLES_DEROGABLES)
    motif = serializers.CharField(max_length=500)

    class Meta:
        model = Derogation
        fields = ["id", "controle", "motif"]


def _a_signer(request):
    """Les demandes dont l'étape en cours attend CE compte : rôle, entité ou cote de la centrale."""
    with connection.cursor() as c:
        c.execute("""SELECT d.id FROM decaissement d
            WHERE d.statut = 'en_signature' AND EXISTS (
              SELECT 1 FROM decaissement_etape e
               WHERE e.decaissement_id = d.id
                 AND e.rang = 1 + (SELECT COALESCE(max(s.rang), 0) FROM signature s
                                    WHERE s.decaissement_id = d.id)
                 AND e.role = %s
                 AND ((e.cote = 'entite' AND d.entite_id = %s) OR (e.cote = 'centrale' AND %s)))""",
                  [request.user.role, request.user.entite_id, request.user.est_centrale])
        return [ligne[0] for ligne in c.fetchall()]


def _controles(decaissement_id):
    """La liste de contrôle vient de la base, avec l'état de la dérogation s'il y en a une."""
    with connection.cursor() as c:
        c.execute("SELECT code, conforme, derogeable, detail FROM controler_decaissement(%s)",
                  [decaissement_id])
        lignes = [{"code": code, "conforme": conforme, "derogeable": derogeable, "detail": detail}
                  for code, conforme, derogeable, detail in c.fetchall()]
    par_controle = {d.controle: d.statut for d in Derogation.objects.filter(decaissement_id=decaissement_id)}
    for ligne in lignes:
        ligne["derogation"] = par_controle.get(ligne["code"])
    return lignes


def _signatures(decaissement_id):
    """`signe_le` est posé par le déclencheur et n'est pas déclaré dans le modèle : lecture directe."""
    with connection.cursor() as c:
        c.execute("""SELECT rang, nom, fonction, approuve, motif, signe_le FROM signature
                     WHERE decaissement_id = %s ORDER BY rang""", [decaissement_id])
        return [{"rang": rang, "nom": nom, "fonction": fonction, "approuve": approuve, "motif": motif,
                 "signe_le": signe_le} for rang, nom, fonction, approuve, motif, signe_le in c.fetchall()]


@api_view(["GET", "POST"])
@permission_classes([SessionComplete])
def decaissements(request):
    if request.method == "GET":
        requete = Decaissement.objects.all()
        if request.query_params.get("projet"):
            requete = requete.filter(projet_id=request.query_params["projet"])
        if request.query_params.get("statut"):
            requete = requete.filter(statut=request.query_params["statut"])
        if request.query_params.get("a_signer"):
            requete = requete.filter(id__in=_a_signer(request))
        return Response(lister(request, requete, DecaissementLecture, TRIS, ("numero", "objet",
                                                                             "beneficiaire")))
    saisie = DecaissementSaisie(data=request.data)
    saisie.is_valid(raise_exception=True)
    activite = get_object_or_404(PtbaActivite, pk=saisie.validated_data["activite_id"])
    if not (request.user.role in SAISIE_ENTITE and request.user.entite_id == activite.entite_id):
        return erreur(403, "ACCES_REFUSE")
    vue = get_object_or_404(DonVue, pk=activite.don_id)
    verifier_montant(saisie.validated_data["montant"], vue.devise, "montant")
    donnees = saisie.validated_data
    nouveau = Decaissement(id=donnees["id"], org_id=activite.org_id, entite_id=activite.entite_id,
                           projet_id=activite.projet_id, don_id=activite.don_id,
                           activite_id=activite.id, objet=donnees["objet"], beneficiaire=donnees["beneficiaire"],
                           montant=donnees["montant"], date_operation=donnees["date_operation"],
                           cree_par=request.user.pk)
    nouveau.save(force_insert=True)  # `numero` est donné par le déclencheur
    return Response(DecaissementLecture(Decaissement.objects.get(pk=nouveau.id)).data, 201)


@api_view(["GET", "PATCH"])
@permission_classes([SessionComplete])
def decaissement(request, id):
    courant = get_object_or_404(Decaissement, pk=id)
    if request.method == "GET":
        etapes = DecaissementEtape.objects.filter(decaissement_id=id).order_by("rang")
        signatures = _signatures(id)
        rangs_signes = {signature["rang"] for signature in signatures}
        return Response(dict(DecaissementLecture(courant).data) | {
            "controles": _controles(id),
            "etapes": [{"rang": e.rang, "libelle": e.libelle, "cote": e.cote, "role": e.role,
                        "signee": e.rang in rangs_signes} for e in etapes],
            "signatures": signatures,
            "derogations": DerogationLecture(Derogation.objects.filter(decaissement_id=id), many=True).data,
            "documents": [{"id": d.id, "nom": d.nom, "type": d.type}
                          for d in Document.objects.filter(decaissement_id=id).order_by("nom")],
        })
    if not _saisit(request, courant):
        return erreur(403, "ACCES_REFUSE")
    saisie = DecaissementModification(data=request.data, partial=True)
    saisie.is_valid(raise_exception=True)
    champs = list(saisie.validated_data)
    for champ in champs:
        setattr(courant, champ, saisie.validated_data[champ])
    if champs:
        vue = get_object_or_404(DonVue, pk=courant.don_id)
        verifier_montant(courant.montant, vue.devise, "montant")
        courant.save(update_fields=champs)  # une demande soumise ne se modifie plus : DECAISSEMENT_FIGE
    return Response(DecaissementLecture(Decaissement.objects.get(pk=id)).data)


@api_view(["GET"])
@permission_classes([SessionComplete])
def controles(request, id):
    get_object_or_404(Decaissement, pk=id)  # RLS : 404 si ce n'est pas son périmètre
    return Response(_controles(id))


@api_view(["POST"])
@permission_classes([SessionComplete])
def soumission(request, id):
    """La demande part telle qu'enregistrée : la base copie le circuit, calcule l'empreinte et contrôle."""
    courant = get_object_or_404(Decaissement, pk=id)
    if not _saisit(request, courant):
        return erreur(403, "ACCES_REFUSE")
    courant.statut = "en_signature"
    courant.save(update_fields=["statut"])
    courant.refresh_from_db()  # `empreinte` et `soumis_le` sont posées par le déclencheur
    return Response(DecaissementLecture(courant).data)


@api_view(["POST"])
@permission_classes([SessionComplete])
def signature(request, id):
    """Le corps d'une signature : {approuve, conforme_ptba, conforme_convention, motif, empreinte}."""
    courant = get_object_or_404(Decaissement, pk=id)
    if set(request.data) - CHAMPS_SIGNATURE:
        return erreur(422, "SAISIE_INVALIDE", "corps")
    saisie = SignatureSaisie(data=request.data)
    saisie.is_valid(raise_exception=True)
    donnees = saisie.validated_data
    if not donnees["approuve"] and not donnees.get("motif", "").strip():
        return erreur(422, "MOTIF_OBLIGATOIRE", "motif")
    if donnees["approuve"] and not (donnees["conforme_ptba"] and donnees["conforme_convention"]):
        return erreur(422, "CONFORMITE_REQUISE", "conforme_ptba")
    rang = 1 + (Signature.objects.filter(decaissement_id=id).aggregate(m=Max("rang"))["m"] or 0)
    nouvelle = Signature(id=uuid.uuid4(), org_id=courant.org_id, entite_id=courant.entite_id,
                         projet_id=courant.projet_id, decaissement_id=courant.id, rang=rang,
                         utilisateur_id=request.user.pk, nom=request.user.nom_complet,
                         fonction=request.user.fonction, approuve=donnees["approuve"],
                         conforme_ptba=donnees["conforme_ptba"],
                         conforme_convention=donnees["conforme_convention"],
                         motif=donnees.get("motif", ""), empreinte=donnees["empreinte"],
                         adresse_ip=adresse_ip(request) or None)
    nouvelle.save(force_insert=True)  # l'ordre, le rôle, le contenu et la séparation sont tranchés en base
    courant.refresh_from_db()  # la dernière signature passe la demande à « signé », un rejet la ferme
    return Response(DecaissementLecture(courant).data, 201)


@api_view(["POST"])
@permission_classes([GESTION])
def paiement(request, id):
    courant = get_object_or_404(Decaissement, pk=id)
    if courant.statut != "signe":
        return erreur(422, "TRANSITION_INTERDITE", "statut")  # double clic : rien n'est payé deux fois
    saisie = PaiementSaisie(data=request.data)
    saisie.is_valid(raise_exception=True)
    courant.statut = "paye"
    courant.paye_le = saisie.validated_data.get("paye_le") or timezone.localdate()
    courant.reference_paiement = saisie.validated_data["reference_paiement"]
    courant.save(update_fields=["statut", "paye_le", "reference_paiement"])  # double clic : 422
    return Response(DecaissementLecture(Decaissement.objects.get(pk=id)).data)


@api_view(["POST"])
@permission_classes([SessionComplete])
def annulation(request, id):
    courant = get_object_or_404(Decaissement, pk=id)
    motif = str(request.data.get("motif", "")).strip()
    if courant.statut != "brouillon" and not motif:
        return erreur(422, "MOTIF_OBLIGATOIRE", "motif")
    courant.statut, courant.motif_annulation = "annule", motif
    courant.save(update_fields=["statut", "motif_annulation"])
    return Response(DecaissementLecture(Decaissement.objects.get(pk=id)).data)


@api_view(["GET", "POST"])
@permission_classes([SessionComplete])
def derogations(request, id):
    courant = get_object_or_404(Decaissement, pk=id)
    if request.method == "GET":
        return Response(DerogationLecture(Derogation.objects.filter(decaissement_id=id), many=True).data)
    if not _saisit(request, courant):
        return erreur(403, "ACCES_REFUSE")
    saisie = DerogationSaisie(data=request.data)
    saisie.is_valid(raise_exception=True)
    nouvelle = Derogation(id=saisie.validated_data["id"], org_id=courant.org_id,
                          entite_id=courant.entite_id, projet_id=courant.projet_id,
                          decaissement_id=courant.id, controle=saisie.validated_data["controle"],
                          motif=saisie.validated_data["motif"], demande_par=request.user.pk,
                          montant_vise=courant.montant)
    nouvelle.save(force_insert=True)  # la dérogation vaut pour CE montant : le hausser l'annule
    return Response(DerogationLecture(Derogation.objects.get(pk=nouvelle.id)).data, 201)


@api_view(["POST"])
@permission_classes([DECIDEUR])
def derogation_decision(request, id):
    cible = get_object_or_404(Derogation, pk=id)
    statut = str(request.data.get("statut", ""))
    if statut not in ("accordee", "refusee"):
        raise serializers.ValidationError({"statut": ["Décision inconnue."]})
    motif = str(request.data.get("motif_decision", "")).strip()
    if not motif:
        return erreur(422, "MOTIF_OBLIGATOIRE", "motif_decision")
    cible.statut, cible.motif_decision = statut, motif
    cible.save(update_fields=["statut", "motif_decision"])
    return Response(DerogationLecture(Derogation.objects.get(pk=id)).data)


