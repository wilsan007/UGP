"""Suivi des tâches (plan, §7.2 ter) : qui fait quoi, chez qui c'est, et le document qui prouve que c'est fait.

L'état d'une tâche ne s'écrit jamais ici : on ajoute un événement, et la base en déduit l'état. Elle refuse
« faite » sans un document déposé pour cette tâche.
"""
from django.db.models import BooleanField, Case, Count, IntegerField, OuterRef, Q, Subquery, Value, When
from django.db.models.functions import Coalesce
from django.shortcuts import get_object_or_404
from rest_framework import serializers
from rest_framework.decorators import api_view, permission_classes
from rest_framework.response import Response

from ..acces import SessionComplete, roles, selon_methode
from ..dates import aujourdhui
from ..liste import lister
from ..models import ActiviteVue, Document, Dossier, Entite, Projet, Tache, TacheEvenement, UtilisateurVue
from .documents import _uuid
from .dossiers import CHEZ

STATUTS = ("a_faire", "en_cours", "a_corriger", "faite", "annulee")
FERMES = ("faite", "annulee")
CONDITIONS = ("entree_vigueur", "premier_versement", "engagement", "execution")
GENRES = ("echange", "faite", "renvoyee", "annulee")
FILTRES = {"statut": ("choix", "statut", STATUTS), "chez": ("choix", "chez", CHEZ),
           "retard": ("booleen", "en_retard"), "condition": ("choix", "condition", CONDITIONS)}
RECHERCHE = ("intitule", "responsable", "rattachement")
# Ce qui reste à faire d'abord, l'échéance la plus proche en tête.
TRIS = {"echeance": ["ferme", "echeance"], "intitule": "intitule", "rattachement": ["rattachement", "echeance"],
        "mouvement": "-bouge_le"}


def _ouverte():
    return ~Q(statut__in=FERMES)


def _en_retard():
    return _ouverte() & Q(echeance__lt=aujourdhui())


def en_ordre(request):
    """Les tâches visibles, bornées par `?projet=` ou `?dossier=` : la même base pour la liste, le bilan et l'export."""
    requete = Tache.objects.annotate(
        ferme=Case(When(_ouverte(), then=Value(0)), default=Value(1), output_field=IntegerField()),
        en_retard=Case(When(_en_retard(), then=Value(True)), default=Value(False), output_field=BooleanField()),
        rattachement=Coalesce(Subquery(Projet.objects.filter(pk=OuterRef("projet_id")).values("code")[:1]),
                              Subquery(Dossier.objects.filter(pk=OuterRef("dossier_id")).values("code")[:1])))
    for parametre in ("projet", "dossier"):
        if request.query_params.get(parametre):
            requete = requete.filter(**{f"{parametre}_id": _uuid(request.query_params[parametre])})
    if request.query_params.get("conditions") == "1":  # seulement ce qui bloque quelque chose
        requete = requete.filter(condition__isnull=False)
    return requete


def contexte(taches):
    """Les noms d'une page, lus en une fois."""
    cles = {t.cle_activite for t in taches if t.cle_activite}
    return {
        "entites": dict(Entite.objects.filter(pk__in={t.entite_id for t in taches}).values_list("id", "nom")),
        "pieces": dict(Document.objects.filter(pk__in={t.document_id for t in taches if t.document_id})
                       .values_list("id", "nom")),
        # une activité a une ligne par version du PTBA : la dernière lue, la plus récente, donne le nom
        "activites": dict(ActiviteVue.objects.filter(cle__in=cles).order_by("annee", "version")
                          .values_list("cle", "intitule")),
    }


class TacheLecture(serializers.ModelSerializer):
    rattachement = serializers.CharField()
    en_retard = serializers.BooleanField()
    entite_nom = serializers.SerializerMethodField()
    activite = serializers.SerializerMethodField()
    document_nom = serializers.SerializerMethodField()

    def get_entite_nom(self, t):
        return self.context["entites"].get(t.entite_id, "")

    def get_activite(self, t):
        return self.context["activites"].get(t.cle_activite)

    def get_document_nom(self, t):
        return self.context["pieces"].get(t.document_id)

    class Meta:
        model = Tache
        fields = ["id", "entite_id", "entite_nom", "projet_id", "dossier_id", "rattachement", "cle_activite",
                  "activite", "intitule", "piece_attendue", "condition",
                  "responsable", "echeance", "en_retard", "statut", "chez",
                  "evenements", "renvois", "document_id", "document_nom", "faite_le", "bouge_le"]


def _lire(request, id):
    tache = get_object_or_404(en_ordre(request), pk=id)
    return TacheLecture(tache, context=contexte([tache])).data


class TacheModification(serializers.ModelSerializer):
    intitule = serializers.CharField(max_length=300)
    piece_attendue = serializers.CharField(max_length=200, required=False, allow_blank=True)
    responsable = serializers.CharField(max_length=200)
    echeance = serializers.DateField()
    cle_activite = serializers.UUIDField(required=False, allow_null=True)

    class Meta:
        model = Tache
        fields = ["intitule", "piece_attendue", "responsable", "echeance", "cle_activite"]


class TacheSaisie(TacheModification):
    id = serializers.UUIDField()
    projet_id = serializers.UUIDField(required=False, allow_null=True)
    dossier_id = serializers.UUIDField(required=False, allow_null=True)
    condition = serializers.ChoiceField(choices=CONDITIONS, required=False, allow_null=True)

    class Meta(TacheModification.Meta):
        fields = ["id", "projet_id", "dossier_id", "condition", *TacheModification.Meta.fields]

    def validate(self, donnees):
        if bool(donnees.get("projet_id")) == bool(donnees.get("dossier_id")):
            raise serializers.ValidationError({"projet_id": ["Choisissez un projet ou un dossier."]})
        if donnees.get("condition") and (donnees["condition"] == "execution") != bool(donnees.get("projet_id")):
            raise serializers.ValidationError({"condition": ["Cette condition n'a pas de sens ici."]})
        return donnees


