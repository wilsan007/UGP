"""Les quatre défauts graves de l'audit du 29/12/2026 : chaque test échouait avant son correctif."""
import re
import uuid
from pathlib import Path

import pytest
from django.core.files.uploadedfile import SimpleUploadedFile
from django.db import connection

from tests.test_lot6 import P_SANTE, en_proprietaire
from tests.test_lot7 import PDF, activite_usd, demande, dossier, signer, soumettre  # noqa: F401
from ugp import fichiers

CENTRALE = "00000000-0000-0000-0000-0000000000c0"
CI = Path(__file__).resolve().parents[2] / ".github" / "workflows" / "ci.yml"


@pytest.fixture
def creer_admin(connecter):
    def _(nom):
        en_proprietaire("""INSERT INTO utilisateur(password, courriel, nom_complet, org_id, entite_id, role,
            doit_changer_mdp) SELECT password, %s, 'Admin', org_id, entite_id, 'administrateur', false
            FROM utilisateur WHERE courriel = 'gestion@test.dj'""", [f"{nom}@test.dj"])
        return connecter(nom)

    return _


# ---------- 1. Circuit de signature ----------
def test_un_circuit_a_trou_ne_laisse_signer_que_les_personnes_prevues(dossier, connecter, creer_admin):  # noqa: F811
    admin = creer_admin("admin")
    derniere = next(e for e in admin.get("/api/circuit").data if e["rang"] == 3)
    assert admin.patch(f"/api/circuit/{derniere['id']}", {"rang": 5}, format="json").status_code == 200
    focal, sante = connecter("focal.sante"), connecter("resp.sante")
    gestion, decideur, lecteur = connecter("gestion"), connecter("decideur"), connecter("lecteur.sante")
    identifiant = demande(focal, activite_usd(sante, decideur))
    empreinte = soumettre(focal, identifiant).data["empreinte"]
    assert signer(sante, identifiant, empreinte).status_code == 201
    assert signer(gestion, identifiant, empreinte).status_code == 201
    for approuve in (True, False):
        r = signer(lecteur, identifiant, empreinte, approuve=approuve, motif="Essai")
        assert (r.status_code, r.data["code"]) == (403, "SIGNATAIRE_NON_HABILITE")
    # les rangs sont resserrés à la copie : la demande n'est pas bloquée, le décideur la termine
    assert [e["rang"] for e in gestion.get(f"/api/decaissements/{identifiant}").data["etapes"]] == [1, 2, 3]
    assert signer(decideur, identifiant, empreinte).data["statut"] == "signe"


def test_un_rang_sans_etape_copiee_ne_se_signe_pas(dossier, connecter):  # noqa: F811
    """Défense en profondeur : même si une étape manque dans la copie, personne ne signe à sa place."""
    focal, sante, decideur = connecter("focal.sante"), connecter("resp.sante"), connecter("decideur")
    identifiant = demande(focal, activite_usd(sante, decideur))
    empreinte = soumettre(focal, identifiant).data["empreinte"]
    en_proprietaire("DELETE FROM decaissement_etape WHERE decaissement_id = %s AND rang = 1", [identifiant])
    r = signer(connecter("lecteur.sante"), identifiant, empreinte)
    assert (r.status_code, r.data["code"]) == (403, "SIGNATAIRE_NON_HABILITE")


# ---------- 2. Entité centrale et dernier administrateur ----------
def test_l_entite_centrale_ne_se_desactive_pas(connecter):
    gestion = connecter("gestion")
    r = gestion.patch(f"/api/entites/{CENTRALE}", {"actif": False}, format="json")
    assert (r.status_code, r.data["code"]) == (422, "CENTRALE_OBLIGATOIRE")
    assert gestion.get("/api/moi").status_code == 200
    # le reste de la fiche se modifie toujours, et un ministère se désactive toujours
    assert gestion.patch(f"/api/entites/{CENTRALE}", {"nom": "Direction"}, format="json").status_code == 200
    eau = "00000000-0000-0000-0000-0000000000c2"
    assert gestion.patch(f"/api/entites/{eau}", {"actif": False}, format="json").status_code == 200


def test_le_dernier_administrateur_ne_se_desactive_pas(creer_admin):
    premier = creer_admin("admin")
    moi = premier.get("/api/moi").data["id"]
    r = premier.patch(f"/api/utilisateurs/{moi}", {"is_active": False}, format="json")
    assert (r.status_code, r.data["code"]) == (422, "DERNIER_ADMINISTRATEUR")
    assert premier.get("/api/moi").status_code == 200
    creer_admin("admin2")  # un autre administrateur prend la suite : le départ devient possible
    assert premier.patch(f"/api/utilisateurs/{moi}", {"is_active": False}, format="json").status_code == 200


# ---------- 3. Antivirus hors du verrou d'écriture ----------
def verrous():
    with connection.cursor() as c:
        c.execute("SELECT count(*) FROM pg_locks WHERE locktype = 'advisory' AND pid = pg_backend_pid()")
        return c.fetchone()[0]


def deposer(client):
    return client.post("/api/documents", {"id": str(uuid.uuid4()), "type": "facture", "projet_id": P_SANTE,
                                          "fichier": SimpleUploadedFile("f.pdf", PDF)}, format="multipart")


def test_l_antivirus_tourne_sans_le_verrou_d_ecriture(dossier, connecter, monkeypatch):  # noqa: F811
    pendant = []
    monkeypatch.setattr(fichiers, "analyser", lambda contenu: pendant.append(verrous()))
    assert deposer(connecter("focal.sante")).status_code == 201
    assert pendant == [0]  # les autres écritures de l'organisation passent pendant l'analyse
    assert verrous() == 1  # l'enregistrement, lui, reste protégé


def test_l_antivirus_ne_tourne_pas_pour_un_depot_refuse(dossier, connecter, monkeypatch):  # noqa: F811
    analyses = []
    monkeypatch.setattr(fichiers, "analyser", analyses.append)
    assert deposer(connecter("lecteur.sante")).status_code == 403
    assert analyses == []


def test_les_autres_ecritures_gardent_le_verrou(connecter):
    focal = connecter("focal.sante")
    assert verrous() == 0
    corps = {"id": str(uuid.uuid4()), "intitule": "Étude", "etape": "execution", "date_prevue": "2027-01-01"}
    vus = []

    def espion(execute, sql, params, many, context):
        if sql.lstrip().startswith("INSERT"):
            vus.append(verrous())
        return execute(sql, params, many, context)

    with connection.execute_wrapper(espion):
        assert focal.post(f"/api/projets/{P_SANTE}/jalons", corps, format="json").status_code == 201
    assert vus and vus[0] == 1  # verrou pris AVANT l'écriture, pas seulement par l'audit


# ---------- 4. Intégration continue ----------
def test_hashfiles_n_est_jamais_utilise_dans_le_if_d_un_job():
    """GitHub refuse TOUT le fichier : `hashFiles` n'existe que dans les étapes, pas dans `jobs.<id>.if`."""
    fautives = [ligne for ligne in CI.read_text(encoding="utf-8").splitlines()
                if re.match(r" {4}if:.*hashFiles", ligne)]
    assert fautives == []
