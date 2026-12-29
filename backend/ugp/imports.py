"""Import de listes depuis un tableur (repris de compta `ImportPage` + `importConfig`, adapté à UGP).

Deux temps, comme la reprise de TOMOTO : `controler` lit et vérifie chaque ligne **sans rien écrire** ;
`importer` refait le même contrôle, puis écrit. **Une seule ligne refusée et rien n'est importé.**

Chaque ligne passe par le sérialiseur de la saisie (`DonSaisie`, `ProjetSaisie`, `DonateurSaisie`) puis
par les déclencheurs : un import ne contourne aucune règle, ni la RLS. Les dates s'écrivent `AAAA-MM-JJ`.
"""
import csv
import io
import unicodedata
import uuid
from datetime import date, datetime
from decimal import Decimal

from django.db import transaction
from openpyxl import Workbook, load_workbook

from .models import Domaine, Don, Donateur, Entite, Projet
from .vues.dons import TYPES_DONATEUR, DonateurSaisie, DonSaisie
from .vues.projets import EN_EXECUTION, ETAPES, ProjetSaisie

MAX_LIGNES = 2000

TYPES = {
    "donateurs": {
        "libelle": "Donateurs",
        "feuille": "Donateurs",
        "modele": "donateurs-modele.xlsx",
        "colonnes": [
            {"cle": "code", "libelle": "Code", "obligatoire": True, "exemple": "BM", "entetes": ["Code"]},
            {"cle": "nom", "libelle": "Nom", "obligatoire": True, "exemple": "Banque mondiale (fictive)",
             "entetes": ["Nom"]},
            {"cle": "type", "libelle": "Type", "obligatoire": True, "exemple": "multilateral",
             "valeurs": TYPES_DONATEUR, "entetes": ["Type"]},
            {"cle": "pays", "libelle": "Pays", "obligatoire": False, "exemple": "US", "entetes": ["Pays"]},
            {"cle": "contact", "libelle": "Contact", "obligatoire": False, "exemple": "", "entetes": ["Contact"]},
        ],
        "notice": "Type : " + ", ".join(TYPES_DONATEUR) + ". Pays : deux lettres (US, FR, DJ).",
    },
    "dons": {
        "libelle": "Dons",
        "feuille": "Dons",
        "modele": "dons-modele.xlsx",
        "colonnes": [
            {"cle": "code", "libelle": "Code", "obligatoire": True, "exemple": "DON-BM-SAN", "entetes": ["Code"]},
            {"cle": "intitule", "libelle": "Intitulé", "obligatoire": True, "exemple": "Appui à la santé",
             "entetes": ["Intitulé"]},
            {"cle": "donateur", "libelle": "Donateur", "obligatoire": True, "exemple": "BM",
             "entetes": ["Donateur", "Code donateur"]},
            {"cle": "devise", "libelle": "Devise", "obligatoire": True, "exemple": "USD", "entetes": ["Devise"]},
            {"cle": "montant_initial", "libelle": "Montant", "obligatoire": True, "exemple": "5000000",
             "entetes": ["Montant", "Montant initial"]},
            {"cle": "date_signature", "libelle": "Date de signature", "obligatoire": False, "exemple": "2024-01-15",
             "entetes": ["Date de signature", "Signature"]},
            {"cle": "date_debut", "libelle": "Début", "obligatoire": True, "exemple": "2024-01-01",
             "entetes": ["Début", "Date de début"]},
            {"cle": "date_fin", "libelle": "Fin", "obligatoire": True, "exemple": "2028-12-31",
             "entetes": ["Fin", "Date de fin"]},
            {"cle": "sans_dossier_motif", "libelle": "Motif sans dossier", "obligatoire": True,
             "exemple": "Don antérieur aux dossiers de financement",
             "entetes": ["Motif sans dossier", "Sans dossier"]},
        ],
        "notice": "Le donateur est désigné par son code. Un don importé est un brouillon : il s'active "
                  "ensuite par le chemin habituel (convention jointe). Un import ne crée pas de dossier de "
                  "financement : le motif dit pourquoi ce don n'en a pas.",
    },
    "projets": {
        "libelle": "Projets",
        "feuille": "Projets",
        "modele": "projets-modele.xlsx",
        "colonnes": [
            {"cle": "code", "libelle": "Code", "obligatoire": True, "exemple": "P-SAN-1", "entetes": ["Code"]},
            {"cle": "intitule", "libelle": "Intitulé", "obligatoire": True, "exemple": "Hôpitaux de district",
             "entetes": ["Intitulé"]},
            {"cle": "description", "libelle": "Description", "obligatoire": False, "exemple": "",
             "entetes": ["Description"]},
            {"cle": "entite", "libelle": "Entité", "obligatoire": True, "exemple": "SAN",
             "entetes": ["Entité", "Code entité"]},
            {"cle": "domaine", "libelle": "Domaine", "obligatoire": True, "exemple": "SAN",
             "entetes": ["Domaine", "Code domaine"]},
            {"cle": "responsable", "libelle": "Responsable", "obligatoire": True, "exemple": "Chef de projet",
             "entetes": ["Responsable"]},
            {"cle": "date_debut", "libelle": "Début", "obligatoire": True, "exemple": "2024-06-01",
             "entetes": ["Début", "Date de début"]},
            {"cle": "date_fin", "libelle": "Fin", "obligatoire": True, "exemple": "2028-06-30",
             "entetes": ["Fin", "Date de fin"]},
            {"cle": "etape", "libelle": "Étape", "obligatoire": False, "exemple": "execution", "valeurs": ETAPES,
             "entetes": ["Étape"]},
            {"cle": "reprise_motif", "libelle": "Motif si déjà en exécution", "obligatoire": False,
             "exemple": "Projet commencé en 2024", "entetes": ["Motif si déjà en exécution"]},
        ],
        "notice": "L'entité et le domaine sont désignés par leur code. Étape : " + ", ".join(ETAPES)
                  + " (par défaut : identification). À partir de « execution », le motif est exigé.",
    },
}


