"""Lot 15 — conditions de l'accord, équipe, compte, passage en exécution (plan, §7.2 quater)."""
import uuid
from datetime import date, timedelta

import pytest
from django.db import DatabaseError, connection, transaction

from ugp.alertes import alertes_pour
from ugp.contexte import ouvrir
from ugp.models import Don, Tache, Utilisateur

from .test_dossiers import ETAPES, SIGNATURE, franchir, noter, ouvrir_dossier, piece, refus
from .test_lot5 import P_EAU, P_SANTE, dossier  # noqa: F401
from .test_taches import PLUS_TARD, creer, demander, deposer
from .test_taches import noter as noter_tache

pytestmark = pytest.mark.usefixtures("dossier")
HIER = (date.today() - timedelta(days=1)).isoformat()


@pytest.fixture
def sante(connecter):
    return connecter("focal.sante")


@pytest.fixture
def gestion(connecter):
    return connecter("gestion")


def condition(client, d, moment, **k):
    return demander(client, projet_id=None, dossier_id=d["id"], condition=moment, intitule="Manuel adopté", **k)


def membre(client, projet=P_SANTE, **k):
    corps = {"id": str(uuid.uuid4()), "nom": "Nom fictif", "fonction": "coordonnateur", "date_debut": HIER} | k
    return client.post(f"/api/projets/{projet}/membres", corps, format="json")


def compte(client, projet=P_SANTE, **k):
    corps = {"id": str(uuid.uuid4()), "intitule": "Compte désigné", "banque": "Banque fictive", "devise": "USD",
             "numero_fin": "0417", "ouvert_le": HIER} | k
    return client.post(f"/api/projets/{projet}/comptes", corps, format="json")


def executer(gestion, projet=P_SANTE):
    return gestion.patch(f"/api/projets/{projet}", {"etape": "execution"}, format="json")


def vigueur(gestion, d):
    return noter(gestion, d, "entree_vigueur", document_id=piece(d["id"], "entree_vigueur"))


# ---------- Conditions de l'accord ----------
def test_une_condition_ouverte_bloque_l_entree_en_vigueur(gestion):
    d = franchir(gestion, ouvrir_dossier(gestion), *ETAPES[:-1])
    t = condition(gestion, d, "entree_vigueur").data
    assert gestion.get(f"/api/dossiers/{d['id']}").data["conditions_ouvertes"] == 1
    assert refus(vigueur(gestion, d)) == (422, "CONDITIONS_NON_REMPLIES")
    assert deposer(gestion, t).status_code == 201
    assert gestion.get(f"/api/dossiers/{d['id']}").data["conditions_ouvertes"] == 0
    # renvoyée, elle bloque de nouveau
    assert noter_tache(gestion, t, "renvoyee", note="Non signé").status_code == 201
    assert refus(vigueur(gestion, d)) == (422, "CONDITIONS_NON_REMPLIES")
    assert deposer(gestion, t).status_code == 201
    assert vigueur(gestion, d).status_code == 201


def test_une_condition_levee_par_le_bailleur_s_annule_avec_un_motif(gestion):
    d = franchir(gestion, ouvrir_dossier(gestion), *ETAPES[:-1])
    t = condition(gestion, d, "entree_vigueur").data
    assert refus(noter_tache(gestion, t, "annulee")) == (422, "MOTIF_OBLIGATOIRE")
    assert noter_tache(gestion, t, "annulee", note="Levée par le bailleur").status_code == 201
    assert vigueur(gestion, d).status_code == 201


def test_une_condition_du_premier_versement_bloque_l_argent_puis_n_arrive_plus(gestion):
    d = franchir(gestion, ouvrir_dossier(gestion), *ETAPES[:-1])
    t = condition(gestion, d, "premier_versement").data
    assert vigueur(gestion, d).status_code == 201  # elle ne bloque pas l'entrée en vigueur
    don = gestion.get(f"/api/dossiers/{d['id']}").data["don_id"]
    jour = date.today().isoformat()

    def recevoir():
        with transaction.atomic(), connection.cursor() as c:
            c.execute("INSERT INTO ugp.versement"
                      "(org_id,don_id,numero,date_prevue,montant_prevu,date_recue,montant_recu)"
                      " SELECT org_id,id,1,%s,10,%s,10 FROM ugp.don WHERE id=%s", [jour, jour, str(don)])
    ouvrir(Utilisateur.objects.get(courriel="gestion@test.dj").pk, "")
    Don.objects.filter(pk=don).update(statut="actif")
    with pytest.raises(DatabaseError, match="CONDITIONS_NON_REMPLIES"):
        recevoir()
    assert deposer(gestion, t).status_code == 201  # la preuve arrive après l'entrée en vigueur
    ouvrir(Utilisateur.objects.get(courriel="gestion@test.dj").pk, "")
    recevoir()
    assert refus(condition(gestion, d, "premier_versement")) == (422, "CONDITION_TROP_TARD")


