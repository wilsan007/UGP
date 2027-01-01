"""Lot 14 — dossiers de financement : étapes, pièces, dates, don né de la signature, prêts à part (§7.2 bis)."""
import uuid
from datetime import date, timedelta
from io import BytesIO

import pytest
from django.db import DatabaseError, connection, transaction
from openpyxl import load_workbook

from ugp.alertes import alertes_pour
from ugp.contexte import ouvrir
from ugp.models import Utilisateur

from .test_lot4 import DONATEUR, ENTITE_EAU, ORG_A, corps_don, en_proprietaire

ENTITE_SANTE = "00000000-0000-0000-0000-0000000000c1"
ETAPES = ["visa", "requete", "preparation", "evaluation", "negociation", "approbation", "signature", "conseil",
          "parlement", "promulgation", "avis_juridique", "entree_vigueur"]
SIGNATURE = ETAPES.index("signature")
PIECES = {"requete": "requete", "approbation": "approbation", "signature": "convention", "parlement": "texte_officiel",
          "avis_juridique": "avis_juridique", "entree_vigueur": "entree_vigueur"}
CONVENTION = {"montant": "900.00", "devise": "USD", "date_debut": "2026-01-01", "date_fin": "2030-12-31"}


@pytest.fixture
def gestion(connecter):
    return connecter("gestion")


def ouvrir_dossier(client, **k):
    corps = {"id": str(uuid.uuid4()), "code": f"FIN-{uuid.uuid4().hex[:6]}", "intitule": "Appui fictif",
             "nature": "don", "entite_id": ENTITE_SANTE, "donateur_id": DONATEUR, "devise": "USD",
             "montant_demande": "1000.00"} | k
    r = client.post("/api/dossiers", corps, format="json")
    assert r.status_code == 201, r.data
    return r.data


def piece(dossier_id, genre):
    """La ligne d'une pièce, sans fichier : le dépôt réel a ses propres tests."""
    identifiant = str(uuid.uuid4())
    en_proprietaire("""INSERT INTO document(id, org_id, dossier_id, type, nom, mime, taille, sha256, depose_par)
        SELECT %s, %s, %s, %s, 'piece.pdf', 'application/pdf', 1000, repeat('a', 64), id
        FROM utilisateur WHERE courriel = 'gestion@test.dj'""", [identifiant, ORG_A, dossier_id, genre])
    return identifiant


def noter(client, dossier, etape, genre="franchie", **k):
    corps = {"id": str(uuid.uuid4()), "genre": genre, "etape": etape, "chez": "bailleur",
             "date_evenement": "2026-01-10"} | k
    return client.post(f"/api/dossiers/{dossier['id']}/evenements", corps, format="json")


def franchir(client, dossier, *etapes, **k):
    for etape in etapes:
        plus = {"document_id": piece(dossier["id"], PIECES[etape])} if etape in PIECES else {}
        if etape == "signature":
            plus |= CONVENTION
        r = noter(client, dossier, etape, **(plus | k))
        assert r.status_code == 201, (etape, r.data)
    return client.get(f"/api/dossiers/{dossier['id']}").data


def refus(r):
    return r.status_code, r.data["code"]


