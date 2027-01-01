"""Données FICTIVES de démonstration : 4 ministères, 6 dons, 8 projets, PTBA, rapports, décaissements.

Chaque écriture passe par les déclencheurs de la base : le contexte est donc ouvert avec le compte
qui a le droit de faire l'action (point focal qui prépare, décideur qui approuve, gestionnaire qui
paie). C'est le meilleur test d'intégration des règles du §7.

Refuse de tourner si `DEBUG` est faux ou si des dons existent déjà.
"""
import calendar
import hashlib
import secrets
import uuid
from datetime import date, timedelta
from decimal import ROUND_DOWN
from decimal import Decimal as D

from django.conf import settings
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction

from ugp import fichiers
from ugp.contexte import ouvrir
from ugp.dates import aujourdhui
from ugp.feu import trimestre_attendu
from ugp.models import (
    AvisBailleur,
    Besoin,
    Composante,
    CompteProjet,
    Decaissement,
    Document,
    Domaine,
    Don,
    Donateur,
    DonAvenant,
    DonObligation,
    Dossier,
    DossierEvenement,
    Entite,
    Jalon,
    Organisation,
    Projet,
    ProjetDon,
    ProjetMembre,
    Ptba,
    PtbaActivite,
    PtbaAvis,
    Rapport,
    RapportActivite,
    Signature,
    Tache,
    TacheEvenement,
    TauxChange,
    Utilisateur,
    Versement,
)
from ugp.ventilation import normaliser_parts, pas_de_devise, ventiler

from ...vues.projets import EN_EXECUTION

# Les dates ci-dessous racontent la situation au 30 septembre 2026. Au chargement, elles glissent toutes du
# même nombre de trimestres, jusqu'au dernier trimestre dont la mise à jour est due : la démonstration montre
# la même situation quel que soit le jour, et la liste de contrôle reste satisfaite.
REFERENCE = date(2026, 9, 30)

MINISTERES = [("SAN", "Ministère de la Santé"), ("EDU", "Ministère de l'Éducation"),
              ("ENV", "Ministère de l'Environnement"), ("AGR", "Ministère de l'Agriculture")]
DOMAINES = {"SAN": "Santé", "EDU": "Éducation", "ENV": "Eau et assainissement", "AGR": "Agriculture"}
BESOINS = {"SAN": 900_000_000, "EDU": 600_000_000, "ENV": 450_000_000, "AGR": 300_000_000}
DONATEURS = [("BM", "Banque mondiale (fictive)", "multilateral", "US"),
             ("UE", "Union européenne (fictive)", "bilateral", "BE"),
             ("FD", "Fondation Delta (fictive)", "fondation", "DJ"),
             ("ONG", "ONG Solidarité (fictive)", "ong", "DJ")]
# code, donateur, intitulé, devise, montant, date de signature (None = brouillon), début, fin
DONS = [
    ("DON-BM-SAN", "BM", "Appui à la santé de district", "USD", "5000000", "2024-01-15", "2024-01-01", "2028-12-31"),
    ("DON-UE-EAU", "UE", "Eau et assainissement", "EUR", "3000000", "2024-02-01", "2024-01-01", "2027-12-31"),
    ("DON-BM-EDU", "BM", "Appui à l'éducation de base", "USD", "2000000", "2025-01-10", "2025-01-01", "2029-12-31"),
    ("DON-FD-AGR", "FD", "Agriculture et irrigation", "DJF", "500000000", "2025-02-01", "2025-01-01", "2028-06-30"),
    ("DON-ONG-SAN", "ONG", "Santé maternelle", "USD", "200000", "2026-01-05", "2026-01-01", "2027-02-28"),
    ("DON-UE-PREP", "UE", "Préparation du programme éducation", "EUR", "800000", None, "2027-01-01", "2029-12-31"),
]
# code, nature, ministère, bailleur, intitulé, devise, montant, jours depuis le dernier événement, chez qui, parcours.
# Le parcours, dans l'ordre : F franchie, N non requise, R le bailleur renvoie à l'étude.
DOSSIERS = [
    ("FIN-SAN-01", "don", "SAN", "FD", "Laboratoires d'analyses", "USD", "900000", 3, "centrale", ""),
    ("FIN-EDU-01", "don", "EDU", "BM", "Manuels scolaires", "USD", "1500000", 5, "centrale", "F"),
    ("FIN-AGR-03", "don", "AGR", "UE", "Pistes rurales", "EUR", "1800000", 42, "ministere", "FF"),
    ("FIN-SAN-03", "pret", "SAN", "BM", "Hôpital régional", "USD", "7000000", 15, "bailleur", "FFF"),
    ("FIN-EAU-01", "don", "ENV", "UE", "Forages ruraux", "EUR", "2200000", 12, "bailleur", "FFFFRFRF"),
    ("FIN-EDU-03", "don", "EDU", "FD", "Cantines scolaires", "USD", "600000", 18, "bailleur", "FFFFF"),
    ("FIN-AGR-01", "pret", "AGR", "BM", "Périmètres irrigués", "USD", "6000000", 8, "centrale", "FFFFFF"),
    ("FIN-SAN-02", "don", "SAN", "UE", "Vaccination", "EUR", "750000", 5, "gouvernement", "FFFFFFF"),
    ("FIN-EDU-02", "pret", "EDU", "BM", "Lycées techniques", "USD", "9000000", 35, "parlement", "FFFFFFFF"),
    ("FIN-EAU-02", "pret", "ENV", "BM", "Station de dessalement", "USD", "12000000", 6, "presidence", "FFFFFFFFF"),
    ("FIN-SAN-04", "pret", "SAN", "BM", "Centres de santé", "USD", "4000000", 7, "centrale", "FFFFFFFFFF"),
    ("FIN-AGR-02", "don", "AGR", "FD", "Semences améliorées", "DJF", "80000000", 9, "bailleur", "FFFFFFFNNNN"),
    ("FIN-EAU-03", "pret", "ENV", "UE", "Réseau d'assainissement", "EUR", "5000000", 20, "centrale", "FFFFFFFFFFFF"),
]
PIECES_DOSSIER = {"requete": "requete", "approbation": "approbation", "signature": "convention",
                  "parlement": "texte_officiel", "avis_juridique": "avis_juridique",
                  "entree_vigueur": "entree_vigueur"}
