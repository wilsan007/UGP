import re
import uuid
from pathlib import Path

import pytest
from django.db import connection

from tests.conftest import MDP, Client
from ugp.messages import MESSAGES
from ugp.models import Utilisateur

DON_B = "00000000-0000-0000-0000-0000000000d2"


def corps_don(**k):
    return {"id": str(uuid.uuid4()), "code": "DON-X", "intitule": "Neuf", "devise": "USD", "montant_initial": "10.50",
            "donateur_id": "00000000-0000-0000-0000-0000000000d0", "date_debut": "2027-01-01",
            "date_fin": "2028-01-01"} | k


def test_le_role_de_test_subit_la_rls():
    with connection.cursor() as c:
        c.execute("SELECT current_user, (SELECT count(*) FROM don)")
        assert c.fetchone() == ("ugp_app", 0)


def test_tout_est_ferme_sans_connexion():
    assert Client().get("/api/dons").status_code in (401, 403)


def test_isolation_par_ministere(connecter):
    centrale, sante = connecter("gestion"), connecter("focal.sante")
    # §8.1 : une liste rend {lignes, total}
    assert [d["code"] for d in centrale.get("/api/dons").data["lignes"]] == ["DON-A", "DON-B"]
    assert [d["code"] for d in sante.get("/api/dons").data["lignes"]] == ["DON-A"]
    assert sante.get(f"/api/dons/{DON_B}").status_code == 404
    assert connecter("gestion.b").get("/api/dons").data == {"lignes": [], "total": 0}


def test_creation_rejouee_sans_doublon_et_montant_en_texte(connecter):
    c, corps = connecter("gestion"), corps_don()
    r = c.post("/api/dons", corps, format="json")
    assert (r.status_code, r.data["montant"]) == (201, "10.50")
    r = c.post("/api/dons", corps, format="json")
    assert (r.status_code, r.data["code"]) == (409, "DEJA_EXISTANT")
    assert len(c.get("/api/dons").data["lignes"]) == 3  # la connexion reste utilisable après un refus


def test_un_ministere_ne_cree_pas_de_don(connecter):
    r = connecter("focal.sante").post("/api/dons", corps_don(), format="json")
    # §5 : l'API applique le tableau des rôles avant la base (`roles("gestionnaire", centrale=True)`)
    assert (r.status_code, r.data["code"]) == (403, "ROLE_NON_AUTORISE")


def test_double_facteur_exige_puis_active():
    c = Client()
    r = c.post("/api/connexion", {"courriel": "gestion@test.dj", "mot_de_passe": MDP}, format="json")
    assert r.status_code == 204
    r = c.get("/api/dons")
    assert (r.status_code, r.data["code"]) == (403, "DOUBLE_FACTEUR_REQUIS")
    assert c.get("/api/moi").data["etape"] == "DOUBLE_FACTEUR_REQUIS"
    assert c.post("/api/moi/double-facteur", {}, format="json").data["adresse"].startswith("otpauth://totp/")
    from django_otp.oath import TOTP
    from django_otp.plugins.otp_totp.models import TOTPDevice

    code = TOTP(TOTPDevice.objects.get().bin_key).token()
    assert c.post("/api/moi/double-facteur", {"code": f"{code:06d}"}, format="json").status_code == 204
    assert c.get("/api/dons").status_code == 200


def test_mot_de_passe_provisoire_puis_change():
    with connection.cursor() as cur:
        cur.execute("RESET ROLE; UPDATE utilisateur SET doit_changer_mdp=true WHERE courriel='focal.sante@test.dj';"
                    "SET LOCAL ROLE ugp_app")
    c = Client()
    c.post("/api/connexion", {"courriel": "focal.sante@test.dj", "mot_de_passe": MDP}, format="json")
    assert c.get("/api/dons").data["code"] == "MOT_DE_PASSE_A_CHANGER"
    r = c.post("/api/moi/mot-de-passe", {"actuel": MDP, "nouveau": "court"}, format="json")
    assert (r.status_code, r.data["champ"]) == (422, "nouveau")
    r = c.post("/api/moi/mot-de-passe", {"actuel": MDP, "nouveau": "une-phrase-assez-longue"}, format="json")
    assert r.status_code == 204
    assert c.get("/api/dons").status_code == 200