# ---------- Le parcours entier ----------
def test_un_don_va_de_la_requete_a_l_entree_en_vigueur(gestion):
    d = ouvrir_dossier(gestion)
    assert (d["etape"], d["chez"], d["statut"], d["don_id"]) == ("visa", "centrale", "en_cours", None)
    franchir(gestion, d, *ETAPES[:4])
    assert noter(gestion, d, "evaluation", "retour", note="Budget à revoir").status_code == 201
    d = franchir(gestion, d, "evaluation", "negociation", "approbation")
    assert (d["etape"], d["don_id"]) == ("signature", None)
    d = franchir(gestion, d, "signature")
    don = gestion.get(f"/api/dons/{d['don_id']}").data
    assert (don["statut"], don["montant"], don["devise"], str(don["date_signature"])) == (
        "brouillon", "900.00", "USD", "2026-01-10")
    r = gestion.post(f"/api/dons/{don['id']}/etat", {"etat": "actif"}, format="json")
    assert refus(r) == (422, "CONVENTION_NON_EN_VIGUEUR")
    d = franchir(gestion, d, *ETAPES[SIGNATURE + 1:])
    assert (d["statut"], d["jours"]) == ("en_vigueur", None)
    r = gestion.post(f"/api/dons/{don['id']}/etat", {"etat": "actif"}, format="json")
    assert (r.status_code, r.data["statut"]) == (200, "actif")
    historique = gestion.get(f"/api/dossiers/{d['id']}/evenements").data
    assert (historique["total"], historique["lignes"][0]["etape"]) == (14, "entree_vigueur")
    assert historique["lignes"][0]["par_nom"] == "Gestion" and historique["lignes"][0]["document_nom"] == "piece.pdf"
    # la convention reste dans le dossier, et se lit aussi depuis la fiche du don
    assert "convention" in {p["type"] for p in gestion.get("/api/documents", {"don": don["id"]}).data["lignes"]}
    assert refus(noter(gestion, d, "entree_vigueur", "echange", note="Trop tard")) == (409, "DOSSIER_FERME")


def test_un_pret_suit_le_meme_chemin_sans_entrer_dans_les_dons(gestion):
    chiffres, total = (gestion.get("/api/tableau-de-bord").data["chiffres"], gestion.get("/api/dons").data["total"])
    d = franchir(gestion, ouvrir_dossier(gestion, nature="pret"), *ETAPES)
    assert (d["statut"], d["don_id"]) == ("en_vigueur", None)
    assert gestion.get("/api/dons").data["total"] == total
    assert gestion.get("/api/tableau-de-bord").data["chiffres"] == chiffres


# ---------- Ce qui est refusé ----------
def test_une_etape_ne_se_saute_pas(gestion):
    d = ouvrir_dossier(gestion)
    assert refus(noter(gestion, d, "requete")) == (409, "ETAPE_DOSSIER_NON_COURANTE")


def test_non_requise_demande_un_motif_et_ne_vaut_pas_pour_toutes_les_etapes(gestion):
    d = franchir(gestion, ouvrir_dossier(gestion), "visa")
    assert refus(noter(gestion, d, "requete", "non_requise", note="Inutile")) == (422, "ETAPE_OBLIGATOIRE")
    franchir(gestion, d, "requete", "preparation")
    assert refus(noter(gestion, d, "evaluation", "non_requise")) == (422, "MOTIF_OBLIGATOIRE")
    assert refus(noter(gestion, d, "evaluation", "non_requise", note="  ")) == (422, "MOTIF_OBLIGATOIRE")
    assert noter(gestion, d, "evaluation", "non_requise", note="Étude déjà faite").status_code == 201


def test_une_date_ne_va_ni_dans_le_futur_ni_avant_la_precedente(gestion):
    d = franchir(gestion, ouvrir_dossier(gestion), "visa")
    demain = (date.today() + timedelta(days=2)).isoformat()
    requete = piece(d["id"], "requete")
    assert refus(noter(gestion, d, "requete", document_id=requete, date_evenement=demain)) == (422, "DATE_FUTURE")
    franchir(gestion, d, "requete")
    r = noter(gestion, d, "preparation", date_evenement="2026-01-09")
    assert refus(r) == (422, "DATE_AVANT_LA_PRECEDENTE")


def test_la_piece_de_l_etape_est_obligatoire_et_du_bon_type(gestion):
    d, autre = franchir(gestion, ouvrir_dossier(gestion), "visa"), ouvrir_dossier(gestion)
    assert refus(noter(gestion, d, "requete")) == (422, "PIECE_ETAPE_ABSENTE")
    for document_id in (piece(d["id"], "autre"), piece(autre["id"], "requete")):  # mauvais type, autre dossier
        assert refus(noter(gestion, d, "requete", document_id=document_id)) == (422, "PIECE_ETAPE_ABSENTE")


