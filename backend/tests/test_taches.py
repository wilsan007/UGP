"""Lot 14 bis — tâches : va-et-vient, document obligatoire pour « faite », renvoi, cloisonnement (§7.2 ter)."""
import uuid
from datetime import date, timedelta
from io import BytesIO

import pytest
from django.db import DatabaseError, connection, transaction
from openpyxl import load_workbook

from ugp.alertes import alertes_pour
from ugp.contexte import ouvrir
from ugp.models import Utilisateur

from .test_dossiers import ouvrir_dossier, refus
from .test_lot5 import ENTITE_EAU, P_EAU, P_SANTE, PDF, dossier, en_proprietaire, televerser  # noqa: F401
from .test_lot6 import ptba_approuve

pytestmark = pytest.mark.usefixtures("dossier")  # les fichiers vont dans un dossier jetable
HIER = (date.today() - timedelta(days=2)).isoformat()
PLUS_TARD = (date.today() + timedelta(days=30)).isoformat()


@pytest.fixture
def sante(connecter):
    return connecter("focal.sante")


@pytest.fixture
def gestion(connecter):
    return connecter("gestion")


def demander(client, **k):
    corps = {"id": str(uuid.uuid4()), "projet_id": P_SANTE, "intitule": "Réception des équipements",
             "piece_attendue": "PV signé", "responsable": "Chef", "echeance": PLUS_TARD} | k
    return client.post("/api/taches", corps, format="json")


def creer(client, **k):
    r = demander(client, **k)
    assert r.status_code == 201, r.data
    return r.data


def noter(client, tache, genre, **k):
    corps = {"id": str(uuid.uuid4()), "genre": genre} | k
    return client.post(f"/api/taches/{tache['id']}/evenements", corps, format="json")


def deposer(client, tache, terminer="1", **k):
    return televerser(client, don_id=None, type="preuve", tache_id=tache["id"], terminer=terminer, nom="pv.pdf", **k)


def lire(client, tache):
    return client.get(f"/api/taches/{tache['id']}").data


def test_le_parcours_entier_avec_un_renvoi(sante, gestion):
    t = creer(sante)
    assert (t["statut"], t["chez"], t["rattachement"], t["document_id"]) == ("a_faire", "ministere", "P-SANTE", None)
    assert noter(sante, t, "echange", chez="bailleur", note="Envoyé pour avis").status_code == 201
    assert (lire(sante, t)["statut"], lire(sante, t)["chez"]) == ("en_cours", "bailleur")
    premier = deposer(sante, t)
    assert premier.status_code == 201, premier.data
    lue = lire(gestion, t)
    assert (lue["statut"], str(lue["document_id"]), lue["document_nom"]) == ("faite", premier.data["id"], "pv.pdf")
    # la preuve se télécharge, octet pour octet
    assert b"".join(gestion.get(f"/api/documents/{premier.data['id']}").streaming_content) == PDF
    assert noter(gestion, t, "renvoyee", chez="ministere", note="Il manque la signature").status_code == 201
    lue = lire(sante, t)
    assert (lue["statut"], lue["renvois"], lue["document_id"], lue["faite_le"]) == ("a_corriger", 1, None, None)
    # le document renvoyé ne prouve plus rien : il en faut un nouveau
    assert refus(noter(sante, t, "faite", document_id=premier.data["id"])) == (422, "PREUVE_DEJA_RENVOYEE")
    assert deposer(sante, t).status_code == 201
    assert lire(sante, t)["statut"] == "faite"
    historique = sante.get(f"/api/taches/{t['id']}/evenements").data["lignes"]
    assert [e["genre"] for e in historique] == ["faite", "renvoyee", "faite", "echange"]
    assert historique[1]["par_nom"] == "Administration centrale"  # le ministère ne voit pas les comptes de la centrale


