"""Connexion, profil, mot de passe, double facteur et codes de secours (plan, §8)."""
import logging

from django.contrib.auth import authenticate, login, logout, update_session_auth_hash
from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError as ErreurDjango
from django.db import connection
from django.utils.decorators import method_decorator
from django.views.decorators.csrf import csrf_protect, ensure_csrf_cookie
from django_otp import devices_for_user
from django_otp import login as valider_facteur
from django_otp.plugins.otp_static.models import StaticDevice, StaticToken
from django_otp.plugins.otp_totp.models import TOTPDevice
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView

from ..acces import Connecte, ParCompte, ParIP, SessionComplete, etape_manquante
from ..contexte import fermer_session, noter_refus, ouvrir_session
from ..erreurs import reponse
from ..models import Organisation

journal = logging.getLogger("ugp.securite")
NB_CODES_SECOURS = 10


@api_view(["GET"])
@permission_classes([AllowAny])
def sante(request):
    with connection.cursor() as c:
        c.execute("SELECT 1")
    return Response({"etat": "ok"})


class Connexion(APIView):
    authentication_classes = []
    permission_classes = [AllowAny]
    throttle_classes = [ParIP, ParCompte]

    @method_decorator(ensure_csrf_cookie)
    def get(self, request):
        return Response(status=204)  # donne le jeton CSRF avant l'envoi du formulaire

    @method_decorator(csrf_protect)
    def post(self, request):
        courriel = str(request.data.get("courriel", "")).strip().lower()
        user = authenticate(request, username=courriel, password=str(request.data.get("mot_de_passe", "")))
        if user is None:
            noter_refus(request, courriel, "IDENTIFIANTS_INVALIDES")
            journal.warning("connexion refusée")
            return reponse(401, "IDENTIFIANTS_INVALIDES")
        facteurs = list(devices_for_user(user, confirmed=True))
        facteur = None
        if facteurs:  # application d'authentification ou code de secours : le premier qui répond
            code = str(request.data.get("code", "")).strip()
            if not code:
                noter_refus(request, courriel, "CODE_REQUIS")
                return reponse(401, "CODE_REQUIS")
            facteur = next((f for f in facteurs if f.verify_token(code)), None)
            if facteur is None:
                noter_refus(request, courriel, "CODE_REFUSE")
                journal.warning("code refusé pour %s", user.pk)
                return reponse(401, "IDENTIFIANTS_INVALIDES")
        login(request._request, user)
        if facteur is not None:
            valider_facteur(request._request, facteur)
        ouvrir_session(request, user)  # la ligne du journal des connexions, liée à cette session
        journal.info("connexion de %s", user.pk)
        return Response(status=204)  # l'écran appelle ensuite /api/moi, qui dit l'étape suivante


connexion = Connexion.as_view()


@api_view(["POST"])
@permission_classes([Connecte])
def deconnexion(request):
    fermer_session(request)  # la durée de la session s'arrête ici
    logout(request._request)
    return Response(status=204)


@api_view(["GET"])
@permission_classes([Connecte])
def moi(request):
    u = request.user
    return Response({"id": u.pk, "nom": u.nom_complet, "fonction": u.fonction, "role": u.role,
                     "organisation": Organisation.objects.values_list("nom", flat=True).first(),  # RLS : la sienne
                     "langue": u.langue, "centrale": u.est_centrale, "entite_id": u.entite_id,
                     "etape": etape_manquante(u)})


@api_view(["POST"])
@permission_classes([Connecte])
def changer_mot_de_passe(request):
    u, nouveau = request.user, str(request.data.get("nouveau", ""))
    if not u.check_password(str(request.data.get("actuel", ""))):
        return reponse(422, "SAISIE_INVALIDE", "actuel")
    if u.check_password(nouveau):  # sinon le mot de passe provisoire, connu d'un autre, resterait en place
        return reponse(422, "SAISIE_INVALIDE", "nouveau")
    try:
        validate_password(nouveau, u)
    except ErreurDjango:
        return reponse(422, "SAISIE_INVALIDE", "nouveau")
    u.set_password(nouveau)
    u.doit_changer_mdp = False
    u.save(update_fields=["password", "doit_changer_mdp"])
    update_session_auth_hash(request._request, u)  # les autres sessions du compte tombent
    journal.info("mot de passe changé pour %s", u.pk)
    return Response(status=204)


@api_view(["POST"])
@permission_classes([Connecte])
def double_facteur(request):
    """Sans code : crée un secret et rend l'adresse otpauth. Avec code : confirme."""
    if TOTPDevice.objects.filter(user=request.user, confirmed=True).exists():
        return reponse(409, "DEJA_EXISTANT")  # une perte d'appareil passe par l'administrateur
    code = str(request.data.get("code", "")).strip()
    facteur = TOTPDevice.objects.filter(user=request.user, confirmed=False).first()
    if not code:
        TOTPDevice.objects.filter(user=request.user, confirmed=False).delete()
        facteur = TOTPDevice.objects.create(user=request.user, name="principal", confirmed=False)
        return Response({"adresse": facteur.config_url})
    if facteur is None or not facteur.verify_token(code):
        return reponse(422, "SAISIE_INVALIDE", "code")
    facteur.confirmed = True
    facteur.save()
    valider_facteur(request._request, facteur)
    return Response(status=204)


@api_view(["POST"])
@permission_classes([SessionComplete])
def codes_secours(request):
    """Rend 10 codes à usage unique, montrés une seule fois ; les précédents cessent de marcher.

    Ils remplacent une application perdue : sans application, ils deviendraient un second facteur qui
    s'épuise, et le compte se fermerait tout seul.
    """
    if not TOTPDevice.objects.filter(user=request.user, confirmed=True).exists():
        return reponse(403, "DOUBLE_FACTEUR_REQUIS")
    StaticDevice.objects.filter(user=request.user).delete()
    appareil = StaticDevice.objects.create(user=request.user, name="secours", confirmed=True)
    codes = [StaticToken.random_token() for _ in range(NB_CODES_SECOURS)]
    for code in codes:
        StaticToken.objects.create(device=appareil, token=code)
    journal.info("codes de secours régénérés pour %s", request.user.pk)
    return Response({"codes": codes}, status=201)
