"""Exports Excel (plan, §8.4) : mêmes filtres que l'écran, 5 000 lignes au plus."""
from decimal import Decimal

from django.db.models import Func, TextField
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework.decorators import api_view, permission_classes

from ..acces import SessionComplete
from ..contexte import journaliser_lecture
from ..dates import aujourdhui
from ..erreurs import reponse
from ..export import MAX_LIGNES, classeur
from ..liste import filtrer_colonnes, rechercher
from ..models import (
    ActiviteVue,
    Composante,
    Decaissement,
    Donateur,
    DonVue,
    Entite,
    Organisation,
    ProjetVue,
    Ptba,
)
from ..totaux import total_reference, totaux
from .decaissements import RECHERCHE as RECHERCHE_DECAISSEMENTS
from .decaissements import filtrer
from .dons import FILTRES_DONS
from .dons import RECHERCHE as RECHERCHE_DONS
from .dossiers import FILTRES as FILTRES_DOSSIERS
from .dossiers import RECHERCHE as RECHERCHE_DOSSIERS
from .dossiers import en_ordre
from .projets import FILTRES_PROJETS
from .projets import RECHERCHE as RECHERCHE_PROJETS
from .ptba import etat_activite
from .taches import FILTRES as FILTRES_TACHES
from .taches import RECHERCHE as RECHERCHE_TACHES
from .taches import en_ordre as taches_en_ordre
from .taches import noms as noms_taches

ENTETES_PTBA = ["N°", "Activité", "Responsable", "Don", "Devise", "Trimestre début", "Trimestre fin",
                "Budget prévu", "Engagé", "Décaissé", "Reste", "% dépensé", "% réalisé", "État",
                "Composante", "Importance",
                "Unité", "Quantité prévue", "Quantité réalisée", "Dépense attendue"]
ETATS_ACTIVITE = {"non_commence": "Non commencé", "en_cours": "En cours", "termine": "Terminé",
                  "en_retard": "En retard"}
# Les mêmes mots que l'écran (fr.json) : un fichier ne montre jamais un code de la base.
ETATS = {"brouillon": "Brouillon", "actif": "Actif", "suspendu": "Suspendu", "clos": "Clos", "annule": "Annulé"}
ETATS_DEC = {"brouillon": "Brouillon", "en_signature": "En signature", "signe": "Signée, à payer",
             "paye": "Payée", "rejete": "Rejetée", "annule": "Annulée"}
ETAPES = {"identification": "Identification", "financement": "Financement", "passation": "Passation des marchés",
          "execution": "Exécution", "reception": "Réception", "cloture": "Clôture"}


@api_view(["GET"])
@permission_classes([SessionComplete])
def exports(request, liste):
    if liste == "ptba":
        fichier = _ptba(request)
    elif liste == "dossiers":
        fichier = _dossiers(request)
    elif liste == "taches":
        fichier = _taches(request)
    elif liste == "dons":
        fichier = _dons(request)
    elif liste == "projets":
        fichier = _projets(request)
    elif liste == "decaissements":
        fichier = _decaissements(request)
    else:
        return reponse(404, "INTROUVABLE")
    journaliser_lecture("export", None, {"intitule": f"Export {liste}", "demande": request.get_full_path()[:300]})
    return fichier


NATURES = {"don": "Don", "pret": "Prêt"}
ETAPES_DOSSIER = {"visa": "Visa des Finances", "requete": "Requête", "preparation": "Préparation",
                  "evaluation": "Évaluation", "negociation": "Négociation", "approbation": "Approbation du bailleur",
                  "signature": "Signature", "conseil": "Conseil des ministres", "parlement": "Parlement",
                  "promulgation": "Promulgation", "avis_juridique": "Preuve juridique",
                  "entree_vigueur": "Entrée en vigueur"}
CHEZ = {"ministere": "Ministère", "centrale": "Administration centrale", "bailleur": "Bailleur",
        "gouvernement": "Gouvernement", "parlement": "Parlement", "presidence": "Présidence"}
