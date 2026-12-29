"""Décaissements : demande, contrôles, signatures, paiement, annulation, dérogation (plan, §7.2, lot 7).

La liste de contrôle n'existe qu'en base (`controler_decaissement`) : l'écran l'affiche, la soumission
l'exige. L'ordre des signatures et la séparation des tâches sont tranchés par les déclencheurs.
"""
import json
import uuid

from django.db import connection
from django.db.models import Exists, Max, OuterRef
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import serializers
from rest_framework.decorators import api_view, permission_classes
from rest_framework.response import Response

from ..acces import SessionComplete, roles
from ..contexte import adresse_ip
from ..dates import aujourdhui, date_passee
from ..erreurs import reponse as erreur
from ..liste import lister
from ..models import (
    AvisBailleur,
    Decaissement,
    DecaissementEtape,
    Derogation,
    Document,
    DonVue,
    Entite,
    Projet,
    Ptba,
    PtbaActivite,
    Signature,
)
from ..montants import verifier_montant
from ..signataires import demandes_a_signer, demandes_signables

SAISIE_ENTITE = ("gestionnaire", "responsable_entite", "point_focal")
DECIDEUR = roles("decideur", centrale=True)
GESTION = roles("gestionnaire", centrale=True)
CHAMPS_SIGNATURE = {"approuve", "conforme_ptba", "conforme_convention", "motif", "empreinte"}
CONTROLES_DEROGABLES = ["BUDGET_ACTIVITE", "RAPPORT_EN_RETARD"]
TRIS = {"recent": ["-date_operation", "numero"], "numero": "numero", "montant": "-montant",
        "statut": "statut", "date": "date_operation"}
RECHERCHE = ("numero", "objet", "beneficiaire")


def _saisit(request, decaissement):
    return request.user.role in SAISIE_ENTITE and request.user.entite_id == decaissement.entite_id


class DecaissementLecture(serializers.ModelSerializer):
    class Meta:
        model = Decaissement
        fields = ["id", "numero", "entite_id", "projet_id", "don_id", "activite_id", "objet", "beneficiaire",
                  "montant", "date_operation", "statut", "empreinte", "cree_par", "soumis_le", "paye_le",
                  "reference_paiement", "motif_annulation", "paiement_direct"]

    def to_representation(self, d):
        projet, don = self.context["projets"][d.projet_id], self.context["dons"][d.don_id]
        return super().to_representation(d) | {
            "projet_code": projet.code, "projet_intitule": projet.intitule,
            "entite_nom": self.context["entites"].get(d.entite_id, ""), "don_code": don.code, "devise": don.devise,
            "etape": self.context["etapes"].get(d.id),  # celle qu'on attend, tant que la demande se signe
            "accord": self.context["accords"][d.id]}  # non_exige, a_demander, demande, obtenu ou refuse


def _contexte(demandes):
    """Les noms de la page, lus en une fois."""
    with connection.cursor() as c:
        c.execute("""SELECT e.decaissement_id, e.libelle FROM decaissement_etape e
                     JOIN decaissement d ON d.id = e.decaissement_id AND d.statut = 'en_signature'
                     WHERE d.id = ANY(%s) AND e.rang = 1 + (SELECT COALESCE(max(s.rang), 0) FROM signature s
                                                            WHERE s.decaissement_id = d.id)""",
                  [[d.id for d in demandes]])
        etapes = dict(c.fetchall())
        c.execute("SELECT id, accord_bailleur(id) FROM decaissement WHERE id = ANY(%s)", [[d.id for d in demandes]])
        accords = dict(c.fetchall())
    return {"projets": Projet.objects.in_bulk({d.projet_id for d in demandes}),
            "dons": DonVue.objects.in_bulk({d.don_id for d in demandes}),
            "entites": dict(Entite.objects.values_list("id", "nom")), "etapes": etapes, "accords": accords}


def _lire(id):
    courant = get_object_or_404(Decaissement, pk=id)
    return dict(DecaissementLecture(courant, context=_contexte([courant])).data)


