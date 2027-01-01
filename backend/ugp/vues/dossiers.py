"""Dossiers de financement (plan, §7.2 bis, lot 14) : du visa des Finances à l'entrée en vigueur, prêt ou don.

L'état d'un dossier ne s'écrit jamais ici : on ajoute un événement, et la base en déduit l'étape, chez qui
est le dossier et, à la signature d'un don, le don lui-même. Un prêt ne crée jamais de don.
"""
from django.db.models import Case, Count, IntegerField, Value, When
from django.shortcuts import get_object_or_404
from rest_framework import serializers
from rest_framework.decorators import api_view, permission_classes
from rest_framework.response import Response

from ..acces import roles, selon_methode
from ..dates import aujourdhui
from ..liste import lister
from ..models import (
    ActionFinancement,
    Besoin,
    Document,
    Donateur,
    DonVue,
    Dossier,
    DossierAction,
    DossierEvenement,
    Entite,
    Tache,
    UtilisateurVue,
)
from ..montants import montant_positif, verifier_montant

GESTION = roles("gestionnaire", centrale=True)
NATURES = ("don", "pret")
ETAPES = ("visa", "requete", "preparation", "evaluation", "negociation", "approbation", "signature", "conseil",
          "parlement", "promulgation", "avis_juridique", "entree_vigueur")
CHEZ = ("ministere", "centrale", "bailleur", "gouvernement", "parlement", "presidence")
STATUTS = ("en_cours", "en_vigueur", "refuse", "abandonne")
GENRES = ("franchie", "non_requise", "echange", "report", "retour", "refuse", "abandonne")
FILTRES = {"nature": ("choix", "nature", NATURES), "etape": ("choix", "etape", ETAPES),
           "chez": ("choix", "chez", CHEZ), "statut": ("choix", "statut", STATUTS)}
RECHERCHE = ("code", "intitule")
# Le plus ancien en attente d'abord ; un dossier fini n'attend plus personne, il passe après.
TRIS = {"attente": ["ferme", "depuis"], "code": "code", "intitule": "intitule", "montant": "-montant_demande",
        "limite": ["ferme", "date_limite"]}  # sans date limite : en dernier


def en_ordre():
    ferme = Case(When(statut="en_cours", then=Value(0)), default=Value(1), output_field=IntegerField())
    return Dossier.objects.annotate(ferme=ferme)


def _contexte(dossiers):
    """Les noms d'une page, lus en cinq requêtes. Le don n'apparaît que si la RLS le montre."""
    return {
        "donateurs": dict(Donateur.objects.filter(pk__in={d.donateur_id for d in dossiers}).values_list("id", "nom")),
        "entites": dict(Entite.objects.filter(pk__in={d.entite_id for d in dossiers}).values_list("id", "nom")),
        "dons": {don.dossier_id: don for don in DonVue.objects.filter(dossier_id__in={d.id for d in dossiers})},
        "besoins": dict(Besoin.objects.filter(pk__in={d.besoin_id for d in dossiers if d.besoin_id})
                        .values_list("id", "intitule")),
        "conditions": dict(Tache.objects.filter(
            dossier_id__in={d.id for d in dossiers}, condition="entree_vigueur").exclude(
            statut__in=["faite", "annulee"]).values_list("dossier_id").annotate(n=Count("pk"))),
        "jour": aujourdhui(),
        # Le tableau dynamique : une colonne par action du module, et les cases de ces dossiers-là.
        "actions": {a.id: a for a in ActionFinancement.objects.all()},
        "cases": _cases([d.id for d in dossiers]),
    }


def _cases(identifiants):
    """{dossier: {action: case}} — une requête pour toute la page."""
    cases = {}
    if not identifiants:
        return cases
    for case in DossierAction.objects.filter(dossier_id__in=identifiants):
        cases.setdefault(case.dossier_id, {})[case.action_id] = case
    return cases


