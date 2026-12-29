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


class ContexteMiddleware:
    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        request.contexte_ouvert = False
        if not request.user.is_authenticated:
            return self.get_response(request)  # connexion, santé : aucune donnée métier accessible
        with transaction.atomic():
            request.contexte_ouvert = ouvrir(request.user.pk, adresse_ip(request))
            if request.contexte_ouvert and request.method not in ("GET", "HEAD", "OPTIONS"):
                with connection.cursor() as c:
                    c.execute("SELECT verrou_ecriture()")  # une écriture à la fois par organisation
            reponse = self.get_response(request)
            if reponse.status_code >= 400:
                transaction.set_rollback(True)  # une requête refusée n'écrit rien, même à moitié
            return reponse
