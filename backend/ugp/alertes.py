"""Alertes de la nuit (plan, §7.6) : chacune est calculée sous la RLS du compte qui la reçoit.

Une alerte est identifiée par une `cle` stable : `ON CONFLICT DO NOTHING` empêche de l'envoyer deux fois.
"""
from datetime import date, timedelta

from django.utils import timezone

from .feu import trimestre_attendu
from .models import (
    AvisBailleur,
    Decaissement,
    DonObligation,
    DonVue,
    Dossier,
    Projet,
    ProjetDon,
    Ptba,
    Rapport,
    Tache,
    Versement,
)
from .signataires import demandes_signables
from .vues.ptba import avis_attendus

PALIERS_CONVENTION = (90, 30, 7)
PALIERS_OBLIGATION = (30, 7)
JOURS_SIGNATURE_EN_ATTENTE = 3
JOURS_DOSSIER_IMMOBILE = 30
JOURS_AVIS_SANS_REPONSE = 15
PALIERS_LIMITE = (60, 30, 7)
JOURS_LIMITE_PROCHE = 30
PALIERS_PTBA_SUIVANT = (45, 15, 7)  # le premier tombe le 1er octobre
ROLES_SAISIE = ("gestionnaire", "responsable_entite", "point_focal")


def _palier(jours, paliers):
    """Le plus petit palier atteint, sinon None. La `cle` porte le palier : une nuit manquée se rattrape le
    lendemain, et la même alerte ne part jamais deux fois."""
    return min((palier for palier in paliers if 0 <= jours <= palier), default=None)


