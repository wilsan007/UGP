"""Lot 2 — comptes : création, réinitialisation, codes de secours, journal, audit."""
import logging
import uuid

import pytest
from django.contrib.auth.hashers import make_password
from django.db import connection

from tests.conftest import MDP, Client

ORG_A = "00000000-0000-0000-0000-000000000001"
CENTRALE = "00000000-0000-0000-0000-0000000000c0"


@pytest.fixture
def admin(db):
    """Le jeu de test n'a pas d'administrateur : on en pose un, comme le ferait `amorcer`."""
    with connection.cursor() as c:
        c.execute("RESET ROLE")
        c.execute("""INSERT INTO utilisateur(password, courriel, nom_complet, fonction, org_id, entite_id,
                     role, doit_changer_mdp, is_active) VALUES (%s, 'admin@test.dj', 'Admin', 'Administratrice',
                     %s, %s, 'administrateur', false, true) ON CONFLICT (courriel) DO NOTHING""",
                  [make_password(MDP), ORG_A, CENTRALE])
        c.execute("SET LOCAL ROLE ugp_app")
    return "admin"


def corps_compte(**k):
    return {"id": str(uuid.uuid4()), "courriel": "neuf@test.dj", "nom_complet": "Compte Neuf",
            "fonction": "Chargé de mission", "entite_id": CENTRALE, "role": "lecteur"} | k


def test_creation_de_compte_affiche_un_mot_de_passe_provisoire(admin, connecter):
    c = connecter(admin)
    r = c.post("/api/utilisateurs", corps_compte(), format="json")
    assert r.status_code == 201
    assert r.data["mot_de_passe_provisoire"]
    assert r.data["courriel"] == "neuf@test.dj"
    # Le compte neuf doit d'abord changer son mot de passe.
    neuf = Client()
    neuf.post("/api/connexion", {"courriel": "neuf@test.dj", "mot_de_passe": r.data["mot_de_passe_provisoire"]},
              format="json")
    assert neuf.get("/api/moi").data["etape"] == "MOT_DE_PASSE_A_CHANGER"


def test_creation_rejouee_sans_doublon(admin, connecter):
    c, corps = connecter(admin), corps_compte()
    assert c.post("/api/utilisateurs", corps, format="json").status_code == 201
    r = c.post("/api/utilisateurs", corps, format="json")
    assert (r.status_code, r.data["code"]) == (409, "DEJA_EXISTANT")


def test_un_gestionnaire_ne_cree_pas_de_compte(connecter):
    r = connecter("gestion").post("/api/utilisateurs", corps_compte(), format="json")
    assert (r.status_code, r.data["code"]) == (403, "ROLE_NON_AUTORISE")


def test_les_comptes_d_une_autre_organisation_sont_invisibles(admin, connecter):
    c = connecter(admin)
    assert "gestion.b@test.dj" not in [u["courriel"] for u in c.get("/api/utilisateurs").data["lignes"]]
    autre = "00000000-0000-0000-0000-0000000000f1"
    with connection.cursor() as cur:
        cur.execute("RESET ROLE")
        cur.execute("""SELECT id FROM utilisateur WHERE courriel = 'gestion.b@test.dj'""")
        autre = str(cur.fetchone()[0])
        cur.execute("SET LOCAL ROLE ugp_app")
    assert c.patch(f"/api/utilisateurs/{autre}", {"fonction": "X"}, format="json").status_code == 404


def test_un_administrateur_ne_change_pas_son_propre_role(admin, connecter):
    c = connecter(admin)
    moi = c.get("/api/moi").data["id"]
    r = c.patch(f"/api/utilisateurs/{moi}", {"role": "gestionnaire"}, format="json")
    assert (r.status_code, r.data["code"]) == (403, "PROPRE_ROLE_INTERDIT")


