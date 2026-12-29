"""Lot 6 — PTBA : deux devises, soumission, décision, révision, totaux, export Excel."""
import uuid
from datetime import date
from decimal import Decimal
from io import BytesIO

from django.db import connection
from openpyxl import load_workbook

ORG_A = "00000000-0000-0000-0000-000000000001"
ENTITE_SANTE = "00000000-0000-0000-0000-0000000000c1"
DON_A = "00000000-0000-0000-0000-0000000000d1"
DONATEUR = "00000000-0000-0000-0000-0000000000d0"
P_SANTE = "00000000-0000-0000-0000-0000000000e1"
P_EAU = "00000000-0000-0000-0000-0000000000e2"
AN = date.today().year


def en_proprietaire(sql, params=None):
    with connection.cursor() as c:
        c.execute("RESET ROLE")
        c.execute(sql, params)
        c.execute("SET LOCAL ROLE ugp_app")


def don_en_euros(projet_id):
    """Un second don, en euros, alloué au même projet : un PTBA à deux devises."""
    don = uuid.uuid4()
    en_proprietaire("""INSERT INTO don(id, org_id, code, intitule, donateur_id, devise, montant_initial,
        date_signature, date_debut, date_fin, statut, cree_par)
        SELECT %s, %s, %s, 'Don en euros', %s, 'EUR', 1000, current_date, current_date - 10,
               current_date + 3650, 'brouillon', id FROM utilisateur WHERE courriel = 'gestion@test.dj'""",
        [don, ORG_A, f"EUR-{don.hex[:6]}", DONATEUR])
    en_proprietaire("UPDATE don SET statut = 'actif' WHERE id = %s", [don])
    en_proprietaire("""INSERT INTO projet_don(org_id, entite_id, projet_id, don_id, montant_alloue)
        VALUES (%s, %s, %s, %s, 500)""", [ORG_A, ENTITE_SANTE, projet_id, don])
    return str(don)


def activite(don_id, budget, intitule="Activité"):
    return {"id": str(uuid.uuid4()), "intitule": intitule, "responsable": "Chef de projet", "don_id": don_id,
            "trimestre_debut": 1, "trimestre_fin": 4, "budget": budget}


def ptba_approuve(sante, decideur, activites=None):
    """PTBA de l'année pour P-SANTE : soumis par le ministère, approuvé par le décideur."""
    euros = don_en_euros(P_SANTE)
    identifiant = str(uuid.uuid4())
    r = sante.post("/api/ptba", {"id": identifiant, "projet_id": P_SANTE, "annee": AN}, format="json")
    assert r.status_code == 201, r.data
    for corps in activites or [activite(DON_A, "400.00"), activite(euros, "300.00")]:
        assert sante.post(f"/api/ptba/{identifiant}/activites", corps, format="json").status_code == 201
    assert sante.post(f"/api/ptba/{identifiant}/soumission", {}, format="json").status_code == 200
    r = decideur.post(f"/api/ptba/{identifiant}/decision", {"statut": "approuve"}, format="json")
    assert r.status_code == 200, r.data
    return identifiant


def decaissement_en_signature(activite_vue, montant="100.00"):
    """Une demande soumise sur l'activité : elle compte comme engagement sur la clé de l'activité."""
    identifiant = uuid.uuid4()
    with connection.cursor() as c:
        c.execute("SELECT ouvrir_contexte(u.id, '') FROM utilisateur u WHERE u.courriel = 'focal.sante@test.dj'")
        c.execute("""INSERT INTO decaissement(id, org_id, entite_id, projet_id, don_id, activite_id, objet,
            beneficiaire, montant, date_operation, cree_par)
            SELECT %s, %s, %s, %s, %s, %s, 'Paiement de test', 'Fournisseur', %s, current_date, id
            FROM utilisateur WHERE courriel = 'focal.sante@test.dj'""",
            [identifiant, ORG_A, ENTITE_SANTE, P_SANTE, activite_vue["don_id"], activite_vue["id"],
             Decimal(montant)])
        c.execute("""INSERT INTO document(org_id, entite_id, projet_id, decaissement_id, type, nom, mime,
            taille, sha256, depose_par)
            SELECT %s, %s, %s, %s, 'facture', 'facture.pdf', 'application/pdf', 100, repeat('b', 64), id
            FROM utilisateur WHERE courriel = 'focal.sante@test.dj'""",
            [ORG_A, ENTITE_SANTE, P_SANTE, identifiant])
        c.execute("UPDATE decaissement SET statut = 'en_signature' WHERE id = %s", [identifiant])
    return str(identifiant)


def test_ptba_a_deux_devises_puis_soumission_et_approbation(connecter):
    sante, decideur = connecter("resp.sante"), connecter("decideur")
    identifiant = ptba_approuve(sante, decideur)
    detail = sante.get(f"/api/ptba/{identifiant}").data
    assert (detail["version"], detail["statut"]) == (1, "approuve")
    assert {t["devise"]: t["budget"] for t in detail["totaux"]} == {"USD": "400.00", "EUR": "300.00"}
    assert [t["taux_execution"] for t in detail["totaux"]] == ["0.0", "0.0"]


