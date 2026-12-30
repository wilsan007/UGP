"""Les cases du tableau de bord sur une période : on compte les mouvements faits depuis le 1er janvier choisi."""
from datetime import date
from decimal import Decimal

from .test_lot4 import en_proprietaire


def chiffre(client, suite=""):
    tableau = client.get(f"/api/tableau-de-bord{suite}").data
    return tableau, {cle: Decimal(valeur) for cle, valeur in tableau["chiffres"][0].items() if cle != "devise"}


def test_une_periode_ne_compte_que_ce_qui_s_est_fait_depuis(connecter):
    gestion = connecter("gestion")  # un code à usage unique ne sert qu'une fois : une seule connexion
    annee = date.today().year
    en_proprietaire("INSERT INTO versement(org_id,don_id,numero,date_prevue,montant_prevu,date_recue,montant_recu) "
                    "SELECT org_id,id,7,date '2001-03-01',300,date '2001-03-01',300 FROM don WHERE code='DON-A'")
    tout_tableau, tout = chiffre(gestion)
    tableau, periode = chiffre(gestion, f"?depuis={annee}")
    assert tout_tableau["periode"] == {"depuis": None, "premiere_annee": 2001}
    assert tableau["periode"]["depuis"] == annee
    assert tout["recu"] - periode["recu"] >= Decimal(300)  # le versement de 2001 est hors période
    assert periode["engage"] == tout["engage"]  # l'état du jour, sans historique
    assert periode["accorde"] <= tout["accorde"]
    ancien = chiffre(gestion, "?depuis=1900")[1]
    assert ancien == tout


def test_une_annee_qui_n_en_est_pas_une_est_refusee(connecter):
    gestion = connecter("gestion")
    for valeur in ("abc", "1800", str(date.today().year + 1), "2020-01-01"):
        assert gestion.get(f"/api/tableau-de-bord?depuis={valeur}").status_code == 422
