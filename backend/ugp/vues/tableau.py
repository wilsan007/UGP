"""Tableau de bord : un seul appel, moins de quinze requêtes, chiffres bornés par la RLS (plan, §10.2).

Aucun total n'est recalculé ici : on lit `v_don`, `v_projet` et `v_activite`. Les conversions en devise
de référence valent `null` dès qu'un taux manque : jamais zéro (plan, §2 règle 2).
"""
from collections import defaultdict
from datetime import date, timedelta
from decimal import Decimal

from django.db import connection
from rest_framework.decorators import api_view, permission_classes
from rest_framework.exceptions import ValidationError
from rest_framework.response import Response

from .. import trois_temps
from ..acces import SessionComplete
from ..alertes import JOURS_DOSSIER_IMMOBILE, JOURS_LIMITE_PROCHE
from ..feu import charger, feu
from ..models import (
    ActiviteVue,
    Decaissement,
    Derogation,
    DonVue,
    Dossier,
    ProjetDonVue,
    ProjetVue,
    Ptba,
    Rapport,
    TauxChange,
)
from ..signataires import demandes_sans_accord, demandes_signables
from ..vigilance import LECTURES, vigilance
from .decaissements import SAISIE_ENTITE
from .dossiers import ETAPES
from .ptba import avis_attendus

NON_ACCORDES = ("brouillon", "annule")  # un don pas encore signé, ou qui ne le sera pas, n'est pas « accordé »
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


CHAMPS = ("accorde", "recu", "engage", "depense")

# Les mouvements d'une période, par don ; lus avec le reste, sous la RLS du lecteur (`trois_temps.lire`).
PREMIERE_ANNEE = """(SELECT jsonb_build_array(extract(year FROM LEAST(
     (SELECT min(COALESCE(date_signature, date_debut)) FROM don WHERE statut NOT IN ('brouillon','annule')),
     (SELECT min(date_recue) FROM versement), (SELECT min(paye_le) FROM decaissement WHERE statut='paye')))))::text"""


def _lectures_periode(debut):
    jour = f"DATE '{debut.isoformat()}'"  # une date construite ici, jamais un texte reçu
    return (
        f"""(SELECT jsonb_object_agg(don_id, total) FROM (SELECT don_id, sum(montant_recu)::text AS total
             FROM versement WHERE date_recue >= {jour} GROUP BY don_id) x)::text""",  # noqa: S608 — `jour` est une date construite ici
        f"""(SELECT jsonb_object_agg(don_id, total) FROM (SELECT don_id, sum(montant)::text AS total
             FROM decaissement WHERE statut='paye' AND paye_le >= {jour} GROUP BY don_id) x)::text""")  # noqa: S608 — `jour` est une date construite ici


def _lecture_portefeuille(debut):
    """Les dons du dernier PIP déposé, tant que l'organisation n'a aucun don enregistré : jamais comptés deux fois."""
    annee = 0 if debut is None else debut.year
    # le cumul saisi n'a pas d'année : il ne vaut que sur tout l'historique
    depense = "COALESCE(k.decaisse_cumule, f.depense, 0)" if debut is None else "COALESCE(f.depense, 0)"
    return f"""(SELECT jsonb_agg(jsonb_build_object('donateur', c.donateur_id, 'domaine', c.domaine_id,
         'accorde', c.montant::text, 'annee', f.annee, 'depense', ({depense})::text))
     FROM portefeuille_convention c LEFT JOIN portefeuille_complement k ON k.id=c.id LEFT JOIN LATERAL (
       SELECT min(annee) AS annee, sum(montant) FILTER (WHERE annee >= {annee}) AS depense
       FROM portefeuille_flux WHERE convention_id=c.id AND genre='realise') f ON true
     WHERE c.nature='don' AND NOT EXISTS (SELECT 1 FROM don WHERE statut NOT IN ('brouillon','annule'))
       AND c.document_id=(SELECT d.id FROM document d WHERE EXISTS (
         SELECT 1 FROM portefeuille_convention p WHERE p.document_id=d.id)
         ORDER BY d.depose_le DESC, d.nom LIMIT 1))::text"""  # noqa: S608 — `annee` est un entier construit ici


