"""PTBA : adoption par le comité, avis du bailleur, préparation dès la signature (plan, §7.2 quinquies)."""
import uuid
from datetime import date, timedelta

import pytest

from ugp.alertes import alertes_pour
from ugp.models import DomaineVue, ProjetDon, Utilisateur

from .test_dossiers import ETAPES, franchir, noter, ouvrir_dossier, refus
from .test_lot5 import dossier, ouvrir, televerser  # noqa: F401
from .test_lot6 import AN, DON_A, P_EAU, P_SANTE, activite
from .test_mise_en_place import membre, vigueur

pytestmark = pytest.mark.usefixtures("dossier")
JOUR = date.today().isoformat()


@pytest.fixture
def sante(connecter):
    return connecter("focal.sante")


@pytest.fixture
def gestion(connecter):
    return connecter("gestion")


@pytest.fixture
def decideur(connecter):
    return connecter("decideur")


def exiger(gestion, valeur=True):
    """L'accord du don A exige l'avis du bailleur sur le plan annuel de P-SANTE."""
    part = gestion.get(f"/api/projets/{P_SANTE}/allocations").data["lignes"][0]
    r = gestion.patch(f"/api/allocations/{part['id']}",
                      {"montant_alloue": part["montant_alloue"], "avis_ptba": valeur}, format="json")
    assert (r.status_code, r.data["avis_ptba"]) == (200, valeur), r.data


def soumettre(sante, annee=AN, don=DON_A):
    id = str(uuid.uuid4())
    assert sante.post("/api/ptba", {"id": id, "projet_id": P_SANTE, "annee": annee}, format="json").status_code == 201
    assert sante.post(f"/api/ptba/{id}/activites", activite(don, "10.00"), format="json").status_code == 201
    r = sante.post(f"/api/ptba/{id}/soumission", {}, format="json")
    assert r.status_code == 200, r.data
    return id


def rendre(client, ptba, don=None, **k):
    return televerser(client, **{"don_id": None, "type": "ptba", "ptba_id": ptba, "avis_don": don,
                                 "avis": "favorable", "rendu_le": JOUR} | k)


def decider(client, ptba, statut="approuve", **k):
    return client.post(f"/api/ptba/{ptba}/decision", {"statut": statut} | k, format="json")


def a_approuver(client):
    return [str(p["id"]) for p in client.get("/api/tableau-de-bord").data["a_faire"]["ptba_a_approuver"]]


def test_sans_comite_ni_exigence_rien_ne_change(sante, decideur):
    p = soumettre(sante)
    assert sante.get(f"/api/ptba/{p}").data["avis"] == []
    assert a_approuver(decideur) == [p]
    assert refus(rendre(sante, p)) == (422, "AVIS_PTBA_NON_ATTENDU")
    assert decider(decideur, p).status_code == 200


def test_le_comite_adopte_puis_le_bailleur_puis_le_decideur(gestion, sante, decideur):
    assert membre(sante, fonction="comite_president").status_code == 201
    exiger(gestion)
    p = soumettre(sante)
    assert [(a["don_code"] is None, a["avis"]) for a in sante.get(f"/api/ptba/{p}").data["avis"]] == [
        (True, None), (False, None)]
    assert a_approuver(decideur) == []
    assert refus(decider(decideur, p)) == (422, "PTBA_NON_ADOPTE")
    assert refus(rendre(gestion, p, DON_A)) == (422, "PTBA_NON_ADOPTE")  # le bailleur lit un plan adopté
    assert rendre(sante, p).status_code == 201
    assert refus(decider(decideur, p)) == (422, "PTBA_SANS_AVIS_BAILLEUR")
    assert refus(rendre(sante, p, DON_A)) == (403, "ROLE_NON_AUTORISE")  # la réponse arrive à la centrale
    r = rendre(gestion, p, DON_A)
    assert r.status_code == 201, r.data
    assert a_approuver(decideur) == [p]
    assert decider(decideur, p).status_code == 200
    avis = sante.get(f"/api/ptba/{p}").data["avis"]
    assert [a["avis"] for a in avis] == ["favorable"] * 2 and str(avis[1]["document_id"]) == str(r.data["id"])
    assert sante.get(f"/api/documents/{r.data['id']}").status_code == 200  # l'unité lit la réponse
    assert refus(rendre(gestion, p, DON_A)) == (409, "TRANSITION_INTERDITE")


def test_une_objection_bloque_se_leve_ou_mene_au_rejet(gestion, sante, decideur):
    exiger(gestion)
    p = soumettre(sante)
    assert refus(rendre(gestion, p, DON_A, avis="defavorable")) == (422, "MOTIF_OBLIGATOIRE")
    assert rendre(gestion, p, DON_A, avis="defavorable", motif="Budget à revoir").status_code == 201
    assert refus(decider(decideur, p)) == (422, "PTBA_SANS_AVIS_BAILLEUR")
    assert a_approuver(decideur) == [p]  # il peut le rejeter
    assert rendre(gestion, p, DON_A).status_code == 201  # objection levée : le dernier avis compte
    assert decider(decideur, p).status_code == 200
    v2 = sante.post(f"/api/ptba/{p}/revision", {}, format="json").data["id"]
    assert sante.post(f"/api/ptba/{v2}/soumission", {}, format="json").status_code == 200
    assert refus(decider(decideur, v2)) == (422, "PTBA_SANS_AVIS_BAILLEUR")  # une révision repasse chez le bailleur
    assert decider(decideur, v2, "rejete", motif="Non").status_code == 200


