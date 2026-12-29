import logging

from django.contrib.auth import authenticate, login, logout, update_session_auth_hash
from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError as ErreurDjango
from django.db import connection
from django.shortcuts import get_object_or_404
from django.utils.decorators import method_decorator
from django.views.decorators.csrf import csrf_protect, ensure_csrf_cookie
from django_otp import devices_for_user
from django_otp import login as valider_facteur
from django_otp.plugins.otp_totp.models import TOTPDevice
from rest_framework import serializers
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView

from .acces import Connecte, ParCompte, ParIP, SessionComplete, etape_manquante
from .erreurs import reponse
from .models import Don, DonVue

journal = logging.getLogger("ugp.securite")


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
        user = authenticate(request, username=str(request.data.get("courriel", "")).strip().lower(),
                            password=str(request.data.get("mot_de_passe", "")))
        if user is None:
            journal.warning("connexion refusée")
            return reponse(401, "IDENTIFIANTS_INVALIDES")
        facteur = next(devices_for_user(user, confirmed=True), None)
        if facteur is not None:
            code = str(request.data.get("code", "")).strip()
            if not code:
                return reponse(401, "CODE_REQUIS")
            if not facteur.verify_token(code):
                journal.warning("code refusé pour %s", user.pk)
                return reponse(401, "IDENTIFIANTS_INVALIDES")
        login(request._request, user)
        if facteur is not None:
            valider_facteur(request._request, facteur)
        journal.info("connexion de %s", user.pk)
        return Response(status=204)  # l'écran appelle ensuite /api/moi, qui dit l'étape suivante


connexion = Connexion.as_view()


@api_view(["POST"])
@permission_classes([Connecte])
def deconnexion(request):
    logout(request._request)
    return Response(status=204)


@api_view(["GET"])
@permission_classes([Connecte])
def moi(request):
    u = request.user
    return Response({"id": u.pk, "nom": u.nom_complet, "fonction": u.fonction, "role": u.role,
                     "langue": u.langue, "centrale": u.est_centrale, "etape": etape_manquante(u)})


@api_view(["POST"])
@permission_classes([Connecte])
def changer_mot_de_passe(request):
    u, nouveau = request.user, str(request.data.get("nouveau", ""))
    if not u.check_password(str(request.data.get("actuel", ""))):
        return reponse(422, "SAISIE_INVALIDE", "actuel")
    try:
        validate_password(nouveau, u)
    except ErreurDjango:
        return reponse(422, "SAISIE_INVALIDE", "nouveau")
    u.set_password(nouveau)
    u.doit_changer_mdp = False
    u.save(update_fields=["password", "doit_changer_mdp"])
    update_session_auth_hash(request._request, u)  # les autres sessions du compte tombent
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


class DonLecture(serializers.ModelSerializer):
    class Meta:
        model = DonVue
        fields = "__all__"


class DonSaisie(serializers.ModelSerializer):
    id = serializers.UUIDField()  # choisi par le client : rejouer l'envoi donne 409, jamais un doublon

    class Meta:
        model = Don
        fields = ["id", "code", "intitule", "donateur_id", "nature", "devise", "montant_initial",
                  "date_signature", "date_debut", "date_fin"]


@api_view(["GET", "POST"])
@permission_classes([SessionComplete])
def dons(request):
    if request.method == "GET":
        return Response(DonLecture(DonVue.objects.order_by("code")[:200], many=True).data)
    saisie = DonSaisie(data=request.data)
    saisie.is_valid(raise_exception=True)
    # aucun filtre ni contrôle d'organisation ici : la RLS et les déclencheurs s'en chargent
    Don(org_id=request.user.org_id, cree_par=request.user.pk, **saisie.validated_data).save(force_insert=True)
    return Response(DonLecture(get_object_or_404(DonVue, pk=saisie.validated_data["id"])).data, 201)


@api_view(["GET"])
def don(request, id):
    return Response(DonLecture(get_object_or_404(DonVue, pk=id)).data)
