"""Fichiers joints : dépôt, liste et téléchargement (plan, §8.3, lot 5).

Le type est lu dans les octets, le nom sur disque est l'UUID, la ligne en base décide qui peut lire.
"""
import uuid

from django.db import DatabaseError, transaction
from django.db.models import Q
from django.http import FileResponse
from django.shortcuts import get_object_or_404
from rest_framework import serializers
from rest_framework.decorators import api_view, parser_classes, permission_classes
from rest_framework.parsers import MultiPartParser
from rest_framework.response import Response

from .. import fichiers
from ..acces import SessionComplete, roles
from ..contexte import journaliser_lecture, verrou_differe, verrouiller_ecriture
from ..dates import date_passee
from ..erreurs import reponse as erreur
from ..liste import lister
from ..models import (
    AvisBailleur,
    Decaissement,
    Document,
    DocumentVue,
    DonVue,
    Dossier,
    Projet,
    ProjetDonVue,
    Ptba,
    PtbaAvis,
    Tache,
    TacheEvenement,
)

GESTION = roles("gestionnaire", centrale=True)
TYPES = ["convention", "avenant", "preuve", "facture", "pv_reception", "ptba", "rapport", "autre",
         "requete", "evaluation", "approbation", "texte_officiel", "avis_juridique", "entree_vigueur",
         "correspondance", "convention_partenaire", "tdr", "dao", "non_objection", "portefeuille"]
DE_PROJET = {"convention_partenaire", "tdr", "dao"}  # sans projet, ils ne disent rien
# Une table par famille, avec ses droits (migration 0011). La base range chaque pièce d'après son type.
FAMILLES = ["convention", "bailleur", "partenariat", "ptba", "tdr", "dao", "decaissement", "projet", "portefeuille"]
SAISIE = ("gestionnaire", "responsable_entite", "point_focal")


class DocumentLecture(serializers.ModelSerializer):
    class Meta:
        model = DocumentVue
        fields = ["id", "entite_id", "don_id", "projet_id", "decaissement_id", "dossier_id", "tache_id", "avis_id",
                  "famille", "type", "nom", "mime", "taille", "sha256", "depose_le"]


def du_projet(projet_id):
    """Les pièces d'un projet ET celles de ses financements : ses dons, et les dossiers dont ils sont nés."""
    parts = list(ProjetDonVue.objects.filter(projet_id=projet_id))
    return (Q(projet_id=projet_id) | Q(don_id__in=[p.don_id for p in parts])
            | Q(dossier_id__in=[p.dossier_id for p in parts if p.dossier_id]))


def _uuid(valeur):
    try:
        return uuid.UUID(str(valeur))
    except ValueError:
        raise serializers.ValidationError("Identifiant invalide.") from None


@verrou_differe  # l'antivirus passe avant : il ne doit pas bloquer les écritures des autres
@api_view(["GET", "POST"])
@permission_classes([SessionComplete])
@parser_classes([MultiPartParser])
def documents(request):
    if request.method == "GET":
        requete = DocumentVue.objects.all()
        if request.query_params.get("don"):  # ses pièces, et celles du dossier dont il est né
            don = DonVue.objects.filter(pk=_uuid(request.query_params["don"])).first()
            requete = requete.filter(Q(don_id=don.id) | Q(dossier_id=don.dossier_id, dossier_id__isnull=False)
                                     if don else Q(pk__in=[]))
        if request.query_params.get("dossier_projet"):
            requete = requete.filter(du_projet(_uuid(request.query_params["dossier_projet"])))
        for parametre, champ in (("projet", "projet_id"), ("decaissement", "decaissement_id"),
                                 ("dossier", "dossier_id"), ("tache", "tache_id"), ("avis", "avis_id")):
            if request.query_params.get(parametre):
                requete = requete.filter(**{champ: _uuid(request.query_params[parametre])})
        if request.query_params.get("type"):
            requete = requete.filter(type=request.query_params["type"])
        tris = {"nom": "nom", "type": "type", "famille": ["famille", "type", "nom"], "depose_le": "-depose_le"}
        return Response(lister(request, requete, DocumentLecture, tris, ("nom",),
                               filtres={"famille": ("choix", "famille", FAMILLES)}))
    return _deposer(request)


class AvisSaisie(serializers.Serializer):
    """Un avis sur un PTBA, envoyé avec son document. `avis_don` vide : le comité de pilotage."""

    avis = serializers.ChoiceField(choices=["favorable", "defavorable"])
    avis_don = serializers.UUIDField(required=False, allow_null=True, default=None)
    rendu_le = serializers.DateField()
    motif = serializers.CharField(max_length=2000, required=False, allow_blank=True, default="")


