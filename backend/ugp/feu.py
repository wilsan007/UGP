"""Le feu d'un projet : une seule fonction, des seuils nommés, toujours un mot avec la couleur (§7.5)."""
from dataclasses import dataclass
from datetime import date, timedelta

from .models import DonVue, Jalon, ProjetDon, Rapport

ROUGE, ORANGE, VERT = "rouge", "orange", "vert"
MOTS = {ROUGE: "Critique", ORANGE: "À surveiller", VERT: "Sous contrôle"}
RETARD_JALON_ROUGE_JOURS = 14
SEUIL_DEPENSE_ANORMAL = 100  # % dépensé au-delà duquel le projet est en rouge
SEUIL_DEPENSE_ALERTE = 30  # % dépensé à partir duquel l'écart avec l'avancement se surveille
SEUIL_ECART_DEPENSE_AVANCEMENT = 25  # points d'écart entre dépensé et avancement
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


def feu(projet, aujourdhui=None):
    """`projet` : une ligne de `v_projet` (la RLS a déjà borné ce qui est lisible). Rend couleur et raisons."""
    jour = aujourdhui or date.today()
    rouge, orange = [], []

    if projet.date_fin < jour and projet.statut == "actif":
        rouge.append(f"Date de fin dépassée le {projet.date_fin:%d/%m/%Y} et projet encore actif.")
    depense = projet.taux_financier
    if depense is not None and depense > SEUIL_DEPENSE_ANORMAL:
        rouge.append(f"Dépensé {depense} % du financement.")
    elif (depense is not None and depense >= SEUIL_DEPENSE_ALERTE
          and depense - projet.taux_physique >= SEUIL_ECART_DEPENSE_AVANCEMENT):
        orange.append(f"Dépensé {depense} % pour {projet.taux_physique} % d'avancement.")

    for jalon in Jalon.objects.filter(projet_id=projet.id, date_reelle__isnull=True, date_prevue__lt=jour):
        retard = (jour - jalon.date_prevue).days
        message = f"Jalon « {jalon.intitule} » en retard de {retard} jours."
        (rouge if retard > RETARD_JALON_ROUGE_JOURS else orange).append(message)

    fin, annee, trimestre = trimestre_attendu(jour)
    if fin >= projet.date_debut and not Rapport.objects.filter(
            projet_id=projet.id, statut="valide", annee=annee, trimestre=trimestre).exists():
        orange.append(f"Mise à jour du {trimestre}ᵉ trimestre {annee} manquante ou non validée.")

    conventions = DonVue.objects.filter(
        id__in=ProjetDon.objects.filter(projet_id=projet.id).values("don_id"), statut__in=["actif", "suspendu"])
    for convention in conventions:
        restant = (convention.date_fin_courante - jour).days
        if 0 <= restant < SEUIL_CONVENTION_JOURS:
            orange.append(f"Convention {convention.code} qui finit dans {restant} jours.")

    if rouge:
        return Feu(ROUGE, MOTS[ROUGE], tuple(rouge + orange))
    if orange:
        return Feu(ORANGE, MOTS[ORANGE], tuple(orange))
    return Feu(VERT, MOTS[VERT], ())
