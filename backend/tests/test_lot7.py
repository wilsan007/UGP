"""Lot 7 — décaissements : contrôles un par un, signatures, paiement, dérogations."""
import uuid
from datetime import date, timedelta

import pytest
from django.core.files.uploadedfile import SimpleUploadedFile

from tests.test_lot6 import AN, DON_A, P_SANTE, ptba_approuve

ENTITE_SANTE = "00000000-0000-0000-0000-0000000000c1"
DOMAINE = "00000000-0000-0000-0000-0000000000dd"

PDF = b"%PDF-1.4\n% facture de test\n" + b"x" * 100


@pytest.fixture
def dossier(tmp_path, settings):
    settings.DOSSIER_FICHIERS = tmp_path
    return tmp_path


def demande(client, activite_vue, montant="100.00", facture=True, projet_id=None, **k):
    corps = {"id": str(uuid.uuid4()), "activite_id": activite_vue["id"], "objet": "Paiement",
             "beneficiaire": "Fournisseur fictif", "montant": montant,
             "date_operation": date.today().isoformat()} | k
    reponse = client.post("/api/decaissements", corps, format="json")
    assert reponse.status_code == 201, reponse.data
    if facture:
        piece = client.post("/api/documents", {
            "id": str(uuid.uuid4()), "type": "facture",
            "projet_id": projet_id or activite_vue["projet_id"],
            "decaissement_id": reponse.data["id"],
            "fichier": SimpleUploadedFile("facture.pdf", PDF)}, format="multipart")
        assert piece.status_code == 201, piece.data
    return reponse.data["id"]


def signer(client, identifiant, empreinte, approuve=True, **k):
    corps = {"approuve": approuve, "conforme_ptba": True, "conforme_convention": True, "motif": "",
             "empreinte": empreinte} | k
    return client.post(f"/api/decaissements/{identifiant}/signature", corps, format="json")


def soumettre(client, identifiant):
    return client.post(f"/api/decaissements/{identifiant}/soumission", {}, format="json")


def activite_usd(sante, decideur):
    identifiant = ptba_approuve(sante, decideur)
    return sante.get(f"/api/ptba/{identifiant}").data["activites"][0]


def test_parcours_complet_trois_signatures_puis_paiement(dossier, connecter):
    focal, sante = connecter("focal.sante"), connecter("resp.sante")
    decideur, gestion = connecter("decideur"), connecter("gestion")
    activite = activite_usd(sante, decideur)
    identifiant = demande(focal, activite)
    r = soumettre(focal, identifiant)
    assert (r.status_code, r.data["statut"]) == (200, "en_signature")
    empreinte = r.data["empreinte"]
    assert signer(sante, identifiant, empreinte).data["statut"] == "en_signature"
    assert signer(gestion, identifiant, empreinte).data["statut"] == "en_signature"
    assert signer(decideur, identifiant, empreinte).data["statut"] == "signe"
    r = gestion.post(f"/api/decaissements/{identifiant}/paiement",
                     {"reference_paiement": "VIR-2026-001"}, format="json")
    assert (r.status_code, r.data["statut"]) == (200, "paye")
    fiche = gestion.get(f"/api/decaissements/{identifiant}").data
    assert [s["rang"] for s in fiche["signatures"]] == [1, 2, 3]
    assert [e["signee"] for e in fiche["etapes"]] == [True, True, True]
    assert fiche["numero"].startswith("D-")


def test_signature_dans_le_desordre_est_refusee(dossier, connecter):
    focal, sante = connecter("focal.sante"), connecter("resp.sante")
    decideur, gestion = connecter("decideur"), connecter("gestion")
    activite = activite_usd(sante, decideur)
    identifiant = demande(focal, activite)
    empreinte = soumettre(focal, identifiant).data["empreinte"]
    r = signer(decideur, identifiant, empreinte)  # le directeur signe avant le ministère
    assert (r.status_code, r.data["code"]) == (403, "SIGNATAIRE_NON_HABILITE")
    assert signer(sante, identifiant, empreinte).status_code == 201
    r = signer(sante, identifiant, empreinte)  # deuxième envoi du même signataire
    assert (r.status_code, r.data["code"]) == (403, "SIGNATAIRE_NON_HABILITE")
    assert signer(gestion, identifiant, empreinte).status_code == 201


