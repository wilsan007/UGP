"""Lot 18a — passation : la procédure suit le seuil converti, offres reçues, mieux-disant et choix motivé."""
import uuid
from datetime import date, timedelta

import pytest

from tests.test_lot6 import P_SANTE, ptba_approuve

AUJOURDHUI = date.today()


@pytest.fixture
def activite(connecter):
    """Une activité du PTBA approuvé du projet : la consultation s'y rattache par sa clé."""
    sante, decideur = connecter("resp.sante"), connecter("decideur")
    ptba = ptba_approuve(sante, decideur)
    return sante.get(f"/api/ptba/{ptba}").data["activites"][0]["cle"]


def consultation(client, cle, montant, **k):
    corps = {"id": str(uuid.uuid4()), "projet_id": P_SANTE, "cle_activite": cle, "intitule": "Étude technique",
             "montant_estime": montant, "devise": "DJF", "date_tdr": AUJOURDHUI.isoformat()} | k
    return client.post("/api/consultations", corps, format="json")


def offre(client, consultation_lue, soumissionnaire, montant, **k):
    corps = {"id": str(uuid.uuid4()), "soumissionnaire": soumissionnaire, "montant": montant, "devise": "DJF",
             "recue_le": AUJOURDHUI.isoformat()} | k
    return client.post(f"/api/consultations/{consultation_lue['id']}/offres", corps, format="json")


def test_la_procedure_suit_le_seuil_converti_a_la_date_du_tdr(connecter, activite):
    sante = connecter("focal.sante")
    grosse = consultation(sante, activite, "12000000")
    assert grosse.status_code == 201, grosse.data
    assert (grosse.data["procedure"], grosse.data["montant_reference"]) == ("commission", "12000000.00")
    assert consultation(sante, activite, "3000000").data["procedure"] == "interne"
    # exactement le seuil : la commission (tranché le 30/12)
    assert consultation(sante, activite, "5000000").data["procedure"] == "commission"
    # une devise sans taux à la date du TDR : la consultation est refusée, jamais estimée
    r = consultation(sante, activite, "1000", devise="EUR")
    assert (r.status_code, r.data["code"]) == (422, "TAUX_MANQUANT")


def test_aucune_offre_avant_la_date_limite_et_une_offre_en_retard_n_est_pas_evaluee(connecter, activite):
    sante = connecter("focal.sante")
    c = consultation(sante, activite, "3000000").data
    assert offre(sante, c, "Société A", "2900000").data["code"] == "OFFRE_AVANT_OUVERTURE"  # pas de date limite
    sante.patch(f"/api/consultations/{c['id']}",
                {"publie_le": (AUJOURDHUI - timedelta(days=30)).isoformat(), "date_limite": AUJOURDHUI.isoformat(),
                 "poids_technique": 60, "poids_financier": 40}, format="json")
    a_l_heure = offre(sante, c, "Société A", "2900000")
    assert (a_l_heure.status_code, a_l_heure.data["hors_delai"]) == (201, False)
    en_retard = offre(sante, c, "Société B", "2500000", recue_le=(AUJOURDHUI + timedelta(days=1)).isoformat())
    assert (en_retard.status_code, en_retard.data["hors_delai"]) == (201, True)
    r = sante.patch(f"/api/offres/{en_retard.data['id']}", {"note_technique": "80.00"}, format="json")
    assert (r.status_code, r.data["code"]) == (422, "OFFRE_HORS_DELAI")
    # les poids se fixent avant l'ouverture : une offre est enregistrée
    r = sante.patch(f"/api/consultations/{c['id']}", {"poids_technique": 50, "poids_financier": 50}, format="json")
    assert (r.status_code, r.data["code"]) == (422, "POIDS_FIGES")


def test_le_mieux_disant_est_la_meilleure_note_et_un_autre_choix_se_motive(connecter, activite):
    sante = connecter("focal.sante")
    c = consultation(sante, activite, "3000000").data
    sante.patch(f"/api/consultations/{c['id']}",
                {"publie_le": AUJOURDHUI.isoformat(), "date_limite": AUJOURDHUI.isoformat(),
                 "poids_technique": 60, "poids_financier": 40}, format="json")
    a = offre(sante, c, "Société A", "3000000").data
    b = offre(sante, c, "Société B", "2700000").data
    # A : financier 90 (100 × 2 700 000 / 3 000 000), B : 100. Technique : A 90, B 70.
    lu_a = sante.patch(f"/api/offres/{a['id']}", {"note_technique": "90.00"}, format="json").data
    lu_b = sante.patch(f"/api/offres/{b['id']}", {"note_technique": "70.00"}, format="json").data
    assert (lu_a["note_financiere"], lu_a["note_totale"]) == ("90.00", "90.00")  # (60×90 + 40×90) ÷ 100
    assert (lu_b["note_financiere"], lu_b["note_totale"]) == ("100.00", "82.00")  # (60×70 + 40×100) ÷ 100
    # retenir B, moins bien noté, sans motif : refusé
    r = sante.patch(f"/api/offres/{b['id']}", {"retenue": True}, format="json")
    assert (r.status_code, r.data["code"]) == (422, "CHOIX_MOTIVE")
    r = sante.patch(f"/api/offres/{b['id']}", {"retenue": True, "motif": "Seule société disponible"}, format="json")
    assert (r.status_code, r.data["retenue"]) == (200, True)
    detail = sante.get(f"/api/consultations/{c['id']}").data
    assert (detail["statut"], [(o["soumissionnaire"], o["retenue"]) for o in detail["offres_detail"]]) == (
        "choisie", [("Société A", False), ("Société B", True)])  # la mieux notée d'abord, la retenue marquée


def test_un_autre_ministere_ne_voit_ni_n_ecrit_la_consultation(connecter, activite):
    sante, eau = connecter("focal.sante"), connecter("resp.eau")
    c = consultation(sante, activite, "3000000").data
    assert eau.get("/api/consultations", {"projet": P_SANTE}).data["total"] == 0
    assert eau.get(f"/api/consultations/{c['id']}").status_code == 404
    assert offre(eau, c, "Société C", "2000000").status_code == 404
