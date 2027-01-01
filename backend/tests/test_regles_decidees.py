"""Règles tranchées : PTBA sous l'engagé dès la soumission, projet fermé figé, dérogation liée au contenu."""
import uuid
from datetime import timedelta

import pytest

from tests.test_lot6 import AN, DON_A, P_SANTE, activite, decaissement_en_signature, ptba_approuve
from tests.test_lot7 import activite_usd, demande, dossier, soumettre  # noqa: F401 — `dossier` est un fixture
from ugp.dates import aujourdhui


def fermer(gestion, statut="clos"):
    r = gestion.patch(f"/api/projets/{P_SANTE}", {"statut": statut}, format="json")
    assert r.status_code == 200, r.data


def code(reponse):
    return reponse.status_code, reponse.data.get("code")


FERME = (409, "PROJET_FERME")
TRIMESTRE = (aujourdhui().month + 2) // 3  # en cours : le quatrième n'a pas commencé avant octobre


def test_engagement_arrive_apres_la_soumission_refuse_encore_a_l_approbation(connecter):
    sante, decideur = connecter("resp.sante"), connecter("decideur")
    identifiant = ptba_approuve(sante, decideur)
    premiere = sante.get(f"/api/ptba/{identifiant}").data["activites"][0]
    version_2 = sante.post(f"/api/ptba/{identifiant}/revision", {}, format="json").data["id"]
    copie = sante.get(f"/api/ptba/{version_2}").data["activites"][0]
    assert sante.patch(f"/api/activites/{copie['id']}", {"budget": "50.00"}, format="json").status_code == 200
    assert sante.post(f"/api/ptba/{version_2}/soumission", {}, format="json").status_code == 200
    decaissement_en_signature(premiere)  # 100 engagés entre la soumission et la décision
    r = decideur.post(f"/api/ptba/{version_2}/decision", {"statut": "approuve"}, format="json")
    assert code(r) == (422, "PTBA_SOUS_ENGAGE")


@pytest.mark.parametrize("statut", ["clos", "annule"])
def test_un_projet_ferme_ne_recoit_plus_rien_mais_rend_l_argent(connecter, statut):
    gestion, sante = connecter("gestion"), connecter("resp.sante")
    part = gestion.get(f"/api/projets/{P_SANTE}/allocations").data["lignes"][0]
    fermer(gestion, statut)
    adresse = f"/api/allocations/{part['id']}"
    assert code(gestion.patch(adresse, {"montant_alloue": "700.00"}, format="json")) == FERME
    assert gestion.patch(adresse, {"montant_alloue": "100.00"}, format="json").status_code == 200
    jalon = {"id": str(uuid.uuid4()), "intitule": "Réception", "etape": "cloture", "date_prevue": f"{AN}-12-31"}
    assert code(sante.post(f"/api/projets/{P_SANTE}/jalons", jalon, format="json")) == FERME
    ptba = {"id": str(uuid.uuid4()), "projet_id": P_SANTE, "annee": AN}
    assert code(sante.post("/api/ptba", ptba, format="json")) == FERME
    bilan = {"id": str(uuid.uuid4()), "projet_id": P_SANTE, "annee": AN, "trimestre": TRIMESTRE}
    assert code(sante.post("/api/rapports", bilan, format="json")) == FERME


