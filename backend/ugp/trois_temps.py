"""Le tableau de bord en trois temps (plan, §10.2) : ce qui est à venir, en cours, puis clos.

Rien n'est additionné entre devises sans taux : `converti` rend `None` dès qu'il en manque un, jamais zéro.
Les prêts et les dons restent côte à côte. Tout arrive déjà borné par la RLS.
"""
import json
from collections import Counter, defaultdict
from decimal import Decimal

from django.db import connection

FERMES = ("clos", "annule")
# Trois lectures en un aller-retour : le tableau de bord tient en moins de quinze requêtes. Les montants sortent
# en texte : un nombre JSON perdrait des centimes. `v_domaine` est vide pour un ministère : la couverture d'un
# domaine dirait ce qu'ont reçu les autres.
LECTURE = """SELECT
  (SELECT jsonb_agg(jsonb_build_object('id', id, 'nom', nom, 'besoin', besoin::text, 'mobilise', acquis::text,
     -- GREATEST ignore les NULL : sans taux, le reste est inconnu
     'reste', CASE WHEN acquis IS NOT NULL THEN a_financer::text END, 'taux_couverture', taux_couverture::text)
     ORDER BY nom) FROM v_domaine)::text,
  (SELECT jsonb_agg(jsonb_build_object('id', id, 'intitule', intitule, 'domaine_id', domaine_id, 'entite_id', entite_id,
     'annee_debut', annee_debut, 'annee_fin', annee_fin, 'montant', montant::text)
     ORDER BY besoin.montant DESC, intitule) FROM besoin WHERE actif)::text,
  (SELECT jsonb_object_agg(cle, nombre) FROM (SELECT COALESCE(projet_id, don_id, dossier_id) AS cle, count(*) AS nombre
     -- une pièce du portefeuille n'est rattachée à rien
     FROM v_document GROUP BY 1) x WHERE cle IS NOT NULL)::text"""


def lire(en_plus=()):
    """(domaines, besoins, nombre de pièces lisibles par rattachement), sous la RLS du lecteur.

    `en_plus` : d'autres sous-requêtes rendant du JSON en texte, lues dans le même aller-retour ; leurs listes
    suivent les trois premières valeurs.
    """
    with connection.cursor() as c:
        c.execute(",\n".join((LECTURE, *en_plus)))
        domaines, besoins, pieces, *reste = (json.loads(valeur) if valeur else None for valeur in c.fetchone())
    return domaines or [], besoins or [], Counter(pieces or {}), *(valeur or [] for valeur in reste)


def _texte(montant):
    return None if montant is None else str(montant)


def _somme(lignes, champs):
    """{devise: {champ: total}}, dans l'ordre des devises."""
    par_devise = {}
    for ligne in lignes:
        total = par_devise.setdefault(ligne["devise"], dict.fromkeys(champs, Decimal(0)))
        for champ in champs:
            total[champ] += ligne[champ]
    return [{"devise": devise} | total for devise, total in sorted(par_devise.items())]


def _chiffres(lignes, champs, reference, converti):
    """Les montants par devise, et leur total en devise de référence (`None` si un taux manque)."""
    par_devise = _somme(lignes, champs)
    total = {champ: converti([(ligne[champ], ligne["devise"]) for ligne in par_devise]) for champ in champs}
    return {
        "chiffres": [{"devise": x["devise"]} | {c: str(x[c]) for c in champs} for x in par_devise],
        "total_converti": None if reference is None or None in total.values()
        else {"devise": reference} | {c: str(total[c]) for c in champs}}


def documents_par_projet(pieces, parts):
    """Combien de pièces ce compte peut ouvrir pour un projet : les siennes et celles de ses financements."""
    financements = defaultdict(set)
    for part in parts:
        financements[part.projet_id] |= {part.don_id, part.dossier_id} - {None}
    return lambda projet: pieces[str(projet)] + sum(pieces[str(x)] for x in financements[projet])


def a_venir(domaines, besoins, dossiers, noms, pieces, converti):
    """Besoins exprimés, requêtes en cours, et par domaine ce qui est mobilisé et ce qui reste à mobiliser."""
    ministeres = {}

    def ligne(entite):
        return ministeres.setdefault(entite and str(entite), {"besoins": [], "don": [], "pret": []})

    for besoin in besoins:
        ligne(besoin["entite_id"])["besoins"].append(Decimal(besoin["montant"]))
    for dossier in dossiers:
        ligne(dossier.entite_id)[dossier.nature].append((dossier.montant_demande, dossier.devise))

    def requetes(liste):
        return {"nombre": len(liste), "montant": _texte(converti(liste))}

    return {
        "domaines": domaines,
        "ministeres": sorted(({
            "id": entite, "nom": noms["entite"].get(entite),
            "besoins": {"nombre": len(x["besoins"]), "montant": str(sum(x["besoins"], Decimal(0)))},
            "dons": requetes(x["don"]), "prets": requetes(x["pret"])} for entite, x in ministeres.items()),
            key=lambda x: (x["nom"] is None, x["nom"] or "")),
        "besoins": [besoin | {"domaine": noms["domaine"].get(besoin["domaine_id"]),
                              "entite": noms["entite"].get(besoin["entite_id"])} for besoin in besoins],
        "requetes": [{"id": d.id, "code": d.code, "intitule": d.intitule, "nature": d.nature,
                      "entite": noms["entite"].get(str(d.entite_id)),
                      "donateur": noms["donateur"].get(str(d.donateur_id)), "etape": d.etape,
                      "montant": str(d.montant_demande), "devise": d.devise, "documents": pieces[str(d.id)]}
                     for d in dossiers]}


def _lignes(parts):
    return [{"devise": p.devise, "mobilise": p.mobilise, "decaisse": p.paye, "realloue": p.rendu,
             "reste": p.alloue - p.paye} for p in parts]


def en_cours(parts, dons, reference, converti):
    """Les projets en cours. Un bailleur verse au don, pas au projet : `recu` compte une fois chaque don qui en
    finance au moins un, en entier."""
    finances = {p.don_id for p in parts}
    recus = [{"devise": d.devise, "recu": d.recu} for d in dons if d.id in finances]
    argent = _chiffres(_lignes(parts), ("mobilise", "decaisse"), reference, converti)
    recu = _chiffres(recus, ("recu",), reference, converti)
    par_devise = {x["devise"]: x["recu"] for x in recu["chiffres"]}
    total, total_recu = argent["total_converti"], recu["total_converti"]
    return {"chiffres": [x | {"recu": par_devise[x["devise"]]} for x in argent["chiffres"]],
            "total_converti": total | total_recu if total and total_recu else None}


def clos(parts, reference, converti):
    """Les projets fermés : obtenu, décaissé, rendu aux dons pour d'autres projets, et ce qui reste à rendre."""
    return _chiffres(_lignes(parts), ("mobilise", "decaisse", "realloue", "reste"), reference, converti)


def montants(parts):
    """Ce qu'un projet a obtenu, dépensé et rendu, devise par devise."""
    champs = ("mobilise", "decaisse", "realloue", "reste")
    return [{"devise": x["devise"]} | {c: str(x[c]) for c in champs} for x in _somme(_lignes(parts), champs)]
