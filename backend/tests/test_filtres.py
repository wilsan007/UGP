"""Filtres de colonne des listes : liste fermée côté serveur, et les mêmes filtres dans le classeur."""
from io import BytesIO

from openpyxl import load_workbook

from .test_lot4 import corps_don

P_EAU = "00000000-0000-0000-0000-0000000000e2"


def test_le_filtre_des_dons_par_etat_et_par_devise(connecter):
    gestion = connecter("gestion")
    assert gestion.get("/api/dons").data["total"] == 2
    assert gestion.post("/api/dons", corps_don(code="DON-BROUILLON"), format="json").status_code == 201
    assert gestion.get("/api/dons", {"filtre.statut": "brouillon"}).data["total"] == 1
    actifs = gestion.get("/api/dons", {"filtre.statut": "actif"}).data["lignes"]
    assert [don["code"] for don in actifs] == ["DON-A", "DON-B"]
    assert gestion.get("/api/dons", {"filtre.devise": "USD"}).data["total"] == 3
    assert gestion.get("/api/dons", {"filtre.devise": "EUR"}).data["total"] == 0


def test_le_filtre_se_combine_avec_la_recherche(connecter):
    gestion = connecter("gestion")
    r = gestion.get("/api/dons", {"filtre.statut": "actif", "q": "DON-B"})
    assert [don["code"] for don in r.data["lignes"]] == ["DON-B"]
    assert gestion.get("/api/dons", {"filtre.statut": "brouillon", "q": "DON-B"}).data["total"] == 0


def test_un_filtre_inconnu_ou_une_valeur_inconnue_sont_refuses(connecter):
    gestion = connecter("gestion")
    assert gestion.get("/api/dons", {"filtre.inconnu": "x"}).status_code == 422
    assert gestion.get("/api/dons", {"filtre.statut": "n_importe_quoi"}).status_code == 422
    assert gestion.get("/api/dons", {"filtre.devise": "XXX"}).status_code == 422
    assert gestion.get("/api/projets", {"filtre.etape": "inconnue"}).status_code == 422
    assert gestion.get("/api/projets", {"filtre.statut": "zzz"}).status_code == 422


def test_les_projets_se_filtrent_par_etape(connecter):
    gestion = connecter("gestion")
    assert {p["code"] for p in gestion.get("/api/projets", {"filtre.etape": "identification"}).data["lignes"]} == {
        "P-EAU", "P-SANTE"}
    assert gestion.patch(f"/api/projets/{P_EAU}", {"etape": "execution"}, format="json").status_code == 200
    assert [p["code"] for p in gestion.get("/api/projets", {"filtre.etape": "execution"}).data["lignes"]] == ["P-EAU"]
    assert [p["code"] for p in gestion.get("/api/projets", {"filtre.etape": "identification"}).data["lignes"]] == [
        "P-SANTE"]


def test_les_donateurs_se_filtrent_par_type_et_par_actif(connecter):
    gestion = connecter("gestion")
    assert [d["code"] for d in gestion.get("/api/donateurs", {"filtre.type": "fondation"}).data["lignes"]] == ["F"]
    assert gestion.get("/api/donateurs", {"filtre.type": "ong"}).data["total"] == 0
    assert gestion.get("/api/donateurs", {"filtre.actif": "true"}).data["total"] == 1
    assert gestion.get("/api/donateurs", {"filtre.actif": "false"}).data["total"] == 0
    assert gestion.get("/api/donateurs", {"filtre.actif": "oui"}).status_code == 422


def test_le_classeur_porte_les_memes_filtres(connecter):
    gestion = connecter("gestion")
    assert gestion.post("/api/dons", corps_don(code="DON-BROUILLON"), format="json").status_code == 201
    r = gestion.get("/api/exports/dons.xlsx", {"filtre.statut": "brouillon"})
    assert r.status_code == 200
    feuille = load_workbook(BytesIO(r.content)).active
    codes = [feuille.cell(row=rang, column=1).value for rang in range(2, feuille.max_row + 1)]
    assert codes == ["DON-BROUILLON"]
    assert gestion.get("/api/exports/dons.xlsx", {"filtre.inconnu": "x"}).status_code == 422