def test_apres_l_entree_en_vigueur_restent_les_engagements(gestion):
    d = franchir(gestion, ouvrir_dossier(gestion), *ETAPES)
    assert refus(condition(gestion, d, "entree_vigueur")) == (422, "CONDITION_TROP_TARD")
    assert refus(demander(gestion, projet_id=None, dossier_id=d["id"])) == (409, "DOSSIER_FERME")
    t = condition(gestion, d, "engagement")
    assert t.status_code == 201 and deposer(gestion, t.data).status_code == 201


def test_un_ministere_lit_les_conditions_sans_les_ecrire(gestion, sante):
    d = franchir(gestion, ouvrir_dossier(gestion), *ETAPES[:SIGNATURE])
    t = condition(gestion, d, "entree_vigueur").data
    lues = sante.get("/api/taches", {"dossier": d["id"], "conditions": "1"}).data["lignes"]
    assert [x["id"] for x in lues] == [t["id"]]
    assert refus(condition(sante, d, "entree_vigueur")) == (403, "ROLE_NON_AUTORISE")
    assert refus(noter_tache(sante, t, "annulee", note="x")) == (403, "ROLE_NON_AUTORISE")
    assert sante.patch(f"/api/taches/{t['id']}", {"echeance": PLUS_TARD}, format="json").status_code == 403


def test_le_moment_d_une_condition_est_ferme_et_ne_change_pas(gestion, sante):
    d = ouvrir_dossier(gestion)
    assert condition(gestion, d, "execution").status_code == 422
    assert demander(sante, condition="engagement").status_code == 422
    creer(sante, condition="execution")
    ouvrir(Utilisateur.objects.get(courriel="gestion@test.dj").pk, "")
    with pytest.raises(DatabaseError, match="permission denied"), transaction.atomic(), connection.cursor() as c:
        c.execute("UPDATE ugp.tache SET condition=NULL")


def test_une_condition_previent_avant_son_echeance(gestion):
    d = ouvrir_dossier(gestion)
    t = condition(gestion, d, "engagement", echeance=(date.today() + timedelta(days=20)).isoformat()).data
    moi = Utilisateur.objects.get(courriel="gestion@test.dj")
    ouvrir(moi.pk, "")
    assert f"TACHE:{t['id']}:j30:0" in {a["cle"] for a in alertes_pour(moi)}


