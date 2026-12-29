"""Lot 16 — accord du bailleur avant la signature de la centrale et le paiement ; paiement direct (§7.2, §7.7)."""
import uuid
from datetime import date, timedelta
from io import BytesIO

import pytest
from django.db import DatabaseError, connection, transaction
from openpyxl import load_workbook

from ugp.alertes import alertes_pour
from ugp.contexte import ouvrir
from ugp.models import Utilisateur

from .test_dossiers import refus
from .test_lot5 import P_SANTE, PDF, dossier, televerser  # noqa: F401
from .test_lot6 import DON_A, en_proprietaire
from .test_lot7 import activite_usd, demande, signer, soumettre

pytestmark = pytest.mark.usefixtures("dossier")
AUJOURDHUI = date.today().isoformat()


@pytest.fixture
def comptes(connecter):
    return {nom: connecter(nom) for nom in ("focal.sante", "resp.sante", "gestion", "decideur")}


def regler(client, regle, seuil=None):
    return client.patch(f"/api/dons/{DON_A}", {"accord_bailleur": regle, "accord_seuil": seuil}, format="json")


def soumise(comptes, montant="100.00", ministere=True, **k):
    """Une demande envoyée, et signée par le ministère si on le veut : (identifiant, empreinte)."""
    activite = activite_usd(comptes["resp.sante"], comptes["decideur"])
    return envoyer(comptes, activite, montant, ministere, **k)


def envoyer(comptes, activite, montant="100.00", ministere=True, **k):
    identifiant = demande(comptes["focal.sante"], activite, montant=montant, **k)
    r = soumettre(comptes["focal.sante"], identifiant)
    assert r.status_code == 200, r.data
    if ministere:
        assert signer(comptes["resp.sante"], identifiant, r.data["empreinte"]).status_code == 201
    return identifiant, r.data["empreinte"]


def demander(client, identifiant, **k):
    return client.post(f"/api/decaissements/{identifiant}/avis", {"id": str(uuid.uuid4())} | k, format="json")


def repondre(client, avis, reponse="obtenu", **k):
    champs = {"don_id": None, "type": "non_objection", "nom": "ano.pdf", "avis_id": avis, "reponse": reponse,
              "repondu_le": AUJOURDHUI, "reference": "ANO-12"} | k
    return televerser(client, **champs)


def fiche(client, identifiant):
    return client.get(f"/api/decaissements/{identifiant}").data


def payer(client, identifiant, **k):
    return client.post(f"/api/decaissements/{identifiant}/paiement", {"reference_paiement": "VIR-1"} | k, format="json")


def don(client):
    return client.get(f"/api/dons/{DON_A}").data


def sql(courriel, requete, *params):
    """La requête d'un compte, écrite directement en base : le code refusé, ou None."""
    ouvrir(Utilisateur.objects.get(courriel=f"{courriel}@test.dj").pk, "")
    try:
        with transaction.atomic(), connection.cursor() as c:
            c.execute(requete, params)
    except DatabaseError as erreur:
        return erreur.__cause__.diag.message_primary
    return None