# Jours laissés par le bailleur (fictif) : pour signer après son accord, pour entrer en vigueur après la signature.
LIMITES_DOSSIER = {"approbation": 540, "signature": 130}
# rattachement, tâche, document attendu, échéance (jours), parcours : E échange, R renvoi, F faite.
# Le dernier échange dit chez qui la tâche attend.
TACHES = [
    ("P-SAN-1", "Réception des équipements", "PV de réception signé", -12, "EE", "bailleur"),
    ("P-SAN-1", "Audit annuel des comptes", "Rapport d'audit signé", 25, "EF", "centrale"),
    ("P-SAN-1", "Recrutement du suivi-évaluation", "Contrat signé", 40, "", "ministere"),
    ("P-SAN-2", "Plan de formation des sages-femmes", "Plan validé", 10, "EFR", "ministere"),
    ("P-EAU-1", "Étude d'impact environnemental", "Étude approuvée", -5, "EFRF", "centrale"),
    ("P-EAU-1", "Avis d'appel d'offres des forages", "Avis publié", 15, "E", "centrale"),
    ("P-EDU-1", "Remise de dix écoles", "PV de remise", -3, "", "ministere"),
    ("FIN-EAU-01", "Réponse aux remarques du bailleur", "Lettre de réponse", 7, "E", "centrale"),
]
# Les mêmes, avec ce qu'elles bloquent en dernier (plan, §7.2 quater).
CONDITIONS = [
    ("FIN-AGR-02", "Unité de gestion créée", "Arrêté signé", 10, "EF", "centrale", "entree_vigueur"),
    ("FIN-AGR-02", "Manuel de procédures adopté", "Manuel approuvé", 15, "E", "bailleur", "entree_vigueur"),
    ("FIN-AGR-02", "Compte désigné ouvert", "Attestation de la banque", 40, "", "centrale", "premier_versement"),
    ("FIN-EAU-03", "Auditeur externe recruté", "Contrat signé", 28, "", "centrale", "engagement"),
    ("P-SAN-2", "Acte de création de l'unité de gestion", "Décret ou arrêté signé", 5, "EF", "ministere", "execution"),
    ("P-SAN-2", "Manuel de procédures", "Manuel approuvé", 20, "E", "bailleur", "execution"),
    ("P-EAU-2", "Acte de création de l'unité de gestion", "Décret ou arrêté signé", 5, "F", "ministere", "execution"),
]
MEMBRES = {
    "P-SAN-1": [("Coordonnatrice fictive", "coordonnateur"), ("Comptable fictif", "finances"),
                ("Président fictif", "comite_president")],
    "P-SAN-2": [("Coordonnateur fictif", "coordonnateur"), ("Présidente fictive", "comite_president")],
    "P-EAU-2": [("Coordonnatrice fictive", "coordonnateur"), ("Chargé de marchés fictif", "passation")],
}
AVIS_PTBA = {"P-SAN-1", "P-SAN-2"}  # l'accord exige l'avis du bailleur sur leur plan annuel
COMPTES_PROJET = {"P-SAN-1": "0417", "P-EAU-2": "8823"}  # P-SAN-2 n'en a pas encore : l'exécution lui est refusée
# Ce que la convention exige avant de payer : (règle, montant à partir duquel l'accord du bailleur est exigé)
ACCORDS = {"DON-BM-SAN": ("toujours", None), "DON-UE-EAU": ("seuil", "200000")}
# code don -> (numéro, date prévue, montant prévu, date reçue, montant reçu, référence)
VERSEMENTS = {
    "DON-BM-SAN": [(1, "2024-02-01", "2500000", "2024-02-05", "2500000", "BM-2024-01"),
                   (2, "2025-02-01", "1500000", "2025-02-03", "1500000", "BM-2025-01"),
                   (3, "2026-06-01", "1000000", None, None, "")],
    "DON-UE-EAU": [(1, "2024-03-01", "2000000", "2024-03-04", "2000000", "UE-2024-01"),
                   (2, "2026-09-01", "1000000", None, None, "")],
    "DON-BM-EDU": [(1, "2025-02-01", "1200000", "2025-02-06", "1200000", "BM-2025-02")],
    "DON-FD-AGR": [(1, "2025-03-01", "350000000", "2025-03-03", "350000000", "FD-2025-01")],
    "DON-ONG-SAN": [(1, "2026-01-10", "180000", "2026-01-12", "180000", "ONG-2026-01")],
}
OBLIGATIONS = [
    ("DON-BM-SAN", "Rapport semestriel d'exécution", "2026-07-31", None),  # échue : alerte
    ("DON-UE-EAU", "Audit annuel des comptes", "2027-01-15", None),
    ("DON-FD-AGR", "Rapport annuel d'activité", "2026-03-31", "2026-03-20"),
]
JALONS = [
    ("P-SAN-1", "Recrutement du personnel", "passation", "2026-06-30", "2026-07-15"),
    ("P-SAN-1", "Livraison des équipements", "execution", "2026-11-30", None),
    ("P-SAN-1", "Mise en service", "reception", "2027-06-30", None),
    ("P-EAU-1", "Étude d'exécution", "passation", "2026-09-30", "2026-10-05"),
    ("P-EAU-1", "Travaux de forage", "execution", "2027-03-31", None),
    ("P-EDU-1", "Sélection des écoles", "identification", "2026-10-31", "2026-11-10"),
    ("P-AGR-2", "Convention avec les coopératives", "financement", "2026-12-31", None),
]
# code, entité, domaine, intitulé, don, allocation, début, fin, étape
PROJETS = [
    ("P-SAN-1", "SAN", "SAN", "Hôpitaux de district", "DON-BM-SAN", "3000000",
     "2024-06-01", "2028-06-30", "execution"),
    ("P-SAN-2", "SAN", "SAN", "Santé maternelle et infantile", "DON-ONG-SAN", "200000",
     "2026-02-01", "2027-02-28", "passation"),
    ("P-EAU-1", "ENV", "ENV", "Adduction d'eau rurale", "DON-UE-EAU", "2500000",
     "2024-09-01", "2027-06-30", "execution"),
    ("P-EAU-2", "ENV", "ENV", "Assainissement scolaire", "DON-UE-EAU", "500000",
     "2026-03-01", "2027-09-30", "passation"),
    ("P-EDU-1", "EDU", "EDU", "Écoles primaires", "DON-BM-EDU", "1500000",
     "2025-04-01", "2029-03-31", "execution"),
    ("P-EDU-2", "EDU", "EDU", "Formation des enseignants", "DON-BM-EDU", "500000",
     "2025-09-01", "2029-03-31", "execution"),
    ("P-AGR-1", "AGR", "AGR", "Irrigation de la plaine", "DON-FD-AGR", "400000000",
     "2025-05-01", "2029-03-31", "execution"),
    ("P-AGR-2", "AGR", "AGR", "Appui aux coopératives", "DON-FD-AGR", "100000000",
     "2026-01-01", "2029-03-31", "identification"),
]
# La part du don se découpe en composantes ; chaque PTBA annuel s'en déduit, activité par activité.
COMPOSANTES = ["Infrastructures et équipements", "Renforcement des capacités", "Gestion, suivi et communication"]
# (intitulé, composante, trimestre de début, trimestre de fin, part du budget de l'année, importance, quantité et
# unité prévues ou rien : l'activité se mesure alors en pourcentage).
# Part du budget et importance ne se suivent pas : former pèse dans l'avancement et coûte peu.
ACTIVITES = [
    ("Études, passation et mobilisation", 0, 1, 2, 10, 1, (5, "dossiers")),
    ("Travaux et équipements", 0, 1, 4, 55, 3, (20, "ouvrages")),
    ("Formation et renforcement des capacités", 1, 2, 3, 15, 2, (40, "agents formés")),
    ("Suivi, évaluation et audit", 2, 2, 4, 12, 1, None),
    ("Communication et redevabilité", 2, 3, 4, 8, 1, None),
]
# Pour chaque activité : (% réalisé, % de son budget payé). Les deux sont indépendants, comme sur un vrai
# projet ; l'avancement et la dépense du projet s'en CALCULENT, ils ne sont écrits nulle part.
ANNEES_PASSEES = [(100, 95), (100, 88), (90, 70), (100, 100), (100, 60)]
ANNEE_SUIVIE = {
    "P-SAN-1": [(100, 90), (40, 70), (60, 30), (50, 35), (20, 10)],
    "P-SAN-2": [(100, 100), (0, 100), (20, 10), (20, 15), (0, 0)],  # équipements payés, pas livrés : alerte
    "P-EAU-1": [(100, 85), (70, 45), (50, 40), (60, 50), (30, 0)],
    "P-EAU-2": [(100, 70), (5, 0), (80, 40), (40, 30), (50, 50)],  # avance beaucoup, dépense peu
    "P-EDU-1": [(100, 95), (55, 60), (100, 75), (50, 40), (40, 20)],
    "P-EDU-2": [(100, 60), (10, 0), (75, 65), (50, 25), (0, 0)],
    "P-AGR-1": [(100, 100), (30, 50), (25, 10), (40, 40), (10, 0)],
    "P-AGR-2": [(60, 50), (0, 0), (40, 15), (20, 0), (0, 0)],
}
AVANT_LA_FIN = [90, 45, 40, 30, 20]  # jours entre le paiement de chaque activité et la fin du trimestre suivi
# Demandes encore en chemin : projet, activité (n°), % du budget de l'activité, jours avant la fin, état atteint.
# « direct » : le bailleur a payé lui-même le bénéficiaire.
EN_CHEMIN = [
    ("P-SAN-1", 2, 5, 30, "signe"),
    ("P-SAN-1", 2, 3, 12, "en_signature"),
    ("P-SAN-1", 2, 2, 5, "brouillon"),
    ("P-AGR-2", 1, 20, 3, "signe"),
    ("P-EAU-1", 2, 4, 20, "direct"),
]
# Pièces d'un projet, une par famille : projet, type, nom, qui la dépose
PIECES_PROJET = [
    ("P-SAN-1", "convention_partenaire", "convention-ordre-des-medecins.pdf", "resp"),
    ("P-SAN-1", "ptba", "ptba-signe.pdf", "focal"),
    ("P-SAN-1", "tdr", "tdr-controle-des-travaux.pdf", "focal"),
    ("P-SAN-1", "dao", "dao-equipements-medicaux.pdf", "focal"),
    ("P-SAN-1", "rapport", "rapport-de-visite.pdf", "focal"),
    ("P-EAU-1", "convention_partenaire", "convention-comites-de-l-eau.pdf", "resp"),
    ("P-EAU-1", "tdr", "tdr-etude-hydrogeologique.pdf", "focal"),
    ("P-EAU-1", "dao", "dao-forages.pdf", "focal"),
    ("P-EDU-1", "ptba", "ptba-signe.pdf", "focal"),
]


