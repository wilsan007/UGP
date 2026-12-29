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
from ..contexte import verrou_differe, verrouiller_ecriture
from ..dates import date_passee
from ..erreurs import reponse as erreur
from ..liste import lister
from ..models import AvisBailleur, Decaissement, Document, DonVue, Dossier, Projet, Tache, TacheEvenement

GESTION = roles("gestionnaire", centrale=True)
TYPES = ["convention", "avenant", "preuve", "facture", "pv_reception", "ptba", "rapport", "autre",
         "requete", "evaluation", "approbation", "texte_officiel", "avis_juridique", "entree_vigueur",
         "non_objection"]
SAISIE = ("gestionnaire", "responsable_entite", "point_focal")


class DocumentLecture(serializers.ModelSerializer):
    class Meta:
        model = Document
        fields = ["id", "entite_id", "don_id", "projet_id", "decaissement_id", "dossier_id", "tache_id", "avis_id",
                  "type", "nom", "mime", "taille", "sha256"]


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
        requete = Document.objects.all()
        if request.query_params.get("don"):  # ses pièces, et celles du dossier dont il est né
            don = DonVue.objects.filter(pk=_uuid(request.query_params["don"])).first()
            requete = requete.filter(Q(don_id=don.id) | Q(dossier_id=don.dossier_id, dossier_id__isnull=False)
                                     if don else Q(pk__in=[]))
        for parametre, champ in (("projet", "projet_id"), ("decaissement", "decaissement_id"),
                                 ("dossier", "dossier_id"), ("tache", "tache_id"), ("avis", "avis_id")):
            if request.query_params.get(parametre):
                requete = requete.filter(**{champ: _uuid(request.query_params[parametre])})
        if request.query_params.get("type"):
            requete = requete.filter(type=request.query_params["type"])
        tris = {"nom": "nom", "type": "type"}
        return Response(lister(request, requete, DocumentLecture, tris, ("nom",)))
    return _deposer(request)


def _rattachement(request, don_id, projet_id, decaissement_id, dossier_id):
    """(organisation, entité) de la pièce si ce compte peut la déposer, sinon le refus."""
    if don_id or dossier_id:  # requête, convention, avenant, etc. : pièces de l'administration centrale
        vue = get_object_or_404(DonVue, pk=don_id) if don_id else get_object_or_404(Dossier, pk=dossier_id)
        if not (request.user.role == "gestionnaire" and request.user.est_centrale):
            return None, erreur(403, "ROLE_NON_AUTORISE")
        return (vue.org_id, None), None
    projet = get_object_or_404(Projet, pk=projet_id)  # pièces d'un projet : saisie de l'entité qui le mène
    if not (request.user.role in SAISIE and request.user.entite_id == projet.entite_id):
        return None, erreur(403, "ACCES_REFUSE")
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
    if [bool(don_id), bool(projet_id), bool(dossier_id)].count(True) != 1:
        raise serializers.ValidationError({"projet_id": ["Joignez le document à un dossier, un don ou un projet."]})
    fichier = request.FILES.get("fichier")
    if fichier is None:
        raise serializers.ValidationError({"fichier": ["Aucun fichier reçu."]})
    def rattacher():
        if avis:
            return _reponse_au_projet(request, avis)
        return _rattachement(request, don_id, projet_id, decaissement_id, dossier_id)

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
                           tache_id=tache and tache.id, avis_id=avis and avis.id, type=type_document,
                           nom=fichiers.nom_affiche(fichier.name), mime=mime, taille=len(contenu),
                           sha256=fichiers.empreinte(contenu), depose_par=request.user.pk)
            doc.save(force_insert=True)  # la RLS et le déclencheur décident s'ils acceptent
            if tache and donnees.get("terminer") == "1":  # preuve déposée et tâche faite : les deux, ou rien
                TacheEvenement(org_id=org_id, entite_id=tache.entite_id, tache_id=tache.id, genre="faite",
                               chez=tache.chez, document_id=doc.id, par=request.user.pk).save(force_insert=True)
            if avis:
                avis.statut, avis.document_id = reponse["reponse"], doc.id
                avis.repondu_le, avis.reference = reponse["repondu_le"], reponse["reference"]
                avis.motif = reponse["motif"]
                avis.save(update_fields=["statut", "document_id", "repondu_le", "reference", "motif"])
    except DatabaseError:
        fichiers.effacer(id_document)  # une transaction refusée ne laisse pas de fichier orphelin
        raise
    return Response(DocumentLecture(doc).data, 201)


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
    return flux