def test_le_createur_ne_signe_pas(dossier, connecter):
    sante, decideur = connecter("resp.sante"), connecter("decideur")
    activite = activite_usd(sante, decideur)
    identifiant = demande(sante, activite)  # le responsable du ministère crée la demande
    empreinte = soumettre(sante, identifiant).data["empreinte"]
    r = signer(sante, identifiant, empreinte)
    assert (r.status_code, r.data["code"]) == (403, "SEPARATION_DES_TACHES")


def test_contenu_modifie_et_corps_de_signature_strict(dossier, connecter):
    focal, sante = connecter("focal.sante"), connecter("resp.sante")
    decideur = connecter("decideur")
    activite = activite_usd(sante, decideur)
    identifiant = demande(focal, activite)
    empreinte = soumettre(focal, identifiant).data["empreinte"]
    r = signer(sante, identifiant, empreinte, statut="signe")
    assert (r.status_code, r.data["champ"]) == (422, "corps")  # rien d'autre n'est accepté
    r = signer(sante, identifiant, "0" * 64)
    assert (r.status_code, r.data["code"]) == (409, "CONTENU_MODIFIE")
    r = signer(sante, identifiant, empreinte, conforme_ptba=False)
    assert (r.status_code, r.data["code"]) == (422, "CONFORMITE_REQUISE")
    assert signer(sante, identifiant, empreinte, approuve=False).data["champ"] == "motif"


def test_rejet_ferme_la_demande(dossier, connecter):
    focal, sante = connecter("focal.sante"), connecter("resp.sante")
    decideur = connecter("decideur")
    activite = activite_usd(sante, decideur)
    identifiant = demande(focal, activite)
    empreinte = soumettre(focal, identifiant).data["empreinte"]
    r = signer(sante, identifiant, empreinte, approuve=False, conforme_ptba=False,
               conforme_convention=False, motif="Pièce illisible")
    assert (r.status_code, r.data["statut"]) == (201, "rejete")


def test_double_clic_sur_paye(dossier, connecter):
    focal, sante = connecter("focal.sante"), connecter("resp.sante")
    decideur, gestion = connecter("decideur"), connecter("gestion")
    activite = activite_usd(sante, decideur)
    identifiant = demande(focal, activite)
    empreinte = soumettre(focal, identifiant).data["empreinte"]
    for client in (sante, gestion, decideur):
        signer(client, identifiant, empreinte)
    corps = {"reference_paiement": "VIR-2026-009"}
    assert gestion.post(f"/api/decaissements/{identifiant}/paiement", corps, format="json").status_code == 200
    r = gestion.post(f"/api/decaissements/{identifiant}/paiement", corps, format="json")
    assert r.status_code == 409
    assert gestion.get(f"/api/decaissements/{identifiant}").data["statut"] == "paye"


# ---------- un test par contrôle du §7.2 ----------

def test_controle_projet_actif(dossier, connecter):
    focal, sante = connecter("focal.sante"), connecter("resp.sante")
    decideur, gestion = connecter("decideur"), connecter("gestion")
    identifiant = demande(focal, activite_usd(sante, decideur))
    assert gestion.patch(f"/api/projets/{P_SANTE}", {"statut": "suspendu"}, format="json").status_code == 200
    r = soumettre(focal, identifiant)
    assert (r.status_code, r.data["code"]) == (422, "CONTROLE_PROJET_ACTIF")


def test_controle_activite_hors_ptba_approuve(dossier, connecter):
    focal, sante = connecter("focal.sante"), connecter("resp.sante")
    decideur = connecter("decideur")
    identifiant_ptba = ptba_approuve(sante, decideur)
    revision = sante.post(f"/api/ptba/{identifiant_ptba}/revision", {}, format="json").data["id"]
    activite_revisee = sante.get(f"/api/ptba/{revision}").data["activites"][0]  # PTBA encore en brouillon
    identifiant = demande(focal, activite_revisee)
    r = soumettre(focal, identifiant)
    assert (r.status_code, r.data["code"]) == (422, "CONTROLE_ACTIVITE_PTBA")


