"""Une requête = une transaction + un contexte relu en base. Sans contexte, la RLS ne rend aucune ligne.

La session (ligne de `session_utilisateur`) voyage avec le contexte : chaque écriture du journal d'audit
retient ainsi de quelle connexion elle vient — son adresse, son appareil, sa durée.
"""
import json
import time

from django.conf import settings
from django.db import connection, transaction

SESSION = "session_utilisateur"  # clé de la session Django : l'identifiant de la ligne session_utilisateur
TOUCHER = 30  # secondes : la session se prolonge en base au plus une fois par 30 s, pas à chaque page


def adresse_ip(request):
    n = settings.REST_FRAMEWORK["NUM_PROXIES"]
    chaine = [x.strip() for x in request.META.get("HTTP_X_FORWARDED_FOR", "").split(",") if x.strip()]
    return chaine[-n] if n and len(chaine) >= n else request.META.get("REMOTE_ADDR", "")


def agent(request):
    """L'appareil annoncé par le navigateur, borné : c'est une indication pour l'écran, jamais une preuve."""
    return str(request.META.get("HTTP_USER_AGENT", ""))[:300]


def ouvrir(utilisateur_id, ip="", session=None):
    with connection.cursor() as c:
        c.execute("SELECT ouvrir_contexte(%s, %s, %s)", [utilisateur_id, ip, session])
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


def ouvrir_session(request, user):
    """Ouvre la ligne de session d'un compte qui vient de s'authentifier et la retient dans la session Django.

    `user` est passé par la vue : à la connexion, l'authentification DRF n'a pas encore de compte à rendre.
    """
    with connection.cursor() as c:
        c.execute("SELECT ouvrir_session(%s, %s, %s, %s)",
                  [user.pk, request.session.session_key or "", adresse_ip(request), agent(request)])
        identifiant = c.fetchone()[0]
    request.session[SESSION] = str(identifiant)
    request.session["nb_requetes"] = 0
    request.session["touche"] = time.time()
    return identifiant


def fermer_session(request, par="deconnexion"):
    """Ferme la session : sa durée et son nombre de requêtes sont posés une dernière fois."""
    identifiant = request.session.get(SESSION)
    if not identifiant:
        return
    with connection.cursor() as c:
        c.execute("SELECT fermer_session(%s, %s, %s)",
                  [identifiant, request.session.get("nb_requetes", 0), par])


def refuser_connexion(courriel, request, motif):
    """Une tentative refusée : le compte (s'il existe), l'adresse et le motif. Jamais le mot de passe ni le code."""
    with connection.cursor() as c:
        c.execute("SELECT journaliser_refus(%s, %s, %s, %s)",
                  [courriel, adresse_ip(request), agent(request), motif])


def noter_refus(request, courriel, motif):
    """Met un refus de côté : le middleware l'écrit **après** la transaction.

    Une requête rejetée est annulée (`transaction.set_rollback`) pour qu'elle n'écrive rien ; la trace du refus,
    elle, doit survivre — y compris quand elle vient d'un navigateur déjà connecté.
    """
    http = getattr(request, "_request", request)
    http.refus_connexion = (courriel, motif)


def toucher(request):
    """Compte la page et prolonge la session au plus une fois par `TOUCHER` secondes."""
    session = request.session
    identifiant = session.get(SESSION)
    if not identifiant:
        return  # déconnecté pendant la requête : il n'y a plus de session à prolonger
    session["nb_requetes"] = session.get("nb_requetes", 0) + 1
    maintenant = time.time()
    if maintenant - session.get("touche", 0) < TOUCHER:
        return
    session["touche"] = maintenant
    with connection.cursor() as c:
        c.execute("SELECT toucher_session(%s, %s)", [identifiant, session["nb_requetes"]])


def journaliser_lecture(table, objet=None, details=None):
    """Une lecture sensible (un export, une pièce téléchargée, le journal) s'écrit dans le journal d'audit."""
    with connection.cursor() as c:
        c.execute("SELECT journaliser_lecture(%s, %s, %s::jsonb)",
                  [table, str(objet) if objet else None,
                   json.dumps(details, ensure_ascii=False) if details is not None else None])


def tracer(request, statut, debut):
    """Trace détaillée (`TRACE_DETAILLEE=1`) : la ligne de `journal_requete`, effacée au-delà de 7 jours."""
    with connection.cursor() as c:
        c.execute("SELECT tracer_requete(%s, %s, %s, %s)",
                  [request.method, request.path, statut, int((time.monotonic() - debut) * 1000)])


class ContexteMiddleware:
    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        request.contexte_ouvert = False
        request.refus_connexion = None
        if not request.user.is_authenticated:
            reponse = self.get_response(request)  # connexion, santé : aucune donnée métier accessible
        else:
            reponse = self._avec_contexte(request)
        self._ecrire_refus(request)
        return reponse

    def _avec_contexte(self, request):
        debut = time.monotonic()
        with transaction.atomic():
            session = request.session.get(SESSION)
            request.contexte_ouvert = ouvrir(request.user.pk, adresse_ip(request), session)
            reponse = self.get_response(request)
            if reponse.status_code >= 400:
                transaction.set_rollback(True)  # une requête refusée n'écrit rien, même à moitié
            else:
                if session:
                    toucher(request)
                if settings.TRACE_DETAILLEE:
                    tracer(request, reponse.status_code, debut)
            return reponse

    def _ecrire_refus(self, request):
        """Le refus de connexion s'écrit hors transaction : il survivrait à l'annulation de sa propre requête."""
        if request.refus_connexion:
            courriel, motif = request.refus_connexion
            refuser_connexion(courriel, request, motif)

    def process_view(self, request, vue, args, kwargs):
        """Appelé juste avant la vue, dans la transaction ouverte par `__call__`."""
        if (request.contexte_ouvert and request.method not in ("GET", "HEAD", "OPTIONS")
                and not getattr(vue, "verrou_differe", False)):
            verrouiller_ecriture()