MODELES = {"donateurs": Donateur, "dons": Don, "projets": Projet}


class RefusLigne(Exception):
    """Un refus sur une ligne : le champ fautif et la phrase à afficher."""

    def __init__(self, champ, message):
        super().__init__(message)
        self.champ = champ
        self.message = message


def normaliser(texte):
    """« Date de début » → `date_de_debut` : sans accents, minuscules, tout le reste en souligné."""
    sans_accents = "".join(c for c in unicodedata.normalize("NFD", str(texte)) if unicodedata.category(c) != "Mn")
    return "".join(c if c.isalnum() else "_" for c in sans_accents.lower()).strip("_")


def _texte(valeur):
    """Une cellule → texte : une date reste `AAAA-MM-JJ`, un nombre n'a pas de point décimal inutile."""
    if valeur is None:
        return ""
    if isinstance(valeur, datetime):
        return valeur.date().isoformat()
    if isinstance(valeur, date):
        return valeur.isoformat()
    if isinstance(valeur, bool):
        return "oui" if valeur else "non"
    if isinstance(valeur, float):
        return format(Decimal(str(valeur)).normalize(), "f")
    return str(valeur).strip()


def _en_tetes(lignes):
    """Les en-têtes normalisés (le premier rang qui ne soit pas vide), puis les lignes qui suivent."""
    utiles = [(numero, cellules) for numero, cellules in lignes if any(cellules)]
    if not utiles:
        return set(), []
    _, tetes = utiles[0]
    index = {}
    for position, tete in enumerate(tetes):
        cle = normaliser(tete)
        if cle and cle not in index:
            index[cle] = position
    resultat = []
    for numero, cellules in utiles[1:]:
        resultat.append((numero, {cle: (cellules[i] if i < len(cellules) else "") for cle, i in index.items()}))
    return set(index), resultat


def _lire_csv(contenu):
    texte = contenu.decode("utf-8-sig", errors="replace")
    echantillon = texte[:4096]
    delimiteur = ";" if echantillon.count(";") > echantillon.count(",") else ","
    lecteur = csv.reader(io.StringIO(texte), delimiter=delimiteur)
    return _en_tetes([(numero, [cellule.strip() for cellule in ligne])
                      for numero, ligne in enumerate(lecteur, start=1)])


def _lire_xlsx(contenu):
    classeur = load_workbook(io.BytesIO(contenu), read_only=True, data_only=True)
    feuille = classeur.worksheets[0]
    lignes = [(numero, [_texte(valeur) for valeur in valeurs])
              for numero, valeurs in enumerate(feuille.iter_rows(values_only=True), start=1)]
    classeur.close()
    return _en_tetes(lignes)