def test_reinitialisation_efface_le_second_facteur(admin, connecter):
    c = connecter(admin)
    cible = c.post("/api/utilisateurs", corps_compte(), format="json").data["id"]
    from django_otp.plugins.otp_totp.models import TOTPDevice

    from ugp.models import Utilisateur

    TOTPDevice.objects.create(user=Utilisateur.objects.get(pk=cible), name="t", confirmed=True)
    r = c.post(f"/api/utilisateurs/{cible}/reinitialisation", {}, format="json")
    assert r.status_code == 200 and r.data["mot_de_passe_provisoire"]
    assert not TOTPDevice.objects.filter(user_id=cible).exists()
    neuf = Client()
    assert neuf.post("/api/connexion", {"courriel": "neuf@test.dj",
                                        "mot_de_passe": r.data["mot_de_passe_provisoire"]},
                     format="json").status_code == 204


def test_un_code_de_secours_ne_sert_qu_une_fois(connecter):
    c = connecter("gestion")  # gestionnaire : second facteur validé pour la session
    r = c.post("/api/moi/codes-secours", {}, format="json")
    assert (r.status_code, len(r.data["codes"])) == (201, 10)
    code = r.data["codes"][0]
    for essai, attendu in ((1, 204), (2, 401)):
        neuf = Client()
        r = neuf.post("/api/connexion", {"courriel": "gestion@test.dj", "mot_de_passe": MDP, "code": code},
                      format="json")
        assert r.status_code == attendu, essai


def test_la_limite_compte_aussi_les_connexions_reussies():
    """8 tentatives par heure et par compte, réussies ou non : la 9ᵉ donne 429."""
    c, corps = Client(), {"courriel": "focal.sante@test.dj", "mot_de_passe": MDP}
    assert [c.post("/api/connexion", corps, format="json").status_code for _ in range(9)] == [204] * 8 + [429]


def test_la_page_de_connexion_reste_joignable_apres_huit_visites():
    """Le jeton CSRF (GET /api/connexion) n'est pas une tentative : la limite par compte ne le compte pas.

    Sans cela, la clé vide serait partagée par tous les comptes et huit visites de la page bloqueraient la
    connexion de toute l'application pendant une heure.
    """
    c = Client()
    assert [c.get("/api/connexion").status_code for _ in range(12)] == [204] * 12
    assert c.post("/api/connexion", {"mot_de_passe": "x"}, format="json").status_code == 401  # envoi sans courriel
    assert c.get("/api/connexion").status_code == 204


def test_le_journal_ne_contient_ni_mot_de_passe_ni_courriel(caplog, connecter):
    with caplog.at_level(logging.INFO, logger="ugp.securite"):
        Client().post("/api/connexion", {"courriel": "gestion@test.dj", "mot_de_passe": "faux"}, format="json")
        connecter("focal.sante")
    textes = " ".join(r.getMessage() for r in caplog.records)
    assert "connexion" in textes and "connexion refusée" in textes
    assert "gestion@test.dj" not in textes and MDP not in textes and "faux" not in textes


def test_l_audit_est_lisible_par_l_administrateur_et_le_decideur(admin, connecter):
    for compte in (admin, "decideur"):
        r = connecter(compte).get("/api/audit")
        assert r.status_code == 200 and r.data["total"] > 0
    assert connecter("focal.sante").get("/api/audit").status_code == 403
    assert connecter("gestion").get("/api/audit").status_code == 403


def test_la_chaine_d_audit_est_intacte(admin, connecter):
    r = connecter(admin).get("/api/audit/integrite")
    assert r.data == {"intacte": True, "premiere_ligne_alteree": None}


def test_le_circuit_se_lit_et_se_modifie(admin, connecter):
    c = connecter(admin)
    etapes = c.get("/api/circuit").data
    assert [e["rang"] for e in etapes] == [1, 2, 3]
    r = c.patch(f"/api/circuit/{etapes[0]['id']}", {"libelle": "Responsable du ministère (révisé)"},
                format="json")
    assert (r.status_code, r.data["libelle"]) == (200, "Responsable du ministère (révisé)")
    assert connecter("gestion").patch(f"/api/circuit/{etapes[0]['id']}", {"libelle": "X"},
                                      format="json").status_code == 403