def _rattachement(request, don_id, projet_id, decaissement_id, dossier_id, ptba=None):
    """(organisation, entité) de la pièce si ce compte peut la déposer, sinon le refus."""
    if not (don_id or dossier_id or projet_id):  # portefeuille : la pièce de l'organisation entière
        if not (request.user.role == "gestionnaire" and request.user.est_centrale):
            return None, erreur(403, "ROLE_NON_AUTORISE")
        return (request.user.org_id, None), None
    if don_id or dossier_id:  # requête, convention, avenant, etc. : pièces de l'administration centrale
        vue = get_object_or_404(DonVue, pk=don_id) if don_id else get_object_or_404(Dossier, pk=dossier_id)
        if not (request.user.role == "gestionnaire" and request.user.est_centrale):
            return None, erreur(403, "ROLE_NON_AUTORISE")
        return (vue.org_id, None), None
    projet = get_object_or_404(Projet, pk=projet_id)  # pièces d'un projet : saisie de l'entité qui le mène
    centrale = request.user.role == "gestionnaire" and request.user.est_centrale
    if not (ptba and centrale) and not (request.user.role in SAISIE and request.user.entite_id == projet.entite_id):
        return None, erreur(403, "ACCES_REFUSE")  # le reste (un partenariat, par exemple) est jugé par la base
    if decaissement_id and get_object_or_404(Decaissement, pk=decaissement_id).projet_id != projet.id:
        raise serializers.ValidationError({"decaissement_id": ["Ce décaissement n'est pas du projet."]})
    return (projet.org_id, projet.entite_id), None


class ReponseSaisie(serializers.Serializer):
    """Ce que le bailleur a répondu, envoyé avec sa lettre : les deux s'enregistrent, ou rien."""

    reponse = serializers.ChoiceField(choices=["obtenu", "refuse"])
    repondu_le = serializers.DateField()
    reference = serializers.CharField(max_length=100, allow_blank=True, required=False, default="")
    motif = serializers.CharField(max_length=500, allow_blank=True, required=False, default="")

    def validate(self, donnees):
        if donnees["reponse"] == "refuse" and not donnees["motif"].strip():
            raise serializers.ValidationError({"motif": ["Indiquez le motif du refus."]})
        date_passee(donnees["repondu_le"], "repondu_le")
        return donnees


def _reponse_au_projet(request, avis):
    """La réponse du bailleur est une pièce du projet, mais seule la gestion centrale la dépose."""
    if not (request.user.role == "gestionnaire" and request.user.est_centrale):
        return None, erreur(403, "ROLE_NON_AUTORISE")
    projet = get_object_or_404(Projet, pk=avis.projet_id)
    return (projet.org_id, projet.entite_id), None