def test_ce_qui_attendait_n_avance_plus_sur_un_projet_ferme(connecter):
    gestion, sante, decideur = connecter("gestion"), connecter("resp.sante"), connecter("decideur")
    brouillon, soumis = str(uuid.uuid4()), str(uuid.uuid4())
    for identifiant, annee in ((brouillon, AN), (soumis, AN + 1)):
        corps = {"id": identifiant, "projet_id": P_SANTE, "annee": annee}
        assert sante.post("/api/ptba", corps, format="json").status_code == 201
        assert sante.post(f"/api/ptba/{identifiant}/activites", activite(DON_A, "100.00"),
                          format="json").status_code == 201
    assert sante.post(f"/api/ptba/{soumis}/soumission", {}, format="json").status_code == 200
    bilan = str(uuid.uuid4())
    corps = {"id": bilan, "projet_id": P_SANTE, "annee": AN, "trimestre": TRIMESTRE}
    r = sante.post("/api/rapports", corps, format="json")
    assert r.status_code == 201, r.data
    fermer(gestion)
    assert code(sante.post(f"/api/ptba/{brouillon}/soumission", {}, format="json")) == FERME
    assert code(sante.post(f"/api/ptba/{brouillon}/activites", activite(DON_A, "10.00"), format="json")) == FERME
    assert code(sante.post(f"/api/rapports/{bilan}/soumission", {}, format="json")) == FERME
    adresse = f"/api/ptba/{soumis}/decision"
    assert code(decideur.post(adresse, {"statut": "approuve"}, format="json")) == FERME
    r = decideur.post(adresse, {"statut": "rejete", "motif": "Projet clos"}, format="json")
    assert r.status_code == 200, r.data


@pytest.mark.parametrize("champ", ["beneficiaire", "objet"])
def test_changer_le_beneficiaire_ou_l_objet_exige_un_nouvel_accord(dossier, connecter, champ):  # noqa: F811
    focal, sante, decideur = connecter("focal.sante"), connecter("resp.sante"), connecter("decideur")
    identifiant = demande(focal, activite_usd(sante, decideur), montant="500.00")  # budget : 400
    avant = focal.get(f"/api/decaissements/{identifiant}").data[champ]

    def accorder():
        corps = {"id": str(uuid.uuid4()), "controle": "BUDGET_ACTIVITE", "motif": "Dépassement justifié"}
        r = focal.post(f"/api/decaissements/{identifiant}/derogations", corps, format="json")
        assert r.status_code == 201, r.data
        r = decideur.post(f"/api/derogations/{corps['id']}/decision",
                          {"statut": "accordee", "motif_decision": "Accordé"}, format="json")
        assert r.status_code == 200, r.data

    def budget():
        lignes = focal.get(f"/api/decaissements/{identifiant}/controles").data
        return next(c["derogation"] for c in lignes if c["code"] == "BUDGET_ACTIVITE")

    def changer(valeur):
        r = focal.patch(f"/api/decaissements/{identifiant}", {champ: valeur}, format="json")
        assert r.status_code == 200, r.data

    accorder()
    changer("Autre chose")
    assert budget() is None
    assert code(soumettre(focal, identifiant)) == (422, "CONTROLE_BUDGET_ACTIVITE")
    changer(avant)
    assert budget() == "accordee"  # l'accord portait sur ce contenu-là
    changer("Autre chose")
    accorder()  # même montant, autre contenu : une nouvelle demande est permise
    assert soumettre(focal, identifiant).data["statut"] == "en_signature"


def test_une_date_d_operation_future_est_refusee_a_la_saisie(connecter):
    sante = connecter("resp.sante")
    identifiant = ptba_approuve(sante, connecter("decideur"))
    act = sante.get(f"/api/ptba/{identifiant}").data["activites"][0]
    demain = (aujourdhui() + timedelta(days=1)).isoformat()
    corps = {"id": str(uuid.uuid4()), "activite_id": act["id"], "objet": "Paiement", "beneficiaire": "Fictif",
             "montant": "10.00", "date_operation": demain}
    r = sante.post("/api/decaissements", corps, format="json")
    assert code(r) == (422, "SAISIE_INVALIDE") and r.data["champ"] == "date_operation", r.data
    r = sante.post("/api/decaissements", corps | {"date_operation": aujourdhui().isoformat()}, format="json")
    assert r.status_code == 201, r.data
    r = sante.patch(f"/api/decaissements/{corps['id']}", {"date_operation": demain}, format="json")
    assert code(r) == (422, "SAISIE_INVALIDE"), r.data
