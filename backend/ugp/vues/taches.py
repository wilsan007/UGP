"""Suivi des tâches (plan, §7.2 ter) : qui fait quoi, chez qui c'est, et le document qui prouve que c'est fait.

L'état d'une tâche ne s'écrit jamais ici : on ajoute un événement, et la base en déduit l'état. Elle refuse
« faite » sans un document déposé pour cette tâche.
"""
from collections import defaultdict
from datetime import date

from django.db.models import BooleanField, Case, Count, IntegerField, OuterRef, Q, Subquery, Value, When
from django.db.models.functions import Coalesce
from django.shortcuts import get_object_or_404
from rest_framework import serializers
from rest_framework.decorators import api_view, permission_classes
from rest_framework.response import Response

from ..acces import SessionComplete, roles, selon_methode
from ..dates import aujourdhui
from ..liste import lister
from ..models import (
    ActiviteVue,
    Document,
    Dossier,
    Entite,
    Projet,
    Ptba,
    PtbaActivite,
    Tache,
    TacheAction,
    TacheEvenement,
    UtilisateurVue,
)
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


class ActionLecture(serializers.ModelSerializer):
    class Meta:
        model = TacheAction
        fields = ["id", "numero", "intitule", "poids", "faite", "faite_le"]


def noms(taches):
    """Les noms que portent ces tâches, lus en une fois."""
    cles = {t.cle_activite for t in taches if t.cle_activite}
    version = Ptba.objects.filter(pk=OuterRef("ptba_id"))
    return {
        "entites": dict(Entite.objects.filter(pk__in={t.entite_id for t in taches}).values_list("id", "nom")),
        "pieces": dict(Document.objects.filter(pk__in={t.document_id for t in taches if t.document_id})
                       .values_list("id", "nom")),
        # une activité a une ligne par version du PTBA : la dernière lue, la plus récente, donne le nom
        "activites": dict(PtbaActivite.objects.filter(cle__in=cles)
                          .order_by(Subquery(version.values("annee")), Subquery(version.values("version")))
                          .values_list("cle", "intitule")),
    }


def contexte(taches):
    """Les noms d'une page, ses actions et ses échanges, lus en une fois."""
    identifiants = [t.pk for t in taches]
    actions, lecture = defaultdict(list), ActionLecture()  # un seul lecteur : le construire coûte plus que lire
    for action in TacheAction.objects.filter(tache_id__in=identifiants).order_by("tache_id", "numero"):
        actions[action.tache_id].append(lecture.to_representation(action))
    return noms(taches) | {
        "actions": actions,
        # une tâche a échangé dès qu'un échange a été noté : c'est une étape de son circuit
        "echanges": set(TacheEvenement.objects.filter(tache_id__in=identifiants, genre="echange")
                        .values_list("tache_id", flat=True)),
    }


class TacheLecture(serializers.ModelSerializer):
    rattachement = serializers.CharField()
    en_retard = serializers.BooleanField()
    entite_nom = serializers.SerializerMethodField()
    activite = serializers.SerializerMethodField()
    document_nom = serializers.SerializerMethodField()
    actions = serializers.SerializerMethodField()
    avancement = serializers.SerializerMethodField()
    circuit = serializers.SerializerMethodField()

    def get_entite_nom(self, t):
        return self.context["entites"].get(t.entite_id, "")

    def get_activite(self, t):
        return self.context["activites"].get(t.cle_activite)

    def get_document_nom(self, t):
        return self.context["pieces"].get(t.document_id)

    def get_actions(self, t):
        return self.context["actions"].get(t.pk, [])

    def get_avancement(self, t):
        """La part des actions faites, pondérée par leur poids : vide quand la tâche n'a pas d'action."""
        actions = self.context["actions"].get(t.pk, [])
        poids = sum(action["poids"] for action in actions)
        if not poids:
            return None
        return round(sum(action["poids"] for action in actions if action["faite"]) * 100 / poids)

    def get_circuit(self, t):
        """Les étapes d'une tâche avant sa finalisation, lues dans la tâche elle-même."""
        return [{"cle": "ouverte", "fait": True},
                {"cle": "echanges", "fait": t.pk in self.context["echanges"]},
                {"cle": "preuve", "fait": t.document_id is not None}]

    class Meta:
        model = Tache
        fields = ["id", "entite_id", "entite_nom", "projet_id", "dossier_id", "rattachement", "cle_activite",
                  "activite", "intitule", "piece_attendue", "condition",
                  "responsable", "echeance", "en_retard", "statut", "chez",
                  "evenements", "renvois", "document_id", "document_nom", "faite_le", "bouge_le",
                  "circuit", "actions", "avancement"]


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


