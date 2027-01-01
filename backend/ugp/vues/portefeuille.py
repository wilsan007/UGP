"""Les dons d'un programme d'investissement (PIP), avec les mots du tableau de bord : accordé, décaissé.

Les prêts du fichier restent en base mais ne sont pas rendus : l'exécution ne suit que les dons (plan, §1).
Le fichier ne se modifie pas ; ses manques (dates, UGP, agence, cumul) se saisissent à part (`PATCH`).
Reste à décaisser = accordé - décaissements cumulés, ou à défaut le décaissé du fichier. Les pourcentages se
calculent à l'écran, comme au tableau de bord.
"""
from decimal import Decimal

from django.shortcuts import get_object_or_404
from rest_framework import serializers
from rest_framework.decorators import api_view, permission_classes
from rest_framework.response import Response

from ..acces import roles
from ..models import (
    DocumentVue,
    Domaine,
    Donateur,
    Organisation,
    PortefeuilleComplement,
    PortefeuilleConvention,
    PortefeuilleFlux,
)
from ..montants import verifier_montant
from .documents import DocumentLecture

LECTEURS = roles("administrateur", "gestionnaire", "decideur", centrale=True)
COMPLETE = roles("administrateur", "gestionnaire", centrale=True)
ZERO = Decimal("0.00")
MONTANTS = ("accorde", "depense", "prevu", "reste")
GENRES = {"realise": "depense", "prevu": "prevu"}  # le genre en base, le nom du tableau de bord


def _bilan(lignes):
    sans = [x for x in lignes if x["reste"] == x["accorde"]]
    return {"nombre": len(lignes)} | {cle: str(sum((x[cle] for x in lignes), ZERO)) for cle in MONTANTS} | {
        "sans_decaissement": len(sans), "montant_sans_decaissement": str(sum((x["accorde"] for x in sans), ZERO))}


class Complement(serializers.ModelSerializer):
    """Ce que le fichier ne dit pas. Un champ vidé redevient inconnu."""

    ugp = serializers.CharField(max_length=200, required=False, allow_blank=True)
    agence_execution = serializers.CharField(max_length=200, required=False, allow_blank=True)
    decaisse_cumule = serializers.DecimalField(max_digits=20, decimal_places=2, required=False, allow_null=True,
                                               min_value=0, coerce_to_string=True)

    class Meta:
        model = PortefeuilleComplement
        fields = ["date_debut", "date_fin", "ugp", "agence_execution", "decaisse_cumule"]


VIDE = {"date_debut": None, "date_fin": None, "ugp": "", "agence_execution": "", "decaisse_cumule": None}


@api_view(["PATCH"])
@permission_classes([COMPLETE])
def complement(request, id):
    convention = get_object_or_404(PortefeuilleConvention, pk=id, nature="don")  # RLS : son organisation
    connu = PortefeuilleComplement.objects.filter(pk=id).first()
    cible = connu or PortefeuilleComplement(id=convention.id, org_id=convention.org_id)
    saisie = Complement(data=request.data, partial=True)
    saisie.is_valid(raise_exception=True)
    for champ, valeur in saisie.validated_data.items():
        setattr(cible, champ, valeur)
    if cible.date_debut and cible.date_fin and cible.date_fin < cible.date_debut:
        raise serializers.ValidationError({"date_fin": ["La fin précède le début du don."]})
    if cible.decaisse_cumule is not None:
        verifier_montant(cible.decaisse_cumule, Organisation.objects.first().devise_reference, "decaisse_cumule",
                         strict=False)
    cible.save(force_insert=connu is None)  # la base compare le cumul à l'accordé et au décaissé du fichier
    return Response({"id": id, "intitule": convention.intitule} | Complement(cible).data)


def _groupes(lignes, cle):
    """Les groupes, le plus gros montant accordé d'abord, comme les répartitions du tableau de bord."""
    par_nom = {}
    for ligne in lignes:
        par_nom.setdefault(ligne[cle], []).append(ligne)
    groupes = [{"nom": nom} | _bilan(membres) for nom, membres in par_nom.items()]
    return sorted(groupes, key=lambda g: Decimal(g["accorde"]), reverse=True)


@api_view(["GET"])
@permission_classes([LECTEURS])
def portefeuille(request):
    pieces = list(DocumentVue.objects.filter(famille="portefeuille").order_by("-depose_le", "nom"))
    avec_lignes = set(PortefeuilleConvention.objects.values_list("document_id", flat=True).distinct())
    source = next((p for p in pieces if p.id in avec_lignes), None)  # le dernier classeur déposé
    conventions = list(PortefeuilleConvention.objects.filter(document_id=source.id, nature="don")
                       .order_by("-montant", "ligne")) if source else []
    donateurs = dict(Donateur.objects.values_list("id", "nom"))
    domaines = dict(Domaine.objects.values_list("id", "nom"))
    flux, annees = {}, {"depense": set(), "prevu": set()}
    for f in PortefeuilleFlux.objects.filter(convention_id__in=[c.id for c in conventions]):
        cle = GENRES[f.genre]
        cumul = flux.setdefault(f.convention_id, {"depense": ZERO, "prevu": ZERO})
        cumul[cle] += f.montant
        annees[cle].add(f.annee)
    complements = {k.id: Complement(k).data for k in PortefeuilleComplement.objects.all()}
    lignes = []
    for c in conventions:
        sommes = flux.get(c.id, {"depense": ZERO, "prevu": ZERO})
        ajout = complements.get(c.id, VIDE)
        cumule = sommes["depense"] if ajout["decaisse_cumule"] is None else Decimal(ajout["decaisse_cumule"])
        lignes.append({"id": c.id, "ligne": c.ligne, "intitule": c.intitule, "donateur": donateurs[c.donateur_id],
                       "domaine": domaines[c.domaine_id], "a_verifier": c.a_verifier, "accorde": c.montant,
                       **sommes, "reste": max(ZERO, c.montant - cumule), **ajout})
    return Response({
        "devise": Organisation.objects.values_list("devise_reference", flat=True).first(),  # RLS : la sienne
        "documents": DocumentLecture(pieces, many=True).data,
        "source": source and source.id,
        "annees": {cle: sorted(valeurs) for cle, valeurs in annees.items()},
        "total": _bilan(lignes), "par_donateur": _groupes(lignes, "donateur"),
        "par_domaine": _groupes(lignes, "domaine"),
        "dons": [ligne | {cle: str(ligne[cle]) for cle in MONTANTS} for ligne in lignes]})
