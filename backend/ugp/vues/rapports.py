"""Mises à jour trimestrielles : saisie, soumission, validation (plan, §7.1, §8, lot 8).

Un rapport n'entre dans les chiffres qu'une fois **validé** : `v_activite` ne lit que les rapports `valide`.
Un pourcentage qui baisse est accepté, mais il demande un commentaire.
L'avancement global ne se saisit pas : la base le calcule d'après les activités (plan, §7.4).
"""
from decimal import Decimal

from django.db import connection
from django.db.models import Case, IntegerField, Q, Value, When
from django.shortcuts import get_object_or_404
from rest_framework import serializers
from rest_framework.decorators import api_view, permission_classes
from rest_framework.response import Response

from ..acces import SessionComplete, roles
from ..dates import aujourdhui
from ..erreurs import reponse as erreur
from ..liste import lister
from ..models import (
    Entite,
    Indicateur,
    IndicateurVue,
    Mesure,
    Projet,
    ProjetVue,
    Ptba,
    PtbaActivite,
    Rapport,
    RapportActivite,
)

SAISIE_ENTITE = ("gestionnaire", "responsable_entite", "point_focal")
VALIDEUR = roles("gestionnaire", "decideur", centrale=True)
# Ce qui attend une décision d'abord, puis ce que le ministère doit finir.
ATTENTE = Case(When(statut="soumis", then=Value(0)), When(statut__in=["brouillon", "rejete"], then=Value(1)),
               default=Value(2), output_field=IntegerField())
TRIS = {"recent": ["-annee", "-trimestre", "projet_id"], "projet": ["projet_id", "-annee", "-trimestre"],
        "attente": [ATTENTE, "-annee", "-trimestre", "projet_id"]}
BAISSE = "Un pourcentage qui baisse demande un commentaire."


def _saisit(request, rapport):
    return request.user.role in SAISIE_ENTITE and request.user.entite_id == rapport.entite_id


class RapportLecture(serializers.ModelSerializer):
    class Meta:
        model = Rapport
        fields = ["id", "projet_id", "annee", "trimestre", "statut", "avancement_global", "realisations",
                  "difficultes", "motif", "cree_par", "soumis_le", "decide_par", "decide_le"]


class RapportLigne(RapportLecture):
    """Une ligne de la liste : le rapport et les noms de son projet."""
    projet_code = serializers.SerializerMethodField()
    projet_intitule = serializers.SerializerMethodField()
    entite_nom = serializers.SerializerMethodField()

    class Meta(RapportLecture.Meta):
        fields = [*RapportLecture.Meta.fields, "projet_code", "projet_intitule", "entite_nom"]

    def get_projet_code(self, rapport):
        return self.context["projets"][rapport.projet_id].code

    def get_projet_intitule(self, rapport):
        return self.context["projets"][rapport.projet_id].intitule

    def get_entite_nom(self, rapport):
        return self.context["entites"].get(rapport.entite_id, "")


def _contexte(rapports):
    """Les noms de la page, lus en une fois."""
    return {"projets": Projet.objects.in_bulk({r.projet_id for r in rapports}),
            "entites": dict(Entite.objects.values_list("id", "nom"))}


class RapportActiviteLecture(serializers.ModelSerializer):
    class Meta:
        model = RapportActivite
        fields = ["id", "cle_activite", "realise", "commentaire", "quantite", "unite"]


class LigneActivite(serializers.Serializer):
    cle_activite = serializers.UUIDField()
    # l'un ou l'autre : une activité qui a une quantité prévue se mesure, son pourcentage se calcule
    realise = serializers.DecimalField(max_digits=5, decimal_places=2, min_value=0, max_value=100, required=False)
    quantite = serializers.DecimalField(max_digits=18, decimal_places=2, min_value=0, required=False, allow_null=True)
    commentaire = serializers.CharField(max_length=2000, allow_blank=True, required=False)

    def validate(self, donnees):
        if donnees.get("quantite") is None and "realise" not in donnees:
            raise serializers.ValidationError({"realise": ["Indiquez ce qui est réalisé."]})
        return donnees