def test_la_signature_porte_les_valeurs_de_la_convention(gestion):
    d = franchir(gestion, ouvrir_dossier(gestion), *ETAPES[:SIGNATURE])
    convention = piece(d["id"], "convention")
    assert refus(noter(gestion, d, "signature", document_id=convention)) == (422, "CONVENTION_INCOMPLETE")
    r = noter(gestion, d, "signature", document_id=convention, **CONVENTION | {"devise": "DJF", "montant": "1.50"})
    assert (r.status_code, r.data["champ"]) == (422, "montant")


@pytest.mark.parametrize("sql", ["UPDATE dossier_evenement SET note = 'réécrit'", "DELETE FROM dossier_evenement",
                                 "UPDATE dossier SET statut = 'en_vigueur'", "UPDATE dossier SET etape = 'signature'",
                                 "DELETE FROM dossier"])
def test_l_application_ne_reecrit_ni_l_historique_ni_l_etat(gestion, sql):
    franchir(gestion, ouvrir_dossier(gestion), "visa")
    with pytest.raises(DatabaseError, match="permission denied"), transaction.atomic(), connection.cursor() as c:
        c.execute(sql)


# ---------- Le don et son dossier ----------
def test_un_don_ne_se_rattache_pas_a_la_main_a_un_dossier(gestion):
    signe = franchir(gestion, ouvrir_dossier(gestion), *ETAPES[:SIGNATURE + 1])
    pret = franchir(gestion, ouvrir_dossier(gestion, nature="pret"), *ETAPES[:SIGNATURE + 1])
    for dossier in (signe, pret):  # un second don sur un dossier, ou un don sur un prêt
        with pytest.raises(DatabaseError, match="DON_NE_DU_DOSSIER"), transaction.atomic(), connection.cursor() as c:
            c.execute("""INSERT INTO don(org_id, code, intitule, donateur_id, devise, montant_initial, date_debut,
                date_fin, cree_par, dossier_id) VALUES (%s, 'X', 'X', %s, 'USD', 1, '2026-01-01', '2027-01-01',
                app_user(), %s)""", [ORG_A, DONATEUR, dossier["id"]])
    with pytest.raises(DatabaseError, match="RATTACHEMENT_FIGE"), transaction.atomic(), connection.cursor() as c:
        c.execute("UPDATE don SET dossier_id = NULL WHERE id = %s", [signe["don_id"]])


def test_le_don_garde_les_valeurs_de_la_convention_et_suit_son_dossier(gestion):
    d = franchir(gestion, ouvrir_dossier(gestion), *ETAPES[:SIGNATURE + 1])
    chemin = f"/api/dons/{d['don_id']}"
    r = gestion.patch(chemin, {"montant_initial": "5000.00"}, format="json")
    assert refus(r) == (422, "DON_FIXE_PAR_LA_CONVENTION")
    assert gestion.patch(chemin, {"intitule": "Titre court"}, format="json").status_code == 200
    r = gestion.post(f"{chemin}/etat", {"etat": "annule"}, format="json")
    assert refus(r) == (409, "DON_SUIT_SON_DOSSIER")
    # une convention signée se corrige en reprenant la signature, jamais plus loin
    assert refus(noter(gestion, d, "negociation", "retour", note="Non")) == (422, "CONVENTION_DEJA_SIGNEE")
    assert noter(gestion, d, "signature", "retour", note="Montant mal recopié").status_code == 201
    r = noter(gestion, d, "signature", document_id=piece(d["id"], "convention"), **CONVENTION | {"montant": "950.00"})
    assert r.status_code == 201
    assert gestion.get(chemin).data["montant"] == "950.00"
    assert noter(gestion, d, "conseil", "abandonne", note="Projet retiré").status_code == 201
    assert gestion.get(chemin).data["statut"] == "annule"