def test_le_preparateur_ne_peut_pas_approuver(connecter):
    sante, decideur = connecter("resp.sante"), connecter("decideur")
    euros = don_en_euros(P_SANTE)
    identifiant = str(uuid.uuid4())
    sante.post("/api/ptba", {"id": identifiant, "projet_id": P_SANTE, "annee": AN}, format="json")
    sante.post(f"/api/ptba/{identifiant}/activites", activite(DON_A, "100.00"), format="json")
    assert sante.post(f"/api/ptba/{identifiant}/soumission", {}, format="json").status_code == 200
    r = sante.post(f"/api/ptba/{identifiant}/decision", {"statut": "approuve"}, format="json")
    assert (r.status_code, r.data["code"]) == (403, "ROLE_NON_AUTORISE")
    assert decideur.post(f"/api/ptba/{identifiant}/decision", {"statut": "rejete"},
                         format="json").data["champ"] == "motif"
    r = decideur.post(f"/api/ptba/{identifiant}/decision", {"statut": "rejete", "motif": "À revoir"},
                      format="json")
    assert (r.status_code, r.data["statut"]) == (200, "rejete")
    assert euros  # le don en euros existe aussi pour ce projet


def test_ptba_sans_activite_ne_se_soumet_pas(connecter):
    sante = connecter("resp.sante")
    identifiant = str(uuid.uuid4())
    sante.post("/api/ptba", {"id": identifiant, "projet_id": P_SANTE, "annee": AN}, format="json")
    r = sante.post(f"/api/ptba/{identifiant}/soumission", {}, format="json")
    assert (r.status_code, r.data["code"]) == (422, "PTBA_SANS_ACTIVITE")


def test_un_autre_ministere_ne_voit_pas_le_ptba(connecter):
    sante, decideur = connecter("resp.sante"), connecter("decideur")
    identifiant = ptba_approuve(sante, decideur)
    eau = connecter("resp.eau")
    assert eau.get(f"/api/ptba/{identifiant}").status_code == 404
    assert eau.post("/api/ptba", {"id": str(uuid.uuid4()), "projet_id": P_SANTE, "annee": AN},
                    format="json").status_code == 404
    assert P_EAU  # l'autre projet existe bien


def test_revision_copie_les_activites_avec_la_meme_cle(connecter):
    sante, decideur = connecter("resp.sante"), connecter("decideur")
    identifiant = ptba_approuve(sante, decideur)
    r = sante.post(f"/api/ptba/{identifiant}/revision", {}, format="json")
    assert (r.status_code, r.data["version"], r.data["statut"]) == (201, 2, "brouillon")
    version_1 = sante.get(f"/api/ptba/{identifiant}").data["activites"]
    version_2 = sante.get(f"/api/ptba/{r.data['id']}").data["activites"]
    assert {a["cle"] for a in version_1} == {a["cle"] for a in version_2}
    r = sante.post(f"/api/ptba/{identifiant}/revision", {}, format="json")
    assert (r.status_code, r.data["code"]) == (409, "DEJA_EXISTANT")  # une seule révision en cours


def test_depense_de_la_version_1_visible_en_version_2_et_baisse_sous_l_engage_refusee(connecter):
    sante, decideur = connecter("resp.sante"), connecter("decideur")
    identifiant = ptba_approuve(sante, decideur)
    premiere = sante.get(f"/api/ptba/{identifiant}").data["activites"][0]
    decaissement_en_signature(premiere)
    r = sante.post(f"/api/ptba/{identifiant}/revision", {}, format="json")
    version_2 = r.data["id"]
    activites = sante.get(f"/api/ptba/{version_2}").data["activites"]
    assert activites[0]["engage"] == "100.00"  # la dépense suit la clé de l'activité
    assert sante.patch(f"/api/activites/{activites[0]['id']}", {"budget": "50.00"},
                       format="json").status_code == 200
    assert sante.post(f"/api/ptba/{version_2}/soumission", {}, format="json").status_code == 200
    r = decideur.post(f"/api/ptba/{version_2}/decision", {"statut": "approuve"}, format="json")
    assert (r.status_code, r.data["code"]) == (422, "PTBA_SOUS_ENGAGE")


def test_export_excel_du_ptba_neutralise_les_formules(connecter):
    sante, decideur = connecter("resp.sante"), connecter("decideur")
    euros = don_en_euros(P_SANTE)
    identifiant = ptba_approuve(sante, decideur, [activite(DON_A, "400.00", "=1+1"),
                                                  activite(euros, "300.00", "Formation")])
    r = sante.get(f"/api/exports/ptba.xlsx?ptba={identifiant}")
    assert r.status_code == 200
    feuille = load_workbook(BytesIO(r.content)).active
    assert feuille.title == "PTBA"
    assert feuille.cell(row=2, column=2).value == "'=1+1"  # formule neutralisée
    assert isinstance(feuille.cell(row=2, column=8).value, int | float)  # montant numérique
    assert [feuille.cell(row=4, column=5).value, feuille.cell(row=5, column=5).value] == ["USD", "EUR"]