def test_pas_de_tache_faite_sans_son_document(sante):
    t, autre = creer(sante), creer(sante, intitule="Autre")
    assert refus(noter(sante, t, "faite")) == (422, "PREUVE_ABSENTE")
    ailleurs = deposer(sante, autre, terminer="").data["id"]
    assert refus(noter(sante, t, "faite", document_id=ailleurs)) == (422, "PREUVE_ABSENTE")
    assert lire(sante, autre)["statut"] == "a_faire"  # déposé sans terminer
    assert noter(sante, autre, "faite", document_id=ailleurs).status_code == 201


@pytest.mark.parametrize("sql", ["UPDATE tache SET statut = 'faite'", "UPDATE tache SET chez = 'bailleur'",
                                 "UPDATE tache_evenement SET note = 'réécrit'", "DELETE FROM tache_evenement",
                                 "DELETE FROM tache"])
def test_l_etat_et_l_historique_ne_s_ecrivent_pas_a_la_main(sante, sql):
    noter(sante, creer(sante), "echange", note="Un échange")
    with pytest.raises(DatabaseError), transaction.atomic(), connection.cursor() as c:
        c.execute(sql)


def test_un_depot_refuse_ne_laisse_ni_fichier_ni_etat(sante, dossier):  # noqa: F811
    t = creer(sante)
    assert deposer(sante, t, contenu=b"pas un pdf").status_code == 422
    assert list(dossier.iterdir()) == [] and lire(sante, t)["statut"] == "a_faire"
    assert deposer(sante, t).status_code == 201
    assert refus(deposer(sante, t)) == (409, "TACHE_FERMEE")
    assert len(list(dossier.iterdir())) == 1


def test_un_echange_et_un_renvoi_disent_pourquoi(sante, gestion):
    t = creer(sante)
    assert refus(noter(sante, t, "echange", note=" ")) == (422, "MOTIF_OBLIGATOIRE")
    assert refus(noter(gestion, t, "renvoyee", note="Trop tôt")) == (409, "TACHE_PAS_ENCORE_FAITE")
    deposer(sante, t)
    assert refus(noter(sante, t, "renvoyee", note="Moi-même")) == (403, "ROLE_NON_AUTORISE")  # point focal
    assert refus(noter(gestion, t, "renvoyee")) == (422, "MOTIF_OBLIGATOIRE")


def test_une_tache_fermee_ne_change_plus(sante):
    t = creer(sante)
    assert noter(sante, t, "annulee", note="Sans objet").status_code == 201
    assert refus(noter(sante, t, "echange", note="Encore")) == (409, "TACHE_FERMEE")
    r = sante.patch(f"/api/taches/{t['id']}", {"intitule": "Autre"}, format="json")
    assert refus(r) == (409, "TACHE_FERMEE")


def test_un_autre_ministere_ne_voit_ni_n_ecrit(sante, gestion, connecter):
    t = creer(sante)
    eau = connecter("resp.eau")
    assert eau.get("/api/taches").data["total"] == 0 and eau.get("/api/taches/bilan").data["total"] == 0
    assert eau.get(f"/api/taches/{t['id']}").status_code == 404
    assert noter(eau, t, "echange", note="Coucou").status_code == 404
    assert demander(eau).status_code == 404 and deposer(eau, t).status_code == 404
    assert demander(connecter("decideur")).status_code == 403
    assert creer(gestion, projet_id=P_EAU)["entite_id"] == ENTITE_EAU


def test_une_tache_de_dossier_se_prouve_par_la_centrale(gestion):
    d = ouvrir_dossier(gestion)
    t = creer(gestion, projet_id=None, dossier_id=d["id"])
    assert (t["rattachement"], t["chez"]) == (d["code"], "centrale")
    assert deposer(gestion, t).status_code == 201
    assert gestion.get("/api/taches", {"dossier": d["id"]}).data["lignes"][0]["statut"] == "faite"
    assert demander(gestion, dossier_id=d["id"]).data["champ"] == "projet_id"  # l'un ou l'autre