class DecaissementSaisie(serializers.ModelSerializer):
    id = serializers.UUIDField()  # choisi par l'écran : un double clic donne 409, jamais un doublon
    activite_id = serializers.UUIDField()
    objet = serializers.CharField(max_length=300)
    beneficiaire = serializers.CharField(max_length=300)
    montant = serializers.DecimalField(max_digits=20, decimal_places=2, coerce_to_string=True)
    date_operation = serializers.DateField()
    paiement_direct = serializers.BooleanField(required=False, default=False)

    class Meta:
        model = Decaissement
        fields = ["id", "activite_id", "objet", "beneficiaire", "montant", "date_operation", "paiement_direct"]


class DecaissementModification(serializers.ModelSerializer):
    activite_id = serializers.UUIDField(required=False)  # après une révision du PTBA, l'activité change de ligne
    objet = serializers.CharField(max_length=300, required=False)
    beneficiaire = serializers.CharField(max_length=300, required=False)
    montant = serializers.DecimalField(max_digits=20, decimal_places=2, required=False, coerce_to_string=True)
    date_operation = serializers.DateField(required=False)
    paiement_direct = serializers.BooleanField(required=False)

    class Meta:
        model = Decaissement
        fields = ["activite_id", "objet", "beneficiaire", "montant", "date_operation", "paiement_direct"]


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


class AvisLecture(serializers.ModelSerializer):
    class Meta:
        model = AvisBailleur
        fields = ["id", "decaissement_id", "statut", "demande_le", "repondu_le", "reference", "motif", "document_id"]


class AvisSaisie(serializers.ModelSerializer):
    id = serializers.UUIDField()
    demande_le = serializers.DateField(required=False)

    class Meta:
        model = AvisBailleur
        fields = ["id", "demande_le"]


class DerogationLecture(serializers.ModelSerializer):
    class Meta:
        model = Derogation
        fields = ["id", "decaissement_id", "controle", "motif", "montant_vise", "beneficiaire_vise",
                  "objet_vise", "statut", "demande_par",
                  "decide_par", "decide_le", "motif_decision"]


class DerogationSaisie(serializers.ModelSerializer):
    id = serializers.UUIDField()
    controle = serializers.ChoiceField(choices=CONTROLES_DEROGABLES)
    motif = serializers.CharField(max_length=500)

    class Meta:
        model = Derogation
        fields = ["id", "controle", "motif"]


def _controles(decaissement_id):
    """La liste de contrôle vient de la base, avec l'état de la dérogation s'il y en a une."""
    with connection.cursor() as c:
        c.execute("SELECT code, conforme, derogeable, detail FROM controler_decaissement(%s)",
                  [decaissement_id])
        lignes = [{"code": code, "conforme": conforme, "derogeable": derogeable,
                   "detail": json.loads(detail)}  # une requête directe rend le jsonb en texte
                  for code, conforme, derogeable, detail in c.fetchall()]
    demande = Decaissement.objects.get(pk=decaissement_id)
    par_controle = {}
    for d in Derogation.objects.filter(decaissement_id=decaissement_id):
        if not d.porte_sur(demande):
            continue
        if d.statut == "accordee" and demande.montant <= d.montant_vise:  # la même règle que la soumission
            par_controle[d.controle] = "accordee"
        elif d.montant_vise == demande.montant:  # demandée ou refusée : ne parle que de CE montant
            par_controle.setdefault(d.controle, d.statut)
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


def _avis(decaissement_id):
    """Les demandes d'accord au bailleur, dans l'ordre, avec le nom de la réponse écrite."""
    avis = list(AvisBailleur.objects.filter(decaissement_id=decaissement_id).order_by("demande_le", "repondu_le"))
    pieces = dict(Document.objects.filter(avis_id__in=[a.id for a in avis]).values_list("id", "nom"))
    return [AvisLecture(a).data | {"document_nom": pieces.get(a.document_id)} for a in avis]