FINS_TRIMESTRE = {1: (3, 31), 2: (6, 30), 3: (9, 30), 4: (12, 31)}  # le dernier jour de chaque trimestre


def _echeance(activite):
    """Le dernier jour du trimestre où l'activité doit être finie, dans son année de plan."""
    mois, jour = FINS_TRIMESTRE[activite.trimestre_fin]
    return date(activite.annee, mois, jour)


def _plan(projet_id):
    """{année: (version, activités)} : la dernière version approuvée de chaque année, dans l'ordre du PTBA.

    Une activité a une ligne par version du plan : seule celle de la version retenue compte ici. Sa `cle` la suit
    d'une version à l'autre, c'est elle qui la relie à sa tâche. Un plan en brouillon ou rejeté ne compte pas.
    """
    par_version = defaultdict(list)
    for activite in ActiviteVue.objects.filter(projet_id=projet_id, statut_ptba="approuve").order_by(
            "annee", "version", "numero"):
        par_version[(activite.annee, activite.version)].append(activite)
    plan = {}
    for (annee, version), activites in sorted(par_version.items()):
        if annee not in plan or version > plan[annee][0]:
            plan[annee] = (version, activites)
    return plan


def _tache_courte(t):
    """Ce qu'il faut d'une tâche pour lire une ligne du plan et son état."""
    return {"id": str(t.id), "intitule": t.intitule, "statut": t.statut, "chez": t.chez,
            "echeance": t.echeance.isoformat(), "responsable": t.responsable,
            "en_retard": t.statut not in FERMES and t.echeance < aujourdhui(), "document_id": t.document_id}


@api_view(["GET"])
@permission_classes([SessionComplete])
def plan(request):
    """Le plan d'un projet tiré du PTBA, prêt à être lu comme un tableau : par année, les activités de la dernière
    version approuvée et la tâche de chacune (aucune : « à reprendre ») ; à part, les tâches hors plan."""
    projet = get_object_or_404(Projet, pk=_uuid(request.query_params.get("projet", "")))
    taches = list(Tache.objects.filter(projet_id=projet.id).order_by("echeance", "intitule"))
    par_activite, hors_plan = defaultdict(list), []
    for tache in taches:
        (par_activite[tache.cle_activite] if tache.cle_activite else hors_plan).append(tache)
    annees, a_reprendre = [], 0
    for annee, (version, activites) in sorted(_plan(projet.id).items()):
        lignes = []
        for activite in activites:
            liees = [_tache_courte(t) for t in par_activite.get(activite.cle, [])]
            a_reprendre += 0 if liees else 1
            lignes.append({"cle": str(activite.cle), "code": f"{activite.annee}-{activite.numero}",
                           "intitule": activite.intitule, "responsable": activite.responsable,
                           "trimestre_debut": activite.trimestre_debut, "trimestre_fin": activite.trimestre_fin,
                           "echeance": _echeance(activite).isoformat(), "taches": liees})
        faites = sum(any(t["statut"] == "faite" for t in ligne["taches"]) for ligne in lignes)
        annees.append({"annee": annee, "version": version, "activites": lignes, "faites": faites,
                       "total": len(lignes)})
    return Response({"annees": annees, "hors_plan": [_tache_courte(t) for t in hors_plan],
                     "a_reprendre": a_reprendre})