def test_controle_budget_puis_derogation(dossier, connecter):
    focal, sante = connecter("focal.sante"), connecter("resp.sante")
    decideur = connecter("decideur")
    activite = activite_usd(sante, decideur)
    identifiant = demande(focal, activite, montant="500.00")  # le budget de l'activité est de 400
    r = soumettre(focal, identifiant)
    assert (r.status_code, r.data["code"]) == (422, "CONTROLE_BUDGET_ACTIVITE")
    controles = sante.get(f"/api/decaissements/{identifiant}/controles").data
    assert {c["code"]: c["conforme"] for c in controles}["BUDGET_ACTIVITE"] is False
    corps = {"id": str(uuid.uuid4()), "controle": "BUDGET_ACTIVITE", "motif": "Dépassement justifié"}
    assert focal.post(f"/api/decaissements/{identifiant}/derogations", corps, format="json").status_code == 201
    r = decideur.post(f"/api/derogations/{corps['id']}/decision",
                      {"statut": "accordee", "motif_decision": "Accordé"}, format="json")
    assert (r.status_code, r.data["statut"]) == (200, "accordee")
    assert soumettre(focal, identifiant).data["statut"] == "en_signature"


def test_derogation_annulee_par_une_hausse_du_montant(dossier, connecter):
    focal, sante = connecter("focal.sante"), connecter("resp.sante")
    decideur = connecter("decideur")
    activite = activite_usd(sante, decideur)
    identifiant = demande(focal, activite, montant="500.00")
    corps = {"id": str(uuid.uuid4()), "controle": "BUDGET_ACTIVITE", "motif": "Dépassement justifié"}
    focal.post(f"/api/decaissements/{identifiant}/derogations", corps, format="json")
    decideur.post(f"/api/derogations/{corps['id']}/decision",
                  {"statut": "accordee", "motif_decision": "Accordé"}, format="json")
    assert focal.patch(f"/api/decaissements/{identifiant}", {"montant": "550.00"},
                       format="json").status_code == 200
    r = soumettre(focal, identifiant)
    assert (r.status_code, r.data["code"]) == (422, "CONTROLE_BUDGET_ACTIVITE")


def test_controle_convention_active(dossier, connecter):
    focal, sante = connecter("focal.sante"), connecter("resp.sante")
    decideur, gestion = connecter("decideur"), connecter("gestion")
    identifiant = demande(focal, activite_usd(sante, decideur))
    assert gestion.post(f"/api/dons/{DON_A}/etat", {"etat": "suspendu"}, format="json").status_code == 200
    r = soumettre(focal, identifiant)
    assert (r.status_code, r.data["code"]) == (422, "CONTROLE_CONVENTION_ACTIVE")


def test_controle_periode_convention(dossier, connecter):
    focal, sante = connecter("focal.sante"), connecter("resp.sante")
    decideur, gestion = connecter("decideur"), connecter("gestion")
    identifiant = demande(focal, activite_usd(sante, decideur))
    avenant = {"id": str(uuid.uuid4()), "date_avenant": date.today().isoformat(), "montant": "1000.00",
               "date_fin": (date.today() - timedelta(days=1)).isoformat(), "motif": "Fin anticipée"}
    assert gestion.post(f"/api/dons/{DON_A}/avenants", avenant, format="json").status_code == 201
    r = soumettre(focal, identifiant)
    assert (r.status_code, r.data["code"]) == (422, "CONTROLE_PERIODE_CONVENTION")