def _depuis(request, jour):
    """L'année de départ demandée (`?depuis=2022`) ; `None` : tout l'historique."""
    brut = request.query_params.get("depuis")
    if brut is None:
        return None
    if not (brut.isdecimal() and 1900 <= int(brut) <= jour.year):
        raise ValidationError({"depuis": "Une année, au plus celle d'aujourd'hui."})
    return int(brut)


def _mouvements(dons, debut, recus, payes):
    """Pour chaque don, ce qui compte dans les cases. Sur une période : l'accordé des dons signés depuis, les
    versements reçus et les paiements faits depuis, même sur un don plus ancien. « En cours de paiement » est
    l'état du jour : il n'a pas d'historique."""
    recus, payes = dict(recus), dict(payes)  # une lecture vide arrive en liste
    lignes = []
    for don in dons:
        if debut is None:
            accorde, recu, paye = don.montant, don.recu, don.paye
        else:
            accorde = don.montant if (don.date_signature or don.date_debut) >= debut else Decimal(0)
            recu, paye = Decimal(recus.get(str(don.id), 0)), Decimal(payes.get(str(don.id), 0))
        lignes.append({"devise": don.devise, "accorde": accorde, "recu": recu, "engage": don.engage, "depense": paye})
    return lignes


def _chiffres(lignes):
    par_devise = {}
    for ligne in lignes:
        total = par_devise.setdefault(ligne["devise"], dict.fromkeys(CHAMPS, Decimal(0)))
        for champ in CHAMPS:
            total[champ] += ligne[champ]
    return [{"devise": devise} | {champ: str(total[champ]) for champ in CHAMPS} for devise, total in par_devise.items()]


def _total_converti(lignes, reference, taux):
    if reference is None:
        return None
    total = {champ: _converti([(ligne[champ], ligne["devise"]) for ligne in lignes], reference, taux)
             for champ in CHAMPS}
    if None in total.values():
        return None  # un taux manque : pas de total, jamais un zéro
    return {"devise": reference} | {champ: str(valeur) for champ, valeur in total.items()}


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


def _demande(d, devises):
    return {"id": d.id, "numero": d.numero, "objet": d.objet, "montant": str(d.montant),
            "devise": devises.get(d.don_id), "date_operation": d.date_operation}


def _dossiers_par_etape(dossiers):
    """Combien de dossiers attendent à chaque étape. Prêts et dons ne s'additionnent jamais."""
    return [{"etape": etape,
             "dons": sum(d.nature == "don" for d in dossiers if d.etape == etape),
             "prets": sum(d.nature == "pret" for d in dossiers if d.etape == etape)} for etape in ETAPES]


def _dossiers_a_suivre(moi, dossiers, jour):
    """Au gestionnaire : ceux qui attendent la centrale, ceux que plus personne n'a fait bouger, et ceux dont la
    date limite approche ou est dépassée."""
    if not (moi.est_centrale and moi.role in ("gestionnaire", "administrateur")):
        return []
    limite = jour - timedelta(days=JOURS_DOSSIER_IMMOBILE)
    proche = jour + timedelta(days=JOURS_LIMITE_PROCHE)
    return [{"id": d.id, "code": d.code, "intitule": d.intitule, "etape": d.etape, "chez": d.chez,
             "jours": (jour - d.depuis).days,
             "jours_limite": (d.date_limite - jour).days if d.date_limite and d.date_limite <= proche else None}
            for d in dossiers
            if d.chez == "centrale" or d.depuis <= limite or (d.date_limite and d.date_limite <= proche)]


