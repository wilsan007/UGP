"""Une requête = une transaction + un contexte relu en base. Sans contexte, la RLS ne rend aucune ligne."""
from django.conf import settings
from django.db import connection, transaction


def adresse_ip(request):
    n = settings.REST_FRAMEWORK["NUM_PROXIES"]
    chaine = [x.strip() for x in request.META.get("HTTP_X_FORWARDED_FOR", "").split(",") if x.strip()]
    return chaine[-n] if n and len(chaine) >= n else request.META.get("REMOTE_ADDR", "")


def ouvrir(utilisateur_id, ip=""):
    with connection.cursor() as c:
        c.execute("SELECT ouvrir_contexte(%s, %s)", [utilisateur_id, ip])
        return c.fetchone()[0]


def verrouiller_ecriture():
    """Une écriture à la fois par organisation, jusqu'à la fin de la transaction (plan, §6.4)."""
    with connection.cursor() as c:
        c.execute("SELECT verrou_ecriture()")


def verrou_differe(vue):
    """Marque une vue qui a un travail long à faire AVANT d'écrire : elle appelle `verrouiller_ecriture` elle-même.

    À poser au-dessus de `@api_view` : le middleware lit la marque sur la vue déclarée dans urls.py.
    """
    vue.verrou_differe = True
    return vue


class ContexteMiddleware:
    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        request.contexte_ouvert = False
        if not request.user.is_authenticated:
            return self.get_response(request)  # connexion, santé : aucune donnée métier accessible
        with transaction.atomic():
            request.contexte_ouvert = ouvrir(request.user.pk, adresse_ip(request))
            reponse = self.get_response(request)
            if reponse.status_code >= 400:
                transaction.set_rollback(True)  # une requête refusée n'écrit rien, même à moitié
            return reponse

    def process_view(self, request, vue, args, kwargs):
        """Appelé juste avant la vue, dans la transaction ouverte par `__call__`."""
        if (request.contexte_ouvert and request.method not in ("GET", "HEAD", "OPTIONS")
                and not getattr(vue, "verrou_differe", False)):
            verrouiller_ecriture()