def test_controle_allocation(dossier, connecter):
    focal, sante = connecter("focal.sante"), connecter("resp.sante")
    decideur, gestion = connecter("decideur"), connecter("gestion")
    activite = activite_usd(sante, decideur)
    allocations = gestion.get(f"/api/projets/{P_SANTE}/allocations").data["lignes"]
    allocation = next(ligne for ligne in allocations if ligne["devise"] == "USD")  # le don en dollars
    assert gestion.patch(f"/api/allocations/{allocation['id']}", {"montant_alloue": "300.00"},
                         format="json").status_code == 200
    identifiant = demande(focal, activite, montant="400.00")
    r = soumettre(focal, identifiant)
    assert (r.status_code, r.data["code"]) == (422, "CONTROLE_ALLOCATION")


def test_controle_fonds_recus(dossier, connecter):
    focal, sante = connecter("focal.sante"), connecter("resp.sante")
    decideur, gestion = connecter("decideur"), connecter("gestion")
    activite = activite_usd(sante, decideur)
    versement = gestion.get(f"/api/dons/{DON_A}/versements").data[0]
    assert gestion.post(f"/api/versements/{versement['id']}/regularisation",
                        {"montant": "200.00", "motif": "Virement rejeté"}, format="json").status_code == 201
    identifiant = demande(focal, activite, montant="400.00")
    r = soumettre(focal, identifiant)
    assert (r.status_code, r.data["code"]) == (422, "CONTROLE_FONDS_RECUS")


def test_controle_pieces(dossier, connecter):
    focal, sante = connecter("focal.sante"), connecter("resp.sante")
    decideur = connecter("decideur")
    identifiant = demande(focal, activite_usd(sante, decideur), facture=False)
    r = soumettre(focal, identifiant)
    assert (r.status_code, r.data["code"]) == (422, "CONTROLE_PIECES")


def test_controle_rapport_en_retard_puis_derogation(dossier, connecter):
    focal, sante = connecter("focal.sante"), connecter("resp.sante")
    decideur, gestion = connecter("decideur"), connecter("gestion")
    projet = {"id": str(uuid.uuid4()), "entite_id": ENTITE_SANTE, "code": "P-ANCIEN",
              "intitule": "Projet ancien", "domaine_id": DOMAINE, "responsable": "Chef",
              "date_debut": (date.today() - timedelta(days=400)).isoformat(),
              "date_fin": (date.today() + timedelta(days=400)).isoformat()}
    assert gestion.post("/api/projets", projet, format="json").status_code == 201
    assert gestion.post(f"/api/projets/{projet['id']}/allocations",
                        {"id": str(uuid.uuid4()), "don_id": DON_A, "montant_alloue": "200.00"},
                        format="json").status_code == 201
    ptba = {"id": str(uuid.uuid4()), "projet_id": projet["id"], "annee": AN}
    assert sante.post("/api/ptba", ptba, format="json").status_code == 201
    act = {"id": str(uuid.uuid4()), "intitule": "Études", "responsable": "Chef", "don_id": DON_A,
           "trimestre_debut": 1, "trimestre_fin": 4, "budget": "100.00"}
    assert sante.post(f"/api/ptba/{ptba['id']}/activites", act, format="json").status_code == 201
    assert sante.post(f"/api/ptba/{ptba['id']}/soumission", {}, format="json").status_code == 200
    assert decideur.post(f"/api/ptba/{ptba['id']}/decision", {"statut": "approuve"},
                         format="json").status_code == 200
    identifiant = demande(focal, {"id": act["id"], "projet_id": projet["id"]}, montant="50.00")
    r = soumettre(focal, identifiant)
    assert (r.status_code, r.data["code"]) == (422, "CONTROLE_RAPPORT_EN_RETARD")
    derogation = {"id": str(uuid.uuid4()), "controle": "RAPPORT_EN_RETARD",
                  "motif": "Mise à jour en cours de validation"}
    assert focal.post(f"/api/decaissements/{identifiant}/derogations", derogation,
                      format="json").status_code == 201
    assert decideur.post(f"/api/derogations/{derogation['id']}/decision",
                         {"statut": "accordee", "motif_decision": "Accordé"}, format="json").status_code == 200
    assert soumettre(focal, identifiant).data["statut"] == "en_signature"