def _origine(decaissement):
    """D'où vient la demande : qui l'a créée et quand, et la ligne du PTBA qui la porte."""
    activite = PtbaActivite.objects.get(pk=decaissement.activite_id)
    ptba = Ptba.objects.get(pk=activite.ptba_id)
    with connection.cursor() as c:  # `cree_le` est posé par la base et n'est pas déclaré dans le modèle
        c.execute("""SELECT d.cree_le, u.nom_complet FROM decaissement d
                     LEFT JOIN v_utilisateur u ON u.id = d.cree_par WHERE d.id = %s""", [decaissement.id])
        cree_le, nom = c.fetchone()
    return {"cree_le": cree_le, "cree_par_nom": nom or "", "activite_numero": activite.numero,
            "activite_intitule": activite.intitule, "ptba_annee": ptba.annee, "ptba_version": ptba.version}


def filtrer(request, requete):
    """Les filtres de la liste, repris tels quels par l'export."""
    if request.query_params.get("projet"):
        requete = requete.filter(projet_id=request.query_params["projet"])
    if request.query_params.get("statut"):
        requete = requete.filter(statut=request.query_params["statut"])
    if request.query_params.get("a_signer"):
        requete = requete.filter(id__in=[d["id"] for d in demandes_signables(request.user)])
    if request.query_params.get("a_deroger"):  # une dérogation y attend le décideur, pour le montant actuel
        attendues = Derogation.objects.filter(decaissement_id=OuterRef("pk"), statut="demandee",
                                              montant_vise=OuterRef("montant"),
                                              beneficiaire_vise=OuterRef("beneficiaire"),
                                              objet_vise=OuterRef("objet"))
        requete = requete.filter(Exists(attendues), statut="brouillon")
    return requete


@api_view(["GET", "POST"])
@permission_classes([SessionComplete])
def decaissements(request):
    if request.method == "GET":
        requete = filtrer(request, Decaissement.objects.all())
        return Response(lister(request, requete, DecaissementLecture, TRIS, RECHERCHE,
                               contexte=_contexte))
    saisie = DecaissementSaisie(data=request.data)
    saisie.is_valid(raise_exception=True)
    activite = get_object_or_404(PtbaActivite, pk=saisie.validated_data["activite_id"])
    if not (request.user.role in SAISIE_ENTITE and request.user.entite_id == activite.entite_id):
        return erreur(403, "ACCES_REFUSE")
    vue = get_object_or_404(DonVue, pk=activite.don_id)
    verifier_montant(saisie.validated_data["montant"], vue.devise, "montant")
    donnees = saisie.validated_data
    date_passee(donnees["date_operation"], "date_operation")  # plan, §7.2 : jamais dans le futur
    nouveau = Decaissement(id=donnees["id"], org_id=activite.org_id, entite_id=activite.entite_id,
                           projet_id=activite.projet_id, don_id=activite.don_id,
                           activite_id=activite.id, objet=donnees["objet"], beneficiaire=donnees["beneficiaire"],
                           montant=donnees["montant"], date_operation=donnees["date_operation"],
                           paiement_direct=donnees["paiement_direct"],
                           cree_par=request.user.pk)
    nouveau.save(force_insert=True)  # `numero` est donné par le déclencheur
    return Response(_lire(nouveau.id), 201)


def _changer_activite(courant, activite_id):
    """Le don suit l'activité. Une dérogation, elle, ne se transporte pas sur une autre activité."""
    nouvelle = PtbaActivite.objects.filter(pk=activite_id, projet_id=courant.projet_id).first()
    if nouvelle is None:
        raise serializers.ValidationError({"activite_id": ["Activité inconnue de ce projet."]})
    ancienne = PtbaActivite.objects.get(pk=courant.activite_id)
    if nouvelle.cle != ancienne.cle and Derogation.objects.filter(decaissement_id=courant.id).exists():
        return erreur(422, "RATTACHEMENT_FIGE", "activite_id")
    courant.don_id = nouvelle.don_id
    return None


