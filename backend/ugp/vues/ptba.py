"""PTBA : version annuelle du plan, ses activités, ses totaux et ses révisions (plan, §7.1, lot 6)."""
import uuid
from decimal import Decimal

from django.db import connection
from django.db.models import Case, IntegerField, Max, Q, Value, When
from django.shortcuts import get_object_or_404
from rest_framework import serializers
from rest_framework.decorators import api_view, permission_classes
from rest_framework.response import Response

from ..acces import SessionComplete, roles
from ..dates import aujourdhui
from ..erreurs import reponse as erreur
from ..feu import paye_plus_que_realise
from ..liste import lister
from ..models import ActiviteVue, Composante, Document, DonVue, Entite, Projet, Ptba, PtbaActivite, PtbaAvis
from ..montants import verifier_montant
from ..totaux import total_reference, totaux

SAISIE_ENTITE = ("gestionnaire", "responsable_entite", "point_focal")
DECIDEUR = roles("decideur", centrale=True)
# ce qui attend une décision d'abord, puis ce qui se prépare
ATTENTE = Case(When(statut="soumis", then=Value(0)), When(statut="brouillon", then=Value(1)), default=Value(2),
               output_field=IntegerField())


def _saisit(request, ptba):
    return request.user.role in SAISIE_ENTITE and request.user.entite_id == ptba.entite_id


class PtbaLecture(serializers.ModelSerializer):
    projet_code = serializers.SerializerMethodField()
    projet_intitule = serializers.SerializerMethodField()
    entite_nom = serializers.SerializerMethodField()

    class Meta:
        model = Ptba
        fields = ["id", "projet_id", "projet_code", "projet_intitule", "entite_nom", "annee", "version", "statut",
                  "motif", "cree_par", "soumis_par", "soumis_le", "decide_par", "decide_le"]

    def get_projet_code(self, ptba):
        return self.context["projets"][ptba.projet_id].code

    def get_projet_intitule(self, ptba):
        return self.context["projets"][ptba.projet_id].intitule

    def get_entite_nom(self, ptba):
        return self.context["entites"].get(ptba.entite_id, "")


def _contexte(ptbas):
    """Les noms de la page, lus en une fois."""
    return {"projets": Projet.objects.in_bulk({p.projet_id for p in ptbas}),
            "entites": dict(Entite.objects.values_list("id", "nom"))}


def _lire(id):
    courant = get_object_or_404(Ptba, pk=id)
    return PtbaLecture(courant, context=_contexte([courant])).data


class PtbaSaisie(serializers.Serializer):
    id = serializers.UUIDField()
    projet_id = serializers.UUIDField()
    annee = serializers.IntegerField(min_value=2000, max_value=2100)


class ActiviteLecture(serializers.ModelSerializer):
    class Meta:
        model = ActiviteVue
        fields = ["id", "cle", "numero", "intitule", "responsable", "don_id", "projet_id", "trimestre_debut",
                  "trimestre_fin", "budget", "devise", "engage", "paye", "reste", "taux_depense", "realise",
                  "importance", "composante_id", "unite", "quantite", "quantite_realisee", "attendu"]


class ActiviteSaisie(serializers.ModelSerializer):
    id = serializers.UUIDField()
    intitule = serializers.CharField(max_length=300)
    responsable = serializers.CharField(max_length=200)
    don_id = serializers.UUIDField()
    trimestre_debut = serializers.IntegerField(min_value=1, max_value=4)
    trimestre_fin = serializers.IntegerField(min_value=1, max_value=4)
    budget = serializers.DecimalField(max_digits=20, decimal_places=2, coerce_to_string=True)
    importance = serializers.IntegerField(min_value=1, max_value=10, required=False)
    composante_id = serializers.UUIDField(required=False, allow_null=True)
    unite = serializers.CharField(max_length=60, required=False, allow_null=True)
    quantite = serializers.DecimalField(max_digits=18, decimal_places=2, min_value=Decimal("0.01"), required=False,
                                        allow_null=True)

    class Meta:
        model = PtbaActivite
        fields = ["id", "intitule", "responsable", "don_id", "trimestre_debut", "trimestre_fin", "budget",
                  "importance", "composante_id", "unite", "quantite"]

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
    importance = serializers.IntegerField(min_value=1, max_value=10, required=False)
    composante_id = serializers.UUIDField(required=False, allow_null=True)
    unite = serializers.CharField(max_length=60, required=False, allow_null=True)
    quantite = serializers.DecimalField(max_digits=18, decimal_places=2, min_value=Decimal("0.01"), required=False,
                                        allow_null=True)

    class Meta:
        model = PtbaActivite
        fields = ["intitule", "responsable", "don_id", "trimestre_debut", "trimestre_fin", "budget", "importance",
                  "composante_id", "unite", "quantite"]