@api_view(["POST"])
@permission_classes([SUIVI])
def reprendre_ptba(request):
    """Reprendre le PTBA d'un projet : une tâche par activité qui n'en a pas encore, dans l'ordre du plan. Ce qui
    existe n'est pas doublé : reprendre deux fois ne change rien. Le responsable et l'échéance (fin du trimestre de
    l'activité) viennent du plan ; la pièce attendue se précise ensuite, sur chaque tâche."""
    projet = get_object_or_404(Projet, pk=_uuid(request.data.get("projet_id", "")))
    deja = set(Tache.objects.filter(projet_id=projet.id, cle_activite__isnull=False)
               .values_list("cle_activite", flat=True))
    creees = []
    for _, activites in _plan(projet.id).values():
        for activite in activites:
            if activite.cle in deja:
                continue
            tache = Tache(org_id=projet.org_id, entite_id=projet.entite_id, projet_id=projet.id,
                          cle_activite=activite.cle, intitule=activite.intitule, responsable=activite.responsable,
                          echeance=_echeance(activite), cree_par=request.user.pk)
            tache.save(force_insert=True)  # la RLS décide si ce compte suit ce projet
            creees.append(tache.pk)
    lues = list(en_ordre(request).filter(pk__in=creees)) if creees else []
    return Response({"creees": len(lues), "taches": TacheLecture(lues, many=True, context=contexte(lues)).data},
                    201 if lues else 200)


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


class ActionSaisie(serializers.ModelSerializer):
    id = serializers.UUIDField()
    intitule = serializers.CharField(max_length=200)
    poids = serializers.IntegerField(min_value=1, max_value=100, required=False, default=100)

    class Meta:
        model = TacheAction
        fields = ["id", "intitule", "poids"]


class ActionModification(serializers.ModelSerializer):
    intitule = serializers.CharField(max_length=200, required=False)
    poids = serializers.IntegerField(min_value=1, max_value=100, required=False)
    faite = serializers.BooleanField(required=False)

    class Meta:
        model = TacheAction
        fields = ["intitule", "poids", "faite"]


@api_view(["GET", "POST"])
@permission_classes([SUIVI])
def tache_actions(request, id):
    """Les actions d'une tâche : les étapes libres qu'on coche avant qu'elle soit finalisée. Une tâche fermée
    n'en prend plus : la base le refuse. Ses actions ne la terminent pas, seule sa pièce le fait."""
    tache = get_object_or_404(Tache, pk=id)
    if request.method == "GET":
        actions = list(TacheAction.objects.filter(tache_id=tache.id).order_by("numero"))
        return Response({"lignes": ActionLecture(actions, many=True).data, "total": len(actions)})
    saisie = ActionSaisie(data=request.data)
    saisie.is_valid(raise_exception=True)
    action = TacheAction(org_id=tache.org_id, entite_id=tache.entite_id, tache_id=tache.id,
                         cree_par=request.user.pk, **saisie.validated_data)
    action.save(force_insert=True)  # la RLS et le déclencheur décident
    return Response(ActionLecture(TacheAction.objects.get(pk=action.pk)).data, 201)


@api_view(["GET", "PATCH", "DELETE"])
@permission_classes([SUIVI])
def tache_action(request, id, action):
    """Une action : on la coche, on corrige son libellé ou son poids, on la retire tant que la tâche est ouverte."""
    cible = get_object_or_404(TacheAction, pk=action, tache_id=id)
    if request.method == "PATCH":
        saisie = ActionModification(data=request.data, partial=True)
        saisie.is_valid(raise_exception=True)
        for champ, valeur in saisie.validated_data.items():
            setattr(cible, champ, valeur)
        if saisie.validated_data:
            cible.save(update_fields=list(saisie.validated_data))
            cible.refresh_from_db()  # la date et l'auteur du geste sont posés par la base
    if request.method == "DELETE":
        cible.delete()
        return Response(status=204)
    return Response(ActionLecture(cible).data)