def _a_faire(request, projets, rapports, dernieres, donnees, devises):
    """Ce qui attend CE compte : les signatures, les validations qu'il peut donner (jamais sur ce qu'il a
    préparé, la base le refuserait), puis les saisies de son ministère. L'administrateur ne valide ni ne saisit
    rien : il voit tout ce qui attend chacun (demande du responsable du projet, 30/12/2026)."""
    moi, role = request.user, request.user.role
    central = moi.est_centrale
    valideur = central and role in ("gestionnaire", "decideur")
    decideur = central and role == "decideur"
    saisit = role in SAISIE_ENTITE
    tout = central and role == "administrateur"  # lecture seule : les actes restent refusés

    statuts = set()
    if tout or (central and role == "gestionnaire"):
        statuts |= {"signe", "en_signature"}
    if tout or saisit or decideur:
        statuts.add("brouillon")
    lues = Decaissement.objects.filter(statut__in=statuts).order_by("date_operation", "numero")
    demandes = list(lues) if statuts else []
    # la gestion centrale demande l'accord du bailleur, puis suit sa réponse
    sans_accord, jour = demandes_sans_accord() if "en_signature" in statuts else {}, date.today()
    attendus = sorted((d for d in demandes if sans_accord.get(d.id)), key=lambda d: sans_accord[d.id])
    derogations = []
    if decideur or tout:
        brouillons = {d.id: d for d in demandes if d.statut == "brouillon" and d.cree_par != moi.pk}
        vues = set()
        en_attente = Derogation.objects.filter(statut="demandee", decaissement_id__in=brouillons)
        for d in en_attente.exclude(demande_par=moi.pk):
            demande = brouillons[d.decaissement_id]
            # la demande a pu changer depuis
            if d.montant_vise == demande.montant and d.porte_sur(demande) and demande.id not in vues:
                vues.add(demande.id)
                derogations.append(_demande(demande, devises))

    mises_a_jour, ptba_a_finir = [], []
    if saisit or tout:
        miens = [p for p in projets if (tout or p.entite_id == moi.entite_id) and p.statut not in ("clos", "annule")]
        identifiants = {p.id for p in miens}
        connues = {(r.projet_id, r.annee, r.trimestre) for r in rapports}
        attendu = (donnees["annee"], donnees["trimestre"])
        mises_a_jour = [{"projet_id": p.id, "annee": attendu[0], "trimestre": attendu[1], "statut": None}
                        for p in miens if p.statut == "actif" and donnees["fin"] >= p.date_debut
                        and (p.id, *attendu) not in connues]
        mises_a_jour += [{"projet_id": r.projet_id, "annee": r.annee, "trimestre": r.trimestre, "statut": r.statut}
                         for r in rapports if r.projet_id in identifiants and r.statut in ("brouillon", "rejete")]
        mises_a_jour.sort(key=lambda m: (m["annee"], m["trimestre"], str(m["projet_id"])))
        ptba_a_finir = [{"id": p.id, "projet_id": p.projet_id, "annee": p.annee, "version": p.version,
                         "statut": p.statut}
                        for p in dernieres.values()
                        if p.projet_id in identifiants and p.statut in ("brouillon", "rejete")]

    a_approuver = [p for p in dernieres.values()
                   if p.statut == "soumis" and (tout or (decideur and moi.pk not in (p.cree_par, p.soumis_par)))]
    avis = avis_attendus([p.id for p in a_approuver])  # rien à décider tant qu'un avis est attendu

    return {
        "signatures": [_demande(d, devises) for d in demandes if d.statut == "en_signature" and d.id not in sans_accord]
        if tout else [_a_signer_ligne(d, devises) for d in demandes_signables(moi)],
        "paiements": [_demande(d, devises) for d in demandes if d.statut == "signe" and d.id not in sans_accord],
        "avis_a_demander": [_demande(d, devises) for d in demandes if d.id in sans_accord and not sans_accord[d.id]],
        "avis_en_attente": [_demande(d, devises) | {"jours": (jour - sans_accord[d.id]).days} for d in attendus],
        "derogations": derogations,
        "rapports_a_valider": [{"id": r.id, "projet_id": r.projet_id, "annee": r.annee, "trimestre": r.trimestre}
                               for r in rapports
                               if r.statut == "soumis" and (tout or (valideur and r.cree_par != moi.pk))],
        "ptba_a_approuver": [{"id": p.id, "projet_id": p.projet_id, "annee": p.annee, "version": p.version}
                             for p in a_approuver
                             if tout or all(a == "favorable" for *_, a in avis[p.id])
                             or any(a == "defavorable" for *_, a in avis[p.id])],
        "mises_a_jour": mises_a_jour,
        "ptba_a_finir": ptba_a_finir,
        "demandes_a_finir": [_demande(d, devises) for d in demandes if d.statut == "brouillon"
                             and (tout or (saisit and d.entite_id == moi.entite_id))],
    }


def _a_signer_ligne(d, devises):
    return {"id": d["id"], "numero": d["numero"], "objet": d["objet"], "montant": str(d["montant"]),
            "devise": devises.get(d["don_id"]), "date_operation": d["date_operation"]}