def etat_activite(activite, jour):
    """Non commencé (0 %), en cours, terminé (100 %), en retard (trimestre de fin passé et < 100 %)."""
    if activite.realise >= 100:
        return "termine"
    if (activite.annee, activite.trimestre_fin) < (jour.year, (jour.month + 2) // 3):
        return "en_retard"
    return "en_cours" if activite.realise > 0 else "non_commence"


COMPARES = ("intitule", "responsable", "don_id", "trimestre_debut", "trimestre_fin", "budget", "importance",
            "composante_id", "unite", "quantite")


def _verifier_composante(activite):
    """La composante est celle du même projet et du même don : ce sont les PTBA qui s'en déduisent."""
    if activite.composante_id and not Composante.objects.filter(
            pk=activite.composante_id, projet_id=activite.projet_id, don_id=activite.don_id).exists():
        raise serializers.ValidationError({"composante_id": ["Cette composante relève d'un autre don ou projet."]})


def _verifier_quantite(activite):
    if (activite.unite is None) != (activite.quantite is None):
        champ = "unite" if activite.unite is None else "quantite"
        raise serializers.ValidationError({champ: ["Une quantité prévue se donne avec son unité."]})


def _comparee(ptba):
    """La version que celle-ci révise : la dernière approuvée avant elle, sinon la précédente (rejetée)."""
    avant = Ptba.objects.filter(projet_id=ptba.projet_id, annee=ptba.annee, version__lt=ptba.version)
    return (avant.filter(statut__in=("approuve", "remplace")).order_by("-version").first()
            or avant.order_by("-version").first())


def _lignes(activites, dons, jour, composantes):
    lecture = ActiviteLecture()
    return [lecture.to_representation(a) | {
        "composante": composantes.get(a.composante_id), "don_code": dons[a.don_id].code,
        "don_intitule": dons[a.don_id].intitule, "etat": etat_activite(a, jour),
        "paye_plus_que_realise": paye_plus_que_realise(a)} for a in activites]


def avis_attendus(ids):
    """{PTBA: [(don, dernier avis, favorable | defavorable | None)]}. Don vide : le comité de pilotage, en tête."""
    attendus = {id: [] for id in ids}
    if attendus:
        with connection.cursor() as c:
            c.execute("""SELECT p, a.don_id, a.avis_id, a.avis FROM unnest(%s::uuid[]) p,
                         LATERAL ptba_avis_attendus(p) a ORDER BY a.don_id NULLS FIRST""", [list(attendus)])
            for ptba_id, don_id, avis_id, avis in c.fetchall():
                attendus[ptba_id].append((don_id, avis_id, avis))
    return attendus


def _avis(ptba):
    """Ce que ce plan attend encore, et le dernier avis rendu par chacun, avec son document."""
    if ptba.statut in ("brouillon", "soumis"):
        attendus = avis_attendus([ptba.id])[ptba.id]
    else:  # un avis rendu reste lisible, même si l'accord ne l'exige plus aujourd'hui
        with connection.cursor() as c:
            c.execute("""SELECT DISTINCT ON (don_id) don_id, id, avis FROM ptba_avis WHERE ptba_id = %s
                         ORDER BY don_id NULLS FIRST, rang DESC""", [ptba.id])
            attendus = c.fetchall()
    lus = PtbaAvis.objects.in_bulk([id for _, id, _ in attendus if id])
    noms = dict(Document.objects.filter(pk__in=[a.document_id for a in lus.values()]).values_list("id", "nom"))
    dons = DonVue.objects.in_bulk([don for don, _, _ in attendus if don])
    lignes = []
    for don_id, avis_id, avis in attendus:
        lu = lus.get(avis_id)
        lignes.append({"don_id": don_id, "don_code": dons[don_id].code if don_id else None, "avis": avis,
                       "rendu_le": lu and lu.rendu_le, "motif": lu.motif if lu else "",
                       "document_id": lu and lu.document_id, "document_nom": lu and noms.get(lu.document_id)})
    return lignes


def _detail(ptba):
    """Le tableau d'une version : ses lignes, ses totaux, et ce qu'elle change à la version qu'elle révise."""
    jour = aujourdhui()
    activites = list(ActiviteVue.objects.filter(ptba_id=ptba.id).order_by("numero"))
    comparee = _comparee(ptba)
    anciennes = list(ActiviteVue.objects.filter(ptba_id=comparee.id).order_by("numero")) if comparee else []
    dons = DonVue.objects.in_bulk({a.don_id for a in activites + anciennes})
    composantes = {c.id: f"{c.numero}. {c.intitule}" for c in Composante.objects.filter(projet_id=ptba.projet_id)}
    lignes = _lignes(activites, dons, jour, composantes)
    par_cle = {a.cle: a for a in anciennes}
    for activite, ligne in zip(activites, lignes, strict=True):
        ligne["changement"], ligne["avant"] = None, {}
        if comparee is None:
            continue
        ancienne = par_cle.pop(activite.cle, None)
        if ancienne is None:
            ligne["changement"] = "ajoutee"
        elif any(getattr(activite, champ) != getattr(ancienne, champ) for champ in COMPARES):
            ligne["changement"] = "modifiee"
            avant = _lignes([ancienne], dons, jour, composantes)[0]
            ligne["avant"] = {champ: avant[champ] for champ in COMPARES
                              if getattr(activite, champ) != getattr(ancienne, champ)}
            if {"budget", "don_id"} & set(ligne["avant"]):  # un montant se lit avec sa devise
                ligne["avant"] |= {"devise": ancienne.devise, "don_code": avant["don_code"]}
            if "composante_id" in ligne["avant"]:
                ligne["avant"]["composante"] = avant["composante"]
    total, manquant = total_reference(activites, jour)
    return {"activites": lignes, "avis": _avis(ptba),
            "totaux": totaux(activites), "total_reference": total, "taux_manquant": manquant,
            "comparee_a": comparee.version if comparee else None,
            "retirees": _lignes([a for a in anciennes if a.cle in par_cle], dons, jour, composantes)}


@api_view(["GET", "POST"])
@permission_classes([SessionComplete])
def ptba(request):
    if request.method == "GET":
        requete = Ptba.objects.all()
        if request.query_params.get("projet"):
            requete = requete.filter(projet_id=request.query_params["projet"])
        if request.query_params.get("payables"):  # les plans sur lesquels ce compte peut demander un paiement
            saisit = request.user.role in SAISIE_ENTITE
            requete = requete.filter(statut="approuve", entite_id=request.user.entite_id) if saisit else requete.none()
        if request.query_params.get("annee"):
            try:
                requete = requete.filter(annee=int(request.query_params["annee"]))
            except ValueError:
                raise serializers.ValidationError({"annee": ["Année invalide."]}) from None
        q = (request.query_params.get("q") or "").strip()[:100]
        if q:
            requete = requete.filter(projet_id__in=Projet.objects.filter(
                Q(code__icontains=q) | Q(intitule__icontains=q)).values("pk"))
        tris = {"attente": [ATTENTE, "-annee", "-version"], "version": ["-annee", "-version"],
                "annee": ["-annee", "version"]}
        return Response(lister(request, requete, PtbaLecture, tris, contexte=_contexte))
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
    return Response(_lire(nouveau.id), 201)


@api_view(["GET"])
@permission_classes([SessionComplete])
def ptba_detail(request, id):
    courant = get_object_or_404(Ptba, pk=id)
    return Response(dict(_lire(id)) | _detail(courant))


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
    _verifier_composante(activite)
    _verifier_quantite(activite)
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
        if "don_id" in champs and "composante_id" not in champs and cible.composante_id and not (
                Composante.objects.filter(pk=cible.composante_id, don_id=cible.don_id).exists()):
            cible.composante_id = None  # l'autre don a ses propres composantes : à choisir de nouveau
            champs.append("composante_id")
        _verifier_composante(cible)
        _verifier_quantite(cible)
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
    return Response(_lire(id))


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
    return Response(_lire(id))


@api_view(["POST"])
@permission_classes([SessionComplete])
def ptba_revision(request, id):
    """Version suivante : les activités sont copiées avec la MÊME `cle`, les dépenses suivent donc."""
    ancien = get_object_or_404(Ptba, pk=id)
    if not _saisit(request, ancien):
        return erreur(403, "ACCES_REFUSE")
    if ancien.statut in ("brouillon", "soumis"):
        return erreur(422, "TRANSITION_INTERDITE", "statut")
    # à la suite de la DERNIÈRE version : la suivante de celle-ci a pu être rejetée
    derniere = Ptba.objects.filter(projet_id=ancien.projet_id, annee=ancien.annee).aggregate(m=Max("version"))["m"]
    nouveau = Ptba(id=uuid.uuid4(), org_id=ancien.org_id, entite_id=ancien.entite_id,
                   projet_id=ancien.projet_id, annee=ancien.annee, version=derniere + 1,
                   cree_par=request.user.pk)
    nouveau.save(force_insert=True)
    for activite in PtbaActivite.objects.filter(ptba_id=ancien.id).order_by("numero"):
        PtbaActivite(id=uuid.uuid4(), org_id=ancien.org_id, entite_id=ancien.entite_id,
                     projet_id=ancien.projet_id, ptba_id=nouveau.id, cle=activite.cle, numero=activite.numero,
                     intitule=activite.intitule, responsable=activite.responsable, don_id=activite.don_id,
                     trimestre_debut=activite.trimestre_debut, trimestre_fin=activite.trimestre_fin,
                     budget=activite.budget, importance=activite.importance,
                     composante_id=activite.composante_id, unite=activite.unite,
                     quantite=activite.quantite).save(force_insert=True)
    return Response(_lire(nouveau.id), 201)

