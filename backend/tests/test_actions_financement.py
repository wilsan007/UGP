"""Le tableau dynamique du module Financements, repris de Compta : une colonne par action, une case par dossier,
la preuve obligatoire pour cocher, et l'avancement pondéré qui en découle."""
import uuid

import pytest

from .test_dossiers import ouvrir_dossier, piece


@pytest.fixture
def gestion(connecter):
    return connecter("gestion")


def colonne(client, intitule, poids=100):
    corps = {"id": str(uuid.uuid4()), "intitule": intitule, "poids": poids}
    return client.post("/api/actions-financement", corps, format="json")


def cocher(client, dossier, action, **k):
    return client.patch(f"/api/dossiers/{dossier['id']}/actions/{action['id']}", k, format="json")


def test_le_gestionnaire_cree_autant_de_colonnes_d_action_qu_il_veut(gestion):
    a, b = colonne(gestion, "TDR rédigé"), colonne(gestion, "Avis du bailleur", 50)
    assert (a.status_code, a.data["numero"], a.data["poids"]) == (201, 1, 100)
    assert (b.status_code, b.data["numero"], b.data["poids"]) == (201, 2, 50)
    liste = gestion.get("/api/actions-financement").data
    assert [ligne["intitule"] for ligne in liste["lignes"]] == ["TDR rédigé", "Avis du bailleur"]
    # le même titre, à la casse près, ferait deux colonnes pour la même chose : refusé
    assert colonne(gestion, "  tdr  RÉDIGÉ ").status_code == 409
    # renommer et retirer
    r = gestion.patch(f"/api/actions-financement/{a.data['id']}", {"intitule": "TDR signé"}, format="json")
    assert (r.status_code, r.data["intitule"]) == (200, "TDR signé")
    assert gestion.delete(f"/api/actions-financement/{a.data['id']}").status_code == 204
    assert [ligne["intitule"] for ligne in
            gestion.get("/api/actions-financement").data["lignes"]] == ["Avis du bailleur"]


def test_une_case_ne_se_coche_qu_avec_sa_preuve(gestion):
    d = ouvrir_dossier(gestion)
    action = colonne(gestion, "TDR rédigé", 60).data
    # sans preuve : refusé par la base, comme dans le tableau d'origine
    r = cocher(gestion, d, action, faite=True)
    assert (r.status_code, r.data["code"]) == (422, "PREUVE_MANQUANTE")
    preuve = piece(d["id"], "requete")
    r = cocher(gestion, d, action, faite=True, preuve_id=preuve)
    assert (r.status_code, r.data["faite"], r.data["preuve_id"]) == (200, True, preuve)
    lu = gestion.get(f"/api/dossiers/{d['id']}").data
    assert lu["actions"] == [{"action_id": action["id"], "faite": True, "preuve_id": preuve}]
    # on décoche ; la case reste, la preuve aussi
    r = cocher(gestion, d, action, faite=False)
    assert (r.status_code, r.data["faite"]) == (200, False)


def test_l_avancement_est_la_part_ponderee_des_actions_faites(gestion):
    d = ouvrir_dossier(gestion)
    autre = ouvrir_dossier(gestion)
    a = colonne(gestion, "TDR rédigé", 60).data
    b = colonne(gestion, "Avis du bailleur", 40).data
    assert gestion.get(f"/api/dossiers/{d['id']}").data["avancement"] == 0
    preuve = piece(d["id"], "requete")
    cocher(gestion, d, a, faite=True, preuve_id=preuve)
    assert gestion.get(f"/api/dossiers/{d['id']}").data["avancement"] == 60
    cocher(gestion, d, b, faite=True, preuve_id=piece(d["id"], "approbation"))
    assert gestion.get(f"/api/dossiers/{d['id']}").data["avancement"] == 100
    assert gestion.get(f"/api/dossiers/{autre['id']}").data["avancement"] == 0  # chaque dossier a ses cases
    # combien de dossiers portent l'action : l'info-bulle de l'en-tête
    liste = {ligne["intitule"]: ligne["dossiers"] for ligne in gestion.get("/api/actions-financement").data["lignes"]}
    assert liste == {"TDR rédigé": 1, "Avis du bailleur": 1}


def test_un_dossier_ferme_ne_se_coche_plus_et_un_ministere_ne_coche_rien(gestion, connecter):
    d = ouvrir_dossier(gestion)
    action = colonne(gestion, "TDR rédigé").data
    preuve = piece(d["id"], "requete")
    assert cocher(gestion, d, action, faite=True, preuve_id=preuve).status_code == 200
    # un ministère lit le tableau mais ne coche pas (la gestion centrale seule écrit)
    sante = connecter("resp.sante")
    assert sante.get("/api/actions-financement").status_code == 200
    assert cocher(sante, d, action, faite=False).status_code == 403
    # dossier abandonné : plus de case
    assert gestion.post(f"/api/dossiers/{d['id']}/evenements",
                        {"id": str(uuid.uuid4()), "genre": "abandonne", "etape": d["etape"], "chez": "centrale",
                         "date_evenement": "2026-01-10", "note": "Retiré"}, format="json").status_code == 201
    r = cocher(gestion, d, action, faite=False)
    assert (r.status_code, r.data["code"]) == (409, "DOSSIER_FERME")


def test_la_preuve_doit_etre_une_piece_de_ce_dossier(gestion):
    d, autre = ouvrir_dossier(gestion), ouvrir_dossier(gestion)
    action = colonne(gestion, "TDR rédigé").data
    etrangere = piece(autre["id"], "requete")
    r = cocher(gestion, d, action, faite=True, preuve_id=etrangere)
    assert r.status_code in (409, 422)  # la clé étrangère (pièce, dossier) refuse
