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
from decimal import Decimal as D

from django.conf import settings
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction

from ugp import fichiers
from ugp.contexte import ouvrir
from ugp.dates import aujourdhui
from ugp.feu import trimestre_attendu
from ugp.models import (
    Besoin,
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
    Ptba,
    PtbaActivite,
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

# Les dates ci-dessous racontent la situation au 30 septembre 2026. Au chargement, elles glissent toutes du
# même nombre de trimestres, jusqu'au dernier trimestre dont la mise à jour est due : la démonstration montre
# la même situation quel que soit le jour, et la liste de contrôle reste satisfaite.
REFERENCE = date(2026, 9, 30)

MINISTERES = [("SAN", "Ministère de la Santé"), ("EDU", "Ministère de l'Éducation"),
              ("EAU", "Ministère de l'Eau"), ("AGR", "Ministère de l'Agriculture")]
DOMAINES = {"SAN": "Santé", "EDU": "Éducation", "EAU": "Eau et assainissement", "AGR": "Agriculture"}
BESOINS = {"SAN": 900_000_000, "EDU": 600_000_000, "EAU": 450_000_000, "AGR": 300_000_000}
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
    ("FIN-EAU-01", "don", "EAU", "UE", "Forages ruraux", "EUR", "2200000", 12, "bailleur", "FFFFRFRF"),
    ("FIN-EDU-03", "don", "EDU", "FD", "Cantines scolaires", "USD", "600000", 18, "bailleur", "FFFFF"),
    ("FIN-AGR-01", "pret", "AGR", "BM", "Périmètres irrigués", "USD", "6000000", 8, "centrale", "FFFFFF"),
    ("FIN-SAN-02", "don", "SAN", "UE", "Vaccination", "EUR", "750000", 5, "gouvernement", "FFFFFFF"),
    ("FIN-EDU-02", "pret", "EDU", "BM", "Lycées techniques", "USD", "9000000", 35, "parlement", "FFFFFFFF"),
    ("FIN-EAU-02", "pret", "EAU", "BM", "Station de dessalement", "USD", "12000000", 6, "presidence", "FFFFFFFFF"),
    ("FIN-SAN-04", "pret", "SAN", "BM", "Centres de santé", "USD", "4000000", 7, "centrale", "FFFFFFFFFF"),
    ("FIN-AGR-02", "don", "AGR", "FD", "Semences améliorées", "DJF", "80000000", 9, "bailleur", "FFFFFFFNNNN"),
    ("FIN-EAU-03", "pret", "EAU", "UE", "Réseau d'assainissement", "EUR", "5000000", 20, "centrale", "FFFFFFFFFFFF"),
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
# code don -> (numéro, date prévue, montant prévu, date reçue, montant reçu, référence)
VERSEMENTS = {
    "DON-BM-SAN": [(1, "2024-02-01", "2500000", "2024-02-05", "2500000", "BM-2024-01"),
                   (2, "2025-02-01", "1500000", "2025-02-03", "1500000", "BM-2025-01"),
                   (3, "2026-06-01", "1000000", None, None, "")],
    "DON-UE-EAU": [(1, "2024-03-01", "2000000", "2024-03-04", "2000000", "UE-2024-01"),
                   (2, "2026-09-01", "1000000", None, None, "")],
    "DON-BM-EDU": [(1, "2025-02-01", "1200000", "2025-02-06", "1200000", "BM-2025-02")],
    "DON-FD-AGR": [(1, "2025-03-01", "350000000", "2025-03-03", "350000000", "FD-2025-01")],
    "DON-ONG-SAN": [(1, "2026-01-10", "150000", "2026-01-12", "150000", "ONG-2026-01")],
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
# code, entité, domaine, intitulé, don, allocation, début, fin, étape, avancement du dernier rapport
PROJETS = [
    # code, entité, domaine, intitulé, don, allocation, début, fin, étape, avancement
    ("P-SAN-1", "SAN", "SAN", "Hôpitaux de district", "DON-BM-SAN", "3000000",
     "2024-06-01", "2028-06-30", "execution", "62.00"),
    ("P-SAN-2", "SAN", "SAN", "Santé maternelle et infantile", "DON-ONG-SAN", "200000",
     "2026-02-01", "2027-02-28", "passation", "35.00"),
    ("P-EAU-1", "EAU", "EAU", "Adduction d'eau rurale", "DON-UE-EAU", "2500000",
     "2024-09-01", "2027-06-30", "execution", "40.00"),
    ("P-EAU-2", "EAU", "EAU", "Assainissement scolaire", "DON-UE-EAU", "500000",
     "2026-03-01", "2027-09-30", "passation", "25.00"),
    ("P-EDU-1", "EDU", "EDU", "Écoles primaires", "DON-BM-EDU", "1500000",
     "2025-04-01", "2029-03-31", "execution", "55.00"),
    ("P-EDU-2", "EDU", "EDU", "Formation des enseignants", "DON-BM-EDU", "500000",
     "2025-09-01", "2029-03-31", "execution", "30.00"),
    ("P-AGR-1", "AGR", "AGR", "Irrigation de la plaine", "DON-FD-AGR", "400000000",
     "2025-05-01", "2029-03-31", "execution", "45.00"),
    ("P-AGR-2", "AGR", "AGR", "Appui aux coopératives", "DON-FD-AGR", "100000000",
     "2026-01-01", "2029-03-31", "identification", "20.00"),
]
# Un PTBA d'année n'est pas « deux lignes » : cinq activités, réparties sur les quatre trimestres.
# (intitulé, trimestre de début, trimestre de fin, poids). Le plus gros poids porte le reliquat
# d'arrondi de la ventilation, pour que la somme des activités égale exactement le budget de l'année.
ACTIVITES = [
    ("Études, passation et mobilisation", 1, 2, 50),
    ("Travaux et équipements", 1, 4, 25),
    ("Formation et renforcement des capacités", 2, 3, 10),
    ("Suivi, évaluation et audit", 2, 4, 10),
    ("Communication et redevabilité", 3, 4, 5),
]
# projet, activité (n°), montant, jours avant la fin du trimestre de référence, état atteint, référence
# Montants calés sur l'avancement déclaré de chaque projet (voir PROJETS) : la démonstration ne doit
# pas montrer un projet à 62 % d'avancement avec 3 % de dépenses. Le total payé par activité reste
# sous son budget (40 % et 30 % de l'allocation), et sous les fonds reçus du don.
DECAISSEMENTS = [
    # P-SAN-1 : 62 % de 3 000 000 = 1 860 000 (l'activité 1 plafonne à 1 200 000)
    ("P-SAN-1", 1, "1200000", 90, "paye", "VIR-DEMO-001"),
    ("P-SAN-1", 2, "600000", 45, "paye", "VIR-DEMO-002"),
    ("P-SAN-1", 2, "50000", 30, "signe", ""),
    ("P-SAN-1", 2, "30000", 12, "en_signature", ""),
    ("P-SAN-1", 2, "20000", 5, "brouillon", ""),
    # P-EAU-1 : 40 % de 2 500 000 = 1 000 000
    ("P-EAU-1", 1, "800000", 80, "paye", "VIR-DEMO-003"),
    ("P-EAU-1", 2, "200000", 40, "paye", "VIR-DEMO-004"),
    # P-EDU-1 : 55 % de 1 500 000 = 825 000
    ("P-EDU-1", 1, "600000", 75, "paye", "VIR-DEMO-005"),
    ("P-EDU-1", 2, "225000", 35, "paye", "VIR-DEMO-006"),
    # P-AGR-1 : 45 % de 400 000 000 = 180 000 000
    ("P-AGR-1", 1, "160000000", 85, "paye", "VIR-DEMO-007"),
    ("P-AGR-1", 2, "20000000", 50, "paye", "VIR-DEMO-008"),
    # P-AGR-2 : 20 % de 100 000 000 = 20 000 000, plus une demande en signature
    ("P-AGR-2", 1, "20000000", 60, "paye", "VIR-DEMO-009"),
    ("P-AGR-2", 1, "5000000", 3, "signe", ""),
    # P-SAN-2 : 35 % de 200 000 = 70 000
    ("P-SAN-2", 1, "70000", 55, "paye", "VIR-DEMO-010"),
    # P-EAU-2 : 25 % de 500 000 = 125 000
    ("P-EAU-2", 1, "125000", 45, "paye", "VIR-DEMO-011"),
    # P-EDU-2 : 30 % de 500 000 = 150 000
    ("P-EDU-2", 1, "150000", 40, "paye", "VIR-DEMO-012"),
]


def ajouter_mois(jour, mois):
    rang = jour.year * 12 + jour.month - 1 + mois
    annee, mois = rang // 12, rang % 12 + 1
    return date(annee, mois, min(jour.day, calendar.monthrange(annee, mois)[1]))


class Command(BaseCommand):
    help = "Charge un jeu de données fictives pour la démonstration (refuse si DEBUG est faux)."

    def handle(self, *args, **options):
        if not settings.DEBUG:
            raise CommandError("Refusé : DEBUG est faux. Ces données ne vont pas en production.")
        if not Organisation.objects.exists():
            raise CommandError("Lancez d'abord `amorcer` : il n'y a encore aucune organisation.")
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
            d = Don(id=uuid.uuid4(), org_id=self.org.id, code=code, intitule=intitule,
                    donateur_id=self.donateurs[donateur].id, devise=devise, montant_initial=D(montant),
                    date_signature=self.jour(signature),
                    date_debut=self.jour(debut), date_fin=self.jour(fin), cree_par=gestion.pk,
                    sans_dossier_motif="Don antérieur aux dossiers de financement")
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
        for code, entite, domaine, intitule, don, allocation, debut, fin, etape, avancement in PROJETS:
            p = Projet.objects.create(org_id=self.org.id, entite_id=self.entites[entite].id, code=code,
                                      intitule=intitule, domaine_id=self.domaines[domaine].id,
                                      responsable="Chef de projet", date_debut=self.jour(debut),
                                      date_fin=self.jour(fin), etape=etape, cree_par=gestion.pk)
            self.projets[code] = (p, entite, D(allocation), don, D(avancement))
            ProjetDon.objects.create(org_id=self.org.id, entite_id=p.entite_id, projet_id=p.id,
                                     don_id=self.dons[don].id, montant_alloue=D(allocation))
        for code, intitule, etape, prevue, reelle in JALONS:
            p = self.projets[code][0]
            Jalon.objects.create(org_id=self.org.id, entite_id=p.entite_id, projet_id=p.id, intitule=intitule,
                                 etape=etape, date_prevue=self.jour(prevue),
                                 date_reelle=self.jour(reelle))

    def _ptba_et_rapports(self):
        """Un PTBA par année du projet, chacun avec cinq activités réparties sur les trimestres.

        L'allocation est ventilée sur les années, puis chaque année sur ses activités (`ventiler`,
        repris de TOMOTO) : la somme des PTBA d'un projet redonne exactement son allocation, au pas
        de la devise. Le passé et l'année en cours sont approuvés, les années à venir restent en
        brouillon. Préparés par le ministère, approuvés par le décideur (séparation des tâches)."""
        self.ptbas, a_approuver, rapports = {}, [], []
        parts_activites = normaliser_parts([poids for *_, poids in ACTIVITES])
        for code, (p, entite, allocation, don, avancement) in self.projets.items():
            focal = f"focal.{entite.lower()}@demo.dj"
            self.comme(focal)
            pas = pas_de_devise(0 if self.dons[don].devise == "DJF" else 2)
            annees = list(range(p.date_debut.year, p.date_fin.year + 1))
            if self.annee not in annees:  # la démo reste chargeable même après la fin du projet
                annees = sorted([*annees, self.annee])
            courante = self.annee
            autres = [a for a in annees if a != courante]
            # L'année du rapport et des décaissements porte le plus gros budget ; le reste de
            # l'allocation se répartit à parts égales sur les autres années du projet.
            part_courante = min(95, int(avancement) + 40)
            poids = ([D(part_courante) if a == courante else D(100 - part_courante) / len(autres)
                      for a in annees] if autres else [D(100)])
            budgets = dict(ventiler(allocation, list(zip(annees, normaliser_parts(poids), strict=True)),
                                    porteur=courante, pas=pas))
            for annee in annees:
                ptba = Ptba(id=uuid.uuid4(), org_id=self.org.id, entite_id=p.entite_id, projet_id=p.id,
                            annee=annee, cree_par=self.comptes[focal].pk)
                ptba.save(force_insert=True)
                activites = ventiler(budgets[annee],
                                     list(zip(range(len(ACTIVITES)), parts_activites, strict=True)),
                                     porteur=0, pas=pas)
                for numero, ((intitule, debut, fin, _poids), (_cle, budget)) in enumerate(
                        zip(ACTIVITES, activites, strict=True), start=1):
                    PtbaActivite.objects.create(org_id=self.org.id, entite_id=p.entite_id, projet_id=p.id,
                                                ptba_id=ptba.id, numero=numero, intitule=intitule,
                                                responsable="Chef de projet", don_id=self.dons[don].id,
                                                trimestre_debut=debut, trimestre_fin=fin, budget=budget)
                if annee <= self.annee_courante:  # le passé et l'année en cours sont approuvés
                    ptba.statut = "soumis"
                    ptba.save(update_fields=["statut"])
                    a_approuver.append(ptba)
                if annee == self.annee:  # celui que suivent le rapport et les décaissements
                    self.ptbas[code] = ptba
        self.comme("decideur@demo.dj")
        for ptba in a_approuver:
            ptba.statut = "approuve"
            ptba.save(update_fields=["statut"])
        # Mise à jour du trimestre écoulé : le rapport ne compte qu'une fois validé.
        for code, (p, entite, _allocation, _don, avancement) in self.projets.items():
            focal = f"focal.{entite.lower()}@demo.dj"
            self.comme(focal)
            r = Rapport(id=uuid.uuid4(), org_id=self.org.id, entite_id=p.entite_id, projet_id=p.id,
                        annee=self.annee, trimestre=self.trimestre, avancement_global=avancement,
                        realisations="Travaux et formations du trimestre réalisés.",
                        difficultes="Retards d'approvisionnement.", cree_par=self.comptes[focal].pk)
            r.save(force_insert=True)
            for a in PtbaActivite.objects.filter(ptba_id=self.ptbas[code].id).order_by("numero"):
                RapportActivite.objects.create(org_id=self.org.id, entite_id=p.entite_id, projet_id=p.id,
                                               rapport_id=r.id, cle_activite=a.cle,
                                               realise=min(D("100"), avancement + D("5")))
            r.statut = "soumis"
            r.save(update_fields=["statut"])
            rapports.append(r)
        self.comme("gestion@demo.dj")
        for r in rapports:
            r.statut = "valide"
            r.save(update_fields=["statut"])

    def _taches(self):
        """Des tâches à tous les états. Le document déposé est un vrai petit PDF : il se télécharge."""
        for code, intitule, piece, jours, parcours, chez in TACHES:
            projet = self.projets[code][0] if code in self.projets else None
            dossier = None if projet else Dossier.objects.get(code=code)
            saisie = f"focal.{self.projets[code][1].lower()}@demo.dj" if projet else "gestion@demo.dj"
            self.comme(saisie)
            entite_id = (projet or dossier).entite_id
            t = Tache.objects.create(
                org_id=self.org.id, entite_id=entite_id, projet_id=projet and projet.id,
                dossier_id=dossier and dossier.id, intitule=intitule, piece_attendue=piece,
                responsable="Chef de projet",
                echeance=self.aujourdhui + timedelta(days=jours), cree_par=self.comptes[saisie].pk)
            for rang, pas in enumerate(parcours, start=1):
                auteur = "gestion@demo.dj" if pas == "R" else saisie
                self.comme(auteur)
                preuve = None
                if pas == "F":
                    contenu = b"%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n" \
                              b"2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n" \
                              b"3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]>>endobj\n" \
                              b"trailer<</Root 1 0 R>>\n%%EOF\n"
                    preuve = uuid.uuid4()
                    fichiers.ecrire(preuve, contenu)
                    Document.objects.create(
                        id=preuve, org_id=self.org.id, entite_id=projet and entite_id, projet_id=projet and projet.id,
                        dossier_id=dossier and dossier.id, tache_id=t.id, type="preuve", nom=f"{piece} {rang}.pdf",
                        mime="application/pdf", taille=len(contenu), sha256=fichiers.empreinte(contenu),
                        depose_par=self.comptes[auteur].pk)
                TacheEvenement.objects.create(
                    org_id=self.org.id, entite_id=entite_id, tache_id=t.id, document_id=preuve,
                    par=self.comptes[auteur].pk, chez=chez if rang == len(parcours) else "bailleur",
                    genre={"E": "echange", "F": "faite", "R": "renvoyee"}[pas],
                    note={"E": "Envoyé pour avis (fictif).", "F": "", "R": "Il manque la signature (fictif)."}[pas])

    def _decaissements(self):
        """Chaque demande : pièce jointe, contrôle, circuit copié, signatures dans l'ordre, paiement."""
        for i, (code, numero_activite, montant, avant, etat, reference) in enumerate(DECAISSEMENTS, start=1):
            # La date d'opération reste dans l'année du PTBA : le contrôle ACTIVITE_PTBA l'exige,
            # et « 90 jours avant la fin du trimestre » peut tomber sur l'année précédente.
            jour = max(self.fin - timedelta(days=avant), date(self.annee, 1, 1))
            p, entite, _allocation, _don, _avancement = self.projets[code]
            c = entite.lower()
            focal = f"focal.{c}@demo.dj"
            self.comme(focal)
            activite = PtbaActivite.objects.get(ptba_id=self.ptbas[code].id, numero=numero_activite)
            d = Decaissement(id=uuid.uuid4(), org_id=self.org.id, entite_id=p.entite_id, projet_id=p.id,
                             don_id=activite.don_id, activite_id=activite.id,
                             objet=f"Paiement {i} — {activite.intitule}", beneficiaire="Fournisseur fictif",
                             montant=D(montant), date_operation=jour,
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
                self.comme(courriel)
                u = self.comptes[courriel]
                Signature.objects.create(org_id=self.org.id, entite_id=p.entite_id, projet_id=p.id,
                                         decaissement_id=d.id, rang=rang, utilisateur_id=u.pk, nom=u.nom_complet,
                                         fonction=u.fonction, approuve=True, conforme_ptba=True,
                                         conforme_convention=True, empreinte=d.empreinte,
                                         adresse_ip="127.0.0.1")
            if etat != "paye":
                continue
            self.comme("gestion@demo.dj")
            d.statut, d.reference_paiement = "paye", reference
            d.paye_le = jour + timedelta(days=5)
            d.save(update_fields=["statut", "paye_le", "reference_paiement"])