def test_une_tache_nomme_l_activite_du_ptba(sante, connecter):
    ptba = ptba_approuve(connecter("resp.sante"), connecter("decideur"))
    cle = sante.get(f"/api/ptba/{ptba}").data["activites"][0]["cle"]
    choix = sante.get("/api/taches/activites", {"projet": P_SANTE}).data["lignes"]
    assert cle in [str(a["id"]) for a in choix]
    t = creer(sante, cle_activite=cle)
    assert t["activite"] == next(a["intitule"] for a in choix if str(a["id"]) == str(cle))
    assert refus(demander(sante, cle_activite=str(uuid.uuid4()))) == (422, "REFERENCE_INVALIDE")


def test_un_projet_ferme_ne_prend_plus_de_tache(sante):
    en_proprietaire("UPDATE projet SET statut = 'annule' WHERE id = %s", [P_SANTE])
    assert refus(demander(sante)) == (409, "PROJET_FERME")


def test_la_tache_et_ses_preuves_suivent_le_projet_qui_change_de_ministere(sante, gestion, connecter):
    t = creer(sante)
    deposer(sante, t)
    r = gestion.patch(f"/api/projets/{P_SANTE}", {"entite_id": ENTITE_EAU, "confirmer": True}, format="json")
    assert r.status_code == 200, r.data
    eau = connecter("resp.eau")
    assert lire(eau, t)["statut"] == "faite"
    assert eau.get(f"/api/taches/{t['id']}/evenements").data["total"] == 1
    assert sante.get("/api/taches").data["total"] == 0


def test_le_tableau_se_filtre_se_compte_et_s_exporte(sante):
    retard, faite = creer(sante, intitule="En retard", echeance=HIER), creer(sante, intitule="Finie", echeance=HIER)
    creer(sante, intitule="À venir")
    noter(sante, creer(sante, intitule="Abandon"), "annulee", note="Sans objet")
    deposer(sante, faite)
    assert sante.get("/api/taches/bilan").data == {"total": 3, "faites": 1, "a_corriger": 0, "en_retard": 1}
    lignes = sante.get("/api/taches").data["lignes"]
    assert [x["intitule"] for x in lignes[:2]] == ["En retard", "À venir"]  # ce qui reste à faire d'abord
    filtre = sante.get("/api/taches", {"filtre.retard": "true"}).data["lignes"]
    assert [str(x["id"]) for x in filtre] == [str(retard["id"])]
    assert sante.get("/api/taches", {"q": "P-SANTE", "filtre.statut": "faite"}).data["total"] == 1
    for tri in ("intitule", "rattachement", "mouvement"):
        assert sante.get("/api/taches", {"tri": tri}).data["total"] == 4
    r = sante.get("/api/exports/taches.xlsx", {"filtre.statut": "faite"})
    feuille = load_workbook(BytesIO(b"".join(r.streaming_content) if r.streaming else r.content)).active
    lignes = [[c for c in ligne] for ligne in feuille.iter_rows(values_only=True)]
    assert any("Finie" in ligne and "pv.pdf" in ligne for ligne in lignes)
    assert not any("En retard" in ligne and "À faire" in ligne for ligne in lignes)


def test_l_alerte_va_a_celui_chez_qui_la_tache_attend(sante, gestion):
    t = creer(sante, echeance=HIER)

    def alertes(courriel):
        compte = Utilisateur.objects.get(courriel=courriel)
        ouvrir(compte.pk, "")
        return [a for a in alertes_pour(compte) if a["type"] == "TACHE"]

    assert [a["lien"] for a in alertes("focal.sante@test.dj")] == [f"/projets/suivi/{t['id']}"]
    assert alertes("gestion@test.dj") == []
    noter(sante, t, "echange", chez="centrale", note="À vous")
    assert alertes("focal.sante@test.dj") == [] and len(alertes("gestion@test.dj")) == 1