def lire(contenu, nom_fichier):
    """Lit un `.xlsx` ou un `.csv` (séparateur `;` ou `,`). Rend (en-têtes normalisés, lignes).

    Lève `ValueError` si le fichier n'est pas un tableur lisible.
    """
    try:
        if nom_fichier.lower().endswith(".csv"):
            return _lire_csv(contenu)
        return _lire_xlsx(contenu)
    except Exception as erreur:  # archive abîmée, zip qui n'est pas un classeur, csv illisible…
        raise ValueError("Ce fichier n'est pas un tableur lisible.") from erreur



def modele(genre):
    """Le classeur à remplir : la feuille des colonnes avec un exemple, et la notice."""
    definition = TYPES[genre]
    classeur = Workbook()
    feuille = classeur.active
    feuille.title = definition["feuille"]
    feuille.append([colonne["libelle"] for colonne in definition["colonnes"]])
    feuille.append([colonne.get("exemple", "") for colonne in definition["colonnes"]])
    for rang, colonne in enumerate(definition["colonnes"]):
        feuille.column_dimensions[chr(ord("A") + rang)].width = max(14, len(colonne["libelle"]) + 6)
    notice = classeur.create_sheet("Notice")
    notice.append(["Import", definition["libelle"]])
    notice.append(["Notice", definition["notice"]])
    notice.append(["Exemple", "La deuxième ligne est un exemple : remplacez-la par vos lignes, ou supprimez-la."])
    notice.append([])
    notice.append(["Colonne", "Obligatoire", "Valeurs", "Exemple"])
    for colonne in definition["colonnes"]:
        notice.append([colonne["libelle"], "oui" if colonne["obligatoire"] else "non",
                       ", ".join(colonne.get("valeurs", [])), colonne.get("exemple", "")])
    flux = io.BytesIO()
    classeur.save(flux)
    return flux.getvalue()


def _champ(cellules, colonne):
    for entete in colonne["entetes"]:
        cle = normaliser(entete)
        if cle in cellules:
            return cellules[cle]
    return ""


def _colonnes_manquantes(genre, tetes):
    manquantes = []
    for colonne in TYPES[genre]["colonnes"]:
        if colonne["obligatoire"] and not any(normaliser(entete) in tetes for entete in colonne["entetes"]):
            manquantes.append(f"Colonne obligatoire absente : « {colonne['libelle']} ».")
    return manquantes


def _premier_motif(erreurs):
    """Le premier refus d'un sérialiseur : (champ, phrase)."""
    for champ, motifs in erreurs.items():
        while isinstance(motifs, dict | list) and motifs:
            motifs = next(iter(motifs.values())) if isinstance(motifs, dict) else motifs[0]
        return champ, str(motifs)
    return None, "Saisie refusée."



def _preparer(genre, cellules):
    """La ligne du tableur → le sérialiseur et ses données ; les codes sont résolus ici."""
    brut = {colonne["cle"]: _champ(cellules, colonne) for colonne in TYPES[genre]["colonnes"]}
    if genre == "donateurs":
        return DonateurSaisie, {"id": str(uuid.uuid4()), "code": brut["code"], "nom": brut["nom"],
                                "type": brut["type"], "pays": (brut["pays"] or "").upper() or None,
                                "contact": brut["contact"]}
    if genre == "dons":
        donateur = Donateur.objects.filter(code=brut["donateur"]).first()
        if donateur is None:
            raise RefusLigne("donateur", f"Donateur inconnu : « {brut['donateur']} ».")
        if not brut["sans_dossier_motif"].strip():
            raise RefusLigne("sans_dossier_motif", "Dites pourquoi ce don n'a pas de dossier de financement.")
        return DonSaisie, {"sans_dossier_motif": brut["sans_dossier_motif"],
                           "id": str(uuid.uuid4()), "code": brut["code"], "intitule": brut["intitule"],
                           "donateur_id": str(donateur.id), "devise": brut["devise"].upper(),
                           "montant_initial": brut["montant_initial"], "date_signature": brut["date_signature"] or None,
                           "date_debut": brut["date_debut"], "date_fin": brut["date_fin"]}
    entite = Entite.objects.filter(code=brut["entite"]).first()
    if entite is None:
        raise RefusLigne("entite", f"Entité inconnue : « {brut['entite']} ».")
    domaine = Domaine.objects.filter(code=brut["domaine"]).first()
    if domaine is None:
        raise RefusLigne("domaine", f"Domaine inconnu : « {brut['domaine']} ».")
    donnees = {"id": str(uuid.uuid4()), "code": brut["code"], "intitule": brut["intitule"],
               "description": brut["description"], "entite_id": str(entite.id), "domaine_id": str(domaine.id),
               "responsable": brut["responsable"], "date_debut": brut["date_debut"], "date_fin": brut["date_fin"]}
    if brut["etape"]:
        donnees["etape"] = brut["etape"]
    if brut["etape"] in EN_EXECUTION and not brut["reprise_motif"].strip():
        raise RefusLigne("reprise_motif", "Dites pourquoi ce projet arrive déjà en exécution.")
    donnees["reprise_motif"] = brut["reprise_motif"]
    return ProjetSaisie, donnees