ETATS_DOSSIER = {"en_cours": "En cours", "en_vigueur": "En vigueur", "refuse": "Refusé", "abandonne": "Abandonné"}
ENTETES_DOSSIERS = ["Code", "Intitulé", "Nature", "Ministère", "Bailleur", "Devise", "Montant demandé", "Étape",
                    "Chez", "Depuis le", "Date limite", "État"]
ENTETES_DONS = ["Code", "Intitulé", "Devise", "Montant", "Reçu", "Réparti", "Engagé", "Payé", "Début", "Fin",
                "UGP en charge", "Agence d'exécution", "État"]
ENTETES_PROJETS = ["Code", "Intitulé", "Étape", "Statut", "Alloué ({devise})", "Payé ({devise})", "Avancement (%)",
                   "Dépensé (%)", "Programmé ({devise})", "Programmé (%)", "Activités planifiées",
                   "Activités terminées", "Réalisé du planifié (%)", "Dépensé du planifié (%)"]
ENTETES_DEC = ["Numéro", "Objet", "Bénéficiaire", "Devise", "Montant", "Date", "État", "Payé par", "Accord du bailleur"]
ACCORDS = {"non_exige": "Non exigé", "a_demander": "À demander", "demande": "Demandé", "obtenu": "Obtenu",
           "refuse": "Refusé"}


ETATS_TACHE = {"a_faire": "À faire", "en_cours": "En cours", "a_corriger": "À corriger", "faite": "Faite",
               "annulee": "Annulée"}
ENTETES_TACHES = ["Projet ou dossier", "Activité", "Tâche", "Ministère", "Responsable", "Échéance", "En retard", "État",
                  "Chez qui", "Échanges", "Renvois", "Document attendu", "Document déposé", "Faite le", "Condition"]
MOMENTS = {"entree_vigueur": "Avant l'entrée en vigueur", "premier_versement": "Avant le premier versement",
           "engagement": "Engagement daté", "execution": "Avant l'exécution"}


def _taches(request):
    requete = filtrer_colonnes(request, rechercher(request, taches_en_ordre(request), RECHERCHE_TACHES), FILTRES_TACHES)
    lues = list(requete.order_by("ferme", "echeance", "pk")[:MAX_LIGNES + 1])
    noms = noms_taches(lues)
    lignes = [[t.rattachement, noms["activites"].get(t.cle_activite, ""), t.intitule,
               noms["entites"].get(t.entite_id, ""), t.responsable, t.echeance,
               "Oui" if t.en_retard else "Non", ETATS_TACHE[t.statut],
               "" if t.statut in ("faite", "annulee") else CHEZ[t.chez], t.evenements, t.renvois, t.piece_attendue,
               noms["pieces"].get(t.document_id, ""), t.faite_le and timezone.localtime(t.faite_le).date(),
               MOMENTS.get(t.condition, "")]
              for t in lues]
    return classeur("Suivi", ENTETES_TACHES, lignes, "suivi.xlsx")


def _dossiers(request):
    requete = filtrer_colonnes(request, rechercher(request, en_ordre(), RECHERCHE_DOSSIERS), FILTRES_DOSSIERS)
    entites = dict(Entite.objects.values_list("id", "nom"))
    bailleurs = dict(Donateur.objects.values_list("id", "nom"))
    lignes = [[d.code, d.intitule, NATURES[d.nature], entites.get(d.entite_id, ""), bailleurs.get(d.donateur_id, ""),
               d.devise, d.montant_demande, ETAPES_DOSSIER[d.etape], CHEZ[d.chez] if d.statut == "en_cours" else "",
               d.depuis, d.date_limite, ETATS_DOSSIER[d.statut]] for d in requete.order_by("ferme", "depuis", "code")]
    return classeur("Dossiers", ENTETES_DOSSIERS, lignes, "dossiers.xlsx")


