"""Les codes attribués par la base (25_codes.sql) : automatiques, modifiables avant la signature, jamais réutilisés.

Le compteur s'incrémente sous verrou (upsert) et le registre `code_attribue` ne rend jamais un code : un code
inscrit reste pris même si son titulaire en change depuis.
"""
import uuid
from datetime import date

import pytest

from .test_dossiers import CONVENTION, ENTITE_SANTE, PIECES, franchir, ouvrir_dossier, piece
from .test_lot4 import DONATEUR, corps_don
from .test_lot5 import DOMAINE

AN = date.today().year


@pytest.fixture
def gestion(connecter):
    return connecter("gestion")


def dossier_sans_code(client, **k):
    corps = {"id": str(uuid.uuid4()), "intitule": "Appui fictif", "nature": "don", "entite_id": ENTITE_SANTE,
             "donateur_id": DONATEUR, "devise": "USD", "montant_demande": "1000.00"} | k
    return client.post("/api/dossiers", corps, format="json")


def test_un_dossier_sans_code_recoit_le_suivant_et_deux_creations_n_ont_jamais_le_meme(gestion):
    a, b = dossier_sans_code(gestion), dossier_sans_code(gestion)
    assert (a.status_code, a.data["code"]) == (201, f"DOS-{AN}-0001")
    assert (b.status_code, b.data["code"]) == (201, f"DOS-{AN}-0002")
    # un code écrit à la main ne consume pas de numéro pour autant : le suivant reste libre
    assert dossier_sans_code(gestion, code="FIN-MAIN").data["code"] == "FIN-MAIN"
    assert dossier_sans_code(gestion).data["code"] == f"DOS-{AN}-0003"


def test_le_gestionnaire_change_le_code_tant_que_la_convention_n_est_pas_signee(gestion):
    d = dossier_sans_code(gestion).data
    r = gestion.patch(f"/api/dossiers/{d['id']}", {"code": "FIN-SANTE-2027"}, format="json")
    assert (r.status_code, r.data["code"]) == (200, "FIN-SANTE-2027")
    signe = franchir(gestion, d, "visa", "requete", "preparation", "evaluation", "negociation", "approbation",
                     "signature")
    assert signe["etape"] != "signature"
    r = gestion.patch(f"/api/dossiers/{d['id']}", {"code": "AUTRE"}, format="json")
    assert (r.status_code, r.data["code"]) == (409, "DOSSIER_FIGE")  # signé : plus rien ne bouge


def test_un_code_attribue_ne_sert_plus_jamais_meme_apres_changement(gestion):
    premier = dossier_sans_code(gestion).data
    assert gestion.patch(f"/api/dossiers/{premier['id']}", {"code": "CODE-PRIS"}, format="json").status_code == 200
    # son titulaire change de code : l'ancien reste pris
    assert gestion.patch(f"/api/dossiers/{premier['id']}", {"code": "CODE-LIBRE"}, format="json").status_code == 200
    for pris in ("CODE-PRIS", "CODE-LIBRE"):
        r = dossier_sans_code(gestion, code=pris)
        assert (r.status_code, r.data["code"]) == (409, "CODE_DEJA_ATTRIBUE"), pris


def test_un_don_et_un_projet_sans_code_recoivent_le_leur(gestion):
    don = gestion.post("/api/dons", corps_don(code=""), format="json")
    assert (don.status_code, don.data["code"]) == (201, f"DON-{AN}-0001")
    corps = {"id": str(uuid.uuid4()), "entite_id": ENTITE_SANTE, "code": "", "intitule": "Nouveau projet",
             "domaine_id": DOMAINE, "responsable": "Chef", "date_debut": "2027-01-01", "date_fin": "2028-01-01"}
    projet = gestion.post("/api/projets", corps, format="json")
    assert (projet.status_code, projet.data["code"]) == (201, f"PRJ-{AN}-0001")


def test_le_don_ne_de_la_signature_porte_le_code_du_dossier_sans_etre_refuse(gestion):
    dossier = franchir(gestion, ouvrir_dossier(gestion, code=f"FIN-{uuid.uuid4().hex[:6]}"), "visa", "requete",
                       "preparation", "evaluation", "negociation", "approbation")
    r = gestion.post(f"/api/dossiers/{dossier['id']}/evenements",
                     {"id": str(uuid.uuid4()), "genre": "franchie", "etape": "signature", "chez": "gouvernement",
                      "date_evenement": "2026-01-10", "document_id": piece(dossier["id"], PIECES["signature"])}
                     | CONVENTION, format="json")
    assert r.status_code == 201, r.data
    lu = gestion.get(f"/api/dossiers/{dossier['id']}").data
    assert lu["don_id"]
    assert gestion.get(f"/api/dons/{lu['don_id']}").data["code"] == lu["code"]


def test_l_apercu_du_code_suivant_ne_consomme_aucun_numero(gestion):
    premier = gestion.get("/api/codes/suivant", {"genre": "dossier"}).data["code"]
    second = gestion.get("/api/codes/suivant", {"genre": "dossier"}).data["code"]
    assert premier == second == f"DOS-{AN}-0001"  # rien de réservé par l'aperçu
    assert dossier_sans_code(gestion).data["code"] == premier
    assert gestion.get("/api/codes/suivant", {"genre": "dossier"}).data["code"] == f"DOS-{AN}-0002"
    assert gestion.get("/api/codes/suivant", {"genre": "inconnu"}).data["code"] is None