def _controler(genre, lignes):
    """(lignes acceptées, refus). N'écrit rien."""
    acceptees, refus, vus = [], [], set()
    for numero, cellules in lignes:
        try:
            serie, donnees = _preparer(genre, cellules)
            saisie = serie(data=donnees)
            if not saisie.is_valid():
                champ, message = _premier_motif(saisie.errors)
                raise RefusLigne(champ, message)
            valide = saisie.validated_data
            if genre == "projets" and valide["date_fin"] < valide["date_debut"]:
                raise RefusLigne("date_fin", "La fin précède le début du projet.")
            code = valide["code"]
            if code in vus:
                raise RefusLigne("code", f"Le code « {code} » apparaît deux fois dans le fichier.")
            vus.add(code)
            if MODELES[genre].objects.filter(code=code).exists():
                raise RefusLigne("code", f"Le code « {code} » existe déjà.")
            acceptees.append((numero, valide))
        except RefusLigne as motif:
            refus.append({"ligne": numero, "champ": motif.champ, "message": motif.message})
    return acceptees, refus


def _lire_et_controler(genre, tetes, lignes):
    """Le rapport, et les lignes acceptées (vides si le fichier entier est refusé)."""
    manquantes = _colonnes_manquantes(genre, tetes)
    if manquantes:
        refus = [{"ligne": 1, "champ": None, "message": message} for message in manquantes]
        return [], {"lignes": len(lignes), "acceptees": 0, "refus": refus}
    if not lignes:
        return [], {"lignes": 0, "acceptees": 0,
                    "refus": [{"ligne": 1, "champ": None, "message": "Le fichier ne contient aucune ligne."}]}
    if len(lignes) > MAX_LIGNES:
        return [], {"lignes": len(lignes), "acceptees": 0,
                    "refus": [{"ligne": 1, "champ": None,
                               "message": f"Le fichier dépasse {MAX_LIGNES} lignes : découpez-le."}]}
    acceptees, refus = _controler(genre, lignes)
    return acceptees, {"lignes": len(lignes), "acceptees": len(acceptees), "refus": refus}


def controler(genre, tetes, lignes):
    """Le rapport du contrôle : lignes lues, acceptées, refus (ligne, champ, phrase). N'écrit rien."""
    return _lire_et_controler(genre, tetes, lignes)[1]


def _motif_database(erreur):
    cause = getattr(erreur, "__cause__", None)
    texte = getattr(getattr(cause, "diag", None), "message_primary", None)
    return texte if texte and texte.isupper() else "Enregistrement refusé."


def importer(genre, tetes, lignes, utilisateur):
    """Écrit les lignes acceptées ; rend le rapport. Un refus au contrôle ou à l'écriture : rien n'est écrit."""
    acceptees, rapport = _lire_et_controler(genre, tetes, lignes)
    if rapport["refus"]:
        return rapport
    for numero, valide in acceptees:
        try:
            with transaction.atomic():  # un point de reprise par ligne : un refus n'arrête pas le parcours
                champs = {"org_id": utilisateur.org_id, **valide}
                if genre != "donateurs":  # le donateur n'a pas de créateur : c'est un référentiel
                    champs["cree_par"] = utilisateur.pk
                MODELES[genre](**champs).save(force_insert=True)
        except Exception as erreur:  # noqa: BLE001 — l'appelant annule toute la transaction sur un refus
            rapport["refus"].append({"ligne": numero, "champ": None, "message": _motif_database(erreur)})
    return rapport

