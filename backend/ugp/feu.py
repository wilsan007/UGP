"""Le feu d'un projet : une seule fonction, des seuils nommés, toujours un mot avec la couleur (§7.5)."""
from collections import defaultdict
from dataclasses import dataclass
from datetime import date, timedelta

from .models import ActiviteVue, DonVue, Jalon, ProjetDon, Rapport

ROUGE, ORANGE, VERT = "rouge", "orange", "vert"
TERMINES = {"clos": "Clos", "annule": "Annulé"}  # plus rien à surveiller : le mot dit l'état du projet
MOTS = {ROUGE: "Critique", ORANGE: "À surveiller", VERT: "Sous contrôle"}
RETARD_JALON_ROUGE_JOURS = 14
SEUIL_DEPENSE_ANORMAL = 100  # % dépensé au-delà duquel le projet est en rouge
SEUIL_DEPENSE_ALERTE = 30  # % payé d'une activité à partir duquel l'écart avec son % réalisé se surveille
SEUIL_ECART_DEPENSE_REALISE = 25  # points d'écart entre le % payé et le % réalisé d'une même activité
ACTIVITES_CITEES = 3  # au-delà, l'alerte donne le nombre
SEUIL_CONVENTION_JOURS = 90  # jours avant la fin d'une convention
DELAI_RAPPORT_JOURS = 30  # jours laissés au ministère pour rendre la mise à jour trimestrielle


@dataclass(frozen=True)
class Feu:
    couleur: str
    mot: str
    raisons: tuple

    def en_json(self):
        return {"couleur": self.couleur, "mot": self.mot, "raisons": list(self.raisons)}


def trimestre_attendu(jour):
    """Le dernier trimestre écoulé, 30 jours après sa fin : (dernier jour, année, trimestre)."""
    dans_delai = jour - timedelta(days=DELAI_RAPPORT_JOURS)
    debut_trimestre = date(dans_delai.year, 3 * ((dans_delai.month - 1) // 3) + 1, 1)
    fin = debut_trimestre - timedelta(days=1)
    return fin, fin.year, (fin.month - 1) // 3 + 1


def paye_plus_que_realise(activite):
    """Ligne par ligne : une activité trop payée ne se cache pas derrière une autre qui l'est peu."""
    return (activite.taux_depense is not None and activite.taux_depense >= SEUIL_DEPENSE_ALERTE
            and activite.taux_depense - activite.realise >= SEUIL_ECART_DEPENSE_REALISE)


def charger(projets, aujourdhui=None, dons=None, rapports=None, allocations=None, activites=None):
    """Ce dont `feu` a besoin pour toute une liste de projets : une requête par table, pas par projet.

    `dons` : {don_id: DonVue} déjà lu ; `rapports`, `allocations`, `activites` : lignes déjà lues par le
    tableau de bord (`activites` : celles de `v_activite`, statut approuvé, triées par année et numéro).
    """
    jour = aujourdhui or date.today()
    identifiants = [projet.id for projet in projets]
    fin, annee, trimestre = trimestre_attendu(jour)
    jalons, conventions, trop_payees = defaultdict(list), defaultdict(list), defaultdict(list)
    if activites is None:
        activites = ActiviteVue.objects.filter(
            projet_id__in=identifiants, statut_ptba="approuve", paye__gt=0).order_by("annee", "numero")
    for activite in activites:
        if (activite.projet_id in identifiants and (activite.paye or 0) > 0
                and paye_plus_que_realise(activite)):
            trop_payees[activite.projet_id].append(activite)
    for jalon in Jalon.objects.filter(projet_id__in=identifiants, date_reelle__isnull=True,
                                      date_prevue__lt=jour):
        jalons[jalon.projet_id].append(jalon)
    if rapports is None:
        valides = set(Rapport.objects.filter(projet_id__in=identifiants, statut="valide", annee=annee,
                                             trimestre=trimestre).values_list("projet_id", flat=True))
    else:
        valides = {r.projet_id for r in rapports
                   if r.statut == "valide" and r.annee == annee and r.trimestre == trimestre}
    if allocations is None:
        allocations = list(ProjetDon.objects.filter(projet_id__in=identifiants))
    if dons is None:
        dons = {don.id: don for don in DonVue.objects.filter(
            id__in=[allocation.don_id for allocation in allocations], statut__in=["actif", "suspendu"])}
    for allocation in allocations:
        don = dons.get(allocation.don_id)
        if don is not None and don.statut in ("actif", "suspendu"):
            conventions[allocation.projet_id].append(don)
    return {"jour": jour, "fin": fin, "annee": annee, "trimestre": trimestre, "jalons": jalons,
            "rapports": valides, "conventions": conventions, "trop_payees": trop_payees, "allocations": allocations}


def _pourcent(valeur):
    return f"{valeur} %".replace(".", ",")


def feu(projet, aujourdhui=None, donnees=None):
    """`projet` : une ligne de `v_projet` (la RLS a déjà borné ce qui est lisible). Rend couleur et raisons."""
    if projet.statut in TERMINES:
        return Feu(VERT, TERMINES[projet.statut], ())
    donnees = donnees or charger([projet], aujourdhui)
    jour = donnees["jour"]
    rouge, orange = [], []

    if projet.date_fin < jour and projet.statut == "actif":
        rouge.append(f"Date de fin dépassée le {projet.date_fin:%d/%m/%Y} et projet encore actif.")
    depense = projet.taux_financier
    if depense is not None and depense > SEUIL_DEPENSE_ANORMAL:
        rouge.append(f"Dépensé {_pourcent(depense)} du financement.")
    trop_payees = donnees["trop_payees"].get(projet.id, ())
    for activite in trop_payees[:ACTIVITES_CITEES]:
        orange.append(f"Activité « {activite.intitule} » ({activite.annee}) payée à "
                      f"{_pourcent(activite.taux_depense)}, réalisée à {_pourcent(round(activite.realise, 1))}.")
    if len(trop_payees) > ACTIVITES_CITEES:
        orange.append(f"Autres activités payées plus que réalisées : {len(trop_payees) - ACTIVITES_CITEES}.")

    for jalon in donnees["jalons"].get(projet.id, ()):
        retard = (jour - jalon.date_prevue).days
        message = f"Jalon « {jalon.intitule} » en retard de {retard} jours."
        (rouge if retard > RETARD_JALON_ROUGE_JOURS else orange).append(message)

    if donnees["fin"] >= projet.date_debut and projet.id not in donnees["rapports"]:
        orange.append(f"Mise à jour du {donnees['trimestre']}ᵉ trimestre {donnees['annee']} "
                      f"manquante ou non validée.")

    for convention in donnees["conventions"].get(projet.id, ()):
        restant = (convention.date_fin_courante - jour).days
        if 0 <= restant < SEUIL_CONVENTION_JOURS:
            orange.append(f"Convention {convention.code} qui finit dans {restant} jours.")

    if rouge:
        return Feu(ROUGE, MOTS[ROUGE], tuple(rouge + orange))
    if orange:
        return Feu(ORANGE, MOTS[ORANGE], tuple(orange))
    return Feu(VERT, MOTS[VERT], ())