class DossierLecture(serializers.ModelSerializer):
    donateur_nom = serializers.SerializerMethodField()
    entite_nom = serializers.SerializerMethodField()
    besoin_intitule = serializers.SerializerMethodField()
    don_id = serializers.SerializerMethodField()
    don_statut = serializers.SerializerMethodField()
    jours = serializers.SerializerMethodField()
    jours_limite = serializers.SerializerMethodField()
    conditions_ouvertes = serializers.SerializerMethodField()
    actions = serializers.SerializerMethodField()
    avancement = serializers.SerializerMethodField()

    def get_actions(self, d):
        """Les cases de ce dossier : une par colonne d'action du module, dans l'ordre des colonnes."""
        colonnes, cases = self.context["actions"], self.context["cases"].get(d.id, {})
        remplis = [c for c in cases.values() if c.action_id in colonnes]
        return [{"action_id": str(c.action_id), "faite": c.faite, "preuve_id": c.preuve_id and str(c.preuve_id)}
                for c in sorted(remplis, key=lambda c: colonnes[c.action_id].numero)]

    def get_avancement(self, d):
        """La part des actions faites, pondérée par leur poids ; vide tant qu'aucune colonne n'existe."""
        colonnes = self.context["actions"]
        total = sum(a.poids for a in colonnes.values())
        if not total:
            return None
        fait = sum(colonnes[c.action_id].poids for c in self.context["cases"].get(d.id, {}).values()
                   if c.faite and c.action_id in colonnes)
        return round(fait * 100 / total)

    def get_conditions_ouvertes(self, d):
        """Ce qui empêche encore l'entrée en vigueur."""
        return self.context["conditions"].get(d.id, 0)

    def get_donateur_nom(self, d):
        return self.context["donateurs"].get(d.donateur_id, "")

    def get_entite_nom(self, d):
        return self.context["entites"].get(d.entite_id, "")

    def get_besoin_intitule(self, d):
        return self.context["besoins"].get(d.besoin_id)

    def get_don_id(self, d):
        don = self.context["dons"].get(d.id)
        return don and don.id

    def get_don_statut(self, d):
        don = self.context["dons"].get(d.id)
        return don and don.statut

    def get_jours(self, d):
        """Jours depuis le dernier événement ; rien pour un dossier fini."""
        return (self.context["jour"] - d.depuis).days if d.statut == "en_cours" else None

    def get_jours_limite(self, d):
        """Jours avant la date limite, négatifs une fois dépassée ; rien sans limite ou pour un dossier fini."""
        return (d.date_limite - self.context["jour"]).days if d.statut == "en_cours" and d.date_limite else None

    class Meta:
        model = Dossier
        fields = ["id", "code", "intitule", "nature", "entite_id", "entite_nom", "donateur_id", "donateur_nom",
                  "besoin_id", "besoin_intitule", "devise", "montant_demande", "etape", "chez", "statut", "signe",
                  "depuis", "jours", "evenements", "date_limite", "jours_limite",
                  "conditions_ouvertes", "don_id", "don_statut", "actions", "avancement"]


def _lire(id):
    dossier = get_object_or_404(Dossier, pk=id)
    return DossierLecture(dossier, context=_contexte([dossier])).data


class DossierModification(serializers.ModelSerializer):
    """Ce qui se corrige tant que la convention n'est pas signée ; la base refuse ensuite."""

    code = serializers.CharField(max_length=30, required=False, allow_blank=True, default="")
    intitule = serializers.CharField(max_length=300)
    entite_id = serializers.UUIDField()
    donateur_id = serializers.UUIDField()
    besoin_id = serializers.UUIDField(required=False, allow_null=True)
    devise = serializers.CharField(max_length=3)
    montant_demande = montant_positif()

    class Meta:
        model = Dossier
        fields = ["code", "intitule", "entite_id", "donateur_id", "besoin_id", "devise", "montant_demande"]

    def _connu(self, modele, valeur, phrase):
        if valeur is not None and not modele.objects.filter(pk=valeur).exists():  # RLS : son organisation seule
            raise serializers.ValidationError(phrase)
        return valeur

    def validate_entite_id(self, valeur):
        return self._connu(Entite, valeur, "Entité inconnue.")

    def validate_donateur_id(self, valeur):
        return self._connu(Donateur, valeur, "Bailleur inconnu.")

    def validate_besoin_id(self, valeur):
        return self._connu(Besoin, valeur, "Besoin inconnu.")


class DossierSaisie(DossierModification):
    id = serializers.UUIDField()
    nature = serializers.ChoiceField(choices=NATURES)

    class Meta(DossierModification.Meta):
        fields = ["id", "nature", *DossierModification.Meta.fields]


@api_view(["GET", "POST"])
@permission_classes([selon_methode(GESTION)])
def dossiers(request):
    if request.method == "GET":
        return Response(lister(request, en_ordre(), DossierLecture, TRIS, RECHERCHE, contexte=_contexte,
                               filtres=FILTRES))
    saisie = DossierSaisie(data=request.data)
    saisie.is_valid(raise_exception=True)
    donnees = saisie.validated_data
    verifier_montant(donnees["montant_demande"], donnees["devise"], "montant_demande")
    Dossier(org_id=request.user.org_id, cree_par=request.user.pk, depuis=aujourdhui(), **donnees).save(
        force_insert=True)
    return Response(_lire(donnees["id"]), 201)


