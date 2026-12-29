"""Tableau de bord : un seul appel, moins de quinze requêtes, chiffres bornés par la RLS (plan, §10.2).

Aucun total n'est recalculé ici : on lit `v_don`, `v_projet` et `v_activite`. Les conversions en devise
de référence valent `null` dès qu'un taux manque : jamais zéro (plan, §2 règle 2).
"""
from datetime import date
from decimal import Decimal

from django.db import connection
from rest_framework.decorators import api_view, permission_classes
from rest_framework.response import Response

from ..acces import SessionComplete
from ..feu import charger, feu
from ..models import ActiviteVue, DonVue, ProjetVue, Ptba, Rapport, TauxChange

ORDRE_FEU = {"rouge": 0, "orange": 1, "vert": 2}


def _noms():
    """Devise de référence et noms (entités, domaines, donateurs) : une seule requête."""
    with connection.cursor() as c:
        c.execute("""SELECT 'organisation', o.id::text, o.devise_reference FROM organisation o
                     UNION ALL SELECT 'entite', e.id::text, e.nom FROM entite e
                     UNION ALL SELECT 'domaine', d.id::text, d.nom FROM domaine d
                     UNION ALL SELECT 'donateur', dn.id::text, dn.nom FROM donateur dn""")
        noms = {"entite": {}, "domaine": {}, "donateur": {}}
        reference = None
        for genre, identifiant, nom in c.fetchall():
            if genre == "organisation":
                reference = nom
            else:
                noms[genre][identifiant] = nom
    return noms, reference


def _convertir(montant, devise, reference, taux):
    if devise == reference:
        return montant
    valeur = taux.get(devise)
    return None if valeur is None else (montant * valeur).quantize(Decimal("0.01"))


def _converti(valeurs, reference, taux):
    """Somme convertie ; `None` dès qu'une devise n'a pas de taux."""
    total = Decimal(0)
    for montant, devise in valeurs:
        converti = _convertir(montant, devise, reference, taux)
        if converti is None:
            return None
        total += converti
    return total


def _chiffres(dons):
    par_devise = {}
    for don in dons:
        ligne = par_devise.setdefault(don.devise, {"devise": don.devise, "accorde": Decimal(0),
                                                   "recu": Decimal(0), "depense": Decimal(0)})
        ligne["accorde"] += don.montant
        ligne["recu"] += don.recu
        ligne["depense"] += don.paye
    return [{"devise": ligne["devise"], "accorde": str(ligne["accorde"]), "recu": str(ligne["recu"]),
             "depense": str(ligne["depense"]),
             "reste_a_recevoir": str(ligne["accorde"] - ligne["recu"])} for ligne in par_devise.values()]


def _total_converti(dons, reference, taux):
    if reference is None:
        return None
    accorde = _converti([(don.montant, don.devise) for don in dons], reference, taux)
    recu = _converti([(don.recu, don.devise) for don in dons], reference, taux)
    depense = _converti([(don.paye, don.devise) for don in dons], reference, taux)
    if accorde is None or recu is None or depense is None:
        return None  # un taux manque : pas de total, jamais un zéro
    return {"devise": reference, "accorde": str(accorde), "recu": str(recu), "depense": str(depense),
            "reste_a_recevoir": str(accorde - recu)}


def _repartition(entrees, noms, reference, taux):
    """Barres horizontales triées : montant converti, `null` si un taux manque."""
    groupes = {}
    for identifiant, montant, devise in entrees:
        groupes.setdefault(str(identifiant), []).append((montant, devise))
    lignes = []
    for identifiant, valeurs in groupes.items():
        total = _converti(valeurs, reference, taux)
        lignes.append({"id": identifiant, "nom": noms.get(identifiant, "?"), "devise": reference,
                       "montant": None if total is None else str(total)})
    lignes.sort(key=lambda ligne: (ligne["montant"] is None, -(Decimal(ligne["montant"] or 0))))
    return lignes


def _a_signer(request):
    """Les demandes dont l'étape en cours attend ce compte, avec leur numéro : une seule requête."""
    with connection.cursor() as c:
        c.execute("""SELECT d.id, d.numero, d.objet, d.montant, d.date_operation FROM decaissement d
                     WHERE d.statut = 'en_signature' AND EXISTS (
                       SELECT 1 FROM decaissement_etape e
                        WHERE e.decaissement_id = d.id
                          AND e.rang = 1 + (SELECT COALESCE(max(s.rang), 0) FROM signature s
                                             WHERE s.decaissement_id = d.id)
                          AND e.role = %s
                          AND ((e.cote = 'entite' AND d.entite_id = %s) OR (e.cote = 'centrale' AND %s)))
                     ORDER BY d.date_operation""",
                  [request.user.role, request.user.entite_id, request.user.est_centrale])
        return [{"id": identifiant, "numero": numero, "objet": objet, "montant": str(montant),
                 "date_operation": jour} for identifiant, numero, objet, montant, jour in c.fetchall()]


