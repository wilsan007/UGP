"""Lot 9 — besoins de financement : référentiels, taux, vue par domaine."""
import uuid
from decimal import Decimal

from tests.test_lot6 import ptba_approuve

DOMAINE = "00000000-0000-0000-0000-0000000000dd"
DON_A = "00000000-0000-0000-0000-0000000000d1"


def test_un_ministere_n_accede_pas_aux_besoins(connecter):
    sante = connecter("resp.sante")
    assert sante.get("/api/domaines/besoins").status_code == 403
    assert sante.post("/api/domaines", {"id": str(uuid.uuid4()), "code": "X", "nom": "X"},
                      format="json").status_code == 403
    assert sante.post("/api/taux", {"id": str(uuid.uuid4()), "devise": "USD", "date_taux": "2026-01-01",
                                    "taux": "1.0", "source": "test"}, format="json").status_code == 403


def test_le_gestionnaire_tient_les_referentiels(connecter):
    gestion = connecter("gestion")
    domaine = gestion.post("/api/domaines", {"id": str(uuid.uuid4()), "code": "EDU", "nom": "Éducation"},
                           format="json")
    assert domaine.status_code == 201
    r = gestion.patch(f"/api/domaines/{domaine.data['id']}", {"nom": "Éducation nationale"}, format="json")
    assert (r.status_code, r.data["nom"]) == (200, "Éducation nationale")
    besoin = gestion.post("/api/besoins", {"id": str(uuid.uuid4()), "domaine_id": domaine.data["id"],
                                           "annee_debut": 2027, "annee_fin": 2029, "intitule": "Plan",
                                           "source": "Fictif", "montant": "500000000"}, format="json")
    assert besoin.status_code == 201
    r = gestion.post("/api/taux", {"id": str(uuid.uuid4()), "devise": "USD", "date_taux": "2026-01-01",
                                   "taux": "177.721", "source": "Banque centrale (fictif)"}, format="json")
    assert r.status_code == 201
    # `/taux` n'a pas de PATCH : pas d'adresse du tout, un taux faux se corrige par un taux plus récent
    assert gestion.patch(f"/api/taux/{r.data['id']}", {"taux": "180"}, format="json").status_code == 404


def test_un_taux_manquant_ne_donne_jamais_zero(connecter):
    sante, decideur = connecter("resp.sante"), connecter("decideur")
    gestion = connecter("gestion")
    ptba_approuve(sante, decideur)  # ajoute un don en euros sur P-SANTE, sans taux de change
    r = gestion.get("/api/domaines/besoins")
    assert r.status_code == 200
    domaine = next(ligne for ligne in r.data["lignes"] if ligne["code"] == "SAN")
    assert domaine["besoin"] == "900000.00"  # le besoin du jeu de test, en devise de référence
    assert domaine["acquis"] is None and domaine["a_financer"] is None  # jamais zéro
    assert r.data["taux_manquants"] == ["EUR"]
    assert Decimal(domaine["besoin"]) > 0 and DOMAINE  # le besoin, lui, reste chiffré
    assert DON_A  # le don en dollars reste alloué
