from django.conf import settings
from rest_framework.permissions import BasePermission
from rest_framework.throttling import AnonRateThrottle, SimpleRateThrottle


class Connecte(BasePermission):
    """Compte connecté et actif : suffit pour voir son profil, changer son mot de passe, activer son code."""

    def has_permission(self, request, view):
        return bool(request.user.is_authenticated and request._request.contexte_ouvert)


def etape_manquante(user):
    if user.doit_changer_mdp:
        return "MOT_DE_PASSE_A_CHANGER"
    if user.role in settings.ROLES_AVEC_CODE and not user.is_verified():
        return "DOUBLE_FACTEUR_REQUIS"
    return None


class SessionComplete(Connecte):
    """Le défaut de TOUTE l'API : connecté, mot de passe personnel, double facteur validé."""

    def has_permission(self, request, view):
        if not super().has_permission(request, view):
            return False
        self.message = etape_manquante(request.user)
        return self.message is None


def roles(*permis, centrale=None):
    """@permission_classes([roles("gestionnaire", centrale=True)])"""

    class ParRole(SessionComplete):
        def has_permission(self, request, view):
            if not super().has_permission(request, view):
                return False
            self.message = "ROLE_NON_AUTORISE"
            u = request.user
            return u.role in permis and (centrale is None or u.est_centrale == centrale)

    return ParRole


def selon_methode(ecriture, lecture=SessionComplete):
    """Un GET se lit avec `lecture`, une écriture exige `ecriture` (plan, §8).

    @permission_classes([selon_methode(roles("gestionnaire", centrale=True))])
    """

    class ParMethode(ecriture):
        def has_permission(self, request, view):
            if request.method in ("GET", "HEAD", "OPTIONS"):
                interne = lecture()
                accorde = interne.has_permission(request, view)
                self.message = getattr(interne, "message", None)
                return accorde
            return super().has_permission(request, view)

    return ParMethode



class ParIP(AnonRateThrottle):
    scope = "connexion_ip"


class ParCompte(SimpleRateThrottle):
    scope = "connexion_compte"

    @staticmethod
    def cle(courriel):
        return f"connexion:{courriel.strip().lower()[:254].encode().hex()}"[:240]

    def get_cache_key(self, request, view):
        # Sans courriel (la page de connexion demande son jeton CSRF, ou un envoi vide), il n'y a pas de compte à
        # compter : la clé vide serait partagée par tout le monde et huit visites bloqueraient la connexion.
        courriel = str(request.data.get("courriel", "")).strip()
        return self.cle(courriel) if courriel else None