# ---------- Le parcours ----------
def test_l_accord_precede_la_signature_de_la_centrale(comptes):
    gestion, decideur = comptes["gestion"], comptes["decideur"]
    assert regler(gestion, "toujours").status_code == 200
    identifiant, empreinte = soumise(comptes, ministere=False)
    assert refus(demander(gestion, identifiant)) == (409, "AVIS_TROP_TOT")  # le ministère signe d'abord
    assert signer(comptes["resp.sante"], identifiant, empreinte).status_code == 201
    assert fiche(gestion, identifiant)["accord"] == "a_demander"
    assert refus(signer(gestion, identifiant, empreinte)) == (409, "ACCORD_BAILLEUR_MANQUANT")
    r = demander(gestion, identifiant)
    assert (r.status_code, r.data["accord"]) == (201, "demande")
    assert refus(demander(gestion, identifiant)) == (409, "AVIS_DEJA_DEMANDE")
    assert refus(signer(gestion, identifiant, empreinte)) == (409, "ACCORD_BAILLEUR_MANQUANT")
    avis = fiche(gestion, identifiant)["avis"][0]["id"]
    r = repondre(gestion, avis)
    assert r.status_code == 201, r.data
    lue = fiche(comptes["focal.sante"], identifiant)  # le ministère lit la réponse, et sa lettre
    assert (lue["accord"], lue["avis"][0]["statut"], lue["avis"][0]["document_nom"]) == ("obtenu", "obtenu", "ano.pdf")
    piece = comptes["focal.sante"].get(f"/api/documents/{lue['avis'][0]['document_id']}")
    assert b"".join(piece.streaming_content) == PDF
    assert [d["type"] for d in lue["documents"]] == ["facture"]  # la lettre n'est pas une pièce de la demande
    assert signer(gestion, identifiant, empreinte).status_code == 201  # l'empreinte n'a pas bougé
    assert signer(decideur, identifiant, empreinte).data["statut"] == "signe"
    assert payer(gestion, identifiant).data["statut"] == "paye"


def test_un_refus_est_motive_puis_on_redemande(comptes):
    gestion = comptes["gestion"]
    regler(gestion, "toujours")
    identifiant, empreinte = soumise(comptes)
    demander(gestion, identifiant)
    avis = fiche(gestion, identifiant)["avis"][0]["id"]
    r = repondre(gestion, avis, "refuse")
    assert (r.status_code, r.data["champ"]) == (422, "motif")
    assert repondre(gestion, avis, "refuse", motif="Facture trop élevée").status_code == 201
    assert refus(repondre(gestion, avis)) == (409, "AVIS_DEJA_REPONDU")  # répondu, il est figé
    assert fiche(gestion, identifiant)["accord"] == "refuse"
    assert refus(signer(gestion, identifiant, empreinte)) == (409, "ACCORD_BAILLEUR_MANQUANT")
    assert demander(gestion, identifiant).status_code == 201
    second = next(a for a in fiche(gestion, identifiant)["avis"] if a["statut"] == "demande")
    assert repondre(gestion, second["id"]).status_code == 201
    assert signer(gestion, identifiant, empreinte).status_code == 201


def test_la_centrale_rejette_sans_attendre_le_bailleur(comptes):
    regler(comptes["gestion"], "toujours")
    identifiant, empreinte = soumise(comptes)
    r = signer(comptes["gestion"], identifiant, empreinte, approuve=False, motif="Hors sujet")
    assert (r.status_code, r.data["statut"]) == (201, "rejete")
    assert refus(demander(comptes["gestion"], identifiant)) == (409, "TRANSITION_INTERDITE")


def test_la_reponse_s_ecrit_avec_sa_piece_par_la_gestion_centrale(comptes, connecter):
    gestion = comptes["gestion"]
    regler(gestion, "toujours")
    identifiant, _ = soumise(comptes)
    for nom in ("focal.sante", "resp.sante", "decideur"):
        assert refus(demander(comptes[nom], identifiant)) == (403, "ROLE_NON_AUTORISE")
    avant = (date.today() - timedelta(days=3)).isoformat()
    assert demander(gestion, identifiant, demande_le=avant).data["champ"] == "demande_le"
    demander(gestion, identifiant)
    avis = fiche(gestion, identifiant)["avis"][0]["id"]
    assert refus(repondre(comptes["resp.sante"], avis)) == (403, "ROLE_NON_AUTORISE")
    assert refus(repondre(connecter("resp.eau"), avis)) == (404, "INTROUVABLE")
    assert refus(repondre(connecter("gestion.b"), avis)) == (404, "INTROUVABLE")
    assert repondre(gestion, avis, repondu_le=(date.today() + timedelta(days=2)).isoformat()).status_code == 422
    assert refus(repondre(gestion, avis, repondu_le=avant)) == (422, "REPONSE_AVANT_LA_DEMANDE")
    assert repondre(gestion, avis, type="facture").data["champ"] == "type"
    assert repondre(gestion, None, projet_id=P_SANTE).data["champ"] == "type"
    assert fiche(gestion, identifiant)["avis"][0]["statut"] == "demande"  # rien n'est resté à moitié
    assert gestion.get(f"/api/documents?avis={avis}").data["total"] == 0


