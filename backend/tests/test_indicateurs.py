"""Lot 17 — indicateurs : départ figé, cible révisée par ligne datée, mesure par la mise à jour validée."""
import uuid
from datetime import date, timedelta

import pytest

from tests.test_lot6 import AN, P_SANTE


@pytest.fixture(autouse=True)
def fin_d_annee(monkeypatch):
    """Ces tests saisissent le 3ᵉ trimestre : en janvier, il n'a pas encore commencé."""
    monkeypatch.setattr("ugp.vues.rapports.aujourdhui", lambda: date(AN, 12, 31))


def cree(client, **k):
    corps = {"id": str(uuid.uuid4()), "projet_id": P_SANTE, "intitule": "Taux d'accès à l'eau",
             "unite": "%", "depart": "12.00"} | k
    return client.post("/api/indicateurs", corps, format="json")


def cible(client, indicateur, valeur, jour=None):
    corps = {"id": str(uuid.uuid4()), "date_effet": (jour or date.today()).isoformat(), "valeur": valeur}
    return client.post(f"/api/indicateurs/{indicateur['id']}/cibles", corps, format="json")


def test_un_indicateur_a_un_depart_une_cible_datee_et_une_mesure_validee(connecter):
    sante, gestion = connecter("focal.sante"), connecter("gestion")
    r = cree(sante)
    assert r.status_code == 201, r.data
    indicateur = r.data
    assert (indicateur["numero"], indicateur["depart"], indicateur["cible"], indicateur["mesure"]) == (
        1, "12.00", None, None)
    assert sante.get("/api/indicateurs", {"projet": P_SANTE}).data["total"] == 1

    # la cible se révise par une ligne datée : la plus récente en vigueur l'emporte
    assert cible(sante, indicateur, "60.00", date.today() - timedelta(days=30)).data["cible"] == "60.00"
    demain = cible(sante, indicateur, "90.00", date.today() + timedelta(days=1))
    assert (demain.status_code, demain.data["cible"]) == (201, "60.00")  # une cible à venir ne s'applique pas encore
    assert cible(sante, indicateur, "75.00").data["cible"] == "75.00"

    # la mesure s'ajoute avec la mise à jour ; elle n'entre dans les résultats qu'une fois validée
    rapport = sante.post("/api/rapports", {
        "id": str(uuid.uuid4()), "projet_id": P_SANTE, "annee": AN, "trimestre": 3,
        "indicateurs": [{"indicateur_id": indicateur["id"], "valeur": "40.00"}]}, format="json")
    assert rapport.status_code == 201, rapport.data
    assert sante.get(f"/api/indicateurs/{indicateur['id']}").data["mesure"] is None
    page = sante.get(f"/api/rapports/modele?projet={P_SANTE}&annee={AN}&trimestre=3").data
    assert [(ligne["intitule"], ligne["depart"], ligne["cible"], ligne["valeur"]) for ligne in page["indicateurs"]] == [
        ("Taux d'accès à l'eau", "12.00", "75.00", "40.00")]
    # corriger dans le brouillon change la mesure, sans en ajouter une seconde
    r = sante.patch(f"/api/rapports/{rapport.data['id']}",
                    {"indicateurs": [{"indicateur_id": indicateur["id"], "valeur": "45.00"}]}, format="json")
    assert r.status_code == 200, r.data
    assert sante.post(f"/api/rapports/{rapport.data['id']}/soumission", {}, format="json").status_code == 200
    assert sante.get(f"/api/indicateurs/{indicateur['id']}").data["mesure"] is None  # envoyée, pas encore validée
    assert gestion.post(f"/api/rapports/{rapport.data['id']}/decision", {"statut": "valide"},
                        format="json").status_code == 200
    lu = sante.get(f"/api/indicateurs/{indicateur['id']}").data
    assert (lu["mesure"], lu["annee_mesure"], lu["trimestre_mesure"]) == ("45.00", AN, 3)


def test_le_depart_ne_se_retouche_pas_et_une_cible_ne_se_modifie_pas(connecter):
    sante = connecter("focal.sante")
    indicateur = cree(sante).data
    assert cible(sante, indicateur, "60.00").status_code == 201
    r = sante.patch(f"/api/indicateurs/{indicateur['id']}", {"intitule": "Accès à l'eau", "depart": "99.00"},
                    format="json")
    assert (r.status_code, r.data["intitule"], r.data["depart"]) == (200, "Accès à l'eau", "12.00")
    # une cible s'ajoute, elle ne se modifie pas
    r = sante.patch(f"/api/indicateurs/{indicateur['id']}/cibles", {"valeur": "10.00"}, format="json")
    assert r.status_code == 405


def test_une_mesure_vise_un_indicateur_du_projet(connecter):
    sante = connecter("focal.sante")
    corps = {"id": str(uuid.uuid4()), "projet_id": P_SANTE, "annee": AN, "trimestre": 3,
             "indicateurs": [{"indicateur_id": str(uuid.uuid4()), "valeur": "40.00"}]}
    r = sante.post("/api/rapports", corps, format="json")
    assert (r.status_code, r.data["champ"], r.data["message"]) == (
        422, "indicateurs", "Indicateur inconnu de ce projet.")


def test_un_autre_ministere_ne_voit_ni_n_ecrit_les_indicateurs(connecter):
    sante, eau = connecter("focal.sante"), connecter("resp.eau")
    indicateur = cree(sante).data
    assert eau.get("/api/indicateurs", {"projet": P_SANTE}).data["total"] == 0
    assert eau.get(f"/api/indicateurs/{indicateur['id']}").status_code == 404
    assert cible(eau, indicateur, "100.00").status_code == 404