def test_le_code_d_un_don_existant_est_refuse_des_la_creation(gestion):
    # « DON-A » est déjà celui d'un don : un code attribué ne se réattribue pas
    corps = {"id": str(uuid.uuid4()), "code": "DON-A", "intitule": "Appui fictif", "nature": "don",
             "entite_id": ENTITE_SANTE, "donateur_id": DONATEUR, "devise": "USD", "montant_demande": "1000.00"}
    assert refus(gestion.post("/api/dossiers", corps, format="json")) == (409, "CODE_DEJA_ATTRIBUE")
    # un dossier au code libre va jusqu'à la signature : son code se corrige encore avant, plus après
    d = franchir(gestion, ouvrir_dossier(gestion, code=f"FIN-{uuid.uuid4().hex[:6]}"), *ETAPES[:SIGNATURE])
    assert gestion.patch(f"/api/dossiers/{d['id']}", {"code": f"FIN-{uuid.uuid4().hex[:6]}"},
                         format="json").status_code == 200
    d = franchir(gestion, d, "signature")
    r = gestion.patch(f"/api/dossiers/{d['id']}", {"montant_demande": "2.00"}, format="json")
    assert refus(r) == (409, "DOSSIER_FIGE")


def test_un_don_sans_dossier_ne_s_active_pas_sans_motif(gestion):
    don = gestion.post("/api/dons", corps_don(sans_dossier_motif="", date_signature="2026-01-01"), format="json").data
    en_proprietaire("""INSERT INTO document(org_id, don_id, type, nom, mime, taille, sha256, depose_par)
        SELECT %s, %s, 'convention', 'c.pdf', 'application/pdf', 1000, repeat('a', 64), id
        FROM utilisateur WHERE courriel = 'gestion@test.dj'""", [ORG_A, don["id"]])
    chemin = f"/api/dons/{don['id']}"
    assert refus(gestion.post(f"{chemin}/etat", {"etat": "actif"}, format="json")) == (422, "DON_SANS_DOSSIER")
    assert gestion.patch(chemin, {"sans_dossier_motif": "Don direct"}, format="json").status_code == 200
    assert gestion.post(f"{chemin}/etat", {"etat": "actif"}, format="json").status_code == 200


# ---------- Qui voit, qui écrit ----------
def test_un_ministere_ne_voit_que_ses_dossiers_et_n_y_ecrit_pas(connecter, gestion):
    sante, eau = ouvrir_dossier(gestion), ouvrir_dossier(gestion, entite_id=ENTITE_EAU)
    franchir(gestion, eau, "visa", "requete")
    client = connecter("resp.sante")
    assert [d["id"] for d in client.get("/api/dossiers").data["lignes"]] == [sante["id"]]
    assert client.get(f"/api/dossiers/{eau['id']}").status_code == 404
    assert client.get(f"/api/dossiers/{eau['id']}/evenements").status_code == 404
    assert client.get("/api/documents", {"dossier": eau["id"]}).data["total"] == 0
    assert noter(client, sante, "visa").status_code == 403
    assert client.patch(f"/api/dossiers/{sante['id']}", {"code": "X"}, format="json").status_code == 403
    assert connecter("decideur").post("/api/dossiers", {}, format="json").status_code == 403
    etapes = {e["etape"]: e["dons"] for e in client.get("/api/tableau-de-bord").data["dossiers"]}
    assert (etapes["visa"], etapes["preparation"]) == (1, 0)


def test_une_autre_organisation_ne_voit_rien(connecter, gestion):
    d = franchir(gestion, ouvrir_dossier(gestion), "visa")
    autre = connecter("gestion.b")
    assert autre.get("/api/dossiers").data["total"] == 0
    assert noter(autre, d, "requete").status_code == 404


# ---------- Liste, export, alertes, tableau de bord ----------
def vieillir(dossier, jours):
    en_proprietaire("ALTER TABLE dossier DISABLE TRIGGER regle")
    en_proprietaire("UPDATE dossier SET depuis = current_date - %s WHERE id = %s", [jours, dossier["id"]])
    en_proprietaire("SET CONSTRAINTS ALL IMMEDIATE; ALTER TABLE dossier ENABLE TRIGGER regle")


