"""Totaux d'un PTBA, par devise : on n'additionne jamais deux devises (plan, §2 règle 2, §7.4)."""
from decimal import Decimal

from .models import Organisation, TauxChange


def totaux(activites):
    """`activites` : lignes de `v_activite`. Rend une ligne de total par devise, montants en texte."""
    par_devise = {}
    for activite in activites:
        ligne = par_devise.setdefault(activite.devise, {
            "devise": activite.devise, "budget": Decimal(0), "engage": Decimal(0), "paye": Decimal(0),
            "reste": Decimal(0), "attendu": Decimal(0), "importance": 0, "realise_pondere": Decimal(0)})
        ligne["budget"] += activite.budget
        ligne["engage"] += activite.engage
        ligne["paye"] += activite.paye
        ligne["reste"] += activite.reste
        ligne["attendu"] += activite.attendu
        ligne["importance"] += activite.importance
        ligne["realise_pondere"] += activite.realise * activite.importance
    resultat = []
    for ligne in par_devise.values():
        budget = ligne["budget"]
        resultat.append({
            "devise": ligne["devise"], "budget": str(budget), "engage": str(ligne["engage"]),
            "paye": str(ligne["paye"]), "reste": str(ligne["reste"]), "attendu": str(ligne["attendu"]),
            # deux mesures distinctes (§7.4) : l'argent se rapporte au budget, le réalisé à l'importance
            "taux_execution": str(round(100 * ligne["paye"] / budget, 1)) if budget else None,
            "realise": str(round(ligne["realise_pondere"] / ligne["importance"], 1)) if ligne["importance"] else None})
    return resultat


def total_reference(activites, jour):
    """Le total en devise de référence, au dernier taux connu : `(total, taux_manquant)`.

    Sans objet (`None, False`) quand tout est déjà dans cette devise. Un seul taux absent : pas de total.
    """
    reference = Organisation.objects.values_list("devise_reference", flat=True).first()
    devises = {a.devise for a in activites}
    if reference is None or not devises - {reference}:
        return None, False
    taux = {reference: Decimal(1)}
    for ligne in TauxChange.objects.filter(devise__in=devises, date_taux__lte=jour).order_by("date_taux"):
        taux[ligne.devise] = ligne.taux
    if devises - set(taux):
        return None, True
    centime = Decimal("0.01")
    sommes = {"budget": Decimal(0), "engage": Decimal(0), "paye": Decimal(0), "attendu": Decimal(0)}
    pondere = sum(a.realise * a.importance for a in activites)
    for ligne in totaux(activites):  # on convertit les totaux par devise : un seul arrondi par devise
        for nom in sommes:
            sommes[nom] += (Decimal(ligne[nom]) * taux[ligne["devise"]]).quantize(centime)
    importance = sum(a.importance for a in activites)
    budget = sommes["budget"]
    return {"devise": reference} | {nom: str(valeur) for nom, valeur in sommes.items()} | {
        "reste": str(budget - sommes["engage"] - sommes["paye"]),
        "taux_execution": str(round(100 * sommes["paye"] / budget, 1)) if budget else None,
        "realise": str(round(pondere / importance, 1)) if importance else None}, False