# ---------- Mise en place du projet ----------
def test_l_execution_demande_un_coordonnateur_un_compte_et_les_prealables(gestion, sante):
    assert refus(executer(gestion)) == (422, "COORDONNATEUR_ABSENT")
    assert membre(sante, fonction="finances").status_code == 201
    assert membre(sante, date_fin=HIER).status_code == 201  # un mandat fini ne compte pas
    assert refus(executer(gestion)) == (422, "COORDONNATEUR_ABSENT")
    assert membre(sante).status_code == 201
    assert refus(executer(gestion)) == (422, "COMPTE_ABSENT")
    c = compte(sante).data
    r = sante.post(f"/api/projets/{P_SANTE}/prealables", {"responsable": "Chef", "echeance": PLUS_TARD}, format="json")
    assert r.data == {"ajoutes": 3}
    r = sante.post(f"/api/projets/{P_SANTE}/prealables", {"responsable": "Chef", "echeance": PLUS_TARD}, format="json")
    assert r.data == {"ajoutes": 0}
    assert refus(executer(gestion)) == (422, "CONDITIONS_NON_REMPLIES")
    etat = sante.get(f"/api/projets/{P_SANTE}/mise-en-place").data
    assert (etat["coordonnateur"], etat["compte"], etat["prealables_ouverts"], etat["prete"]) == (True, True, 3, False)
    premier, *autres = Tache.objects.filter(projet_id=P_SANTE)
    # le ministère ne lève pas lui-même le blocage : il dépose la preuve, ou la centrale annule avec un motif
    assert refus(noter_tache(sante, {"id": premier.id}, "annulee", note="x")) == (403, "ROLE_NON_AUTORISE")
    assert noter_tache(gestion, {"id": premier.id}, "annulee", note="Pas de comité").status_code == 201
    for t in autres:
        assert deposer(sante, {"id": str(t.id)}).status_code == 201
    assert sante.get(f"/api/projets/{P_SANTE}/mise-en-place").data["prete"] is True
    assert sante.patch(f"/api/comptes-projet/{c['id']}", {"ferme_le": date.today().isoformat()},
                       format="json").status_code == 200
    assert refus(executer(gestion)) == (422, "COMPTE_ABSENT")
    assert compte(sante).status_code == 201
    assert executer(gestion).status_code == 200
    assert refus(demander(sante, condition="execution")) == (422, "CONDITION_TROP_TARD")


@pytest.mark.parametrize("etape", ["execution", "reception", "cloture"])
def test_aucun_raccourci_vers_l_execution_meme_en_sql(gestion, etape):
    ouvrir(Utilisateur.objects.get(courriel="gestion@test.dj").pk, "")
    with pytest.raises(DatabaseError, match="COORDONNATEUR_ABSENT"), transaction.atomic(), connection.cursor() as c:
        c.execute("UPDATE ugp.projet SET etape=%s WHERE id=%s", [etape, P_SANTE])


def test_un_projet_ancien_s_inscrit_en_execution_avec_un_motif(gestion):
    source = gestion.get(f"/api/projets/{P_SANTE}").data
    corps = {"id": str(uuid.uuid4()), "entite_id": str(source["entite_id"]), "code": "P-VIEUX", "intitule": "Ancien",
             "domaine_id": str(source["domaine_id"]), "responsable": "Chef", "date_debut": "2024-01-01",
             "date_fin": "2028-01-01", "etape": "execution"}
    assert refus(gestion.post("/api/projets", corps, format="json")) == (422, "REPRISE_SANS_MOTIF")
    assert gestion.post("/api/projets", corps | {"reprise_motif": "Commencé en 2024"}, format="json").status_code == 201
    lu = gestion.get(f"/api/projets/{corps['id']}/mise-en-place").data
    assert lu["reprise_motif"] == "Commencé en 2024"


def test_les_saisies_se_controlent(sante):
    assert membre(sante, date_fin="2020-01-01").status_code == 422
    assert membre(sante, fonction="autre").status_code == 422
    for numero in ("12345", "041", "00 1", "DJ2100010000000154000100186"):
        assert compte(sante, numero_fin=numero).status_code == 422
    m = membre(sante).data
    assert sante.patch(f"/api/membres/{m['id']}", {"date_fin": "2020-01-01"}, format="json").status_code == 422
    assert sante.patch(f"/api/membres/{m['id']}", {"date_fin": PLUS_TARD}, format="json").status_code == 200


def test_cloisonnement_de_l_equipe_et_du_compte(sante, gestion, connecter):
    assert membre(sante, P_EAU).status_code == 404
    assert membre(gestion, P_EAU).status_code == 201  # la centrale met en place tous les projets
    m, c = membre(gestion).data, compte(gestion).data
    eau = connecter("resp.eau")
    assert eau.get(f"/api/projets/{P_SANTE}/membres").status_code == 404
    assert eau.patch(f"/api/membres/{m['id']}", {"nom": "x"}, format="json").status_code == 404
    assert eau.patch(f"/api/comptes-projet/{c['id']}", {"banque": "x"}, format="json").status_code == 404
    lecteur = connecter("lecteur.sante")
    assert lecteur.get(f"/api/projets/{P_SANTE}/membres").data["total"] == 1
    assert membre(lecteur).status_code == 403
    assert connecter("gestion.b").get(f"/api/projets/{P_SANTE}/comptes").status_code == 404
