"""Totaux d'un PTBA, par devise : on n'additionne jamais deux devises (plan, §2 règle 2, §7.4)."""
from decimal import Decimal


def totaux(activites):
    """`activites` : lignes de `v_activite`. Rend une ligne de total par devise, montants en texte."""
    par_devise = {}
    for activite in activites:
        ligne = par_devise.setdefault(activite.devise, {
            "devise": activite.devise, "budget": Decimal(0), "engage": Decimal(0), "paye": Decimal(0),
            "reste": Decimal(0), "realise_pondere": Decimal(0)})
        ligne["budget"] += activite.budget
        ligne["engage"] += activite.engage
        ligne["paye"] += activite.paye
        ligne["reste"] += activite.reste
        ligne["realise_pondere"] += activite.realise * activite.budget
    resultat = []
    for ligne in par_devise.values():
        budget = ligne["budget"]
        resultat.append({
            "devise": ligne["devise"], "budget": str(budget), "engage": str(ligne["engage"]),
            "paye": str(ligne["paye"]), "reste": str(ligne["reste"]),
            # taux d'exécution et % réalisé du PTBA : moyennes pondérées par le budget (§7.4)
            "taux_execution": str(round(100 * ligne["paye"] / budget, 1)) if budget else None,
            "realise": str(round(ligne["realise_pondere"] / budget, 1)) if budget else None})
    return resultat
