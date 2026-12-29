"""Alertes de la nuit (plan, §7.6) : chacune est calculée sous la RLS du compte qui la reçoit.

Une alerte est identifiée par une `cle` stable : `ON CONFLICT DO NOTHING` empêche de l'envoyer deux fois.
"""
from datetime import date, timedelta

from django.db.models import Max
from django.utils import timezone

from .feu import trimestre_attendu
from .models import Decaissement, DecaissementEtape, DonObligation, DonVue, Projet, Ptba, Rapport, Signature, Versement

PALIERS_CONVENTION = (90, 30, 7)
PALIERS_OBLIGATION = (30, 7)
JOURS_SIGNATURE_EN_ATTENTE = 3
ROLES_SAISIE = ("gestionnaire", "responsable_entite", "point_focal")


def _conventions(jour):
    """Conventions qui finissent dans 90, 30 puis 7 jours : aux gestionnaires de la centrale."""
    alertes = []
    for don in DonVue.objects.filter(statut__in=["actif", "suspendu"]):
        jours = (don.date_fin_courante - jour).days
        if jours in PALIERS_CONVENTION:
            alertes.append({
                "type": "CONVENTION", "cle": f"CONV:{don.id}:{jours}", "lien": f"/dons/{don.id}",
                "message": f"La convention {don.code} finit dans {jours} jours "
                           f"(le {don.date_fin_courante:%d/%m/%Y})."})
    return alertes


def _obligations(jour):
    alertes = []
    for obligation in DonObligation.objects.filter(remplie_le__isnull=True):
        jours = (obligation.echeance - jour).days
        if jours < 0:
            palier = "depassee"
            message = f"L'obligation « {obligation.intitule} » est dépassée depuis le " \
                      f"{obligation.echeance:%d/%m/%Y}."
        elif jours in PALIERS_OBLIGATION:
            palier = str(jours)
            message = f"L'obligation « {obligation.intitule} » arrive à échéance dans {jours} jours."
        else:
            continue
        alertes.append({"type": "OBLIGATION", "cle": f"OBL:{obligation.id}:{palier}",
                        "lien": f"/dons/{obligation.don_id}", "message": message})
    return alertes


def _versements(jour):
    alertes = []
    for versement in Versement.objects.filter(date_recue__isnull=True, date_prevue__lt=jour):
        alertes.append({"type": "VERSEMENT", "cle": f"VERS:{versement.id}",
                        "lien": f"/dons/{versement.don_id}", "message":
                        f"Le versement n° {versement.numero} prévu le {versement.date_prevue:%d/%m/%Y} "
                        f"n'a pas été reçu."})
    return alertes


def _ptba_absents(jour):
    """Aucun PTBA approuvé pour l'année en cours : le ministère et les gestionnaires sont prévenus."""
    approuves = set(Ptba.objects.filter(annee=jour.year, statut="approuve").values_list("projet_id", flat=True))
    alertes = []
    for projet in Projet.objects.filter(statut="actif", date_debut__lte=jour):
        if projet.id not in approuves:
            alertes.append({"type": "PTBA_ABSENT", "cle": f"PTBA:{projet.id}:{jour.year}",
                            "lien": f"/projets/{projet.id}", "message":
                            f"Aucun PTBA approuvé pour {jour.year} sur le projet {projet.code}."})
    return alertes


def _mises_a_jour(jour):
    """Le trimestre écoulé, 30 jours après sa fin, doit avoir sa mise à jour."""
    fin, annee, trimestre = trimestre_attendu(jour)
    alertes = []
    for projet in Projet.objects.filter(statut="actif", date_debut__lte=fin):
        rapport = Rapport.objects.filter(projet_id=projet.id, annee=annee, trimestre=trimestre).first()
        if rapport is not None and rapport.statut in ("soumis", "valide"):
            continue
        alertes.append({"type": "RAPPORT", "cle": f"RAP:{projet.id}:{annee}:{trimestre}",
                        "lien": f"/projets/{projet.id}", "message":
                        f"La mise à jour du {trimestre}ᵉ trimestre {annee} du projet {projet.code} "
                        f"est à remplir."})
    return alertes


def _signatures_en_attente(utilisateur, jour):
    """Une demande en signature depuis plus de trois jours : seul le signataire de l'étape est prévenu."""
    limite = timezone.now() - timedelta(days=JOURS_SIGNATURE_EN_ATTENTE)
    alertes = []
    for decaissement in Decaissement.objects.filter(statut="en_signature", soumis_le__lt=limite):
        rang = 1 + (Signature.objects.filter(decaissement_id=decaissement.id).aggregate(m=Max("rang"))["m"]
                    or 0)
        etape = DecaissementEtape.objects.filter(decaissement_id=decaissement.id, rang=rang).first()
        if etape is None or etape.role != utilisateur.role:
            continue
        if etape.cote == "entite" and utilisateur.entite_id != decaissement.entite_id:
            continue
        if etape.cote == "centrale" and not utilisateur.est_centrale:
            continue
        alertes.append({"type": "SIGNATURE", "cle": f"SIGN:{decaissement.id}:{rang}",
                        "lien": f"/decaissements/{decaissement.id}", "message":
                        f"La demande {decaissement.numero} attend votre signature depuis plus de "
                        f"{JOURS_SIGNATURE_EN_ATTENTE} jours."})
    return alertes


def alertes_pour(utilisateur, aujourdhui=None):
    """Les alertes de ce compte, calculées sous sa propre RLS : il ne voit que ce qu'il peut voir."""
    jour = aujourdhui or date.today()
    alertes = []
    if utilisateur.role == "gestionnaire" and utilisateur.est_centrale:
        alertes += _conventions(jour) + _obligations(jour) + _versements(jour)
    if utilisateur.role in ROLES_SAISIE:
        alertes += _ptba_absents(jour)
    if utilisateur.role in ("point_focal", "responsable_entite"):
        alertes += _mises_a_jour(jour)
    alertes += _signatures_en_attente(utilisateur, jour)
    return alertes