@api_view(["GET"])
@permission_classes([SessionComplete])
def tableau_de_bord(request):
    jour = date.today()
    central = request.user.est_centrale
    dons = list(DonVue.objects.all())
    projets = list(ProjetVue.objects.all())
    rapports = list(Rapport.objects.filter(statut__in=["valide", "soumis"]))
    donnees = charger(projets, jour, dons={don.id: don for don in dons}, rapports=rapports)
    noms, reference = _noms()
    taux, date_taux = {}, None
    for ligne in TauxChange.objects.order_by("date_taux"):
        if ligne.date_taux <= jour:
            taux[ligne.devise] = ligne.taux
            date_taux = ligne.date_taux
    ptbas = list(Ptba.objects.all())
    activites = list(ActiviteVue.objects.filter(statut_ptba="approuve", annee=jour.year))
    par_projet = {projet.id: projet for projet in projets}

    lignes_projets = []
    for projet in projets:
        resultat = feu(projet, donnees=donnees)
        lignes_projets.append({
            "id": projet.id, "code": projet.code, "intitule": projet.intitule,
            "entite": noms["entite"].get(str(projet.entite_id)), "etape": projet.etape,
            "statut": projet.statut, "taux_physique": str(projet.taux_physique),
            "taux_financier": None if projet.taux_financier is None else str(projet.taux_financier),
            "feu": resultat.en_json()})
    lignes_projets.sort(key=lambda ligne: (ORDRE_FEU[ligne["feu"]["couleur"]], ligne["code"]))

    allocations_entite, allocations_domaine = [], []
    for allocation in donnees["allocations"]:
        projet = par_projet.get(allocation.projet_id)
        don = next((d for d in dons if d.id == allocation.don_id), None)
        if projet is None or don is None:
            continue
        allocations_entite.append((projet.entite_id, allocation.montant_alloue, don.devise))
        allocations_domaine.append((projet.domaine_id, allocation.montant_alloue, don.devise))

    execution = {}
    for activite in activites:
        ligne = execution.setdefault(activite.devise, {"budget": Decimal(0), "paye": Decimal(0),
                                                       "realise_pondere": Decimal(0)})
        ligne["budget"] += activite.budget
        ligne["paye"] += activite.paye
        ligne["realise_pondere"] += activite.realise * activite.budget
    valideur = central and request.user.role in ("gestionnaire", "decideur")
    return Response({
        "date": jour,
        "date_taux": date_taux,
        "perimetre": "Tous les ministères" if central else noms["entite"].get(str(request.user.entite_id)),
        "devise_reference": reference,
        "chiffres": _chiffres(dons),
        "total_converti": _total_converti(dons, reference, taux),
        "projets": lignes_projets,
        "repartitions": {
            "donateurs": _repartition([(don.donateur_id, don.montant, don.devise) for don in dons],
                                      noms["donateur"], reference, taux),
            "ministeres": _repartition(allocations_entite, noms["entite"], reference, taux),
            "domaines": _repartition(allocations_domaine, noms["domaine"], reference, taux)},
        "ptba": {
            "execution": [{"devise": devise, "budget": str(ligne["budget"]), "paye": str(ligne["paye"]),
                           "taux_execution": str(round(100 * ligne["paye"] / ligne["budget"], 1))
                           if ligne["budget"] else None,
                           "realise": str(round(ligne["realise_pondere"] / ligne["budget"], 1))
                           if ligne["budget"] else None}
                          for devise, ligne in execution.items()],
            "non_approuves": [{"id": courant.id, "projet_id": courant.projet_id, "annee": courant.annee,
                               "version": courant.version, "statut": courant.statut}
                              for courant in ptbas if courant.statut != "approuve"]},
        "a_faire": {
            "signatures": _a_signer(request),
            "rapports_a_valider": [{"id": r.id, "projet_id": r.projet_id, "annee": r.annee,
                                    "trimestre": r.trimestre}
                                   for r in rapports if valideur and r.statut == "soumis"],
            "ptba_a_approuver": [{"id": p.id, "projet_id": p.projet_id, "annee": p.annee,
                                  "version": p.version}
                                 for p in ptbas if valideur and p.statut == "soumis"]},
    })

