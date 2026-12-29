"""Lot 11 — durcissement : chaque ligne du tableau du §11 a sa preuve ici ou dans un autre lot."""
import re
import shutil
import subprocess
import uuid
from pathlib import Path

import pytest
from django.conf import settings

from tests.conftest import MDP, Client

DON_B = "00000000-0000-0000-0000-0000000000d2"
P_EAU = "00000000-0000-0000-0000-0000000000e2"

ADRESSES_EAU = [f"/api/dons/{DON_B}", f"/api/dons/{DON_B}/avenants", f"/api/dons/{DON_B}/versements",
                f"/api/dons/{DON_B}/obligations", f"/api/projets/{P_EAU}", f"/api/projets/{P_EAU}/allocations",
                f"/api/projets/{P_EAU}/jalons"]

LISTES = ["/api/dons", "/api/donateurs", "/api/projets", "/api/decaissements", "/api/rapports", "/api/ptba",
          "/api/domaines", "/api/entites", "/api/taux", "/api/besoins", "/api/documents"]


@pytest.mark.parametrize("adresse", ADRESSES_EAU)
def test_un_autre_ministere_recoit_404(adresse, connecter):
    assert connecter("resp.eau").get(adresse).status_code == 200
    assert connecter("focal.sante").get(adresse).status_code == 404


@pytest.mark.parametrize("adresse", ADRESSES_EAU)
def test_une_autre_organisation_recoit_404(adresse, connecter):
    assert connecter("gestion.b").get(adresse).status_code == 404


def test_ecrire_chez_l_autre_est_refuse(connecter):
    sante = connecter("focal.sante")
    r = sante.post(f"/api/dons/{DON_B}/versements", {"id": str(uuid.uuid4()), "date_prevue": "2027-01-01",
                                                    "montant_prevu": "10.00"}, format="json")
    assert r.status_code in (403, 404, 422)
    assert sante.patch(f"/api/projets/{P_EAU}", {"intitule": "Détournement"},
                       format="json").status_code in (403, 404)


@pytest.mark.parametrize("adresse", LISTES)
def test_un_tri_hors_liste_fermee_donne_422(adresse, connecter):
    """Le tri vient d'une liste fermée : une chaîne SQL dans `tri` ne peut pas atteindre la base."""
    r = connecter("gestion").get(adresse, {"tri": "code; DROP TABLE don"})
    assert (r.status_code, r.data["champ"]) == (422, "tri")


def test_aucune_requete_sql_n_est_composee_en_texte():
    """Toute requête passe par un texte constant et des paramètres liés (`%s`) ou `psycopg.sql`."""
    dossier = Path(__file__).resolve().parents[1] / "ugp"
    for fichier in dossier.rglob("*.py"):
        texte = fichier.read_text(encoding="utf-8")
        assert not re.search(r"execute\(\s*f[\"']", texte), fichier
        assert not re.search(r"execute\([^)]*%\s*\(", texte), fichier
        assert not re.search(r"execute\([^)]*\.format\(", texte), fichier
        assert not re.search(r"(SELECT|INSERT|UPDATE|DELETE)[^\"']*[\"']\s*\+", texte), fichier


def test_un_texte_piege_revient_comme_du_texte(connecter):
    """L'API ne rend jamais de HTML : une charge `<script>` reste une chaîne de données."""
    gestion = connecter("gestion")
    corps = {"id": str(uuid.uuid4()), "code": "DON-XSS", "intitule": "<script>alert(1)</script>",
             "devise": "USD", "montant_initial": "10.00", "donateur_id": "00000000-0000-0000-0000-0000000000d0",
             "date_debut": "2027-01-01", "date_fin": "2028-01-01"}
    r = gestion.post("/api/dons", corps, format="json")
    assert r.status_code == 201
    assert r.data["intitule"] == "<script>alert(1)</script>"
    assert r["Content-Type"].startswith("application/json")


def test_les_reglages_de_session_sont_ceux_du_plan():
    assert settings.SESSION_COOKIE_HTTPONLY is True
    assert settings.SESSION_COOKIE_SAMESITE == settings.CSRF_COOKIE_SAMESITE == "Lax"
    assert settings.SESSION_COOKIE_AGE == 30 * 60
    assert settings.SESSION_SAVE_EVERY_REQUEST is True
    assert settings.SECURE_CONTENT_TYPE_NOSNIFF is True
    assert settings.SECURE_REFERRER_POLICY == "same-origin"
    assert "django.middleware.csrf.CsrfViewMiddleware" in settings.MIDDLEWARE
    assert settings.REST_FRAMEWORK["DEFAULT_PERMISSION_CLASSES"] == ["ugp.acces.SessionComplete"]
    assert settings.REST_FRAMEWORK["COERCE_DECIMAL_TO_STRING"] is True  # un montant n'est jamais un nombre JS


def test_aucun_fichier_env_n_est_versionne():
    git = shutil.which("git")
    if git is None:
        pytest.skip("git n'est pas disponible")
    racine = Path(__file__).resolve().parents[2]
    sortie = subprocess.run([git, "ls-files"], capture_output=True, text=True, cwd=racine,  # noqa: S603
                            check=False)
    assert sortie.returncode == 0
    assert not [ligne for ligne in sortie.stdout.splitlines() if ligne.endswith("/.env") or ligne == ".env"]


def test_le_double_facteur_peut_etre_suspendu_par_reglage(settings):
    """DOUBLE_FACTEUR=0 (recette seulement) : un rôle à code entre avec son seul mot de passe.

    Le défaut reste l'obligation : `test_noyau.py::test_double_facteur_exige_puis_active` le vérifie.
    """
    settings.ROLES_AVEC_CODE = set()
    client = Client()
    corps = {"courriel": "gestion@test.dj", "mot_de_passe": MDP}
    assert client.post("/api/connexion", corps, format="json").status_code == 204
    assert client.get("/api/moi").data["etape"] is None
    assert client.get("/api/dons").status_code == 200