def _deposer(request):
    donnees = request.data
    id_document = _uuid(donnees.get("id", ""))
    type_document = str(donnees.get("type", ""))
    if type_document not in TYPES:
        raise serializers.ValidationError({"type": ["Type de document inconnu."]})
    don_id, projet_id, decaissement_id = (donnees.get("don_id") or None, donnees.get("projet_id") or None,
                                          donnees.get("decaissement_id") or None)
    dossier_id = donnees.get("dossier_id") or None
    tache = get_object_or_404(Tache, pk=_uuid(donnees["tache_id"])) if donnees.get("tache_id") else None
    if tache:  # la pièce suit le projet ou le dossier de sa tâche, jamais ce que dit la demande
        don_id = decaissement_id = None
        projet_id, dossier_id = tache.projet_id, tache.dossier_id
    ptba = get_object_or_404(Ptba, pk=_uuid(donnees["ptba_id"])) if donnees.get("ptba_id") else None
    if ptba:  # le document d'un avis, et cet avis : les deux, ou rien
        if tache or type_document != "ptba":
            raise serializers.ValidationError({"type": ["Un avis sur un PTBA se joint seul, avec le type « PTBA »."]})
        don_id = decaissement_id = dossier_id = None
        projet_id = ptba.projet_id
        avis_ptba = AvisSaisie(data={c: donnees[c] for c in AvisSaisie().fields if donnees.get(c)})
        avis_ptba.is_valid(raise_exception=True)
    avis, reponse = None, None
    if (type_document == "non_objection") != bool(donnees.get("avis_id")):
        raise serializers.ValidationError({"type": ["La réponse du bailleur se dépose sur la demande d'accord."]})
    if donnees.get("avis_id"):
        avis = get_object_or_404(AvisBailleur, pk=_uuid(donnees["avis_id"]))
        don_id = decaissement_id = dossier_id = tache = None
        projet_id = avis.projet_id
        saisie = ReponseSaisie(data=donnees)
        saisie.is_valid(raise_exception=True)
        reponse = saisie.validated_data
    rattachements = [bool(don_id), bool(projet_id), bool(dossier_id)].count(True)
    if type_document == "portefeuille" and (rattachements or tache or ptba or avis):
        raise serializers.ValidationError({"type": ["Un portefeuille se joint à l'organisation, à rien d'autre."]})
    if rattachements != (0 if type_document == "portefeuille" else 1):
        raise serializers.ValidationError({"projet_id": ["Joignez le document à un dossier, un don ou un projet."]})
    if type_document in DE_PROJET and not projet_id:
        raise serializers.ValidationError({"type": ["Ce type de document se joint à un projet."]})
    fichier = request.FILES.get("fichier")
    if fichier is None:
        raise serializers.ValidationError({"fichier": ["Aucun fichier reçu."]})
    def rattacher():
        """(organisation, entité) de la pièce, ou le refus : la réponse du bailleur suit l'avis, le reste son
        rattachement (projet, don, dossier, tâche, PTBA)."""
        if avis:
            return _reponse_au_projet(request, avis)
        return _rattachement(request, don_id, projet_id, decaissement_id, dossier_id, ptba)

    _, refus = rattacher()
    if refus is not None:  # un dépôt refusé ne coûte pas une analyse
        return refus
    contenu = fichier.read()
    if not contenu or len(contenu) > fichiers.TAILLE_MAX:
        raise serializers.ValidationError({"fichier": ["Fichier vide ou plus gros que 10 Mo."]})
    mime = fichiers.type_du_contenu(contenu)
    if mime is None:
        return erreur(422, "FICHIER_REFUSE", "fichier")
    try:
        fichiers.analyser(contenu)
    except fichiers.Refus as rejet:
        return erreur(422, rejet.code, "fichier")
    verrouiller_ecriture()
    # relu sous le verrou : le projet a pu changer de ministère pendant l'analyse
    rattachement, refus = rattacher()
    if refus is not None:
        return refus
    org_id, entite_id = rattachement
    chemin = fichiers.chemin(id_document)
    if chemin.exists() or Document.objects.filter(pk=id_document).exists():
        return erreur(409, "DEJA_EXISTANT")
    fichiers.ecrire(id_document, contenu)
    try:
        with transaction.atomic():
            doc = Document(id=id_document, org_id=org_id, entite_id=entite_id, don_id=don_id,
                           projet_id=projet_id, decaissement_id=decaissement_id, dossier_id=dossier_id,
                           tache_id=tache and tache.id, ptba_id=ptba and ptba.id, avis_id=avis and avis.id,
                           type=type_document,
                           nom=fichiers.nom_affiche(fichier.name), mime=mime, taille=len(contenu),
                           sha256=fichiers.empreinte(contenu), depose_par=request.user.pk)
            doc.save(force_insert=True)  # la RLS et le déclencheur décident s'ils acceptent
            if tache and donnees.get("terminer") == "1":  # preuve déposée et tâche faite : les deux, ou rien
                TacheEvenement(org_id=org_id, entite_id=tache.entite_id, tache_id=tache.id, genre="faite",
                               chez=tache.chez, document_id=doc.id, par=request.user.pk).save(force_insert=True)
            if ptba:
                lu = avis_ptba.validated_data
                PtbaAvis(org_id=org_id, entite_id=entite_id, projet_id=projet_id, ptba_id=ptba.id,
                         don_id=lu["avis_don"], avis=lu["avis"], rendu_le=lu["rendu_le"], motif=lu["motif"].strip(),
                         document_id=doc.id, par=request.user.pk).save(force_insert=True)
            if avis:
                avis.statut, avis.document_id = reponse["reponse"], doc.id
                avis.repondu_le, avis.reference = reponse["repondu_le"], reponse["reference"]
                avis.motif = reponse["motif"]
                avis.save(update_fields=["statut", "document_id", "repondu_le", "reference", "motif"])
    except DatabaseError:
        fichiers.effacer(id_document)  # une transaction refusée ne laisse pas de fichier orphelin
        raise
    return Response(DocumentLecture(DocumentVue.objects.get(pk=doc.id)).data, 201)


@api_view(["GET"])
@permission_classes([SessionComplete])
def document(request, id):
    """Lire la ligne d'abord : la RLS décide. Puis envoyer le fichier en pièce jointe, jamais à afficher."""
    doc = get_object_or_404(Document, pk=id)
    chemin = fichiers.chemin(doc.id)
    if not chemin.exists():
        return erreur(404, "INTROUVABLE")
    flux = FileResponse(chemin.open("rb"), as_attachment=True, filename=doc.nom, content_type=doc.mime)
    flux["X-Content-Type-Options"] = "nosniff"
    journaliser_lecture("document", doc.id, {"intitule": doc.nom})  # qui a lu quelle pièce
    return flux
