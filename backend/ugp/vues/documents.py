"""Fichiers joints : dépôt, liste et téléchargement (plan, §8.3, lot 5).

Le type est lu dans les octets, le nom sur disque est l'UUID, la ligne en base décide qui peut lire.
"""
import uuid

from django.db import DatabaseError, transaction
from django.http import FileResponse
from django.shortcuts import get_object_or_404
from rest_framework import serializers
from rest_framework.decorators import api_view, parser_classes, permission_classes
from rest_framework.parsers import MultiPartParser
from rest_framework.response import Response

from .. import fichiers
from ..acces import SessionComplete, roles
from ..contexte import verrou_differe, verrouiller_ecriture
from ..erreurs import reponse as erreur
from ..liste import lister
from ..models import Decaissement, Document, DonVue, Projet

GESTION = roles("gestionnaire", centrale=True)
TYPES = ["convention", "avenant", "preuve", "facture", "pv_reception", "ptba", "rapport", "autre"]
SAISIE = ("gestionnaire", "responsable_entite", "point_focal")


class DocumentLecture(serializers.ModelSerializer):
    class Meta:
        model = Document
        fields = ["id", "entite_id", "don_id", "projet_id", "decaissement_id", "type", "nom", "mime",
                  "taille", "sha256"]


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
        for parametre, champ in (("don", "don_id"), ("projet", "projet_id"),
                                 ("decaissement", "decaissement_id")):
            if request.query_params.get(parametre):
                requete = requete.filter(**{champ: _uuid(request.query_params[parametre])})
        tris = {"nom": "nom", "type": "type"}
        return Response(lister(request, requete, DocumentLecture, tris, ("nom",)))
    return _deposer(request)


def _rattachement(request, don_id, projet_id, decaissement_id):
    """(organisation, entité) de la pièce si ce compte peut la déposer, sinon le refus."""
    if don_id:  # convention, avenant, etc. : pièces de l'administration centrale
        vue = get_object_or_404(DonVue, pk=don_id)
        if not (request.user.role == "gestionnaire" and request.user.est_centrale):
            return None, erreur(403, "ROLE_NON_AUTORISE")
        return (vue.org_id, None), None
    projet = get_object_or_404(Projet, pk=projet_id)  # pièces d'un projet : saisie de l'entité qui le mène
    if not (request.user.role in SAISIE and request.user.entite_id == projet.entite_id):
        return None, erreur(403, "ACCES_REFUSE")
    if decaissement_id and get_object_or_404(Decaissement, pk=decaissement_id).projet_id != projet.id:
        raise serializers.ValidationError({"decaissement_id": ["Ce décaissement n'est pas du projet."]})
    return (projet.org_id, projet.entite_id), None


def _deposer(request):
    donnees = request.data
    id_document = _uuid(donnees.get("id", ""))
    type_document = str(donnees.get("type", ""))
    if type_document not in TYPES:
        raise serializers.ValidationError({"type": ["Type de document inconnu."]})
    don_id, projet_id, decaissement_id = (donnees.get("don_id") or None, donnees.get("projet_id") or None,
                                          donnees.get("decaissement_id") or None)
    if bool(don_id) == bool(projet_id):
        raise serializers.ValidationError({"projet_id": ["Joignez le document à un don ou à un projet."]})
    fichier = request.FILES.get("fichier")
    if fichier is None:
        raise serializers.ValidationError({"fichier": ["Aucun fichier reçu."]})
    _, refus = _rattachement(request, don_id, projet_id, decaissement_id)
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
    rattachement, refus = _rattachement(request, don_id, projet_id, decaissement_id)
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
                           projet_id=projet_id, decaissement_id=decaissement_id, type=type_document,
                           nom=fichiers.nom_affiche(fichier.name), mime=mime, taille=len(contenu),
                           sha256=fichiers.empreinte(contenu), depose_par=request.user.pk)
            doc.save(force_insert=True)  # la RLS et le déclencheur décident s'ils acceptent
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