def _dons(request):
    requete = rechercher(request, DonVue.objects.all(), RECHERCHE_DONS)
    requete = filtrer_colonnes(request, requete, FILTRES_DONS)
    lignes = [[don.code, don.intitule, don.devise, don.montant, don.recu, don.alloue, don.engage, don.paye,
               don.date_debut, don.date_fin_courante, don.ugp, don.agence_execution, ETATS[don.statut]]
              for don in requete.order_by("code")]
    return classeur("Dons", ENTETES_DONS, lignes, "dons.xlsx")


def _projets(request):
    requete = rechercher(request, ProjetVue.objects.all(), RECHERCHE_PROJETS)
    requete = filtrer_colonnes(request, requete, FILTRES_PROJETS)
    devise = Organisation.objects.values_list("devise_reference", flat=True).first()  # les montants sont convertis
    lignes = [[projet.code, projet.intitule, ETAPES[projet.etape], ETATS[projet.statut], projet.alloue, projet.paye,
               projet.taux_physique, projet.taux_financier, projet.programme, projet.programmation, projet.activites,
               projet.activites_terminees, projet.realise_plan, projet.taux_execution]
              for projet in requete.order_by("code")]
    entetes = [entete.format(devise=devise) for entete in ENTETES_PROJETS]
    return classeur("Projets", entetes, lignes, "projets.xlsx")


def _decaissements(request):
    """Mêmes filtres que l'écran : ?q=, ?statut=, ?projet= et ?a_signer=."""
    requete = filtrer(request, rechercher(request, Decaissement.objects.all(), RECHERCHE_DECAISSEMENTS))
    dons = {don.id: don for don in DonVue.objects.all()}
    lignes = [[ligne.numero, ligne.objet, ligne.beneficiaire,
               dons[ligne.don_id].devise if ligne.don_id in dons else "", ligne.montant,
               ligne.date_operation, ETATS_DEC[ligne.statut],
               "Bailleur" if ligne.paiement_direct else "Administration", ACCORDS[ligne.accord]]
              for ligne in requete.order_by("-date_operation", "numero").annotate(
                  accord=Func("id", function="accord_bailleur", output_field=TextField()))[:MAX_LIGNES]]
    return classeur("Décaissements", ENTETES_DEC, lignes, "decaissements.xlsx", total=requete.count())


def _ptba(request):
    courant = get_object_or_404(Ptba, pk=request.query_params.get("ptba"))
    activites = list(ActiviteVue.objects.filter(ptba_id=courant.id).order_by("numero"))
    codes, jour = dict(DonVue.objects.values_list("id", "code")), aujourdhui()
    composantes = {c.id: f"{c.numero}. {c.intitule}" for c in Composante.objects.filter(projet_id=courant.projet_id)}
    lignes = [[a.numero, a.intitule, a.responsable, codes.get(a.don_id, ""), a.devise, a.trimestre_debut,
               a.trimestre_fin, a.budget, a.engage, a.paye, a.reste, a.taux_depense, a.realise,
               ETATS_ACTIVITE[etat_activite(a, jour)], composantes.get(a.composante_id, ""), a.importance,
               a.unite or "", a.quantite, a.quantite_realisee, a.attendu]
              for a in activites]
    converti, _ = total_reference(activites, jour)
    # une ligne de total par devise, jamais une somme de devises ; puis le total converti si les taux existent
    for total in totaux(activites) + ([converti] if converti else []):
        nom = "TOTAL CONVERTI" if total is converti else "TOTAL"
        lignes.append(["", nom, "", "", total["devise"], "", "", Decimal(total["budget"]),
                       Decimal(total["engage"]), Decimal(total["paye"]), Decimal(total["reste"]),
                       Decimal(total["taux_execution"]) if total["taux_execution"] else None,
                       Decimal(total["realise"]) if total["realise"] else None, "", "", None, "", None, None,
                       Decimal(total["attendu"])])
    return classeur("PTBA", ENTETES_PTBA, lignes, f"ptba-{courant.annee}-v{courant.version}.xlsx")