def test_un_avis_sans_document_date_future_ou_d_un_autre_ministere_est_refuse(gestion, sante, connecter):
    exiger(gestion)
    p = soumettre(sante)
    assert rendre(gestion, p, DON_A, fichier=None).status_code == 422
    demain = (date.today() + timedelta(days=2)).isoformat()
    assert refus(rendre(gestion, p, DON_A, rendu_le=demain)) == (422, "DATE_FUTURE")
    assert rendre(connecter("resp.eau"), p, DON_A).status_code == 404
    assert rendre(gestion, p, DON_A, type="autre").status_code == 422
    assert gestion.get(f"/api/ptba/{p}").data["avis"][0]["avis"] is None


def test_les_avis_ne_se_reecrivent_pas(gestion, sante):
    from django.db import DatabaseError, connection, transaction
    exiger(gestion)
    p = soumettre(sante)
    assert rendre(gestion, p, DON_A).status_code == 201
    ouvrir("gestion@test.dj")
    for requete in ("UPDATE ptba_avis SET avis='defavorable'", "DELETE FROM ptba_avis"):
        with pytest.raises(DatabaseError), transaction.atomic(), connection.cursor() as c:
            c.execute(requete)


def test_l_alerte_du_15_novembre_cesse_quand_le_plan_est_pret(gestion, sante):
    def cles(jour):
        compte = Utilisateur.objects.get(courriel="focal.sante@test.dj")
        ouvrir(compte.courriel)
        return [a["cle"].rsplit(":", 1)[1] for a in alertes_pour(compte, jour) if a["type"] == "PTBA_SUIVANT"]
    octobre = date(AN, 10, 1)
    assert cles(octobre) == []  # l'accord n'exige rien
    exiger(gestion)
    assert cles(date(AN, 9, 30)) == []
    assert [cles(j) for j in (octobre, date(AN, 11, 1), date(AN, 11, 15), date(AN, 11, 16))] == [
        ["45"], ["15"], ["7"], ["depassee"]]
    assert membre(sante, fonction="comite_president").status_code == 201
    p = soumettre(sante, AN + 1)
    assert cles(octobre) == ["45"]  # soumis, mais pas encore adopté
    assert rendre(sante, p).status_code == 201
    assert cles(octobre) == []


def test_un_don_signe_se_repartit_avant_l_entree_en_vigueur(gestion, sante, decideur):
    d = franchir(gestion, ouvrir_dossier(gestion), *ETAPES[:-1])
    don = str(gestion.get(f"/api/dossiers/{d['id']}").data["don_id"])
    assert don in [str(x["id"]) for x in gestion.get("/api/dons?actif=1").data["lignes"]]
    ouvrir("gestion@test.dj")
    acquis = {x.id: x.acquis for x in DomaineVue.objects.all()}
    en_cours = gestion.get("/api/tableau-de-bord").data["en_cours"]
    r = gestion.post(f"/api/projets/{P_SANTE}/allocations",
                     {"id": str(uuid.uuid4()), "don_id": don, "montant_alloue": "20.00"}, format="json")
    assert r.status_code == 201, r.data
    ouvrir("gestion@test.dj")
    assert {x.id: x.acquis for x in DomaineVue.objects.all()} == acquis  # signé n'est pas encore acquis
    assert gestion.get("/api/tableau-de-bord").data["en_cours"] == en_cours
    p = soumettre(sante, don=don)
    assert decider(decideur, p).status_code == 200
    # le dossier ne tombe pas sous un plan qui compte dessus
    corps = {"note": "Projet arrêté"}
    assert refus(noter(gestion, d, "entree_vigueur", "abandonne", **corps)) == (422, "DON_REPARTI")
    assert gestion.patch(f"/api/allocations/{r.data['id']}", {"montant_alloue": "0"}, format="json").status_code == 200
    assert noter(gestion, d, "entree_vigueur", "abandonne", **corps).status_code == 201


def test_un_don_signe_puis_en_vigueur_garde_sa_repartition(gestion):
    d = franchir(gestion, ouvrir_dossier(gestion), *ETAPES[:-1])
    don = gestion.get(f"/api/dossiers/{d['id']}").data["don_id"]
    corps = {"id": str(uuid.uuid4()), "don_id": str(don), "montant_alloue": "20.00", "avis_ptba": True}
    assert gestion.post(f"/api/projets/{P_EAU}/allocations", corps, format="json").status_code == 201
    assert vigueur(gestion, d).status_code == 201
    ouvrir("gestion@test.dj")
    assert ProjetDon.objects.get(pk=corps["id"]).avis_ptba is True