@api_view(["GET", "PATCH"])
@permission_classes([SessionComplete])
def decaissement(request, id):
    courant = get_object_or_404(Decaissement, pk=id)
    if request.method == "GET":
        etapes = DecaissementEtape.objects.filter(decaissement_id=id).order_by("rang")
        signatures = _signatures(id)
        rangs_signes = {signature["rang"] for signature in signatures}
        return Response(_lire(id) | _origine(courant) | {
            "controles": _controles(id),
            "etapes": [{"rang": e.rang, "libelle": e.libelle, "cote": e.cote, "role": e.role,
                        "signee": e.rang in rangs_signes} for e in etapes],
            "signatures": signatures,
            "avis": _avis(id),
            "a_signer": any(d["id"] == id for d in demandes_a_signer(request.user)),
            "derogations": DerogationLecture(Derogation.objects.filter(decaissement_id=id), many=True).data,
            "documents": [{"id": d.id, "nom": d.nom, "type": d.type, "taille": d.taille}
                          for d in Document.objects.filter(decaissement_id=id).order_by("nom")],
        })
    if not _saisit(request, courant):
        return erreur(403, "ACCES_REFUSE")
    saisie = DecaissementModification(data=request.data, partial=True)
    saisie.is_valid(raise_exception=True)
    date_passee(saisie.validated_data.get("date_operation"), "date_operation")
    champs = list(saisie.validated_data)
    if "activite_id" in champs:
        refus = _changer_activite(courant, saisie.validated_data["activite_id"])
        if refus is not None:
            return refus
        champs.append("don_id")
    for champ in saisie.validated_data:
        setattr(courant, champ, saisie.validated_data[champ])
    if champs:
        vue = get_object_or_404(DonVue, pk=courant.don_id)
        verifier_montant(courant.montant, vue.devise, "montant")
        courant.save(update_fields=champs)  # une demande soumise ne se modifie plus : DECAISSEMENT_FIGE
    return Response(_lire(id))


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
    return Response(_lire(id))  # `empreinte` et `soumis_le` sont posées par le déclencheur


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
    return Response(_lire(id), 201)  # la dernière signature passe la demande à « signé », un rejet la ferme


@api_view(["POST"])
@permission_classes([GESTION])
def paiement(request, id):
    courant = get_object_or_404(Decaissement, pk=id)
    if courant.statut != "signe":
        return erreur(409, "TRANSITION_INTERDITE", "statut")  # double clic : rien n'est payé deux fois
    saisie = PaiementSaisie(data=request.data)
    saisie.is_valid(raise_exception=True)
    courant.statut = "paye"
    paye_le = date_passee(saisie.validated_data.get("paye_le"), "paye_le") or aujourdhui()
    if paye_le < get_object_or_404(DonVue, pk=courant.don_id).date_debut:
        raise serializers.ValidationError({"paye_le": ["Le paiement précède le début de la convention."]})
    courant.paye_le = paye_le
    courant.reference_paiement = saisie.validated_data["reference_paiement"]
    courant.save(update_fields=["statut", "paye_le", "reference_paiement"])  # double clic : 409
    return Response(_lire(id))


@api_view(["POST"])
@permission_classes([SessionComplete])
def annulation(request, id):
    courant = get_object_or_404(Decaissement, pk=id)
    motif = str(request.data.get("motif", "")).strip()
    if courant.statut != "brouillon" and not motif:
        return erreur(422, "MOTIF_OBLIGATOIRE", "motif")
    courant.statut, courant.motif_annulation = "annule", motif
    courant.save(update_fields=["statut", "motif_annulation"])
    return Response(_lire(id))


@api_view(["POST"])
@permission_classes([GESTION])
def avis(request, id):
    """Demander l'accord du bailleur. Sa réponse se dépose avec sa pièce : POST /documents, `avis_id`."""
    courant = get_object_or_404(Decaissement, pk=id)
    saisie = AvisSaisie(data=request.data)
    saisie.is_valid(raise_exception=True)
    demande_le = date_passee(saisie.validated_data.get("demande_le"), "demande_le") or aujourdhui()
    if courant.soumis_le and demande_le < timezone.localdate(courant.soumis_le):
        raise serializers.ValidationError({"demande_le": ["L'accord se demande après l'envoi de la demande."]})
    AvisBailleur(id=saisie.validated_data["id"], org_id=courant.org_id, entite_id=courant.entite_id,
                 projet_id=courant.projet_id, decaissement_id=courant.id, demande_le=demande_le,
                 demande_par=request.user.pk).save(force_insert=True)  # le moment et l'exigence sont jugés en base
    return Response(_lire(id), 201)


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
    nouvelle.save(force_insert=True)  # vaut pour ce montant, ce bénéficiaire, cet objet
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


