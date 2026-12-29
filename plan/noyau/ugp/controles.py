"""Refuse de servir avec un rôle qui contournerait la RLS. Joué par `manage.py check --database default`."""
from django.conf import settings
from django.core.checks import Error, Tags, register
from django.db import connection


@register(Tags.database)
def role_soumis_a_la_rls(app_configs, databases=None, **_):
    if not databases or settings.PROPRIETAIRE:
        return []
    with connection.cursor() as c:
        c.execute("SELECT rolname, rolsuper OR rolbypassrls FROM pg_roles WHERE rolname = current_user")
        nom, contourne = c.fetchone()
    if contourne or nom != "ugp_app":
        return [Error(f"Le rôle {nom} ne convient pas : attendu ugp_app, sans BYPASSRLS.", id="ugp.E001")]
    return []