def test_celui_qui_a_cree_la_demande_n_enregistre_pas_la_reponse(comptes):
    gestion = comptes["gestion"]
    regler(gestion, "toujours")
    identifiant, _ = soumise(comptes)
    demander(gestion, identifiant)
    avis = fiche(gestion, identifiant)["avis"][0]["id"]
    en_proprietaire("""ALTER TABLE decaissement DISABLE TRIGGER USER;
        UPDATE decaissement SET cree_par = (SELECT id FROM utilisateur WHERE courriel = 'gestion@test.dj');
        ALTER TABLE decaissement ENABLE TRIGGER USER""")
    assert refus(repondre(gestion, avis)) == (403, "SEPARATION_DES_TACHES")


# ---------- L'exigence, réglée par don ----------
def test_a_partir_du_montant_fixe(comptes):
    gestion = comptes["gestion"]
    assert regler(gestion, "seuil").data["champ"] == "accord_seuil"
    assert regler(gestion, "seuil", "0").data["champ"] == "accord_seuil"
    r = regler(gestion, "seuil", "100.00")
    assert (r.data["accord_bailleur"], r.data["accord_seuil"]) == ("seuil", "100.00")
    activite = activite_usd(comptes["resp.sante"], comptes["decideur"])
    dessous, empreinte = envoyer(comptes, activite, "99.99")
    assert fiche(gestion, dessous)["accord"] == "non_exige"
    assert refus(demander(gestion, dessous)) == (422, "ACCORD_NON_EXIGE")
    assert signer(gestion, dessous, empreinte).status_code == 201
    pile, empreinte = envoyer(comptes, activite, "100.00")
    assert refus(signer(gestion, pile, empreinte)) == (409, "ACCORD_BAILLEUR_MANQUANT")
    assert regler(gestion, "jamais").data["accord_seuil"] is None
    assert regler(comptes["resp.sante"], "toujours").status_code == 403


def test_alleger_la_regle_ne_libere_pas_une_demande_deja_soumise(comptes):
    gestion = comptes["gestion"]
    regler(gestion, "toujours")
    identifiant, empreinte = soumise(comptes)
    regler(gestion, "jamais")
    assert refus(signer(gestion, identifiant, empreinte)) == (409, "ACCORD_BAILLEUR_MANQUANT")


