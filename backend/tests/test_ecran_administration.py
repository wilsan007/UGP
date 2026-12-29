"""Ce que l'écran Administration attend du serveur : noms d'entité, et qui écrit quoi."""
import uuid

from tests.test_lot2 import admin  # noqa: F401 — le compte administrateur du jeu de test


def test_la_liste_des_comptes_nomme_les_entites(admin, connecter):  # noqa: F811
    lignes = connecter("admin").get("/api/utilisateurs").data["lignes"]
    assert lignes and all(ligne["entite_nom"] for ligne in lignes)


def test_l_administrateur_tient_les_donateurs_mais_pas_le_decideur(admin, connecter):  # noqa: F811
    corps = {"id": str(uuid.uuid4()), "code": "NV", "nom": "Nouveau donateur", "type": "ong"}
    assert connecter("decideur").post("/api/donateurs", corps, format="json").status_code == 403
    admin = connecter("admin")
    r = admin.post("/api/donateurs", corps, format="json")
    assert r.status_code == 201, r.data
    r = admin.patch(f"/api/donateurs/{corps['id']}", {"nom": "Renommé"}, format="json")
    assert (r.status_code, r.data["nom"]) == (200, "Renommé")


def test_le_decideur_lit_l_audit_sans_toucher_aux_comptes(connecter):
    decideur = connecter("decideur")
    assert decideur.get("/api/audit").status_code == 200
    assert decideur.get("/api/audit/integrite").data["intacte"] is True
    assert decideur.get("/api/utilisateurs").status_code == 403
    assert decideur.get("/api/circuit").status_code == 403


def test_un_compte_se_cree_sans_fonction(admin, connecter):  # noqa: F811
    client = connecter("admin")
    entite = client.get("/api/entites").data["lignes"][0]["id"]
    corps = {"id": str(uuid.uuid4()), "courriel": "sans.fonction@test.dj", "nom_complet": "Sans Fonction",
             "entite_id": entite, "role": "lecteur"}
    r = client.post("/api/utilisateurs", corps, format="json")
    assert (r.status_code, r.data.get("fonction")) == (201, ""), r.data