@api_view(["GET", "PATCH"])
@permission_classes([selon_methode(GESTION)])
def dossier(request, id):
    cible = get_object_or_404(Dossier, pk=id)
    if request.method == "PATCH":
        saisie = DossierModification(data=request.data, partial=True)
        saisie.is_valid(raise_exception=True)
        for champ, valeur in saisie.validated_data.items():
            setattr(cible, champ, valeur)
        if saisie.validated_data:
            verifier_montant(cible.montant_demande, cible.devise, "montant_demande")
            cible.save(update_fields=list(saisie.validated_data))
    return Response(_lire(id))


class EvenementLecture(serializers.ModelSerializer):
    par_nom = serializers.SerializerMethodField()
    document_nom = serializers.SerializerMethodField()

    def get_par_nom(self, e):
        return self.context["comptes"].get(e.par, "")

    def get_document_nom(self, e):
        return self.context["pieces"].get(e.document_id)

    class Meta:
        model = DossierEvenement
        fields = ["id", "numero", "genre", "etape", "chez", "date_evenement", "note", "reference", "document_id",
                  "document_nom", "montant", "devise", "date_debut", "date_fin", "date_limite", "par_nom"]


def _lire_evenements(evenements):
    comptes = UtilisateurVue.objects.filter(pk__in={e.par for e in evenements})
    pieces = Document.objects.filter(pk__in={e.document_id for e in evenements if e.document_id})
    contexte = {"comptes": dict(comptes.values_list("id", "nom_complet")),
                "pieces": dict(pieces.values_list("id", "nom"))}
    return EvenementLecture(evenements, many=True, context=contexte).data


class EvenementSaisie(serializers.ModelSerializer):
    id = serializers.UUIDField()
    genre = serializers.ChoiceField(choices=GENRES)
    etape = serializers.ChoiceField(choices=ETAPES)
    chez = serializers.ChoiceField(choices=CHEZ)
    date_evenement = serializers.DateField()
    note = serializers.CharField(max_length=2000, required=False, allow_blank=True)
    reference = serializers.CharField(max_length=100, required=False, allow_blank=True)
    document_id = serializers.UUIDField(required=False, allow_null=True)
    montant = serializers.DecimalField(max_digits=20, decimal_places=2, required=False, allow_null=True)
    devise = serializers.CharField(max_length=3, required=False, allow_null=True)
    date_debut = serializers.DateField(required=False, allow_null=True)
    date_fin = serializers.DateField(required=False, allow_null=True)
    date_limite = serializers.DateField(required=False, allow_null=True)

    class Meta:
        model = DossierEvenement
        fields = ["id", "genre", "etape", "chez", "date_evenement", "note", "reference", "document_id", "montant",
                  "devise", "date_debut", "date_fin", "date_limite"]

    def validate(self, donnees):
        if donnees.get("montant") is not None and donnees.get("devise"):
            verifier_montant(donnees["montant"], donnees["devise"], "montant")
        debut, fin = donnees.get("date_debut"), donnees.get("date_fin")
        if debut and fin and fin < debut:
            raise serializers.ValidationError({"date_fin": ["La fin précède le début."]})
        return donnees


@api_view(["GET", "POST"])
@permission_classes([selon_methode(GESTION)])
def dossier_evenements(request, id):
    """L'historique, du plus récent au plus ancien. On y ajoute ; on n'y corrige ni n'y efface rien."""
    cible = get_object_or_404(Dossier, pk=id)
    if request.method == "GET":
        evenements = list(DossierEvenement.objects.filter(dossier_id=id).order_by("-numero"))
        return Response({"lignes": _lire_evenements(evenements), "total": len(evenements)})
    saisie = EvenementSaisie(data=request.data)
    saisie.is_valid(raise_exception=True)
    evenement = DossierEvenement(org_id=cible.org_id, entite_id=cible.entite_id, dossier_id=cible.id,
                                 par=request.user.pk, **saisie.validated_data)
    evenement.save(force_insert=True)  # l'ordre, les pièces, les dates : tout est décidé par la base
    return Response(_lire_evenements([DossierEvenement.objects.get(pk=evenement.pk)])[0], 201)