class LigneIndicateur(serializers.Serializer):
    """La valeur mesurée d'un indicateur par cette mise à jour."""

    indicateur_id = serializers.UUIDField()
    valeur = serializers.DecimalField(max_digits=20, decimal_places=2)


class RapportSaisie(serializers.Serializer):
    id = serializers.UUIDField()
    projet_id = serializers.UUIDField()
    annee = serializers.IntegerField(min_value=2000, max_value=2100)
    trimestre = serializers.IntegerField(min_value=1, max_value=4)
    realisations = serializers.CharField(max_length=4000, allow_blank=True, required=False)
    difficultes = serializers.CharField(max_length=4000, allow_blank=True, required=False)
    activites = LigneActivite(many=True, required=False)
    indicateurs = LigneIndicateur(many=True, required=False)


class Periode(serializers.Serializer):
    annee = serializers.IntegerField(min_value=2000, max_value=2100)
    trimestre = serializers.IntegerField(min_value=1, max_value=4)


class RapportModification(serializers.Serializer):
    realisations = serializers.CharField(max_length=4000, allow_blank=True, required=False)
    difficultes = serializers.CharField(max_length=4000, allow_blank=True, required=False)
    activites = LigneActivite(many=True, required=False)
    indicateurs = LigneIndicateur(many=True, required=False)


def _texte(valeur):
    return None if valeur is None else str(valeur)


def dernier_valide(projet_id, annee, trimestre):
    """Le dernier rapport validé avant ce trimestre : c'est lui qui donne les « avant » de l'écran."""
    return (Rapport.objects.filter(projet_id=projet_id, statut="valide")
            .filter(Q(annee__lt=annee) | Q(annee=annee, trimestre__lt=trimestre))
            .order_by("-annee", "-trimestre").first())


def avant(projet_id, annee, trimestre):
    rapport_precedent = dernier_valide(projet_id, annee, trimestre)
    if rapport_precedent is None:
        return {"avancement_global": "0.00", "activites": {}}
    return {"avancement_global": _texte(rapport_precedent.avancement_global),
            "activites": {str(ligne.cle_activite): str(ligne.realise)
                          for ligne in RapportActivite.objects.filter(rapport_id=rapport_precedent.id)}}


