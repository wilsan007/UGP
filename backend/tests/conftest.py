"""Lancer avec UGP_ROLE=proprietaire : la base de test est créée par ugp_owner, puis chaque test
passe sous le rôle ugp_app, qui subit la RLS."""
from pathlib import Path

import pytest
from django.core.cache import cache
from django.core.management import call_command
from django.db import connection
from django_otp.oath import TOTP
from django_otp.plugins.otp_totp.models import TOTPDevice
from rest_framework.test import APIClient

from ugp.models import Utilisateur

MDP = "un-mot-de-passe-de-test"
DONNEES = Path(__file__).parent / "donnees.sql"


def fermer_contexte():
    with connection.cursor() as c:
        c.execute("SELECT set_config(k, '', true) FROM unnest(ARRAY['app.org_id','app.user_id',"
                  "'app.entite_id','app.role','app.portee','app.ip']) k")


class Client(APIClient):
    """En production le contexte meurt avec la transaction. Ici le test entier est UNE transaction : on
    efface donc le contexte avant chaque requête, sinon celui de la requête précédente resterait posé."""

    def request(self, **kwargs):
        fermer_contexte()
        return super().request(**kwargs)


@pytest.fixture(scope="session")
def django_db_modify_db_settings():
    """ugp_owner n'a pas CREATEDB : la base test_ugp est préparée à l'avance (plan, §9)."""


@pytest.fixture(scope="session")
def django_db_setup(django_db_blocker):
    with django_db_blocker.unblock():
        assert connection.settings_dict["NAME"].startswith("test_"), "jamais sur une vraie base"
        with connection.cursor() as c:
            # recréer le schéma efface ses droits par défaut : les mêmes que dans 00_roles.sql
            c.execute("""DROP SCHEMA ugp CASCADE; CREATE SCHEMA ugp; GRANT USAGE ON SCHEMA ugp TO ugp_app;
                ALTER DEFAULT PRIVILEGES IN SCHEMA ugp GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO ugp_app;
                ALTER DEFAULT PRIVILEGES IN SCHEMA ugp GRANT USAGE, SELECT ON SEQUENCES TO ugp_app""")
        call_command("migrate", verbosity=0)
        call_command("createcachetable", verbosity=0)
        with connection.cursor() as c:
            c.execute(DONNEES.read_text(encoding="utf-8"))
        for u in Utilisateur.objects.all():
            u.set_password(MDP)
            u.doit_changer_mdp = False
            u.save()


@pytest.fixture(autouse=True)
def role_applicatif(db):
    with connection.cursor() as c:
        c.execute("SET LOCAL ROLE ugp_app")
    cache.clear()


@pytest.fixture
def connecter():
    """connecter("gestion") → client dont la session est complète, double facteur compris."""

    def _(nom):
        fermer_contexte()  # sinon les comptes d'une autre organisation sont invisibles
        u = Utilisateur.objects.get(courriel=f"{nom}@test.dj")
        client = Client()
        corps = {"courriel": u.courriel, "mot_de_passe": MDP}
        if u.role not in ("point_focal", "lecteur"):
            f, _ = TOTPDevice.objects.get_or_create(user=u, name="t", defaults={"confirmed": True})
            corps["code"] = f"{TOTP(f.bin_key).token():06d}"
        r = client.post("/api/connexion", corps, format="json")
        assert r.status_code == 204, r.data
        return client

    return _