# ---------- Le tableau dynamique du module : une colonne par action (repris de Compta) ----------
class ActionFinancementLecture(serializers.ModelSerializer):
    dossiers = serializers.SerializerMethodField()

    class Meta:
        model = ActionFinancement
        fields = ["id", "numero", "intitule", "poids", "dossiers"]

    def get_dossiers(self, a):
        """Combien de dossiers portent cette action — l'info-bulle de l'en-tête de colonne."""
        return self.context.get("comptes", {}).get(a.id, 0)


class ActionFinancementSaisie(serializers.Serializer):
    id = serializers.UUIDField()
    intitule = serializers.CharField(max_length=120)
    poids = serializers.IntegerField(min_value=1, max_value=100, required=False, default=100)


class ActionFinancementModification(serializers.Serializer):
    intitule = serializers.CharField(max_length=120, required=False)
    poids = serializers.IntegerField(min_value=1, max_value=100, required=False)


class CaseSaisie(serializers.Serializer):
    faite = serializers.BooleanField(required=False)
    preuve_id = serializers.UUIDField(required=False, allow_null=True)


def _colonnes():
    actions = list(ActionFinancement.objects.all().order_by("numero"))
    comptes = dict(DossierAction.objects.filter(action_id__in=[a.id for a in actions])
                   .values_list("action_id").annotate(n=Count("pk")))
    return actions, comptes


@api_view(["GET", "POST"])
@permission_classes([selon_methode(GESTION)])
def actions_financement(request):
    """Les colonnes d'action du tableau des financements : autant que le gestionnaire en veut."""
    if request.method == "GET":
        actions, comptes = _colonnes()
        return Response({"lignes": ActionFinancementLecture(actions, many=True,
                                                            context={"comptes": comptes}).data,
                         "total": len(actions)})
    saisie = ActionFinancementSaisie(data=request.data)
    saisie.is_valid(raise_exception=True)
    creee = ActionFinancement(org_id=request.user.org_id, **saisie.validated_data)
    creee.save(force_insert=True)  # le numéro vient de la base ; un titre déjà pris : 409
    return Response(ActionFinancementLecture(ActionFinancement.objects.get(pk=creee.pk)).data, 201)


@api_view(["PATCH", "DELETE"])
@permission_classes([GESTION])
def action_financement(request, id):
    """Renommer, repeser ou retirer une colonne ; la retirer retire ses cases (cascade)."""
    cible = get_object_or_404(ActionFinancement, pk=id)
    if request.method == "DELETE":
        cible.delete()
        return Response(status=204)
    saisie = ActionFinancementModification(data=request.data, partial=True)
    saisie.is_valid(raise_exception=True)
    for champ, valeur in saisie.validated_data.items():
        setattr(cible, champ, valeur)
    if saisie.validated_data:
        cible.save(update_fields=list(saisie.validated_data))
    return Response(ActionFinancementLecture(ActionFinancement.objects.get(pk=id)).data)


@api_view(["PATCH", "DELETE"])
@permission_classes([GESTION])
def dossier_action(request, id, action):
    """La case d'un dossier pour une action : on pose sa preuve, on la coche, on la décoche.

    Un dossier ouvert seulement ; cocher sans preuve est refusé par la base (`PREUVE_MANQUANTE`), comme dans le
    tableau dynamique d'origine. La preuve est une pièce du dossier.
    """
    dossier_lu = get_object_or_404(Dossier, pk=id)
    colonne = get_object_or_404(ActionFinancement, pk=action)
    case = DossierAction.objects.filter(dossier_id=dossier_lu.id, action_id=colonne.id).first()
    if request.method == "DELETE":
        if case is not None:
            case.delete()
        return Response(status=204)
    saisie = CaseSaisie(data=request.data, partial=True)
    saisie.is_valid(raise_exception=True)
    champs = dict(saisie.validated_data)
    if case is None:
        case = DossierAction(org_id=dossier_lu.org_id, entite_id=dossier_lu.entite_id, dossier_id=dossier_lu.id,
                             action_id=colonne.id, faite=champs.get("faite", False),
                             preuve_id=champs.get("preuve_id"))
        case.save(force_insert=True)  # dossier fermé, preuve manquante ou d'un autre dossier : la base tranche
    elif champs:
        for champ, valeur in champs.items():
            setattr(case, champ, valeur)
        case.save(update_fields=list(champs))
    lue = DossierAction.objects.get(pk=case.pk)
    return Response({"action_id": str(lue.action_id), "faite": lue.faite,
                     "preuve_id": lue.preuve_id and str(lue.preuve_id)})

