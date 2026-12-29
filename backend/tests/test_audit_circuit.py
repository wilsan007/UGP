"""Journal d'audit lisible (qui, quoi, avant, après) et suppression d'une étape du circuit."""
import uuid

import pytest
from django.db import DatabaseError, connection, transaction

from tests.test_graves import creer_admin  # noqa: F401
from tests.test_lot6 import DON_A, DONATEUR, P_SANTE, en_proprietaire
from tests.test_lot7 import activite_usd, demande, dossier, signer, soumettre  # noqa: F401

ENTITE_EAU = "00000000-0000-0000-0000-0000000000c2"


def derniere(client, **filtres):
    return client.get("/api/audit", filtres).data["lignes"][0]


# ---------- Audit ----------
def test_une_modification_montre_seulement_ce_qui_a_change(connecter):
    decideur, gestion = connecter("decideur"), connecter("gestion")
    gestion.patch(f"/api/projets/{P_SANTE}", {"intitule": "Nouveau titre", "entite_id": ENTITE_EAU,
                                              "confirmer": True}, format="json")
    ligne = derniere(decideur, table="projet")
    assert (ligne["action"], ligne["acteur"], ligne["objet"]) == ("UPDATE", "Gestion", "P-SANTE")
    changements = {c["champ"]: c for c in ligne["changements"]}
    assert set(changements) == {"intitule", "entite_id"}
    assert changements["intitule"] | {"champ": ""} == {
        "champ": "", "avant": "P-SANTE", "apres": "Nouveau titre", "avant_nom": None, "apres_nom": None}
    # un identifiant est accompagné de son nom : l'écran n'a rien à chercher
    assert (changements["entite_id"]["avant_nom"], changements["entite_id"]["apres_nom"]) == ("Santé", "Eau")


def test_une_creation_montre_les_valeurs_et_les_montants_restent_du_texte(connecter):
    decideur, gestion = connecter("decideur"), connecter("gestion")
    montant = "123456789012345678.91"  # un nombre JSON le rendrait faux
    corps = {"id": str(uuid.uuid4()), "code": "GROS", "intitule": "Don", "devise": "USD", "donateur_id": DONATEUR,
             "montant_initial": montant, "date_debut": "2026-01-01", "date_fin": "2028-01-01"}
    assert gestion.post("/api/dons", corps, format="json").status_code == 201
    ligne = derniere(decideur, objet=corps["id"])
    changements = {c["champ"]: c for c in ligne["changements"]}
    assert (ligne["action"], ligne["objet"]) == ("INSERT", "GROS")
    assert (changements["montant_initial"]["avant"], changements["montant_initial"]["apres"]) == (None, montant)
    assert changements["donateur_id"]["apres_nom"] == "Donateur fictif"
    assert "date_signature" not in changements and "org_id" not in changements  # rien de vide, rien d'inutile


def test_l_audit_se_filtre(connecter):
    decideur, gestion = connecter("decideur"), connecter("gestion")
    gestion.post(f"/api/dons/{DON_A}/etat", {"etat": "suspendu"}, format="json")
    moi = gestion.get("/api/moi").data["id"]
    lignes = decideur.get("/api/audit", {"acteur": moi, "table": "don"}).data
    assert lignes["total"] == 1 and str(lignes["lignes"][0]["objet_id"]) == DON_A
    assert decideur.get("/api/audit", {"table": "inconnue"}).data["total"] == 0
    assert decideur.get("/api/audit", {"objet": "abc"}).status_code == 422


def test_l_audit_ne_montre_ni_mot_de_passe_ni_autre_organisation(creer_admin):  # noqa: F811
    admin = creer_admin("admin")
    corps = {"id": str(uuid.uuid4()), "courriel": "neuf@test.dj", "nom_complet": "Neuf", "fonction": "",
             "entite_id": ENTITE_EAU, "role": "lecteur"}
    assert admin.post("/api/utilisateurs", corps, format="json").status_code == 201
    champs = {c["champ"] for c in derniere(admin, objet=corps["id"])["changements"]}
    assert "courriel" in champs and not {"password", "last_login"} & champs
    en_proprietaire("""INSERT INTO domaine(org_id, code, nom)
        VALUES ('00000000-0000-0000-0000-000000000002', 'SECRET', 'Secret')""")
    assert all(ligne["objet"] != "SECRET" for ligne in admin.get("/api/audit", {"table": "domaine"}).data["lignes"])