def _conventions(jour):
    """Conventions qui finissent dans 90, 30 puis 7 jours : aux gestionnaires de la centrale."""
    alertes = []
    for don in DonVue.objects.filter(statut__in=["actif", "suspendu"]):
        jours = (don.date_fin_courante - jour).days
        palier = _palier(jours, PALIERS_CONVENTION)
        if palier is not None:
            alertes.append({
                "type": "CONVENTION", "cle": f"CONV:{don.id}:{palier}", "lien": f"/dons/{don.id}",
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
        elif (palier := _palier(jours, PALIERS_OBLIGATION)) is not None:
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


def _dossiers_immobiles(jour):
    """Un dossier sans événement depuis 30 jours. La clé porte le rang du dernier événement : dès que le
    dossier bouge, une nouvelle attente peut être signalée ; tant qu'il ne bouge pas, une seule fois."""
    limite = jour - timedelta(days=JOURS_DOSSIER_IMMOBILE)
    return [{"type": "DOSSIER", "cle": f"DOSS:{dossier.id}:{dossier.evenements}",
             "lien": f"/dons/dossiers/{dossier.id}",
             "message": f"Le dossier {dossier.code} n'a pas bougé depuis {(jour - dossier.depuis).days} jours."}
            for dossier in Dossier.objects.filter(statut="en_cours", depuis__lte=limite)]


def _dates_limites(jour):
    """Signer ou entrer en vigueur avant la date du bailleur : au-delà, l'offre ou l'accord tombe. La clé porte la
    date : un report ouvre une nouvelle série d'alertes."""
    alertes = []
    for dossier in Dossier.objects.filter(statut="en_cours", date_limite__isnull=False):
        jours = (dossier.date_limite - jour).days
        but = "l'entrée en vigueur" if dossier.signe else "la signature"
        if jours < 0:
            palier, message = "depassee", f"La date limite pour {but} du dossier {dossier.code} est dépassée depuis " \
                                          f"le {dossier.date_limite:%d/%m/%Y}."
        elif (palier := _palier(jours, PALIERS_LIMITE)) is not None:
            message = f"Dossier {dossier.code} : il reste {jours} jours pour {but} " \
                      f"(le {dossier.date_limite:%d/%m/%Y})."
        else:
            continue
        alertes.append({"type": "DOSSIER_LIMITE", "cle": f"LIMITE:{dossier.id}:{dossier.date_limite}:{palier}",
                        "lien": f"/dons/dossiers/{dossier.id}", "message": message})
    return alertes


def _taches(utilisateur, jour):
    """Une tâche renvoyée, ou en retard : à celui chez qui elle se trouve. La centrale suit aussi ce qui attend
    au-dehors (bailleur, Parlement…). La clé porte le rang du dernier événement, comme pour un dossier."""
    ouvertes = Tache.objects.filter(statut__in=["a_faire", "en_cours", "a_corriger"])
    chez_lui = ouvertes.exclude(chez="ministere") if utilisateur.est_centrale else ouvertes.filter(chez="ministere")
    alertes = []
    for tache in chez_lui:
        if tache.echeance < jour:
            motif, message = "retard", f"La tâche « {tache.intitule} » devait être faite le {tache.echeance:%d/%m/%Y}."
        elif tache.condition and (palier := _palier((tache.echeance - jour).days, PALIERS_OBLIGATION)) is not None:
            motif, message = f"j{palier}", f"La condition « {tache.intitule} » est à remplir avant le " \
                                           f"{tache.echeance:%d/%m/%Y}."
        elif tache.statut == "a_corriger":
            motif, message = "renvoi", f"La tâche « {tache.intitule} » a été renvoyée pour correction."
        else:
            continue
        alertes.append({"type": "TACHE", "cle": f"TACHE:{tache.id}:{motif}:{tache.evenements}",
                        "lien": f"/projets/suivi/{tache.id}", "message": message})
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


def _ptba_suivants(jour):
    """Le PTBA de l'année suivante part chez le bailleur avant le 15 novembre, si l'accord exige son avis. Il est
    prêt à partir une fois soumis, et adopté par le comité de pilotage quand il y en a un."""
    limite, annee = date(jour.year, 11, 15), jour.year + 1
    jours = (limite - jour).days
    palier = "depassee" if jours < 0 else _palier(jours, PALIERS_PTBA_SUIVANT)
    if palier is None:
        return []
    exiges = set(ProjetDon.objects.filter(avis_ptba=True, montant_alloue__gt=0).values_list("projet_id", flat=True))
    plans = Ptba.objects.filter(annee=annee, statut__in=["soumis", "approuve"], projet_id__in=exiges)
    prets = {p.projet_id for p in plans if p.statut == "approuve"}
    soumis = {p.id: p.projet_id for p in plans if p.statut == "soumis"}
    prets |= {soumis[id] for id, avis in avis_attendus(soumis).items()
              if all(a == "favorable" for don, _, a in avis if don is None)}
    message = "devait partir chez le bailleur avant le" if jours < 0 else "doit partir chez le bailleur avant le"
    return [{"type": "PTBA_SUIVANT", "cle": f"PTBA_SUIVANT:{projet.id}:{annee}:{palier}",
             "lien": f"/ptba?projet={projet.id}&annee={annee}",
             "message": f"Le PTBA {annee} du projet {projet.code} {message} {limite:%d/%m/%Y}."}
            for projet in Projet.objects.filter(statut="actif", date_debut__lte=date(annee, 12, 31),
                                                date_fin__gte=date(annee, 1, 1), pk__in=exiges - prets)]


def _mises_a_jour(jour):
    """Le trimestre écoulé, 30 jours après sa fin, doit avoir sa mise à jour."""
    fin, annee, trimestre = trimestre_attendu(jour)
    envoyees = set(Rapport.objects.filter(annee=annee, trimestre=trimestre, statut__in=["soumis", "valide"])
                   .values_list("projet_id", flat=True))  # une seule mise à jour par projet et trimestre
    alertes = []
    for projet in Projet.objects.filter(statut="actif", date_debut__lte=fin):
        if projet.id in envoyees:
            continue
        alertes.append({"type": "RAPPORT", "cle": f"RAP:{projet.id}:{annee}:{trimestre}",
                        "lien": f"/projets/{projet.id}/mise-a-jour?annee={annee}&trimestre={trimestre}", "message":
                        f"La mise à jour du {trimestre}ᵉ trimestre {annee} du projet {projet.code} "
                        f"est à remplir."})
    return alertes


def _avis_sans_reponse(jour):
    """L'accord demandé au bailleur il y a plus de quinze jours, tant que la demande de paiement est en cours."""
    limite = jour - timedelta(days=JOURS_AVIS_SANS_REPONSE)
    avis = {a.decaissement_id: a for a in AvisBailleur.objects.filter(statut="demande", demande_le__lte=limite)}
    return [{"type": "AVIS_BAILLEUR", "cle": f"AVIS:{avis[d.id].id}", "lien": f"/decaissements/{d.id}", "message":
             f"Le bailleur n'a pas répondu à la demande {d.numero} depuis {(jour - avis[d.id].demande_le).days} jours."}
            for d in Decaissement.objects.filter(pk__in=avis, statut__in=["en_signature", "signe"])]


def _signatures_en_attente(utilisateur):
    """Une demande en signature depuis plus de trois jours : seul le signataire de l'étape est prévenu."""
    limite = timezone.now() - timedelta(days=JOURS_SIGNATURE_EN_ATTENTE)
    return [{"type": "SIGNATURE", "cle": f"SIGN:{demande['id']}:{demande['rang']}",
             "lien": f"/decaissements/{demande['id']}", "message":
             f"La demande {demande['numero']} attend votre signature depuis plus de "
             f"{JOURS_SIGNATURE_EN_ATTENTE} jours."}
            for demande in demandes_signables(utilisateur) if demande["soumis_le"] < limite]


def alertes_pour(utilisateur, aujourdhui=None):
    """Les alertes de ce compte, calculées sous sa propre RLS : il ne voit que ce qu'il peut voir."""
    jour = aujourdhui or date.today()
    alertes = []
    if utilisateur.role == "gestionnaire" and utilisateur.est_centrale:
        alertes += _conventions(jour) + _obligations(jour) + _versements(jour)
        alertes += _dossiers_immobiles(jour) + _dates_limites(jour) + _avis_sans_reponse(jour)
    if utilisateur.role in ROLES_SAISIE:
        alertes += _ptba_absents(jour) + _ptba_suivants(jour) + _taches(utilisateur, jour)
    if utilisateur.role in ("point_focal", "responsable_entite"):
        alertes += _mises_a_jour(jour)
    alertes += _signatures_en_attente(utilisateur)
    return alertes