def _refuser_a_venir(annee, trimestre):
    jour = aujourdhui()
    if (annee, trimestre) > (jour.year, (jour.month - 1) // 3 + 1):
        raise serializers.ValidationError({"trimestre": ["Ce trimestre n'a pas commencé."]})


@api_view(["GET", "POST"])
@permission_classes([SessionComplete])
def rapports(request):
    if request.method == "GET":
        requete = Rapport.objects.all()
        if request.query_params.get("projet"):
            requete = requete.filter(projet_id=request.query_params["projet"])
        if request.query_params.get("annee"):
            try:
                requete = requete.filter(annee=int(request.query_params["annee"]))
            except ValueError:
                raise serializers.ValidationError({"annee": ["Année invalide."]}) from None
        q = (request.query_params.get("q") or "").strip()[:100]
        if q:
            requete = requete.filter(projet_id__in=Projet.objects.filter(
                Q(code__icontains=q) | Q(intitule__icontains=q)).values("pk"))
        return Response(lister(request, requete, RapportLigne, TRIS, contexte=_contexte))
    saisie = RapportSaisie(data=request.data)
    saisie.is_valid(raise_exception=True)
    projet = get_object_or_404(Projet, pk=saisie.validated_data["projet_id"])
    if not (request.user.role in SAISIE_ENTITE and request.user.entite_id == projet.entite_id):
        return erreur(403, "ACCES_REFUSE")
    donnees = saisie.validated_data
    _refuser_a_venir(donnees["annee"], donnees["trimestre"])
    nouveau = Rapport(id=donnees["id"], org_id=projet.org_id, entite_id=projet.entite_id,
                      projet_id=projet.id, annee=donnees["annee"], trimestre=donnees["trimestre"],
                      realisations=donnees.get("realisations", ""),
                      difficultes=donnees.get("difficultes", ""), cree_par=request.user.pk)
    nouveau.save(force_insert=True)  # un seul rapport par projet, année et trimestre
    _enregistrer_activites(nouveau, donnees.get("activites", []))
    _enregistrer_indicateurs(nouveau, donnees.get("indicateurs", []), request.user.pk)
    nouveau.save(update_fields=["statut"])  # la base recalcule l'avancement global d'après les lignes
    return Response(RapportLecture(Rapport.objects.get(pk=nouveau.id)).data, 201)


@api_view(["GET", "PATCH"])
@permission_classes([SessionComplete])
def rapport(request, id):
    courant = get_object_or_404(Rapport, pk=id)
    if request.method == "GET":
        lignes = RapportActivite.objects.filter(rapport_id=id).order_by("cle_activite")
        return Response(dict(RapportLecture(courant).data) | {
            "activites": RapportActiviteLecture(lignes, many=True).data,
            "indicateurs": _indicateurs_du_rapport(courant.projet_id, courant),
            "avant": avant(courant.projet_id, courant.annee, courant.trimestre)})
    if not _saisit(request, courant):
        return erreur(403, "ACCES_REFUSE")
    saisie = RapportModification(data=request.data, partial=True)
    saisie.is_valid(raise_exception=True)
    donnees = dict(saisie.validated_data)
    lignes = donnees.pop("activites", None)
    indicateurs_saisis = donnees.pop("indicateurs", None)
    champs = list(donnees)
    for champ in champs:
        setattr(courant, champ, donnees[champ])
    if champs:
        courant.save(update_fields=champs)  # RAPPORT_FIGE : la base refuse hors brouillon ou rejeté
    if lignes is not None:
        _enregistrer_activites(courant, lignes)
        courant.save(update_fields=["statut"])  # la base recalcule l'avancement global d'après les lignes
    if indicateurs_saisis is not None:
        _enregistrer_indicateurs(courant, indicateurs_saisis, request.user.pk)
    return Response(RapportLecture(Rapport.objects.get(pk=id)).data)


def _noms(courant):
    """Qui a préparé, qui a décidé. Vide quand la personne n'est pas visible d'ici."""
    with connection.cursor() as c:
        c.execute("SELECT id, nom_complet FROM v_utilisateur WHERE id IN (%s, %s)",
                  [courant.cree_par, courant.decide_par])
        noms = dict(c.fetchall())
    return {"cree_par_nom": noms.get(courant.cree_par, ""), "decide_par_nom": noms.get(courant.decide_par, "")}


def _lignes(projet, annee, courant, precedents, faites):
    """Une ligne par activité : ce qui était validé, ce que dit cette mise à jour.

    Tant qu'elle se remplit, ce sont les activités du PTBA approuvé de l'année, préremplies avec le dernier
    pourcentage validé, et celles déjà saisies qu'une révision a retirées. Envoyée, elle ne montre que ce
    qu'elle dit. `faites` : les dernières quantités validées.
    """
    saisies = ({ligne.cle_activite: ligne for ligne in RapportActivite.objects.filter(rapport_id=courant.id)}
               if courant else {})
    plan = Ptba.objects.filter(projet_id=projet.id, annee=annee, statut="approuve").first()
    activites = {a.cle: a for a in PtbaActivite.objects.filter(ptba_id=plan.id)} if plan else {}
    versions = {p.id: (p.annee, p.version) for p in Ptba.objects.filter(projet_id=projet.id)}
    anciennes = PtbaActivite.objects.filter(projet_id=projet.id, cle__in=saisies.keys() - activites.keys())
    # une même clé porte le même travail d'une version à l'autre : le dernier intitulé l'emporte
    retirees = {a.cle: a for a in sorted(anciennes, key=lambda a: versions[a.ptba_id])}
    if courant and courant.statut in ("soumis", "valide"):
        activites = {cle: a for cle, a in activites.items() if cle in saisies}
    lignes = []
    for a in (*sorted(activites.values(), key=lambda x: x.numero),
              *sorted(retirees.values(), key=lambda x: x.numero)):
        avant_ = precedents.get(str(a.cle), "0.00")
        saisie, faite = saisies.get(a.cle), faites.get(a.cle)
        quantite_avant = faite.quantite if faite and a.unite and faite.unite == a.unite else None
        quantite = saisie.quantite if saisie and saisie.unite == a.unite else quantite_avant
        lignes.append({"cle_activite": a.cle, "numero": a.numero, "intitule": a.intitule, "avant": avant_,
                       "realise": str(saisie.realise) if saisie else avant_,
                       "commentaire": saisie.commentaire if saisie else "", "hors_plan": a.cle in retirees,
                       "unite": a.unite, "quantite_prevue": _texte(a.quantite), "quantite": _texte(quantite),
                       "quantite_avant": _texte(quantite_avant)})
    return lignes, plan is not None


@api_view(["GET"])
@permission_classes([SessionComplete])
def modele(request):
    """La page d'un trimestre : la mise à jour enregistrée, ou celle à remplir, préremplie avec les
    pourcentages du dernier rapport validé (plan, lot 8). `id` et `statut` sont vides tant que rien
    n'est enregistré."""
    projet = get_object_or_404(Projet, pk=request.query_params.get("projet"))
    periode = Periode(data=request.query_params)
    periode.is_valid(raise_exception=True)
    annee, trimestre = periode.validated_data["annee"], periode.validated_data["trimestre"]
    _refuser_a_venir(annee, trimestre)
    courant = Rapport.objects.filter(projet_id=projet.id, annee=annee, trimestre=trimestre).first()
    precedent, valeurs = dernier_valide(projet.id, annee, trimestre), avant(projet.id, annee, trimestre)
    faites = ({ligne.cle_activite: ligne for ligne in RapportActivite.objects.filter(rapport_id=precedent.id)}
              if precedent else {})
    lignes, approuve = _lignes(projet, annee, courant, valeurs["activites"], faites)
    vierge = Rapport(id=None, projet_id=projet.id, annee=annee, trimestre=trimestre, statut=None, cree_par=None,
                     avancement_global=ProjetVue.objects.get(pk=projet.id).taux_physique)
    return Response(dict(RapportLecture(courant or vierge).data) | {
        "cree_par_nom": "", "decide_par_nom": "", **(_noms(courant) if courant else {}),
        "projet_code": projet.code, "projet_intitule": projet.intitule, "projet_statut": projet.statut,
        "entite_id": projet.entite_id, "entite_nom": Entite.objects.get(pk=projet.entite_id).nom,
        "ptba_approuve": approuve, "activites": lignes,
        "indicateurs": _indicateurs_du_rapport(projet.id, courant),
        "avant": {"avancement_global": valeurs["avancement_global"], "annee": precedent.annee,
                  "trimestre": precedent.trimestre} if precedent else None})


def _enregistrer_activites(courant, lignes):
    """Met à jour les lignes du rapport ; une baisse de pourcentage exige un commentaire."""
    precedents = avant(courant.projet_id, courant.annee, courant.trimestre)["activites"]
    connues = set(PtbaActivite.objects.filter(projet_id=courant.projet_id).values_list("cle", flat=True))
    if any(ligne["cle_activite"] not in connues for ligne in lignes):
        raise serializers.ValidationError({"activites": ["Activité inconnue de ce projet."]})
    for ligne in lignes:
        cle, commentaire = str(ligne["cle_activite"]), ligne.get("commentaire", "")
        saisie = RapportActivite.objects.filter(rapport_id=courant.id, cle_activite=cle).first()
        nouvelle = saisie is None
        if nouvelle:
            saisie = RapportActivite(org_id=courant.org_id, entite_id=courant.entite_id, projet_id=courant.projet_id,
                                     rapport_id=courant.id, cle_activite=cle)
        saisie.realise, saisie.quantite = ligne.get("realise", Decimal(0)), ligne.get("quantite")
        saisie.commentaire = commentaire
        if nouvelle:
            saisie.save(force_insert=True)
        else:
            saisie.save(update_fields=["realise", "quantite", "commentaire"])
        saisie.refresh_from_db(fields=["realise"])  # avec une quantité, c'est la base qui calcule le pourcentage
        if saisie.realise < Decimal(precedents.get(cle, "0")) and not commentaire.strip():
            raise serializers.ValidationError({"activites": [BAISSE]})


def _indicateurs_du_rapport(projet_id, courant):
    """Une ligne par indicateur du projet : le départ, la cible en vigueur, la dernière mesure validée, et la
    valeur que porte cette mise à jour."""
    saisies = ({m.indicateur_id: m.valeur for m in Mesure.objects.filter(rapport_id=courant.id, genre="mesure")}
               if courant else {})
    return [{"indicateur_id": str(vue.id), "numero": vue.numero, "intitule": vue.intitule, "unite": vue.unite,
             "depart": _texte(vue.depart), "cible": _texte(vue.cible), "mesure": _texte(vue.mesure),
             "annee_mesure": vue.annee_mesure, "trimestre_mesure": vue.trimestre_mesure,
             "valeur": _texte(saisies.get(vue.id))}
            for vue in IndicateurVue.objects.filter(projet_id=projet_id).order_by("numero")]


def _enregistrer_indicateurs(courant, lignes, par):
    """Les mesures d'une mise à jour : une par indicateur, ajoutée ou corrigée tant qu'elle est modifiable."""
    connus = set(Indicateur.objects.filter(projet_id=courant.projet_id).values_list("id", flat=True))
    if any(ligne["indicateur_id"] not in connus for ligne in lignes):
        raise serializers.ValidationError({"indicateurs": ["Indicateur inconnu de ce projet."]})
    for ligne in lignes:
        mesure = Mesure.objects.filter(rapport_id=courant.id, indicateur_id=ligne["indicateur_id"],
                                       genre="mesure").first()
        if mesure is None:
            Mesure(org_id=courant.org_id, entite_id=courant.entite_id, projet_id=courant.projet_id,
                   indicateur_id=ligne["indicateur_id"], genre="mesure", valeur=ligne["valeur"],
                   rapport_id=courant.id, par=par).save(force_insert=True)
        elif mesure.valeur != ligne["valeur"]:
            mesure.valeur = ligne["valeur"]
            mesure.save(update_fields=["valeur"])


@api_view(["POST"])
@permission_classes([SessionComplete])
def rapport_soumission(request, id):
    courant = get_object_or_404(Rapport, pk=id)
    if not _saisit(request, courant):
        return erreur(403, "ACCES_REFUSE")
    # Un trimestre plus ancien a pu être validé depuis la saisie : on compare de nouveau.
    precedents = avant(courant.projet_id, courant.annee, courant.trimestre)["activites"]
    if any(ligne.realise < Decimal(precedents.get(str(ligne.cle_activite), "0")) and not ligne.commentaire.strip()
           for ligne in RapportActivite.objects.filter(rapport_id=courant.id)):
        return erreur(422, "BAISSE_A_EXPLIQUER", "activites", BAISSE)
    courant.statut = "soumis"
    courant.save(update_fields=["statut"])
    return Response(RapportLecture(Rapport.objects.get(pk=id)).data)


@api_view(["POST"])
@permission_classes([VALIDEUR])
def rapport_decision(request, id):
    courant = get_object_or_404(Rapport, pk=id)
    decision = str(request.data.get("statut", ""))
    if decision not in ("valide", "rejete"):
        raise serializers.ValidationError({"statut": ["Décision inconnue."]})
    motif = str(request.data.get("motif", "")).strip()
    if decision == "rejete" and not motif:
        return erreur(422, "MOTIF_OBLIGATOIRE", "motif")
    courant.statut, courant.motif = decision, motif
    courant.save(update_fields=["statut", "motif"])  # SEPARATION_DES_TACHES : la base tranche
    return Response(RapportLecture(Rapport.objects.get(pk=id)).data)

