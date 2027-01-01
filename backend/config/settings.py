from decimal import ROUND_HALF_UP, DefaultContext, setcontext
from pathlib import Path

import environ
from django.core.exceptions import ImproperlyConfigured

BASE_DIR = Path(__file__).resolve().parent.parent
DefaultContext.prec = 28
DefaultContext.rounding = ROUND_HALF_UP
setcontext(DefaultContext)

env = environ.Env()
environ.Env.read_env(BASE_DIR / ".env")

SECRET_KEY = env("SECRET_KEY")
DEBUG = env.bool("DEBUG", default=False)
ALLOWED_HOSTS = env.list("ALLOWED_HOSTS", default=[])
CSRF_TRUSTED_ORIGINS = env.list("CSRF_TRUSTED_ORIGINS", default=[])
# UGP_ROLE=proprietaire : posé à la main pour `migrate`, l'amorçage et les tests. Jamais par le serveur.
PROPRIETAIRE = env("UGP_ROLE", default="") == "proprietaire"

INSTALLED_APPS = [
    "django.contrib.auth",
    "django.contrib.contenttypes",
    "django.contrib.sessions",
    "django_otp",
    "django_otp.plugins.otp_totp",
    "django_otp.plugins.otp_static",
    "rest_framework",
    "ugp",
]
MIDDLEWARE = [
    "django.middleware.security.SecurityMiddleware",
    "django.middleware.clickjacking.XFrameOptionsMiddleware",  # nginx pose aussi l'en-tête
    "django.contrib.sessions.middleware.SessionMiddleware",
    "django.middleware.common.CommonMiddleware",
    "django.middleware.csrf.CsrfViewMiddleware",
    "django.contrib.auth.middleware.AuthenticationMiddleware",
    "django_otp.middleware.OTPMiddleware",
    "ugp.contexte.ContexteMiddleware",  # après l'authentification, toujours en dernier
]
ROOT_URLCONF = "config.urls"
AUTH_USER_MODEL = "ugp.Utilisateur"
DEFAULT_AUTO_FIELD = "django.db.models.BigAutoField"
LANGUAGE_CODE = "fr"
TIME_ZONE = "Africa/Djibouti"
USE_TZ = True

base = env.db("DATABASE_OWNER_URL" if PROPRIETAIRE else "DATABASE_URL")
# jit=off : sous la RLS, PostgreSQL surestime le coût et compile pendant des secondes des requêtes de quelques ms.
base["OPTIONS"] = {"options": "-c search_path=ugp -c statement_timeout=30000 -c lock_timeout=10000 -c jit=off"}
# Pooler en mode transaction (Supabase, port 6543) : pas de requêtes préparées nommées, elles
# seraient créées sur un serveur et réutilisées sur un autre.
if env.bool("POOLER", default=False):
    base["OPTIONS"]["prepare_threshold"] = None
if not DEBUG and not PROPRIETAIRE:
    base["CONN_MAX_AGE"] = 60
base["OPTIONS"] |= {"sslmode": env("DB_SSLMODE")} if env("DB_SSLMODE", default="") else {}
base["TIME_ZONE"] = TIME_ZONE  # `current_date` de la base = le jour à Djibouti, pas à Londres
DATABASES = {"default": base}

# Compteurs de tentatives partagés entre les processus, sans service de plus à exploiter.
# Au-delà de MAX_ENTRIES, Django efface des lignes encore valables : avec 300 (le défaut), quelques centaines
# d'adresses inventées remettaient à zéro le compteur du compte visé.
CACHES = {"default": {"BACKEND": "django.core.cache.backends.db.DatabaseCache", "LOCATION": "cache_technique",
                      "OPTIONS": {"MAX_ENTRIES": 100_000}}}

