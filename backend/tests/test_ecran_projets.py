"""Ce que l'écran Projets lit : noms, frise, financements dépensés, listes de choix."""
import uuid

import pytest
from django.db import connection

ENTITE_SANTE = "00000000-0000-0000-0000-0000000000c1"
ENTITE_EAU = "00000000-0000-0000-0000-0000000000c2"
DOMAINE = "00000000-0000-0000-0000-0000000000dd"
DON_A = "00000000-0000-0000-0000-0000000000d1"
P_SANTE = "00000000-0000-0000-0000-0000000000e1"
P_EAU = "00000000-0000-0000-0000-0000000000e2"


def corps(**autres):
    return {"id": str(uuid.uuid4()), "entite_id": ENTITE_SANTE, "code": "P-N", "intitule": "Nouveau",
            "domaine_id": DOMAINE, "responsable": "Chef", "date_debut": "2027-01-01",
            "date_fin": "2028-01-01"} | autres


def test_un_projet_porte_le_nom_de_son_ministere_et_de_son_domaine(connecter):
    c = connecter("focal.sante")
    ligne = c.get("/api/projets").data["lignes"][0]
    fiche = c.get(f"/api/projets/{P_SANTE}").data
    assert ligne["entite_nom"] and ligne["domaine_nom"]
    assert dict(fiche) == dict(ligne)  # la fiche et la liste disent la même chose
    assert "jalons" not in ligne


def test_la_frise_recoit_les_jalons_de_ses_projets_seulement(connecter):
    sante, eau = connecter("resp.sante"), connecter("resp.eau")
    for rang, jour in enumerate(("2027-06-30", "2027-02-01")):
        r = sante.post(f"/api/projets/{P_SANTE}/jalons", {"id": str(uuid.uuid4()), "intitule": f"J{rang}",
                                                          "etape": "execution", "date_prevue": jour}, format="json")
        assert r.status_code == 201
    [projet] = sante.get("/api/projets?jalons=1").data["lignes"]
    assert [j["date_prevue"] for j in projet["jalons"]][-2:] == ["2027-02-01", "2027-06-30"]
    assert [p["id"] for p in eau.get("/api/projets?jalons=1").data["lignes"]] == [P_EAU]


def test_fin_avant_debut_refusee_a_la_creation_et_a_la_modification(connecter):
    c = connecter("gestion")
    r = c.post("/api/projets", corps(date_fin="2026-12-31"), format="json")
    assert (r.status_code, r.data["champ"]) == (422, "date_fin")
    r = c.patch(f"/api/projets/{P_SANTE}", {"date_fin": "1999-01-01"}, format="json")
    assert (r.status_code, r.data["message"]) == (422, "La fin précède le début du projet.")


def test_sans_financement_n_est_pas_un_taux_manquant(connecter):
    c = connecter("gestion")
    projet = c.post("/api/projets", corps(), format="json").data
    assert (projet["alloue"], projet["taux_manquant"]) == (None, False)
    # et ce projet sans dépense connue ne passe pas en tête du tri « dépensé »
    assert c.get("/api/projets?tri=depense").data["lignes"][-1]["taux_financier"] is None


def test_un_taux_de_change_absent_se_dit(connecter):
    c = connecter("gestion")
    assert c.get(f"/api/projets/{P_SANTE}").data["taux_manquant"] is False
    with connection.cursor() as cur:
        cur.execute("RESET ROLE; ALTER TABLE taux_change NO FORCE ROW LEVEL SECURITY; DELETE FROM taux_change;"
                    "ALTER TABLE taux_change FORCE ROW LEVEL SECURITY; SET LOCAL ROLE ugp_app")
    projet = c.get(f"/api/projets/{P_SANTE}").data
    assert (projet["alloue"], projet["taux_manquant"]) == (None, True)


def test_les_financements_disent_le_don_et_la_depense(connecter):
    r = connecter("focal.sante").get(f"/api/projets/{P_SANTE}/allocations")
    ligne = next(x for x in r.data["lignes"] if str(x["don_id"]) == DON_A)
    assert ligne["don_code"] == "DON-A" and ligne["don_intitule"] and ligne["devise"]
    assert (ligne["engage"], ligne["paye"]) == ("0.00", "0.00")


def test_un_don_deja_reparti_sur_le_projet_dit_de_modifier_sa_part(connecter):
    c = connecter("gestion")
    r = c.post(f"/api/projets/{P_SANTE}/allocations",
               {"id": str(uuid.uuid4()), "don_id": DON_A, "montant_alloue": "1.00"}, format="json")
    assert (r.status_code, r.data["champ"]) == (422, "don_id")
    assert "modifiez sa part" in r.data["message"]


def test_double_envoi_d_une_repartition(connecter):
    c = connecter("gestion")
    envoi = {"id": str(uuid.uuid4()), "don_id": DON_A, "montant_alloue": "1.00"}
    assert c.post(f"/api/projets/{P_EAU}/allocations", envoi, format="json").status_code == 201
    assert c.post(f"/api/projets/{P_EAU}/allocations", envoi, format="json").status_code == 409


@pytest.mark.parametrize("qui", ["focal.sante", "resp.sante", "lecteur.sante", "decideur"])
def test_seule_la_gestion_centrale_repartit(connecter, qui):
    c = connecter(qui)
    r = c.post(f"/api/projets/{P_SANTE}/allocations",
               {"id": str(uuid.uuid4()), "don_id": DON_A, "montant_alloue": "1.00"}, format="json")
    assert r.status_code == 403
    assert c.patch(f"/api/projets/{P_SANTE}", {"intitule": "X"}, format="json").status_code == 403


def test_les_listes_de_choix_ne_proposent_que_l_actif(connecter):
    c = connecter("gestion")
    for chemin in ("/api/domaines", "/api/entites"):
        lignes = c.get(chemin).data["lignes"]
        assert c.patch(f"{chemin}/{lignes[-1]['id']}", {"actif": False}, format="json").status_code == 200
        restent = {x["id"] for x in c.get(f"{chemin}?actif=1").data["lignes"]}
        assert restent == {x["id"] for x in c.get(chemin).data["lignes"] if x["actif"]}
        assert lignes[-1]["id"] not in restent
    assert {d["statut"] for d in c.get("/api/dons?actif=1").data["lignes"]} == {"actif"}


def test_devise_de_reference_et_entite_du_compte(connecter):
    c = connecter("focal.sante")
    assert len(c.get("/api/devises").data["reference"]) == 3
    assert str(c.get("/api/moi").data["entite_id"]) == ENTITE_SANTE