def test_la_liste_met_le_plus_ancien_en_attente_d_abord_et_se_filtre(gestion):
    recent, ancien = ouvrir_dossier(gestion, nature="pret"), ouvrir_dossier(gestion)
    ferme = ouvrir_dossier(gestion)
    assert noter(gestion, ferme, "visa", "abandonne", note="Retiré").status_code == 201
    vieillir(ancien, 12)
    liste = gestion.get("/api/dossiers").data["lignes"]
    assert [d["id"] for d in liste] == [ancien["id"], recent["id"], ferme["id"]]
    assert (liste[0]["jours"], liste[2]["jours"]) == (12, None)
    for filtre, attendus in (({"filtre.nature": "pret"}, [recent["id"]]),
                             ({"filtre.statut": "abandonne"}, [ferme["id"]]),
                             ({"filtre.chez": "bailleur"}, [ferme["id"]]), ({"filtre.etape": "signature"}, []),
                             ({"q": ancien["code"]}, [ancien["id"]])):
        assert [d["id"] for d in gestion.get("/api/dossiers", filtre).data["lignes"]] == attendus
    assert gestion.get("/api/dossiers", {"filtre.nature": "x"}).status_code == 422

    r = gestion.get("/api/exports/dossiers.xlsx", {"filtre.nature": "pret"})
    lignes = list(load_workbook(BytesIO(r.content)).active.iter_rows(values_only=True))
    assert len(lignes) == 2 and lignes[1][:3] == (recent["code"], "Appui fictif", "Prêt")


def test_un_dossier_immobile_30_jours_alerte_une_fois_par_attente(gestion):
    d = franchir(gestion, ouvrir_dossier(gestion), "visa")
    compte = Utilisateur.objects.get(courriel="gestion@test.dj")

    def cles():
        ouvrir(compte.pk, "")
        return [a["cle"] for a in alertes_pour(compte) if a["type"] == "DOSSIER"]
    vieillir(d, 29)
    assert cles() == []
    vieillir(d, 30)
    assert cles() == [f"DOSS:{d['id']}:1"]
    a_faire = gestion.get("/api/tableau-de-bord").data["a_faire"]["dossiers"]
    assert [(str(x["id"]), x["jours"]) for x in a_faire] == [(d["id"], 30)]


def test_le_tableau_de_bord_compte_prets_et_dons_a_part(connecter, gestion):
    ouvrir_dossier(gestion)
    ouvrir_dossier(gestion, nature="pret")
    franchir(gestion, ouvrir_dossier(gestion, nature="pret"), "visa")
    dossiers = gestion.get("/api/tableau-de-bord").data["dossiers"]
    assert [e["etape"] for e in dossiers] == ETAPES
    assert dossiers[:2] == [{"etape": "visa", "dons": 1, "prets": 1}, {"etape": "requete", "dons": 0, "prets": 1}]
    assert connecter("decideur").get("/api/tableau-de-bord").data["a_faire"]["dossiers"] == []


def test_les_dons_d_avant_les_dossiers_gardent_leur_etat(gestion):
    dons = gestion.get("/api/dons").data["lignes"]
    assert {(d["statut"], d["dossier_id"], bool(d["sans_dossier_motif"])) for d in dons} == {("actif", None, True)}


