"""Lot 10 — tableau de bord (moins de 15 requêtes), périmètre, rapport imprimé, exports."""
import uuid
from datetime import date
from decimal import Decimal
from io import BytesIO

from openpyxl import load_workbook

from .test_lot2 import admin  # noqa: F401 — le compte administrateur du jeu de test
from .test_lot4 import ORG_A, corps_don, en_proprietaire

DONATEUR = "00000000-0000-0000-0000-0000000000d0"


def test_tableau_de_bord_en_moins_de_15_requetes(django_assert_max_num_queries, connecter):
    """Le plan compte les requêtes du tableau de bord : on mesure l'écart avec `/api/moi`, qui ne porte
    que la session, le compte, son second facteur et le contexte."""
    gestion = connecter("gestion")  # la connexion se fait hors du comptage
    with django_assert_max_num_queries(50) as reference:
        gestion.get("/api/moi")
    with django_assert_max_num_queries(50) as contexte:
        reponse = gestion.get("/api/tableau-de-bord")
    assert reponse.status_code == 200 and reponse.data["projets"]
    assert len(contexte.captured_queries) - len(reference.captured_queries) < 15


def test_les_totaux_du_tableau_de_bord_egalent_la_somme_des_listes(connecter):
    gestion = connecter("gestion")
    tableau = gestion.get("/api/tableau-de-bord").data
    dons = gestion.get("/api/dons").data["lignes"]
    for chiffre in tableau["chiffres"]:
        de_la_devise = [don for don in dons if don["devise"] == chiffre["devise"]]
        assert Decimal(chiffre["accorde"]) == sum(Decimal(don["montant"]) for don in de_la_devise)
        assert Decimal(chiffre["recu"]) == sum(Decimal(don["recu"]) for don in de_la_devise)
        assert Decimal(chiffre["engage"]) == sum(Decimal(don["engage"]) for don in de_la_devise)
        assert Decimal(chiffre["depense"]) == sum(Decimal(don["paye"]) for don in de_la_devise)
    assert len(tableau["projets"]) == gestion.get("/api/projets").data["total"]


def test_le_tableau_d_un_ministere_ne_contient_aucun_chiffre_d_un_autre(connecter):
    eau, centrale = connecter("resp.eau"), connecter("gestion")
    tableau = eau.get("/api/tableau-de-bord").data
    assert tableau["perimetre"] == "Eau"
    assert [chiffre["devise"] for chiffre in tableau["chiffres"]] == ["USD"]
    # l'Eau ne voit que DON-B (1 000) ; DON-A appartient à la Santé
    assert Decimal(tableau["chiffres"][0]["accorde"]) == Decimal("1000.00")
    assert [projet["code"] for projet in tableau["projets"]] == ["P-EAU"]
    assert {ligne["nom"] for ligne in tableau["repartitions"]["donateurs"]} == {"Donateur fictif"}
    assert centrale.get("/api/tableau-de-bord").data["perimetre"] == "Tous les ministères"


def test_le_rapport_imprime_porte_la_date_le_perimetre_et_la_date_des_taux(connecter):
    centrale, eau = connecter("gestion"), connecter("resp.eau")
    tableau = centrale.get("/api/tableau-de-bord").data
    assert tableau["date"] == date.today()
    assert tableau["date_taux"] == date(2020, 1, 1)  # le dernier taux connu du jeu de test
    assert tableau["perimetre"] == "Tous les ministères"
    assert eau.get("/api/tableau-de-bord").data["perimetre"] == "Eau"


def test_le_tableau_dit_les_taux_appliques_et_les_devises_sans_taux(connecter):
    """D'où vient le total converti : le taux employé, avec sa date ; une devise sans taux est nommée."""
    gestion = connecter("gestion")
    tableau = gestion.get("/api/tableau-de-bord").data
    assert tableau["taux"] == [{"devise": "USD", "taux": "177.721", "date_taux": date(2020, 1, 1)}]
    assert tableau["devises_sans_taux"] == []

    # Un don accordé en euros, sans taux : le total converti disparaît, et la devise est nommée.
    don = gestion.post("/api/dons", corps_don(code="DON-EUR", devise="EUR", date_signature="2026-01-05"), format="json")
    assert don.status_code == 201
    en_proprietaire("""INSERT INTO document(org_id, don_id, type, nom, mime, taille, sha256, depose_par)
        SELECT %s, %s, 'convention', 'convention.pdf', 'application/pdf', 1000, repeat('a', 64), id
        FROM utilisateur WHERE courriel = 'gestion@test.dj'""", [ORG_A, don.data["id"]])
    assert gestion.post(f"/api/dons/{don.data['id']}/etat", {"etat": "actif"}, format="json").status_code == 200
    tableau = gestion.get("/api/tableau-de-bord").data
    assert tableau["total_converti"] is None  # jamais un zéro
    assert tableau["devises_sans_taux"] == ["EUR"]

    # Le taux manquant est saisi : la devise sort de la liste, et le total revient.
    taux = gestion.post("/api/taux", {"id": str(uuid.uuid4()), "devise": "EUR", "date_taux": "2026-01-02",
                                      "taux": "655.957", "source": "Banque centrale (fictif)"}, format="json")
    assert taux.status_code == 201
    tableau = gestion.get("/api/tableau-de-bord").data
    assert tableau["devises_sans_taux"] == []
    assert [(t["devise"], t["taux"]) for t in tableau["taux"]] == [("EUR", "655.957"), ("USD", "177.721")]
    assert tableau["total_converti"] is not None


def test_export_des_dons_neutralise_les_formules(connecter):
    gestion = connecter("gestion")
    corps = {"id": str(uuid.uuid4()), "code": "=1+1", "intitule": "Piège", "devise": "USD",
             "montant_initial": "500.00", "donateur_id": DONATEUR, "date_debut": "2027-01-01",
             "date_fin": "2028-01-01"}
    assert gestion.post("/api/dons", corps, format="json").status_code == 201
    r = gestion.get("/api/exports/dons.xlsx")
    assert r.status_code == 200
    feuille = load_workbook(BytesIO(r.content)).active
    assert feuille.title == "Dons"
    codes = [feuille.cell(row=rang, column=1).value for rang in range(2, feuille.max_row + 1)]
    assert "'=1+1" in codes


def test_les_autres_exports_repondent(connecter):
    gestion = connecter("gestion")
    for liste, feuille in (("projets", "Projets"), ("decaissements", "Décaissements")):
        r = gestion.get(f"/api/exports/{liste}.xlsx")
        assert r.status_code == 200
        assert load_workbook(BytesIO(r.content)).active.title == feuille
    assert gestion.get("/api/exports/inconnu.xlsx").status_code == 404


def test_l_administrateur_voit_tout_ce_qui_attend_sans_pouvoir_agir(admin, connecter):  # noqa: F811
    admin = connecter("admin").get("/api/tableau-de-bord").data["a_faire"]
    for nom in ("gestion", "decideur", "resp.sante"):
        autre = connecter(nom).get("/api/tableau-de-bord").data["a_faire"]
        for groupe, lignes in autre.items():
            vues = {str(ligne.get("id", ligne.get("projet_id"))) for ligne in admin[groupe]}
            assert {str(ligne.get("id", ligne.get("projet_id"))) for ligne in lignes} <= vues, (nom, groupe)