def test_tentatives_limitees_par_compte():
    c, corps = Client(), {"courriel": "gestion@test.dj", "mot_de_passe": "faux"}
    assert [c.post("/api/connexion", corps, format="json").status_code for _ in range(9)] == [401] * 8 + [429]


def test_connexion_exige_le_jeton_csrf():
    c = Client(enforce_csrf_checks=True)
    corps = {"courriel": "focal.sante@test.dj", "mot_de_passe": MDP}
    assert c.post("/api/connexion", corps, format="json").status_code == 403
    jeton = c.get("/api/connexion").cookies["csrftoken"].value
    assert c.post("/api/connexion", corps, format="json", HTTP_X_CSRFTOKEN=jeton).status_code == 204


def test_compte_desactive_perd_l_acces_tout_de_suite(connecter):
    c = connecter("focal.sante")
    with connection.cursor() as cur:
        cur.execute("RESET ROLE; UPDATE utilisateur SET is_active=false WHERE courriel='focal.sante@test.dj';"
                    "SET LOCAL ROLE ugp_app")
    assert c.get("/api/dons").status_code in (401, 403)


def test_chaque_code_du_sql_a_un_message():
    regles = "\n".join(f.read_text() for f in sorted(Path("ugp/migrations/sql").glob("*.sql")))
    codes = set(re.findall(r"refuser\('([A-Z_]+)'\)", regles))
    codes |= {"CONTROLE_" + x for x in re.findall(r"RETURN QUERY SELECT '([A-Z_]+)'", regles)}
    assert codes - set(MESSAGES) == set()


@pytest.mark.parametrize("courriel", ["GESTION@test.dj", " gestion@test.dj "])
def test_courriel_insensible_a_la_casse(courriel):
    assert Utilisateur.objects.get_by_natural_key(courriel).nom_complet == "Gestion"


def test_une_vue_en_erreur_n_ecrit_rien(connecter):
    """Le middleware annule tout dès que la réponse est une erreur, même si la vue avait déjà écrit."""
    from django.contrib.sessions.middleware import SessionMiddleware
    from django.http import HttpResponse
    from django.test import RequestFactory

    from ugp.contexte import ContexteMiddleware

    u = Utilisateur.objects.get(courriel="gestion@test.dj")

    def vue(request):
        with connection.cursor() as cur:
            cur.execute("INSERT INTO domaine(org_id,code,nom) VALUES (app_org(),'ZZ','x')")
        return HttpResponse(status=422)

    requete = RequestFactory().post("/")
    SessionMiddleware(lambda r: None).process_request(requete)
    requete.user = u
    ContexteMiddleware(vue)(requete)
    with connection.cursor() as cur:
        cur.execute("SELECT ouvrir_contexte(%s,''), (SELECT count(*) FROM domaine WHERE code='ZZ')", [u.pk])
        assert cur.fetchone()[1] == 0


def test_alerte_inseree_une_seule_fois(connecter):
    """Le modèle à suivre pour les alertes : ON CONFLICT DO NOTHING sur (utilisateur_id, cle)."""
    u = Utilisateur.objects.get(courriel="gestion@test.dj")
    with connection.cursor() as cur:
        cur.execute("SELECT ouvrir_contexte(%s,'')", [u.pk])
        for _ in range(2):
            cur.execute("INSERT INTO notification(org_id,utilisateur_id,type,cle,message) "
                        "VALUES (app_org(),app_user(),'T','k','m') ON CONFLICT DO NOTHING")
        cur.execute("SELECT count(*) FROM notification")
        assert cur.fetchone()[0] == 1