# ---------- Dates limites ----------
def test_la_date_limite_sert_a_signer_puis_a_entrer_en_vigueur(gestion):
    d = franchir(gestion, ouvrir_dossier(gestion), *ETAPES[:SIGNATURE - 1])
    assert refus(noter(gestion, d, "approbation", "report", note="x", date_limite="2027-01-01")) == (
        422, "LIMITE_SANS_OBJET")
    d = franchir(gestion, d, "approbation", date_limite="2026-02-01")
    assert str(d["date_limite"]) == "2026-02-01" and d["jours_limite"] < 0
    trop_tard = {"document_id": piece(d["id"], "convention"), "date_evenement": "2026-02-02"} | CONVENTION
    assert refus(noter(gestion, d, "signature", **trop_tard)) == (422, "DATE_LIMITE_DEPASSEE")
    assert refus(noter(gestion, d, "signature", "report", note="Accordé")) == (422, "LIMITE_OBLIGATOIRE")
    assert refus(noter(gestion, d, "signature", "report", date_limite="2026-03-01")) == (422, "MOTIF_OBLIGATOIRE")
    r = noter(gestion, d, "signature", "report", note="Accordé", date_limite="2026-03-01")
    assert (r.status_code, str(r.data["date_limite"])) == (201, "2026-03-01")
    r = noter(gestion, d, "signature", **trop_tard | {"date_limite": "2026-01-01"})
    assert refus(r) == (422, "LIMITE_AVANT_LA_DATE")
    assert noter(gestion, d, "signature", **trop_tard | {"date_limite": "2026-06-02"}).status_code == 201
    d = franchir(gestion, d, *ETAPES[SIGNATURE + 1:-1], date_evenement="2026-06-03")
    assert (str(d["date_limite"]), d["etape"]) == ("2026-06-02", "entree_vigueur")
    avis = {"document_id": piece(d["id"], "entree_vigueur"), "date_evenement": "2026-06-04"}
    assert refus(noter(gestion, d, "entree_vigueur", **avis)) == (422, "DATE_LIMITE_DEPASSEE")
    r = noter(gestion, d, "entree_vigueur", "report", note="Lettre", date_evenement="2026-06-04",
              date_limite="2026-07-01")
    assert r.status_code == 201
    assert noter(gestion, d, "entree_vigueur", **avis).status_code == 201


def test_une_date_limite_ne_se_note_pas_a_une_autre_etape_et_s_efface_au_retour(gestion):
    d = ouvrir_dossier(gestion)
    assert refus(noter(gestion, d, "visa", date_limite="2027-01-01")) == (422, "LIMITE_SANS_OBJET")
    d = franchir(gestion, d, *ETAPES[:SIGNATURE - 1])
    franchir(gestion, d, "approbation", date_limite="2027-01-01")
    assert noter(gestion, d, "negociation", "retour", note="À revoir").status_code == 201
    assert gestion.get(f"/api/dossiers/{d['id']}").data["date_limite"] is None


def test_une_date_limite_proche_ou_depassee_alerte_et_un_report_recommence(gestion):
    d = franchir(gestion, ouvrir_dossier(gestion), *ETAPES[:SIGNATURE - 1])
    limite = date.today() + timedelta(days=20)
    franchir(gestion, d, "approbation", date_limite=limite.isoformat())
    compte = Utilisateur.objects.get(courriel="gestion@test.dj")

    def alertes(jour):
        ouvrir(compte.pk, "")
        return [(a["cle"], a["message"]) for a in alertes_pour(compte, jour) if a["type"] == "DOSSIER_LIMITE"]
    (cle, message), = alertes(date.today())
    assert cle == f"LIMITE:{d['id']}:{limite}:30" and "20 jours pour la signature" in message
    assert alertes(limite + timedelta(days=1))[0][0].endswith(":depassee")
    suivi = {x["id"]: x["jours_limite"] for x in gestion.get("/api/tableau-de-bord").data["a_faire"]["dossiers"]}
    assert suivi[uuid.UUID(d["id"])] == 20
    loin = (limite + timedelta(days=200)).isoformat()
    assert noter(gestion, d, "signature", "report", note="Accordé", date_limite=loin).status_code == 201
    assert alertes(date.today()) == []


def test_l_approbation_et_la_preuve_juridique_demandent_leur_piece(gestion):
    d = franchir(gestion, ouvrir_dossier(gestion), *ETAPES[:SIGNATURE - 1])
    assert refus(noter(gestion, d, "approbation")) == (422, "PIECE_ETAPE_ABSENTE")
    d = franchir(gestion, d, *ETAPES[SIGNATURE - 1:-2])
    assert refus(noter(gestion, d, "avis_juridique")) == (422, "PIECE_ETAPE_ABSENTE")
    assert noter(gestion, d, "avis_juridique", "non_requise", note="Don en vigueur à la signature").status_code == 201