AUTH_PASSWORD_VALIDATORS = [
    {"NAME": f"django.contrib.auth.password_validation.{n}", "OPTIONS": o}
    for n, o in [
        ("UserAttributeSimilarityValidator", {"user_attributes": ["courriel", "nom_complet"]}),
        ("MinimumLengthValidator", {"min_length": 12}),
        ("CommonPasswordValidator", {}),
        ("NumericPasswordValidator", {}),
    ]
]
SESSION_COOKIE_HTTPONLY = True
SESSION_COOKIE_SAMESITE = CSRF_COOKIE_SAMESITE = "Lax"
SESSION_COOKIE_AGE = 30 * 60  # 30 minutes d'inactivité
SESSION_SAVE_EVERY_REQUEST = True
SESSION_ENGINE = "ugp.sessions"  # la même table que celle de Django, avec deux allers-retours de moins
SECURE_CONTENT_TYPE_NOSNIFF = True
SECURE_REFERRER_POLICY = "same-origin"
DATA_UPLOAD_MAX_MEMORY_SIZE = 11 * 1024 * 1024
DOSSIER_FICHIERS = Path(env("DOSSIER_FICHIERS", default=str(BASE_DIR / "fichiers")))
# ClamAV avant l'enregistrement d'une pièce jointe : obligatoire hors développement (plan, §8.3).
ANTIVIRUS = env.bool("ANTIVIRUS", default=not DEBUG)
# Double facteur obligatoire pour ces rôles (plan, §5). Interrupteur d'exploitation : DOUBLE_FACTEUR=0
# le suspend le temps d'une recette (à remettre ensuite) ; le défaut reste l'obligation.
DOUBLE_FACTEUR = env.bool("DOUBLE_FACTEUR", default=True)
ROLES_AVEC_CODE = ({"administrateur", "gestionnaire", "decideur", "responsable_entite"}
                   if DOUBLE_FACTEUR else set())
OTP_TOTP_ISSUER = "Suivi des dons"
# Trace détaillée (journal_requete) : une ligne par requête, à n'allumer que pour une enquête (7 jours au plus,
# voir `purger_journaux`). Éteinte, le journal d'audit et les lectures sensibles suffisent.
TRACE_DETAILLEE = env.bool("TRACE_DETAILLEE", default=False)

REST_FRAMEWORK = {
    "DEFAULT_AUTHENTICATION_CLASSES": ["rest_framework.authentication.SessionAuthentication"],
    "DEFAULT_PERMISSION_CLASSES": ["ugp.acces.SessionComplete"],  # fermé par défaut
    "DEFAULT_RENDERER_CLASSES": ["rest_framework.renderers.JSONRenderer"],
    "DEFAULT_PARSER_CLASSES": ["ugp.corps.ObjetJSON"],
    "EXCEPTION_HANDLER": "ugp.erreurs.gestionnaire",
    "DEFAULT_THROTTLE_RATES": {"connexion_ip": "30/min", "connexion_compte": "8/hour"},
    "NUM_PROXIES": env.int("NUM_PROXIES", default=0),
    "COERCE_DECIMAL_TO_STRING": True,  # un montant voyage en texte, jamais en nombre JSON
    "URL_FORMAT_OVERRIDE": None,
}

if not DEBUG:
    if len(SECRET_KEY) < 50:
        raise ImproperlyConfigured("SECRET_KEY trop courte (50 caractères au moins)")
    if not PROPRIETAIRE and env("DATABASE_OWNER_URL", default=""):
        raise ImproperlyConfigured("DATABASE_OWNER_URL ne doit pas être présent sur le serveur web")
    SECURE_PROXY_SSL_HEADER = ("HTTP_X_FORWARDED_PROTO", "https")
    SECURE_SSL_REDIRECT = SESSION_COOKIE_SECURE = CSRF_COOKIE_SECURE = True
    SECURE_HSTS_SECONDS = 31536000
    SECURE_HSTS_INCLUDE_SUBDOMAINS = True
    SECURE_HSTS_PRELOAD = True

LOGGING = {
    "version": 1, "disable_existing_loggers": False,
    "handlers": {"console": {"class": "logging.StreamHandler"}},
    "root": {"handlers": ["console"], "level": "INFO"},
}
