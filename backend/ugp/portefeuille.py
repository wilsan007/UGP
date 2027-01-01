"""Lire un programme d'investissement publié (PIP) : une convention par ligne, des sous-totaux par secteur.

Les colonnes : Convention, Bailleur, Montant Alloué, Type, puis les flux — « TIR 2024 » (tirages réalisés) et
« DECAN 2025 » (décaissements annoncés). Une ligne sans bailleur ni type ferme le secteur qu'elle nomme.
Rien n'est corrigé : ce qui paraît faux est signalé, et les sous-totaux du fichier sont recalculés.
"""
import io
import re
from dataclasses import dataclass, field
from decimal import Decimal, InvalidOperation

from openpyxl import load_workbook

from .imports import normaliser

COLONNES = ["convention", "bailleur", "montant_alloue", "type"]
NATURES = {"don": "don", "pret": "pret"}
GENRES = {"tir": "realise", "decan": "prevu"}
CENTIME = Decimal("0.01")
MONTANT_PLANCHER = Decimal(1_000_000)  # une convention d'État n'est pas de quelques francs
# Les bailleurs connus : nom complet, type, pays. Un sigle inconnu garde son sigle et le type « autre ».
BAILLEURS = {
    "AFD": ("Agence française de développement", "bilateral", "FR"),
    "BAD": ("Banque africaine de développement", "multilateral", None),
    "BID": ("Banque islamique de développement", "multilateral", None),
    "BM": ("Banque mondiale", "multilateral", None),
    "FADES": ("Fonds arabe pour le développement économique et social", "multilateral", None),
    "FED/CE": ("Fonds européen de développement / Commission européenne", "multilateral", None),
    "FEM": ("Fonds pour l'environnement mondial", "multilateral", None),
    "FIDA": ("Fonds international de développement agricole", "multilateral", None),
    "FSD": ("Fonds saoudien de développement", "bilateral", "SA"),
    "GAVI": ("Gavi, l'Alliance du vaccin", "multilateral", None),
    "ONUSIDA": ("ONUSIDA", "multilateral", None),
    "OSS": ("Observatoire du Sahara et du Sahel", "multilateral", None),
}


class Illisible(ValueError):
    """Le fichier n'a pas la forme attendue : la phrase dit où."""


@dataclass
class Ligne:
    numero: int
    intitule: str
    bailleur: str
    nature: str
    montant: Decimal
    flux: list  # [(année, genre, montant)]
    secteur: str = ""
    a_verifier: str = ""


@dataclass
class Portefeuille:
    lignes: list = field(default_factory=list)
    ecarts: list = field(default_factory=list)  # un total du fichier qui n'est pas la somme de ses lignes


def _montant(valeur, numero):
    if valeur is None or valeur == "":
        return Decimal(0)
    try:
        montant = Decimal(str(valeur)).quantize(CENTIME)
    except InvalidOperation:
        raise Illisible(f"Ligne {numero} : « {valeur} » n'est pas un montant.") from None
    if montant < 0:
        raise Illisible(f"Ligne {numero} : un montant est négatif.")
    return montant


def _flux(tetes):
    """{position: (année, genre)} d'après les en-têtes « TIR 2024 », « DECAN 2025 »."""
    trouves = {}
    for position, tete in enumerate(tetes[4:], start=4):
        lu = re.fullmatch(r"(tir|decan)_(20\d\d)", normaliser(tete or ""))
        if lu:
            trouves[position] = (int(lu[2]), GENRES[lu[1]])
        elif tete:
            raise Illisible(f"Colonne inconnue : « {tete} ».")
    return trouves


def _doutes(ligne):
    doutes = []
    if "\ufffd" in ligne.intitule or "ï¿½" in ligne.intitule:
        doutes.append("Des caractères de l'intitulé sont perdus dans le fichier.")
    if ligne.montant < MONTANT_PLANCHER:
        doutes.append("Montant invraisemblable pour une convention.")
    if sum(f[2] for f in ligne.flux) > ligne.montant:
        doutes.append("Les flux dépassent le montant alloué.")
    return " ".join(doutes)


def _comparer(titre, lues, lignes, flux):
    """Les écarts entre un total écrit dans le fichier et la somme de ses lignes."""
    sommes = [sum((x.montant for x in lignes), Decimal(0))]
    sommes += [sum((x.flux[rang][2] for x in lignes), Decimal(0)) for rang in range(len(flux))]
    noms = ["montant alloué"] + [f"{'tirages' if genre == 'realise' else 'prévisions'} {annee}"
                                 for annee, genre in flux.values()]
    return [f"{titre} : {nom} écrit {ecrit}, somme des lignes {somme}."
            for nom, ecrit, somme in zip(noms, lues, sommes, strict=True) if abs(ecrit - somme) >= 1]


def lire(contenu):
    """Le classeur → `Portefeuille`. Lève `Illisible` plutôt que de deviner."""
    try:
        classeur = load_workbook(io.BytesIO(contenu), read_only=True, data_only=True)
        rangs = list(classeur.worksheets[0].iter_rows(values_only=True))
        classeur.close()
    except Exception as erreur:  # archive abîmée, zip qui n'est pas un classeur
        raise Illisible("Ce fichier n'est pas un classeur lisible.") from erreur
    if not rangs or [normaliser(x or "") for x in rangs[0][:4]] != COLONNES:
        raise Illisible("Colonnes attendues : Convention, Bailleur, Montant Alloué, Type, puis les flux.")
    flux = _flux(rangs[0])
    resultat, secteur_ouvert = Portefeuille(), []
    for numero, rang in enumerate(rangs[1:], start=2):
        intitule = " ".join(str(rang[0] or "").split())
        bailleur, nature = str(rang[1] or "").strip(), normaliser(rang[3] or "")
        if not intitule:
            continue
        montants = [_montant(rang[2], numero)] + [_montant(rang[position], numero) for position in flux]
        if not bailleur and not nature:
            if normaliser(intitule).startswith("total"):
                if secteur_ouvert:
                    raise Illisible(f"Ligne {numero} : un secteur n'est pas fermé avant le total.")
                resultat.ecarts += _comparer(intitule, montants, resultat.lignes, flux)
                break
            for ligne in secteur_ouvert:
                ligne.secteur = intitule
            resultat.ecarts += _comparer(intitule, montants, secteur_ouvert, flux)
            secteur_ouvert = []
            continue
        if not bailleur or nature not in NATURES:
            raise Illisible(f"Ligne {numero} : bailleur ou type absent ou inconnu.")
        if not montants[0]:
            raise Illisible(f"Ligne {numero} : montant alloué absent.")
        ligne = Ligne(numero, intitule, bailleur.upper(), NATURES[nature], montants[0],
                      [(annee, genre, montant)
                       for (annee, genre), montant in zip(flux.values(), montants[1:], strict=True)])
        ligne.a_verifier = _doutes(ligne)
        resultat.lignes.append(ligne)
        secteur_ouvert.append(ligne)
    if secteur_ouvert:
        raise Illisible("Les dernières lignes n'ont pas de secteur : il manque leur sous-total.")
    if not resultat.lignes:
        raise Illisible("Le fichier ne contient aucune convention.")
    return resultat


def codes_domaines(noms, pris):
    """{secteur: code} : trois lettres, et un rang si elles sont prises."""
    codes, pris = {}, set(pris)
    for nom in noms:
        base = normaliser(nom).replace("_", "")[:3].upper()
        code, rang = base, 2
        while code in pris:
            code, rang = f"{base}{rang}", rang + 1
        codes[nom] = code
        pris.add(code)
    return codes