def test_le_paiement_est_refuse_par_la_base_meme_en_sql_direct(comptes):
    """Critère de fin du lot : la demande est toute signée, puis la convention se met à exiger l'accord."""
    gestion = comptes["gestion"]
    identifiant, empreinte = soumise(comptes)
    signer(gestion, identifiant, empreinte)
    assert signer(comptes["decideur"], identifiant, empreinte).data["statut"] == "signe"
    regler(gestion, "toujours")
    assert refus(payer(gestion, identifiant)) == (409, "ACCORD_BAILLEUR_MANQUANT")
    paiement = "UPDATE decaissement SET statut='paye', paye_le=current_date, reference_paiement='X' WHERE id=%s"
    assert sql("gestion", paiement, identifiant) == "ACCORD_BAILLEUR_MANQUANT"
    assert sql("gestion", "UPDATE decaissement SET accord_exige=false, statut='paye', paye_le=current_date,"
                             " reference_paiement='X' WHERE id=%s", identifiant) == "ACCORD_BAILLEUR_MANQUANT"
    # ni un avis sans lettre, ni un avis déjà accordé à la création
    assert sql("gestion", """INSERT INTO avis_bailleur (org_id, entite_id, projet_id, decaissement_id, empreinte,
        statut, demande_le, demande_par) SELECT org_id, entite_id, projet_id, id, '', 'obtenu', current_date, cree_par
        FROM decaissement WHERE id=%s""", identifiant) is None
    assert fiche(gestion, identifiant)["accord"] == "demande"  # la base l'a remis à « demandé »
    assert sql("gestion", "UPDATE avis_bailleur SET statut='obtenu', repondu_le=current_date") == "REPONSE_SANS_PIECE"
    assert sql("gestion", paiement, identifiant) == "ACCORD_BAILLEUR_MANQUANT"
    assert repondre(gestion, fiche(gestion, identifiant)["avis"][0]["id"]).status_code == 201
    assert payer(gestion, identifiant).status_code == 200
    assert sql("gestion", "UPDATE avis_bailleur SET statut='refuse', motif='non'") == "AVIS_DEJA_REPONDU"


def test_un_don_signe_reste_fige_sauf_pour_l_accord(comptes):
    gestion = comptes["gestion"]
    assert refus(gestion.patch(f"/api/dons/{DON_A}", {"intitule": "Autre"}, format="json"))[1] \
        == "DON_FIGE_PASSER_PAR_UN_AVENANT"
    assert gestion.post(f"/api/dons/{DON_A}/etat", {"etat": "clos"}, format="json").status_code == 200
    assert refus(regler(gestion, "toujours"))[1] == "DON_FIGE_PASSER_PAR_UN_AVENANT"


# ---------- Paiement direct ----------
def signee(comptes, montant, activite=None, **k):
    activite = activite or activite_usd(comptes["resp.sante"], comptes["decideur"])
    identifiant, empreinte = envoyer(comptes, activite, montant, **k)
    for nom in ("gestion", "decideur"):
        assert signer(comptes[nom], identifiant, empreinte).status_code == 201
    return identifiant


def test_le_paiement_direct_enregistre_reception_et_paiement_ensemble(comptes):
    gestion = comptes["gestion"]
    en_proprietaire("""ALTER TABLE versement DISABLE TRIGGER USER;
        UPDATE versement SET montant_recu=50 WHERE don_id=%s; ALTER TABLE versement ENABLE TRIGGER USER""", [DON_A])
    activite = activite_usd(comptes["resp.sante"], comptes["decideur"])
    ordinaire = demande(comptes["focal.sante"], activite, montant="100.00")
    assert refus(soumettre(comptes["focal.sante"], ordinaire)) == (422, "CONTROLE_FONDS_RECUS")
    identifiant = signee(comptes, "100.00", activite, paiement_direct=True)
    lu = don(gestion)
    assert (lu["engage"], lu["engage_direct"], lu["recu"]) == ("100.00", "100.00", "50.00")
    envoyer(comptes, activite, "50.00")  # l'argent reçu reste entier pour les autres demandes
    assert payer(gestion, identifiant).status_code == 200
    assert (don(gestion)["recu"], don(gestion)["paye"], don(gestion)["engage_direct"]) == ("150.00", "100.00", "0.00")
    ligne = gestion.get(f"/api/dons/{DON_A}/versements").data[-1]
    assert (ligne["montant_recu"], ligne["reference"], str(ligne["decaissement_id"])) == (
        "100.00", "VIR-1", identifiant)
    corps = {"montant": "10.00", "motif": "Erreur"}
    r = gestion.post(f"/api/versements/{ligne['id']}/regularisation", corps, format="json")
    assert refus(r) == (422, "VERSEMENT_PAIEMENT_DIRECT")
    # annulé, il reprend sa réception : le reçu redevient ce qu'il était
    r = comptes["decideur"].post(f"/api/decaissements/{identifiant}/annulation", {"motif": "Virement rendu"},
                                 format="json")
    assert r.data["statut"] == "annule"
    assert (don(gestion)["recu"], don(gestion)["paye"]) == ("50.00", "0.00")


