"""Lot 8 — mises à jour trimestrielles et alertes de la nuit."""
import uuid
from datetime import date, timedelta

import pytest
from django.core.management import call_command

from tests.test_lot6 import AN, P_SANTE, ptba_approuve
from ugp.feu import trimestre_attendu

DON_A = "00000000-0000-0000-0000-0000000000d1"


@pytest.fixture(autouse=True)
def fin_d_annee(monkeypatch):
    """Ces tests saisissent les 2ᵉ et 3ᵉ trimestres : en janvier, ils n'ont pas encore commencé."""
    monkeypatch.setattr("ugp.vues.rapports.aujourdhui", lambda: date(AN, 12, 31))


def activites(sante, decideur):
    identifiant = ptba_approuve(sante, decideur)
    return identifiant, sante.get(f"/api/ptba/{identifiant}").data["activites"]


def rapport_cree(client, projet_id, annee, trimestre, **k):
    corps = {"id": str(uuid.uuid4()), "projet_id": projet_id, "annee": annee, "trimestre": trimestre,
             "avancement_global": "50.00", "realisations": "Travaux réalisés", "difficultes": "Aucune"} | k
    return client.post("/api/rapports", corps, format="json")


def test_un_rapport_soumis_ne_change_aucun_chiffre_avant_sa_validation(connecter):
    sante, decideur = connecter("resp.sante"), connecter("decideur")
    gestion = connecter("gestion")
    identifiant_ptba, lignes = activites(sante, decideur)
    rapport = rapport_cree(sante, P_SANTE, AN, 3).data
    ligne = {"cle_activite": lignes[0]["cle"], "realise": "80.00", "commentaire": ""}
    assert sante.patch(f"/api/rapports/{rapport['id']}", {"activites": [ligne]},
                       format="json").status_code == 200
    assert sante.get(f"/api/ptba/{identifiant_ptba}").data["activites"][0]["realise"] == "0.00"
    assert sante.post(f"/api/rapports/{rapport['id']}/soumission", {}, format="json").status_code == 200
    assert sante.get(f"/api/ptba/{identifiant_ptba}").data["activites"][0]["realise"] == "0.00"
    r = sante.patch(f"/api/rapports/{rapport['id']}", {"realisations": "Trop tard"}, format="json")
    assert (r.status_code, r.data["code"]) == (409, "TRANSITION_INTERDITE")  # un rapport soumis est figé
    r = gestion.post(f"/api/rapports/{rapport['id']}/decision", {"statut": "valide"}, format="json")
    assert (r.status_code, r.data["statut"]) == (200, "valide")
    assert sante.get(f"/api/ptba/{identifiant_ptba}").data["activites"][0]["realise"] == "80.00"


def test_pourcentage_en_baisse_demande_un_commentaire(connecter):
    sante, decideur = connecter("resp.sante"), connecter("decideur")
    gestion = connecter("gestion")
    _, lignes = activites(sante, decideur)
    cle = lignes[0]["cle"]
    premier = rapport_cree(sante, P_SANTE, AN, 2).data
    sante.patch(f"/api/rapports/{premier['id']}", {"activites": [{"cle_activite": cle, "realise": "80.00"}]},
                format="json")
    sante.post(f"/api/rapports/{premier['id']}/soumission", {}, format="json")
    gestion.post(f"/api/rapports/{premier['id']}/decision", {"statut": "valide"}, format="json")
    second = rapport_cree(sante, P_SANTE, AN, 3).data
    baisse = {"cle_activite": cle, "realise": "60.00", "commentaire": ""}
    r = sante.patch(f"/api/rapports/{second['id']}", {"activites": [baisse]}, format="json")
    assert (r.status_code, r.data["champ"]) == (422, "activites")
    r = sante.patch(f"/api/rapports/{second['id']}",
                    {"activites": [baisse | {"commentaire": "Chantier arrêté en août"}]}, format="json")
    assert r.status_code == 200
    detail = sante.get(f"/api/rapports/{second['id']}").data
    assert detail["avant"]["activites"][cle] == "80.00"  # l'écran de validation montre avant et après
    assert detail["activites"][0]["realise"] == "60.00"


def test_trimestre_attendu_suit_le_trimestre_civil_et_le_delai_de_30_jours():
    assert trimestre_attendu(date(2026, 5, 5)) == (date(2026, 3, 31), 2026, 1)
    assert trimestre_attendu(date(2026, 8, 5)) == (date(2026, 6, 30), 2026, 2)
    assert trimestre_attendu(date(2026, 11, 5)) == (date(2026, 9, 30), 2026, 3)
    assert trimestre_attendu(date(2027, 2, 5)) == (date(2026, 12, 31), 2026, 4)
    # le 1ᵉʳ janvier, le 4ᵉ trimestre n'est pas encore dû : 30 jours de délai
    assert trimestre_attendu(date(2026, 1, 1)) == (date(2025, 9, 30), 2025, 3)
    assert trimestre_attendu(date(2026, 1, 30)) == (date(2025, 9, 30), 2025, 3)
    assert trimestre_attendu(date(2026, 1, 31)) == (date(2025, 12, 31), 2025, 4)


def test_alertes_lancees_deux_fois_ne_creent_rien_de_plus(connecter):
    gestion, eau = connecter("gestion"), connecter("resp.eau")
    today = date.today()
    gestion.post(f"/api/dons/{DON_A}/obligations", {"id": str(uuid.uuid4()), "intitule": "Rapport annuel",
                                                    "echeance": (today + timedelta(days=7)).isoformat()},
                 format="json")
    gestion.post(f"/api/dons/{DON_A}/versements", {"id": str(uuid.uuid4()),
                                                   "date_prevue": (today - timedelta(days=1)).isoformat(),
                                                   "montant_prevu": "100.00"}, format="json")
    call_command("alertes")
    premier = gestion.get("/api/notifications").data
    assert {"OBLIGATION", "VERSEMENT"} <= {ligne["type"] for ligne in premier["lignes"]}
    call_command("alertes")
    assert gestion.get("/api/notifications").data["total"] == premier["total"]
    # le ministère reçoit ses propres alertes (PTBA absent), pas celles du gestionnaire
    types_eau = {ligne["type"] for ligne in eau.get("/api/notifications").data["lignes"]}
    assert "PTBA_ABSENT" in types_eau and "VERSEMENT" not in types_eau


def test_une_notification_ne_se_lit_que_par_son_destinataire(connecter):
    gestion, lecteur = connecter("gestion"), connecter("lecteur.sante")
    call_command("alertes")
    notification = gestion.get("/api/notifications").data["lignes"][0]
    assert lecteur.post(f"/api/notifications/{notification['id']}/lue", {}, format="json").status_code == 404
    r = gestion.post(f"/api/notifications/{notification['id']}/lue", {}, format="json")
    assert r.status_code == 200 and r.data["lu_le"]
    assert gestion.get("/api/notifications", {"non_lues": 1}).data["total"] == \
        gestion.get("/api/notifications").data["total"] - 1

