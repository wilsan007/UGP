"""Toute erreur sort sous la forme {code, message, champ}. Aucun détail technique ne sort."""
import logging

from django.core.exceptions import PermissionDenied
from django.db import DatabaseError
from django.http import Http404
from rest_framework import exceptions
from rest_framework.response import Response

journal = logging.getLogger("ugp")
ROLES = {"ROLE_NON_AUTORISE", "SIGNATAIRE_NON_HABILITE", "SEPARATION_DES_TACHES", "UTILISATEUR_NON_AUTORISE",
         "PROPRE_ROLE_INTERDIT"}
ETATS = {"TRANSITION_INTERDITE", "PTBA_FIGE", "RAPPORT_FIGE", "DECAISSEMENT_FIGE", "ETAPE_NON_COURANTE",
         "DEJA_SIGNE", "CONTENU_MODIFIE", "VERSEMENT_DEJA_RECU", "PROJET_FERME", "SIGNATURE_EN_COURS"}
SQLSTATE = {"42501": (403, "ACCES_REFUSE"), "23505": (409, "DEJA_EXISTANT"), "23503": (422, "REFERENCE_INVALIDE"),
            "23514": (422, "VALEUR_REFUSEE"), "23502": (422, "CHAMP_OBLIGATOIRE"),
            "55P03": (503, "REESSAYER"), "40P01": (503, "REESSAYER"), "57014": (503, "REESSAYER")}


def reponse(statut, code, champ=None):
    from .messages import MESSAGES

    return Response({"code": code, "message": MESSAGES.get(code, "Opération refusée."), "champ": champ}, statut)


def gestionnaire(exc, contexte):
    if isinstance(exc, DatabaseError):
        cause = exc.__cause__
        etat = getattr(cause, "sqlstate", None)
        texte = cause.diag.message_primary if etat else ""
        if etat == "P0001" or texte in ROLES:  # règle métier : le message EST le code
            if texte == "INTROUVABLE":
                return reponse(404, texte)
            return reponse(403 if texte in ROLES else 409 if texte in ETATS else 422, texte)
        if etat in SQLSTATE:
            journal.warning("refus base %s %s", etat, getattr(cause.diag, "constraint_name", None))
            return reponse(*SQLSTATE[etat])
        return None  # vraie panne : 500, tracée par Django
    if isinstance(exc, Http404):
        return reponse(404, "INTROUVABLE")
    if isinstance(exc, exceptions.ValidationError):
        champ = next(iter(exc.detail), None) if isinstance(exc.detail, dict) else None
        return reponse(422, "SAISIE_INVALIDE", champ)
    if isinstance(exc, exceptions.Throttled):
        return reponse(429, "TROP_DE_TENTATIVES")
    if isinstance(exc, exceptions.NotAuthenticated):
        return reponse(401, "NON_CONNECTE")
    if isinstance(exc, exceptions.PermissionDenied | PermissionDenied):
        code = str(getattr(exc, "detail", ""))
        return reponse(403, code if code.isupper() else "ACCES_REFUSE")
    if isinstance(exc, exceptions.APIException):
        return reponse(exc.status_code, "REQUETE_INVALIDE")
    return None