@api_view(["GET"])
@permission_classes([SessionComplete])
def tableau_de_bord(request):
    jour = date.today()
    depuis = _depuis(request, jour)
    debut = None if depuis is None else date(depuis, 1, 1)
    central = request.user.est_centrale
    dons = list(DonVue.objects.all())
    dossiers = list(Dossier.objects.filter(statut="en_cours").order_by("depuis", "code"))
    accordes = [don for don in dons if don.statut not in NON_ACCORDES]
    projets = list(ProjetVue.objects.all())
    rapports = list(Rapport.objects.all())
    parts = list(ProjetDonVue.objects.all())
    # Lues une fois : le feu s'en sert pour toutes les années, l'exécution pour l'année en cours.
    activites = list(ActiviteVue.objects.filter(statut_ptba="approuve").order_by("annee", "numero"))
    donnees = charger(projets, jour, dons={don.id: don for don in dons}, rapports=rapports, allocations=parts,
                      activites=activites)
    noms, reference = _noms()
    taux, dates_taux, date_taux = {}, {}, None
    for ligne in TauxChange.objects.order_by("date_taux"):
        if ligne.date_taux <= jour:
            taux[ligne.devise] = ligne.taux
            dates_taux[ligne.devise] = ligne.date_taux
            date_taux = ligne.date_taux
    ptbas = list(Ptba.objects.all())
    par_projet = {projet.id: projet for projet in projets}

    def converti(valeurs):
        return _converti(valeurs, reference, taux)

    parts_du_projet = defaultdict(list)
    for part in parts:
        parts_du_projet[part.projet_id].append(part)
    en_attente = {don.id for don in dons if don.statut in NON_ACCORDES}  # signé, pas encore en vigueur
    fermes = {projet.id for projet in projets if projet.statut in trois_temps.FERMES}
    periode = () if debut is None else _lectures_periode(debut)
    domaines, besoins, pieces, *lus = trois_temps.lire((*LECTURES, PREMIERE_ANNEE, _lecture_portefeuille(debut),
                                                               *periode))
    n = len(LECTURES)
    lus, annees, du_pip, mouvements_lus = lus[:n], lus[n], lus[n + 1], lus[n + 2:]
    mouvements = _mouvements(accordes, debut, *(mouvements_lus or ({}, {})))
    mouvements += [{"devise": reference, "accorde": Decimal(x["accorde"]), "recu": Decimal(0), "engage": Decimal(0),
                    "depense": Decimal(x["depense"])} for x in du_pip]
    annees = [a for a in (*annees, *(x["annee"] for x in du_pip)) if a]
    documents_du_projet = trois_temps.documents_par_projet(pieces, parts)

    finances = {allocation.projet_id for allocation in donnees["allocations"]}
    lignes_projets = []
    for projet in projets:
        resultat = feu(projet, donnees=donnees)
        lignes_projets.append({
            "id": projet.id, "code": projet.code, "intitule": projet.intitule,
            "entite": noms["entite"].get(str(projet.entite_id)), "etape": projet.etape,
            "statut": projet.statut,
            "taux_physique": None if projet.taux_physique is None else str(projet.taux_physique),
            "taux_acquis": None if projet.taux_acquis is None else str(projet.taux_acquis),
            "activites": projet.activites, "activites_terminees": projet.activites_terminees,
            "taux_financier": None if projet.taux_financier is None else str(projet.taux_financier),
            "taux_manquant": projet.alloue is None and projet.id in finances,
            "montants": trois_temps.montants(parts_du_projet[projet.id]),
            "documents": documents_du_projet(projet.id),
            "feu": resultat.en_json()})
    lignes_projets.sort(key=lambda ligne: (ORDRE_FEU[ligne["feu"]["couleur"]], ligne["code"]))

    dons_par_id = {don.id: don for don in dons}
    allocations_entite, allocations_domaine = [], []
    for allocation in donnees["allocations"]:
        projet = par_projet.get(allocation.projet_id)
        don = dons_par_id.get(allocation.don_id)
        if projet is None or don is None or don.statut in NON_ACCORDES:  # signé, mais pas encore en vigueur
            continue
        allocations_entite.append((projet.entite_id, allocation.alloue, don.devise))
        allocations_domaine.append((projet.domaine_id, allocation.alloue, don.devise))

    execution = {}
    for activite in (a for a in activites if a.annee == jour.year):
        ligne = execution.setdefault(activite.devise, {"budget": Decimal(0), "paye": Decimal(0), "importance": 0,
                                                       "realise_pondere": Decimal(0)})
        ligne["budget"] += activite.budget
        ligne["paye"] += activite.paye
        ligne["importance"] += activite.importance
        ligne["realise_pondere"] += activite.realise * activite.importance
    budget = converti([(ligne["budget"], devise) for devise, ligne in execution.items()])
    paye = converti([(ligne["paye"], devise) for devise, ligne in execution.items()])
    dernieres = {}
    for courant in ptbas:  # seule la dernière version d'un PTBA attend quelque chose
        cle = (courant.projet_id, courant.annee)
        if cle not in dernieres or courant.version > dernieres[cle].version:
            dernieres[cle] = courant
    return Response({
        "date": jour,
        "date_taux": date_taux,
        "perimetre": "Tous les ministères" if central else noms["entite"].get(str(request.user.entite_id)),
        "devise_reference": reference,
        "periode": {"depuis": depuis, "premiere_annee": int(min(annees)) if annees else None},
        # un PIP ne dit ni ce que le bailleur a versé, ni ce qui est en cours de paiement : inconnu, pas zéro
        "non_renseignes": ["recu", "engage"] if du_pip else [],
        "chiffres": _chiffres(mouvements),
        "total_converti": _total_converti(mouvements, reference, taux),
        # D'où vient le total converti : les taux employés, et les devises qui n'en ont pas.
        "taux": [{"devise": devise, "taux": format(valeur.normalize(), "f"), "date_taux": dates_taux[devise]}
                 for devise, valeur in sorted(taux.items()) if devise != reference],
        "devises_sans_taux": sorted({don.devise for don in accordes
                                     if don.devise != reference and don.devise not in taux}),
        "projets": lignes_projets,
        "vigilance": vigilance(jour, lus=lus, dons=dons, dossiers=dossiers, projets=projets,
                               lignes_projets=lignes_projets, converti=converti),
        "a_venir": trois_temps.a_venir(domaines, besoins, dossiers, noms, pieces, converti),
        "en_cours": trois_temps.en_cours([p for p in parts if p.projet_id not in fermes and p.don_id not in en_attente],
                                         dons, reference, converti),
        "clos": trois_temps.clos([p for p in parts if p.projet_id in fermes], reference, converti),
        "repartitions": {
            "donateurs": _repartition([(don.donateur_id, don.montant, don.devise) for don in accordes]
                                      + [(x["donateur"], Decimal(x["accorde"]), reference) for x in du_pip],
                                      noms["donateur"], reference, taux),
            "ministeres": _repartition(allocations_entite, noms["entite"], reference, taux),
            "domaines": _repartition(allocations_domaine
                                     + [(x["domaine"], Decimal(x["accorde"]), reference) for x in du_pip],
                                     noms["domaine"], reference, taux)},
        "ptba": {
            # toutes devises ensemble ; vide quand un taux manque ou qu'aucun budget n'est approuvé
            "taux_execution": str(round(100 * paye / budget, 1)) if budget and paye is not None else None,
            "execution": [{"devise": devise, "budget": str(ligne["budget"]), "paye": str(ligne["paye"]),
                           "taux_execution": str(round(100 * ligne["paye"] / ligne["budget"], 1))
                           if ligne["budget"] else None,
                           "realise": str(round(ligne["realise_pondere"] / ligne["importance"], 1))
                           if ligne["importance"] else None}
                          for devise, ligne in execution.items()],
            "non_approuves": [{"id": courant.id, "projet_id": courant.projet_id, "annee": courant.annee,
                               "version": courant.version, "statut": courant.statut}
                              for courant in dernieres.values() if courant.statut != "approuve"]},
        "dossiers": _dossiers_par_etape(dossiers),
        "a_faire": _a_faire(request, projets, rapports, dernieres, donnees, {d.id: d.devise for d in dons})
        | {"dossiers": _dossiers_a_suivre(request.user, dossiers, jour)},
    })