PDF = b"%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n" \
      b"2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n" \
      b"3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]>>endobj\n" \
      b"trailer<</Root 1 0 R>>\n%%EOF\n"


def ajouter_mois(jour, mois):
    rang = jour.year * 12 + jour.month - 1 + mois
    annee, mois = rang // 12, rang % 12 + 1
    return date(annee, mois, min(jour.day, calendar.monthrange(annee, mois)[1]))


def mois_actifs(projet, annee):
    """Les mois du projet dans cette année : une année entamée en juin ne reçoit pas un budget entier."""
    debut, fin = max(projet.date_debut, date(annee, 1, 1)), min(projet.date_fin, date(annee, 12, 31))
    return max(1, fin.month - debut.month + 1) if debut <= fin else 1


class Command(BaseCommand):
    help = "Charge un jeu de données fictives pour la démonstration (refuse si DEBUG est faux)."

    def handle(self, *args, **options):
        if not settings.DEBUG:
            raise CommandError("Refusé : DEBUG est faux. Ces données ne vont pas en production.")
        if not Organisation.objects.exists():
            raise CommandError("Lancez d'abord `amorcer` : il n'y a encore aucune organisation.")
        if Organisation.objects.count() > 1:
            raise CommandError("Plusieurs organisations : la démonstration veut une base qui en a une seule.")
        if Don.objects.exists():
            raise CommandError("Des dons existent déjà : les données de démonstration ne se rejouent pas.")
        self.aujourdhui = aujourdhui()
        self.annee_courante = self.aujourdhui.year
        self.fin, self.annee, self.trimestre = trimestre_attendu(aujourdhui())
        self.mois = 12 * (self.fin.year - REFERENCE.year) + self.fin.month - REFERENCE.month
        mdp = secrets.token_urlsafe(12)
        with transaction.atomic():
            self._creer(mdp)
        self.stdout.write(self.style.SUCCESS("Données de démonstration chargées."))
        self.stdout.write("Comptes : gestion@demo.dj, decideur@demo.dj, focal.san@demo.dj, resp.san@demo.dj, …")
        self.stdout.write(f"Mot de passe (affiché une seule fois) : {mdp}")

    def jour(self, texte):
        """Une date de l'histoire, décalée jusqu'à aujourd'hui ; `None` reste `None`."""
        return ajouter_mois(date.fromisoformat(texte), self.mois) if texte else None

    def comme(self, courriel):
        """Ouvre le contexte de ce compte : la base relit son rôle et son entité (§6.2)."""
        ouvrir(self.comptes[courriel].pk, "")

    def _creer(self, mdp):
        admin = Utilisateur.objects.filter(role="administrateur").first()
        if admin is None:
            raise CommandError("Lancez d'abord `amorcer` : il n'y a aucun administrateur.")
        self.org = Organisation.objects.get(pk=admin.org_id)
        ouvrir(admin.pk, "")
        self.comptes = {}
        self.entites = {e.code: e for e in Entite.objects.filter(org_id=self.org.id)}
        self._comptes(self.entites["ADM"], mdp)
        self._referentiels()
        self._dossiers()
        self._dons_et_projets()
        self._ptba_et_rapports()
        self._decaissements()
        self._taches()
        self._documents()
        self._projet_clos()

    def _comptes(self, centrale, mdp):
        for code, nom in MINISTERES:
            if code not in self.entites:
                self.entites[code] = Entite.objects.create(
                    org_id=self.org.id, code=code, nom=nom, type="ministere")
        a_creer = [("gestion@demo.dj", "Gestionnaire démo", "Gestionnaire", "ADM", "gestionnaire"),
                   ("decideur@demo.dj", "Décideur démo", "Directeur général", "ADM", "decideur"),
                   ("resp.centrale@demo.dj", "Responsable centrale", "Responsable de projets", "ADM",
                    "responsable_entite")]
        for code, _ in MINISTERES:
            c = code.lower()
            a_creer += [(f"focal.{c}@demo.dj", f"Point focal {code}", "Chargé de suivi", code, "point_focal"),
                        (f"resp.{c}@demo.dj", f"Responsable {code}", "Directeur ministériel", code,
                         "responsable_entite")]
        for courriel, nom, fonction, code_entite, role in a_creer:
            u = Utilisateur(id=uuid.uuid4(), courriel=courriel, nom_complet=nom, fonction=fonction,
                            org_id=self.org.id, entite_id=self.entites[code_entite].id, role=role,
                            doit_changer_mdp=False)
            u.set_password(mdp)
            u.save(force_insert=True)
            self.comptes[courriel] = u

    def _referentiels(self):
        self.domaines = {code: Domaine.objects.create(org_id=self.org.id, code=code, nom=nom)
                         for code, nom in DOMAINES.items()}
        for code, montant in BESOINS.items():
            Besoin.objects.create(org_id=self.org.id, domaine_id=self.domaines[code].id,
                                  entite_id=self.entites[code].id,
                                  annee_debut=self.annee_courante, annee_fin=self.annee_courante + 2,
                                  intitule=f"Plan {DOMAINES[code].lower()}", source="Fictif", montant=D(montant))
        for devise, taux in (("USD", "177.721"), ("EUR", "193.5")):
            TauxChange.objects.create(org_id=self.org.id, devise=devise, date_taux=date(2020, 1, 1),
                                      taux=D(taux), source="Fictif")
        self.donateurs = {code: Donateur.objects.create(org_id=self.org.id, code=code, nom=nom, type=genre,
                                                        pays=pays)
                          for code, nom, genre, pays in DONATEURS}

    def _dossiers(self):
        """Un dossier à chaque étape, un prêt en vigueur, un dossier renvoyé deux fois par le bailleur."""
        gestion = self.comptes["gestion@demo.dj"]
        self.comme("gestion@demo.dj")
        for code, nature, entite, bailleur, intitule, devise, montant, jours, chez, parcours in DOSSIERS:
            dernier = self.aujourdhui - timedelta(days=jours)
            d = Dossier(id=uuid.uuid4(), org_id=self.org.id, entite_id=self.entites[entite].id, code=code,
                        intitule=intitule, nature=nature, donateur_id=self.donateurs[bailleur].id, devise=devise,
                        montant_demande=D(montant), depuis=dernier, cree_par=gestion.pk)
            d.save(force_insert=True)
            for rang, pas in enumerate(parcours, start=1):
                d.refresh_from_db()
                fin = rang == len(parcours)
                etape, note = d.etape, ""
                genre = {"F": "franchie", "N": "non_requise", "R": "retour"}[pas]
                if pas == "N":
                    note = "Don sous le seuil soumis à ratification (fictif)."
                elif pas == "R":
                    etape, note = "evaluation", "Le bailleur demande de revoir l'étude (fictif)."
                piece = None
                if pas == "F" and etape in PIECES_DOSSIER:
                    nom = f"{etape}-{code}.pdf"
                    piece = Document.objects.create(
                        org_id=self.org.id, dossier_id=d.id, type=PIECES_DOSSIER[etape], nom=nom,
                        mime="application/pdf", taille=12_000, sha256=hashlib.sha256(nom.encode()).hexdigest(),
                        depose_par=gestion.pk).id
                convention = {}
                if pas == "F" and etape == "signature":
                    convention = {"montant": D(montant), "devise": devise,
                                  "date_debut": self.aujourdhui, "date_fin": ajouter_mois(self.aujourdhui, 48)}
                quand = dernier - timedelta(days=25 * (len(parcours) - rang))
                if pas == "F" and etape in LIMITES_DOSSIER:
                    convention["date_limite"] = quand + timedelta(days=LIMITES_DOSSIER[etape])
                DossierEvenement.objects.create(
                    org_id=self.org.id, entite_id=d.entite_id, dossier_id=d.id, genre=genre, etape=etape,
                    chez=chez if fin else "bailleur", note=note, document_id=piece, par=gestion.pk,
                    date_evenement=quand, **convention)

    def _dons_et_projets(self):
        gestion = self.comptes["gestion@demo.dj"]
        self.comme("gestion@demo.dj")
        self.dons = {}
        for code, donateur, intitule, devise, montant, signature, debut, fin in DONS:
            regle, seuil = ACCORDS.get(code, ("jamais", None))
            d = Don(id=uuid.uuid4(), org_id=self.org.id, code=code, intitule=intitule,
                    donateur_id=self.donateurs[donateur].id, devise=devise, montant_initial=D(montant),
                    date_signature=self.jour(signature),
                    date_debut=self.jour(debut), date_fin=self.jour(fin), cree_par=gestion.pk,
                    sans_dossier_motif="Don antérieur aux dossiers de financement",
                    accord_bailleur=regle, accord_seuil=seuil and D(seuil))
            d.save(force_insert=True)
            if signature:  # un don signé s'active ; le brouillon reste brouillon
                d.statut = "actif"
                d.save(update_fields=["statut"])
            self.dons[code] = d
        for code, lignes in VERSEMENTS.items():
            for numero, prevue, prevu, recue, recu, reference in lignes:
                Versement.objects.create(org_id=self.org.id, don_id=self.dons[code].id, numero=numero,
                                         date_prevue=self.jour(prevue), montant_prevu=D(prevu),
                                         date_recue=self.jour(recue),
                                         montant_recu=D(recu) if recu else None, reference=reference)
        a = self.dons["DON-FD-AGR"]
        DonAvenant.objects.create(org_id=self.org.id, don_id=a.id, numero=1, date_avenant=self.jour("2025-06-01"),
                                  montant=D("600000000"), date_fin=self.jour("2029-06-30"),
                                  motif="Prolongation et revalorisation", cree_par=gestion.pk)
        for code, intitule, echeance, remplie in OBLIGATIONS:
            DonObligation.objects.create(org_id=self.org.id, don_id=self.dons[code].id, intitule=intitule,
                                         echeance=self.jour(echeance),
                                         remplie_le=self.jour(remplie))
        self.projets = {}
        for code, entite, domaine, intitule, don, allocation, debut, fin, etape in PROJETS:
            p = Projet.objects.create(org_id=self.org.id, entite_id=self.entites[entite].id, code=code,
                                      intitule=intitule, domaine_id=self.domaines[domaine].id,
                                      responsable="Chef de projet", date_debut=self.jour(debut),
                                      date_fin=self.jour(fin), etape=etape, cree_par=gestion.pk,
                                      reprise_motif="Projet antérieur au suivi de la mise en place (fictif)"
                                      if etape in EN_EXECUTION else "")
            for nom, fonction in MEMBRES.get(code, []):
                ProjetMembre.objects.create(org_id=self.org.id, entite_id=p.entite_id, projet_id=p.id, nom=nom,
                                            fonction=fonction, date_debut=p.date_debut, cree_par=gestion.pk)
            if code in COMPTES_PROJET:
                CompteProjet.objects.create(org_id=self.org.id, entite_id=p.entite_id, projet_id=p.id,
                                            intitule=f"Compte désigné {code}", banque="Banque fictive",
                                            devise=self.dons[don].devise, numero_fin=COMPTES_PROJET[code],
                                            ouvert_le=p.date_debut, cree_par=gestion.pk)
            self.projets[code] = (p, entite, D(allocation), don)
            ProjetDon.objects.create(org_id=self.org.id, entite_id=p.entite_id, projet_id=p.id,
                                     don_id=self.dons[don].id, montant_alloue=D(allocation),
                                     avis_ptba=code in AVIS_PTBA)
        for code, intitule, etape, prevue, reelle in JALONS:
            p = self.projets[code][0]
            Jalon.objects.create(org_id=self.org.id, entite_id=p.entite_id, projet_id=p.id, intitule=intitule,
                                 etape=etape, date_prevue=self.jour(prevue),
                                 date_reelle=self.jour(reelle))

    def _ptba_et_rapports(self):
        """Un PTBA par année du projet, chacun avec cinq activités réparties sur les trimestres.

        L'allocation est ventilée sur les années selon leurs mois d'activité, puis chaque année sur ses activités
        (`ventiler`, repris de TOMOTO) : la somme des PTBA d'un projet redonne exactement son allocation,
        au pas de la devise, et les composantes sont la somme de leurs activités. Le passé et l'année en
        cours sont approuvés, les années à venir restent en brouillon : elles ne comptent pas encore.
        Préparés par le ministère, approuvés par le décideur (séparation des tâches)."""
        self.ptbas, a_approuver, rapports = {}, [], []
        parts_activites = list(enumerate(normaliser_parts([a[4] for a in ACTIVITES])))
        for code, (p, entite, allocation, don) in self.projets.items():
            pas = pas_de_devise(0 if self.dons[don].devise == "DJF" else 2)
            annees = list(range(p.date_debut.year, p.date_fin.year + 1))
            if self.annee not in annees:  # la démo reste chargeable même après la fin du projet
                annees = sorted([*annees, self.annee])
            parts_annees = normaliser_parts([mois_actifs(p, annee) for annee in annees])
            budgets = ventiler(allocation, list(zip(annees, parts_annees, strict=True)), porteur=self.annee, pas=pas)
            plans = {annee: [m for _, m in ventiler(budget, parts_activites, porteur=1, pas=pas)]
                     for annee, budget in budgets}
            self.comme("gestion@demo.dj")
            composantes = []
            for rang, intitule in enumerate(COMPOSANTES):
                composantes.append(Composante.objects.create(
                    org_id=self.org.id, entite_id=p.entite_id, projet_id=p.id, don_id=self.dons[don].id,
                    numero=rang + 1, intitule=intitule,
                    montant=sum(plan[i] for plan in plans.values() for i, a in enumerate(ACTIVITES) if a[1] == rang)))
            focal = f"focal.{entite.lower()}@demo.dj"
            self.comme(focal)
            for annee in annees:
                ptba = Ptba(id=uuid.uuid4(), org_id=self.org.id, entite_id=p.entite_id, projet_id=p.id,
                            annee=annee, cree_par=self.comptes[focal].pk)
                ptba.save(force_insert=True)
                for numero, ((intitule, rang, debut, fin, _part, importance, prevu), budget) in enumerate(
                        zip(ACTIVITES, plans[annee], strict=True), start=1):
                    PtbaActivite.objects.create(org_id=self.org.id, entite_id=p.entite_id, projet_id=p.id,
                                                ptba_id=ptba.id, numero=numero, intitule=intitule,
                                                responsable="Chef de projet", don_id=self.dons[don].id,
                                                trimestre_debut=debut, trimestre_fin=fin, budget=budget,
                                                importance=importance, composante_id=composantes[rang].id,
                                                quantite=prevu and prevu[0], unite=prevu and prevu[1])
                # le passé et l'année en cours sont approuvés ; un plan de l'an prochain attend le bailleur
                if annee <= self.annee_courante or (code == "P-SAN-1" and annee == self.annee_courante + 1):
                    ptba.statut = "soumis"
                    ptba.save(update_fields=["statut"])
                    if annee <= self.annee_courante:
                        a_approuver.append(ptba)
                    if any(fonction == "comite_president" for _, fonction in MEMBRES.get(code, [])):
                        self._avis(ptba, focal, "Procès-verbal du comité")
                self.ptbas[code, annee] = ptba
        self.comme("gestion@demo.dj")
        for (code, annee), ptba in self.ptbas.items():
            if code in AVIS_PTBA and annee <= self.annee_courante:
                self._avis(ptba, "gestion@demo.dj", "Avis de non-objection", self.dons[self.projets[code][3]].id)
        self.comme("decideur@demo.dj")
        for ptba in a_approuver:
            ptba.statut = "approuve"
            ptba.save(update_fields=["statut"])
        # Une mise à jour en fin de chaque année passée, puis celle du trimestre écoulé. Elle ne donne que le
        # % de chaque activité : la base en calcule l'avancement global, et n'en tient compte qu'une fois validée.
        for (code, annee), ptba in self.ptbas.items():
            if annee > self.annee:
                continue
            p, entite, *_ = self.projets[code]
            focal = f"focal.{entite.lower()}@demo.dj"
            self.comme(focal)
            r = Rapport(id=uuid.uuid4(), org_id=self.org.id, entite_id=p.entite_id, projet_id=p.id,
                        annee=annee, trimestre=self.trimestre if annee == self.annee else 4,
                        realisations="Travaux et formations du trimestre réalisés.",
                        difficultes="Retards d'approvisionnement.", cree_par=self.comptes[focal].pk)
            r.save(force_insert=True)
            for a, (realise, _paye) in zip(PtbaActivite.objects.filter(ptba_id=ptba.id).order_by("numero"),
                                           self._execution(code, annee), strict=True):
                RapportActivite.objects.create(org_id=self.org.id, entite_id=p.entite_id, projet_id=p.id,
                                               rapport_id=r.id, cle_activite=a.cle, realise=D(realise),
                                               quantite=a.quantite and a.quantite * realise / 100)
            r.statut = "soumis"
            r.save(update_fields=["statut"])
            rapports.append(r)
        self.comme("gestion@demo.dj")
        for r in sorted(rapports, key=lambda r: r.annee):
            r.statut = "valide"
            r.save(update_fields=["statut"])

    def _avis(self, ptba, courriel, piece, don_id=None):
        """L'avis favorable du comité, ou du bailleur de ce don, avec son document."""
        contenu, id = f"%PDF-1.4\n% {piece} {ptba.annee} (fictif)\n%%EOF\n".encode(), uuid.uuid4()
        fichiers.ecrire(id, contenu)
        rattache = {"org_id": self.org.id, "entite_id": ptba.entite_id, "projet_id": ptba.projet_id, "ptba_id": ptba.id}
        Document.objects.create(id=id, **rattache, type="ptba", nom=f"{piece} {ptba.annee}.pdf", mime="application/pdf",
                                taille=len(contenu), sha256=fichiers.empreinte(contenu),
                                depose_par=self.comptes[courriel].pk)
        PtbaAvis.objects.create(**rattache, don_id=don_id, avis="favorable", document_id=id,
                                par=self.comptes[courriel].pk, rendu_le=min(self.aujourdhui, date(ptba.annee, 1, 15)))

    def _execution(self, code, annee):
        return ANNEE_SUIVIE[code] if annee == self.annee else ANNEES_PASSEES

    def _demandes(self):
        """(projet, année, n° d'activité, % du budget, date, état) : les paiements, puis ce qui est en chemin."""
        for code, annee in sorted(self.ptbas, key=lambda cle: (cle[1], cle[0])):
            if annee > self.annee:
                continue
            for numero, ((_realise, part), avant) in enumerate(
                    zip(self._execution(code, annee), AVANT_LA_FIN, strict=True), start=1):
                jour = (self.fin - timedelta(days=avant) if annee == self.annee
                        else max(date(annee, 11, 15), self.projets[code][0].date_debut))
                if part:
                    yield code, annee, numero, part, jour, "paye"
        for code, numero, part, avant, etat in EN_CHEMIN:
            yield code, self.annee, numero, part, self.fin - timedelta(days=avant), etat

    def _taches(self):
        """Des tâches à tous les états. Le document déposé est un vrai petit PDF : il se télécharge."""
        for code, intitule, piece, jours, parcours, chez, condition in [*((*t, None) for t in TACHES), *CONDITIONS]:
            projet = self.projets[code][0] if code in self.projets else None
            dossier = None if projet else Dossier.objects.get(code=code)
            saisie = f"focal.{self.projets[code][1].lower()}@demo.dj" if projet else "gestion@demo.dj"
            self.comme(saisie)
            entite_id = (projet or dossier).entite_id
            t = Tache.objects.create(
                org_id=self.org.id, entite_id=entite_id, projet_id=projet and projet.id,
                dossier_id=dossier and dossier.id, intitule=intitule, piece_attendue=piece, condition=condition,
                responsable="Chef de projet",
                echeance=self.aujourdhui + timedelta(days=jours), cree_par=self.comptes[saisie].pk)
            for rang, pas in enumerate(parcours, start=1):
                auteur = "gestion@demo.dj" if pas == "R" else saisie
                self.comme(auteur)
                preuve = None
                if pas == "F":
                    preuve = uuid.uuid4()
                    fichiers.ecrire(preuve, PDF)
                    Document.objects.create(
                        id=preuve, org_id=self.org.id, entite_id=projet and entite_id, projet_id=projet and projet.id,
                        dossier_id=dossier and dossier.id, tache_id=t.id, type="preuve", nom=f"{piece} {rang}.pdf",
                        mime="application/pdf", taille=len(PDF), sha256=fichiers.empreinte(PDF),
                        depose_par=self.comptes[auteur].pk)
                TacheEvenement.objects.create(
                    org_id=self.org.id, entite_id=entite_id, tache_id=t.id, document_id=preuve,
                    par=self.comptes[auteur].pk, chez=chez if rang == len(parcours) else "bailleur",
                    genre={"E": "echange", "F": "faite", "R": "renvoyee"}[pas],
                    note={"E": "Envoyé pour avis (fictif).", "F": "", "R": "Il manque la signature (fictif)."}[pas])

    def _decaissements(self):
        """Chaque demande : pièce jointe, contrôle, circuit copié, signatures dans l'ordre, paiement."""
        for i, (code, annee, numero_activite, part, voulu, etat) in enumerate(self._demandes(), start=1):
            # La date d'opération reste dans l'année du PTBA : le contrôle ACTIVITE_PTBA l'exige,
            # et « 90 jours avant la fin du trimestre » peut tomber sur l'année précédente.
            jour = max(voulu, date(annee, 1, 1))
            p, entite, *_ = self.projets[code]
            c = entite.lower()
            focal = f"focal.{c}@demo.dj"
            self.comme(focal)
            activite = PtbaActivite.objects.get(ptba_id=self.ptbas[code, annee].id, numero=numero_activite)
            d = Decaissement(id=uuid.uuid4(), org_id=self.org.id, entite_id=p.entite_id, projet_id=p.id,
                             don_id=activite.don_id, activite_id=activite.id,
                             objet=f"Paiement {i} — {activite.intitule}", beneficiaire="Fournisseur fictif",
                             montant=(activite.budget * part / 100).quantize(D(1), rounding=ROUND_DOWN),
                             date_operation=jour, paiement_direct=etat == "direct",
                             cree_par=self.comptes[focal].pk)
            d.save(force_insert=True)
            d.refresh_from_db()  # `numero` est donné par le déclencheur
            Document.objects.create(org_id=self.org.id, entite_id=p.entite_id, projet_id=p.id,
                                    decaissement_id=d.id, type="facture",
                                    nom=f"facture-{d.numero}.pdf", mime="application/pdf", taille=12_000,
                                    sha256=hashlib.sha256(d.numero.encode()).hexdigest(),
                                    depose_par=self.comptes[focal].pk)
            if etat == "brouillon":
                continue
            d.statut = "en_signature"
            d.save(update_fields=["statut"])
            d.refresh_from_db()  # `empreinte` est posée à la soumission
            for rang, courriel in enumerate([f"resp.{c}@demo.dj", "gestion@demo.dj", "decideur@demo.dj"], start=1):
                if etat == "en_signature" and rang > 1:
                    break
                if rang == 2:
                    self._accord(d, jour)
                self.comme(courriel)
                u = self.comptes[courriel]
                Signature.objects.create(org_id=self.org.id, entite_id=p.entite_id, projet_id=p.id,
                                         decaissement_id=d.id, rang=rang, utilisateur_id=u.pk, nom=u.nom_complet,
                                         fonction=u.fonction, approuve=True, conforme_ptba=True,
                                         conforme_convention=True, empreinte=d.empreinte,
                                         adresse_ip="127.0.0.1")
            if etat == "en_signature":  # le ministère a signé ; le bailleur n'a pas encore répondu
                self._accord(d, jour, repondu=False)
            if etat not in ("paye", "direct"):
                continue
            self.comme("gestion@demo.dj")
            d.statut, d.reference_paiement = "paye", f"VIR-DEMO-{i:03d}"
            d.paye_le = jour + timedelta(days=5)
            d.save(update_fields=["statut", "paye_le", "reference_paiement"])

    def _piece(self, projet, qui, genre, nom, **plus):
        return Document.objects.create(
            org_id=self.org.id, entite_id=projet.entite_id, projet_id=projet.id, type=genre, nom=nom,
            mime="application/pdf", taille=12_000, sha256=hashlib.sha256(f"{projet.code}{nom}".encode()).hexdigest(),
            depose_par=self.comptes[qui].pk, **plus)

    def _documents(self):
        for code, genre, nom, qui in PIECES_PROJET:
            projet, entite, *_ = self.projets[code]
            courriel = f"{qui}.{entite.lower()}@demo.dj"
            self.comme(courriel)
            self._piece(projet, courriel, genre, nom)

    def _projet_clos(self):
        """Un projet fini : 400 000 obtenus, 340 000 dépensés, 50 000 rendus au don, 10 000 encore à rendre."""
        don, annee = self.dons["DON-BM-SAN"], self.annee - 1
        gestion, focal, resp = "gestion@demo.dj", "focal.san@demo.dj", "resp.san@demo.dj"
        self.comme(gestion)
        projet = Projet.objects.create(
            org_id=self.org.id, entite_id=self.entites["SAN"].id, code="P-SAN-0", domaine_id=self.domaines["SAN"].id,
            intitule="Dispensaires ruraux", responsable="Chef de projet", etape="reception",
            date_debut=date(annee, 1, 1), date_fin=date(annee, 12, 31), cree_par=self.comptes[gestion].pk,
            reprise_motif="Projet terminé, repris pour mémoire (fictif)")
        base = {"org_id": self.org.id, "entite_id": projet.entite_id, "projet_id": projet.id}
        part = ProjetDon.objects.create(**base, don_id=don.id, montant_alloue=D("400000"))
        composante = Composante.objects.create(**base, don_id=don.id, numero=1, intitule=COMPOSANTES[0],
                                               montant=D("400000"))
        self.comme(focal)
        ptba = Ptba.objects.create(**base, annee=annee, cree_par=self.comptes[focal].pk)
        activite = PtbaActivite.objects.create(
            **base, ptba_id=ptba.id, numero=1, intitule="Construction de dispensaires", responsable="Chef de projet",
            don_id=don.id, trimestre_debut=1, trimestre_fin=4, budget=D("400000"),
            composante_id=composante.id)
        ptba.statut = "soumis"
        ptba.save(update_fields=["statut"])
        self.comme("decideur@demo.dj")
        ptba.statut = "approuve"
        ptba.save(update_fields=["statut"])
        # la mise à jour de fin d'année, puis celle du dernier trimestre dû : sans elle, aucun paiement
        for an, trimestre in ((annee, 4), (self.annee, self.trimestre)):
            self.comme(focal)
            r = Rapport.objects.create(**base, annee=an, trimestre=trimestre, realisations="Dispensaires livrés.",
                                       cree_par=self.comptes[focal].pk)
            if an == annee:
                RapportActivite.objects.create(**base, rapport_id=r.id, cle_activite=activite.cle, realise=D(100))
            r.statut = "soumis"
            r.save(update_fields=["statut"])
            self.comme(gestion)
            r.statut = "valide"
            r.save(update_fields=["statut"])
        self.comme(focal)
        d = Decaissement.objects.create(
            **base, don_id=don.id, activite_id=activite.id, objet="Décompte final — dispensaires",
            beneficiaire="Entreprise fictive", montant=D("340000"), date_operation=date(annee, 11, 15),
            cree_par=self.comptes[focal].pk)
        self._piece(projet, focal, "facture", "decompte-final.pdf", decaissement_id=d.id)
        self._piece(projet, focal, "pv_reception", "pv-reception-definitive.pdf")
        d.statut = "en_signature"
        d.save(update_fields=["statut"])
        d.refresh_from_db()
        for rang, courriel in enumerate([resp, gestion, "decideur@demo.dj"], start=1):
            if rang == 2:  # l'accord du bailleur, s'il est exigé, s'obtient avant la signature de la centrale
                self._accord(d, date(annee, 11, 15))
            self.comme(courriel)
            u = self.comptes[courriel]
            Signature.objects.create(**base, decaissement_id=d.id, rang=rang, utilisateur_id=u.pk, nom=u.nom_complet,
                                     fonction=u.fonction, approuve=True, conforme_ptba=True, conforme_convention=True,
                                     empreinte=d.empreinte, adresse_ip="127.0.0.1")
        self.comme(gestion)
        d.statut, d.paye_le, d.reference_paiement = "paye", date(annee, 11, 20), "VIR-DEMO-CLOS"
        d.save(update_fields=["statut", "paye_le", "reference_paiement"])
        projet.etape, projet.statut = "cloture", "clos"
        projet.save(update_fields=["etape", "statut"])
        composante.montant = D("350000")
        composante.save(update_fields=["montant"])
        part.montant_alloue = D("350000")  # la base compte elle-même les 50 000 rendus
        part.save(update_fields=["montant_alloue"])

    def _accord(self, d, jour, repondu=True):
        """L'accord du bailleur, si la convention l'exige : demandé le jour de l'opération, répondu avec sa lettre."""
        self.comme("gestion@demo.dj")
        regle, seuil = ACCORDS.get(Don.objects.get(pk=d.don_id).code, ("jamais", None))
        if regle == "jamais" or (seuil and d.montant < D(seuil)):
            return
        gestion = self.comptes["gestion@demo.dj"].pk
        avis = AvisBailleur.objects.create(org_id=d.org_id, entite_id=d.entite_id, projet_id=d.projet_id,
                                           decaissement_id=d.id, demande_le=jour, demande_par=gestion)
        if not repondu:
            return
        lettre = uuid.uuid4()
        fichiers.ecrire(lettre, PDF)
        Document.objects.create(id=lettre, org_id=d.org_id, entite_id=d.entite_id, projet_id=d.projet_id,
                                avis_id=avis.id, type="non_objection", nom=f"non-objection-{d.numero}.pdf",
                                mime="application/pdf", taille=len(PDF), sha256=fichiers.empreinte(PDF),
                                depose_par=gestion)
        avis.statut, avis.document_id, avis.repondu_le = "obtenu", lettre, jour + timedelta(days=2)
        avis.reference = f"ANO-DEMO-{d.numero[-5:]}"
        avis.save(update_fields=["statut", "document_id", "repondu_le", "reference"])