def test_l_audit_ne_fait_pas_une_requete_par_ligne(connecter, django_assert_max_num_queries):
    decideur, gestion = connecter("decideur"), connecter("gestion")

    def requetes():
        with django_assert_max_num_queries(100) as releve:
            assert decideur.get("/api/audit").status_code == 200
        return len(releve.captured_queries)

    avant = requetes()
    for rang in range(6):
        gestion.patch(f"/api/projets/{P_SANTE}", {"intitule": f"Titre {rang}"}, format="json")
    assert requetes() == avant


# ---------- Circuit ----------
def test_une_etape_se_supprime_sans_toucher_les_demandes_en_cours(dossier, connecter, creer_admin):  # noqa: F811
    admin, focal, sante = creer_admin("admin"), connecter("focal.sante"), connecter("resp.sante")
    decideur, gestion = connecter("decideur"), connecter("gestion")
    activite = activite_usd(sante, decideur)
    en_cours, suivante = demande(focal, activite), demande(focal, activite)
    empreinte = soumettre(focal, en_cours).data["empreinte"]
    controle = admin.get("/api/circuit").data[1]  # l'étape 2, celle du gestionnaire
    assert admin.delete(f"/api/circuit/{controle['id']}").status_code == 204
    assert [e["rang"] for e in admin.get("/api/circuit").data] == [1, 3]
    ligne = derniere(admin, table="circuit_etape")
    assert (ligne["action"], ligne["objet"]) == ("DELETE", "Contrôle de la centrale")
    # la demande déjà soumise garde ses trois signatures
    for client, attendu in ((sante, "en_signature"), (gestion, "en_signature"), (decideur, "signe")):
        assert signer(client, en_cours, empreinte).data["statut"] == attendu
    # la suivante n'en demande plus que deux
    empreinte = soumettre(focal, suivante).data["empreinte"]
    assert signer(sante, suivante, empreinte).data["statut"] == "en_signature"
    assert signer(decideur, suivante, empreinte).data["statut"] == "signe"


def test_la_derniere_etape_ne_se_supprime_pas(creer_admin):  # noqa: F811
    admin = creer_admin("admin")
    premiere, *autres = admin.get("/api/circuit").data
    for etape in autres:
        assert admin.delete(f"/api/circuit/{etape['id']}").status_code == 204
    r = admin.delete(f"/api/circuit/{premiere['id']}")
    assert (r.status_code, r.data["code"]) == (422, "DERNIERE_ETAPE")
    assert len(admin.get("/api/circuit").data) == 1


@pytest.mark.parametrize("compte", ["gestion", "decideur", "focal.sante", "gestion.b"])
def test_seul_l_administrateur_supprime_une_etape(compte, connecter, creer_admin):  # noqa: F811
    admin = creer_admin("admin")
    etape = admin.get("/api/circuit").data[0]["id"]
    client = connecter(compte)
    assert client.delete(f"/api/circuit/{etape}").status_code == 403
    client.get("/api/moi")  # contexte du compte : la base refuse aussi, même sans passer par l'API
    with connection.cursor() as c:
        c.execute("SELECT ouvrir_contexte(id, '') FROM utilisateur WHERE courriel = %s", [f"{compte}@test.dj"])
        c.execute("DELETE FROM circuit_etape")
        assert c.rowcount == 0
    assert len(admin.get("/api/circuit").data) == 3


def test_la_base_refuse_de_vider_le_circuit_d_un_coup(creer_admin):  # noqa: F811
    creer_admin("admin")
    with pytest.raises(DatabaseError, match="DERNIERE_ETAPE"), transaction.atomic(), connection.cursor() as c:
        c.execute("SELECT ouvrir_contexte(id, '') FROM utilisateur WHERE courriel = 'admin@test.dj'")
        c.execute("DELETE FROM circuit_etape")
