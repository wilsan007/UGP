"""Les points de vigilance du tableau de bord : ce qui demande une décision, avec le chemin pour agir.

Chaque point donne un compte et les trois cas les plus pressants. Tout est borné par la RLS. Un montant
converti vaut `null` dès qu'un taux manque : jamais zéro.
"""
from datetime import date, datetime, timedelta
from decimal import Decimal
from statistics import median

from django.utils import timezone

from .alertes import JOURS_DOSSIER_IMMOBILE
from .trois_temps import FERMES

JOURS_ECHEANCE = 365  # une convention qui finit dans l'année se regarde maintenant
JOURS_DATE_LIMITE = 60  # premier palier de l'alerte des dates limites d'un dossier (§7.6)
CAS_CITES = 3
EXECUTABLES = ("actif", "suspendu")
# Lues avec les trois temps, en un seul aller-retour (`trois_temps.lire`). Les montants sortent en texte.
LECTURES = (
    """(SELECT jsonb_agg(jsonb_build_object('don_id', don_id, 'date_prevue', date_prevue,
         'montant', montant_prevu::text) ORDER BY date_prevue, numero)
     FROM versement WHERE date_recue IS NULL AND nature <> 'regularisation')::text""",
    """(SELECT jsonb_agg(jsonb_build_object('id', id, 'numero', numero, 'statut', statut, 'soumis_le', soumis_le,
         'paye_le', paye_le) ORDER BY soumis_le, numero)
     FROM decaissement WHERE statut IN ('en_signature', 'signe', 'paye') AND soumis_le IS NOT NULL)::text""",
    """(SELECT jsonb_agg(jsonb_build_object('id', id, 'projet_id', projet_id, 'intitule', intitule,
         'depart', depart::text, 'cible', cible::text, 'mesure', mesure::text) ORDER BY projet_id, numero)
     FROM v_indicateur)::text""",
)


def _somme(lignes, converti):
    total = converti([(ligne["montant"], ligne["devise"]) for ligne in lignes])
    return None if total is None else str(total)


def _argent(lignes, converti):
    return {"nombre": len(lignes), "montant": _somme(lignes, converti),
            "lignes": [ligne | {"montant": str(ligne["montant"])} for ligne in lignes[:CAS_CITES]]}


def _projets(lignes):
    """`lignes` : les projets du tableau de bord, déjà triés du plus grave au moins grave."""
    signales = [p for p in lignes if p["feu"]["couleur"] != "vert"]
    return {"rouge": sum(p["feu"]["couleur"] == "rouge" for p in signales),
            "orange": sum(p["feu"]["couleur"] == "orange" for p in signales),
            "lignes": [{"id": p["id"], "code": p["code"], "mot": p["feu"]["mot"]} for p in signales[:CAS_CITES]]}


def _versements(dons, versements, jour, converti):
    """Promis par le bailleur, date passée, non reçus."""
    attendus = {str(don.id): don for don in dons if don.statut in EXECUTABLES}
    lignes = []
    for v in versements:
        don, prevu = attendus.get(v["don_id"]), date.fromisoformat(v["date_prevue"])
        if don and prevu < jour:
            lignes.append({"don_id": don.id, "code": don.code, "jours": (jour - prevu).days,
                           "montant": Decimal(v["montant"]), "devise": don.devise})
    return _argent(lignes, converti)


def _echeances(dons, jour, converti):
    """L'argent non payé des conventions qui finissent dans l'année, ou déjà finies."""
    lignes = [{"don_id": don.id, "code": don.code, "jours": (don.date_fin_courante - jour).days,
               "montant": don.montant - don.paye, "devise": don.devise}
              for don in dons if don.statut in EXECUTABLES and don.montant > don.paye
              and don.date_fin_courante <= jour + timedelta(days=JOURS_ECHEANCE)]
    lignes.sort(key=lambda ligne: (ligne["jours"], ligne["code"]))
    return _argent(lignes, converti)


def _dossiers(dossiers, jour):
    """`dossiers` : ceux en cours. Sans mouvement depuis un mois, ou date limite proche ou dépassée."""
    lignes = []
    for d in dossiers:
        attente = (jour - d.depuis).days
        limite = (d.date_limite - jour).days if d.date_limite else None
        proche = limite is not None and limite <= JOURS_DATE_LIMITE
        if proche or attente >= JOURS_DOSSIER_IMMOBILE:
            lignes.append({"id": d.id, "code": d.code, "jours": attente, "jours_limite": limite if proche else None})
    lignes.sort(key=lambda ligne: (ligne["jours_limite"] is None, ligne["jours_limite"] or 0, -ligne["jours"]))
    return {"nombre": len(lignes), "lignes": lignes[:CAS_CITES]}


def _paiements(demandes, jour):
    """Le délai médian de l'envoi au paiement sur douze mois, puis les demandes qui attendent encore."""
    delais, attente = [], []
    for d in demandes:
        envoi = timezone.localtime(datetime.fromisoformat(d["soumis_le"])).date()
        if d["statut"] != "paye":
            attente.append({"id": d["id"], "numero": d["numero"], "jours": max(0, (jour - envoi).days)})
        elif d["paye_le"]:
            paye = date.fromisoformat(d["paye_le"])
            # payé avant d'être envoyé : une saisie après coup, qui ne mesure aucun délai
            if paye >= max(envoi, jour - timedelta(days=365)):
                delais.append((paye - envoi).days)
    return {"delai_median": round(median(delais)) if delais else None, "payes": len(delais),
            "en_attente": len(attente), "lignes": attente[:CAS_CITES]}


def _atteinte(indicateur):
    if indicateur["mesure"] is None or indicateur["cible"] is None:
        return False
    depart, cible, mesure = (Decimal(indicateur[cle]) for cle in ("depart", "cible", "mesure"))
    return mesure >= cible if cible >= depart else mesure <= cible


def _resultats(indicateurs, projets):
    """La dernière mesure validée contre la cible en vigueur ; une cible peut viser à faire baisser."""
    ouverts = {str(p.id): p.code for p in projets if p.statut not in FERMES}
    indicateurs = [i for i in indicateurs if i["projet_id"] in ouverts]
    atteints = sum(_atteinte(i) for i in indicateurs)
    sans = [i for i in indicateurs if i["mesure"] is None]
    return {"total": len(indicateurs), "atteints": atteints, "sans_mesure": len(sans),
            "lignes": [{"id": i["id"], "projet_id": i["projet_id"], "code": ouverts[i["projet_id"]],
                        "intitule": i["intitule"]} for i in sans[:CAS_CITES]]}


def vigilance(jour, *, lus, dons, dossiers, projets, lignes_projets, converti):
    """`lus` : les trois listes de `LECTURES`."""
    versements, demandes, indicateurs = lus
    return {"projets": _projets(lignes_projets), "versements": _versements(dons, versements, jour, converti),
            "echeances": _echeances(dons, jour, converti), "dossiers": _dossiers(dossiers, jour),
            "paiements": _paiements(demandes, jour), "resultats": _resultats(indicateurs, projets)}