SUIVI = selon_methode(roles("gestionnaire", "responsable_entite", "point_focal"))


@api_view(["GET", "POST"])
@permission_classes([SUIVI])
def taches(request):
    if request.method == "GET":
        return Response(lister(request, en_ordre(request), TacheLecture, TRIS, RECHERCHE, contexte=contexte,
                               filtres=FILTRES))
    saisie = TacheSaisie(data=request.data)
    saisie.is_valid(raise_exception=True)
    donnees = saisie.validated_data
    parent = (get_object_or_404(Projet, pk=donnees["projet_id"]) if donnees.get("projet_id")
              else get_object_or_404(Dossier, pk=donnees["dossier_id"]))
    Tache(org_id=parent.org_id, entite_id=parent.entite_id, cree_par=request.user.pk, **donnees).save(
        force_insert=True)  # la RLS décide si ce compte peut suivre ce projet ou ce dossier
    return Response(_lire(request, donnees["id"]), 201)


@api_view(["GET", "PATCH"])
@permission_classes([SUIVI])
def tache(request, id):
    cible = get_object_or_404(Tache, pk=id)
    if request.method == "PATCH":
        saisie = TacheModification(data=request.data, partial=True)
        saisie.is_valid(raise_exception=True)
        for champ, valeur in saisie.validated_data.items():
            setattr(cible, champ, valeur)
        if saisie.validated_data:
            cible.save(update_fields=list(saisie.validated_data))
    return Response(_lire(request, id))


@api_view(["GET"])
@permission_classes([SessionComplete])
def bilan(request):
    """Combien sont faites, preuve à l'appui, sur combien. Une tâche annulée ne compte pas."""
    return Response(en_ordre(request).exclude(statut="annulee").aggregate(
        total=Count("pk"), faites=Count("pk", filter=Q(statut="faite")),
        a_corriger=Count("pk", filter=Q(statut="a_corriger")), en_retard=Count("pk", filter=_en_retard())))


@api_view(["GET"])
@permission_classes([SessionComplete])
def activites(request):
    """Les activités du PTBA d'un projet, une seule fois chacune, dans leur version la plus récente."""
    lues = ActiviteVue.objects.filter(projet_id=_uuid(request.query_params.get("projet", ""))).order_by(
        "annee", "version")
    uniques = {a.cle: {"id": a.cle, "code": f"{a.annee}-{a.numero}", "intitule": a.intitule} for a in lues}
    q = (request.query_params.get("q") or "").strip().lower()
    lignes = [a for a in uniques.values() if q in f"{a['code']} {a['intitule']}".lower()]
    return Response({"lignes": sorted(lignes, key=lambda a: a["code"], reverse=True)[:50], "total": len(lignes)})


class EvenementLecture(serializers.ModelSerializer):
    par_nom = serializers.SerializerMethodField()
    document_nom = serializers.SerializerMethodField()

    def get_par_nom(self, e):
        # un ministère ne voit pas les comptes de la centrale : il lit au moins de quel côté vient le geste
        return self.context["comptes"].get(e.par) or "Administration centrale"

    def get_document_nom(self, e):
        return self.context["pieces"].get(e.document_id)

    class Meta:
        model = TacheEvenement
        fields = ["id", "numero", "genre", "chez", "note", "document_id", "document_nom", "par_nom", "cree_le"]


def _lire_evenements(evenements):
    comptes = UtilisateurVue.objects.filter(pk__in={e.par for e in evenements})
    pieces = Document.objects.filter(pk__in={e.document_id for e in evenements if e.document_id})
    return EvenementLecture(evenements, many=True, context={
        "comptes": dict(comptes.values_list("id", "nom_complet")), "pieces": dict(pieces.values_list("id", "nom")),
    }).data


class EvenementSaisie(serializers.ModelSerializer):
    id = serializers.UUIDField()
    genre = serializers.ChoiceField(choices=GENRES)
    chez = serializers.ChoiceField(choices=CHEZ, required=False)
    note = serializers.CharField(max_length=2000, required=False, allow_blank=True)
    document_id = serializers.UUIDField(required=False, allow_null=True)

    class Meta:
        model = TacheEvenement
        fields = ["id", "genre", "chez", "note", "document_id"]


@api_view(["GET", "POST"])
@permission_classes([selon_methode(roles("gestionnaire", "responsable_entite", "point_focal", "decideur"))])
def tache_evenements(request, id):
    """Les échanges, du plus récent au plus ancien. On y ajoute ; on n'y corrige ni n'y efface rien."""
    cible = get_object_or_404(Tache, pk=id)
    if request.method == "GET":
        evenements = list(TacheEvenement.objects.filter(tache_id=id).order_by("-numero"))
        return Response({"lignes": _lire_evenements(evenements), "total": len(evenements)})
    saisie = EvenementSaisie(data=request.data)
    saisie.is_valid(raise_exception=True)
    evenement = TacheEvenement(org_id=cible.org_id, entite_id=cible.entite_id, tache_id=cible.id,
                               par=request.user.pk, **{"chez": cible.chez} | saisie.validated_data)
    evenement.save(force_insert=True)
    return Response(_lire_evenements([TacheEvenement.objects.get(pk=evenement.pk)])[0], 201)