def test_un_paiement_direct_ne_depasse_pas_ce_que_le_bailleur_doit_encore(comptes):
    en_proprietaire("""ALTER TABLE versement DISABLE TRIGGER USER;
        UPDATE versement SET montant_recu=850 WHERE don_id=%s; ALTER TABLE versement ENABLE TRIGGER USER""", [DON_A])
    activite = activite_usd(comptes["resp.sante"], comptes["decideur"])
    envoyer(comptes, activite, "100.00", paiement_direct=True)
    trop = demande(comptes["focal.sante"], activite, montant="50.01", paiement_direct=True)
    assert refus(soumettre(comptes["focal.sante"], trop)) == (422, "CONTROLE_FONDS_RECUS")
    r = comptes["focal.sante"].patch(f"/api/decaissements/{trop}", {"montant": "50.00"}, format="json")
    assert r.status_code == 200 and soumettre(comptes["focal.sante"], trop).status_code == 200


def test_la_ligne_d_un_paiement_direct_ne_s_ecrit_pas_a_la_main(comptes):
    identifiant = signee(comptes, "100.00")
    assert sql("gestion", """INSERT INTO versement (org_id, don_id, numero, date_prevue, montant_prevu, date_recue,
        montant_recu, decaissement_id) SELECT org_id, don_id, 9, current_date, 100, current_date, 100, id
        FROM decaissement WHERE id=%s""", identifiant) == "VERSEMENT_PAIEMENT_DIRECT"
    assert sql("focal.sante", "UPDATE decaissement SET paiement_direct=true WHERE id=%s", identifiant) \
        == "DECAISSEMENT_FIGE"


# ---------- Ce qui attend ----------
def test_a_faire_alertes_et_classeur(comptes):
    gestion = comptes["gestion"]
    regler(gestion, "toujours")
    identifiant, empreinte = soumise(comptes)

    def a_faire(client=gestion):
        taches = client.get("/api/tableau-de-bord").data["a_faire"]
        return {cle: [str(ligne["id"]) for ligne in taches[cle]]
                for cle in ("signatures", "avis_a_demander", "avis_en_attente", "paiements")}

    vide = {"signatures": [], "avis_a_demander": [], "avis_en_attente": [], "paiements": []}
    assert a_faire() == vide | {"avis_a_demander": [identifiant]}
    assert a_faire(comptes["focal.sante"]) == vide
    assert gestion.get("/api/decaissements?a_signer=1").data["total"] == 0
    assert fiche(gestion, identifiant)["a_signer"] is True  # il peut encore la rejeter
    demander(gestion, identifiant)
    assert a_faire() == vide | {"avis_en_attente": [identifiant]}
    compte = Utilisateur.objects.get(courriel="gestion@test.dj")

    def alertes(jours):
        ouvrir(compte.pk, "")
        return [a["message"] for a in alertes_pour(compte, date.today() + timedelta(days=jours))
                if a["type"] == "AVIS_BAILLEUR"]

    assert alertes(14) == [] and len(alertes(15)) == 1
    contenu = gestion.get("/api/exports/decaissements.xlsx").content
    lignes = list(load_workbook(BytesIO(contenu)).active.iter_rows(values_only=True))
    assert any(ligne[-2:] == ("Administration", "Demandé") for ligne in lignes)
    repondre(gestion, fiche(gestion, identifiant)["avis"][0]["id"])
    assert a_faire() == vide | {"signatures": [identifiant]} and alertes(40) == []
    signer(gestion, identifiant, empreinte)
    signer(comptes["decideur"], identifiant, empreinte)
    assert a_faire() == vide | {"paiements": [identifiant]}
