"""Ce que l'écran PTBA lit : noms, état des lignes, écarts entre versions, total converti."""
import uuid
from datetime import date
from decimal import Decimal
from io import BytesIO
from types import SimpleNamespace

import pytest
from openpyxl import load_workbook

from ugp.vues.ptba import etat_activite

from .test_lot6 import (
    AN,
    DON_A,
    ORG_A,
    P_EAU,
    P_SANTE,
    activite,
    don_en_euros,
    en_proprietaire,
    ptba_approuve,
)


def poser_taux(devise, taux):
    en_proprietaire("""INSERT INTO taux_change(id, org_id, devise, date_taux, taux, source)
        VALUES (gen_random_uuid(), %s, %s, current_date, %s, 'test')
        ON CONFLICT (org_id, devise, date_taux) DO UPDATE SET taux = excluded.taux""", [ORG_A, devise, taux])


@pytest.mark.parametrize(("annee", "fin", "realise", "attendu"), [
    (2026, 4, "0", "non_commence"), (2026, 4, "10", "en_cours"), (2026, 4, "100", "termine"),
    (2026, 3, "99.99", "en_retard"), (2026, 3, "0", "en_retard"), (2026, 3, "100", "termine"),
    (2025, 4, "50", "en_retard"), (2027, 1, "0", "non_commence")])
def test_etat_d_une_ligne(annee, fin, realise, attendu):
    ligne = SimpleNamespace(annee=annee, trimestre_fin=fin, realise=Decimal(realise))
    assert etat_activite(ligne, date(2026, 10, 1)) == attendu


def test_la_liste_nomme_projet_et_ministere_se_cherche_et_reste_cloisonnee(connecter):
    sante, decideur = connecter("resp.sante"), connecter("decideur")
    ptba_approuve(sante, decideur)
    suivant = str(uuid.uuid4())
    sante.post("/api/ptba", {"id": suivant, "projet_id": P_SANTE, "annee": AN + 1}, format="json")
    sante.post(f"/api/ptba/{suivant}/activites", activite(DON_A, "10.00"), format="json")
    sante.post(f"/api/ptba/{suivant}/soumission", {}, format="json")
    lignes = decideur.get("/api/ptba").data["lignes"]
    assert (lignes[0]["id"], lignes[0]["statut"]) == (suivant, "soumis")  # ce qui attend d'abord
    assert lignes[0]["projet_code"] and lignes[0]["projet_intitule"] and lignes[0]["entite_nom"]
    code = lignes[0]["projet_code"]
    assert {ligne["projet_code"] for ligne in sante.get(f"/api/ptba?q={code}").data["lignes"]} == {code}
    assert sante.get("/api/ptba?q=introuvable").data["total"] == 0
    assert [x for x in connecter("resp.eau").get("/api/ptba").data["lignes"] if x["projet_id"] != P_EAU] == []


def test_la_premiere_version_ne_signale_aucun_changement(connecter):
    sante, decideur = connecter("resp.sante"), connecter("decideur")
    detail = sante.get(f"/api/ptba/{ptba_approuve(sante, decideur)}").data
    assert (detail["comparee_a"], detail["retirees"]) == (None, [])
    assert {a["changement"] for a in detail["activites"]} == {None}
    assert detail["activites"][0]["don_code"] and detail["activites"][0]["etat"]


def test_une_revision_dit_ce_qui_est_ajoute_modifie_et_retire(connecter):
    sante, decideur = connecter("resp.sante"), connecter("decideur")
    identifiant = ptba_approuve(sante, decideur, [
        activite(DON_A, "100.00", "Garder"), activite(DON_A, "100.00", "Changer"),
        activite(DON_A, "100.00", "Retirer")])
    v2 = sante.post(f"/api/ptba/{identifiant}/revision", {}, format="json").data["id"]
    lignes = {a["intitule"]: a for a in sante.get(f"/api/ptba/{v2}").data["activites"]}
    assert {a["changement"] for a in lignes.values()} == {None}  # une copie n'est pas un changement
    r = sante.patch(f"/api/activites/{lignes['Changer']['id']}", {"budget": "80.00", "trimestre_debut": 2},
                    format="json")
    assert r.status_code == 200
    assert sante.delete(f"/api/activites/{lignes['Retirer']['id']}").status_code == 204
    sante.post(f"/api/ptba/{v2}/activites", activite(DON_A, "5.00", "Ajouter"), format="json")
    detail = sante.get(f"/api/ptba/{v2}").data
    par_nom = {a["intitule"]: a for a in detail["activites"]}
    assert detail["comparee_a"] == 1
    assert {nom: a["changement"] for nom, a in par_nom.items()} == {
        "Garder": None, "Changer": "modifiee", "Ajouter": "ajoutee"}
    avant = par_nom["Changer"]["avant"]
    assert (avant["budget"], avant["devise"], avant["trimestre_debut"]) == ("100.00", "USD", 1)
    assert "intitule" not in avant
    assert [a["intitule"] for a in detail["retirees"]] == ["Retirer"]


def test_une_revision_se_compare_a_l_approuvee_pas_a_la_rejetee(connecter):
    sante, decideur = connecter("resp.sante"), connecter("decideur")
    identifiant = ptba_approuve(sante, decideur, [activite(DON_A, "100.00", "Seule")])
    v2 = sante.post(f"/api/ptba/{identifiant}/revision", {}, format="json").data["id"]
    ligne = sante.get(f"/api/ptba/{v2}").data["activites"][0]
    sante.patch(f"/api/activites/{ligne['id']}", {"budget": "90.00"}, format="json")
    sante.post(f"/api/ptba/{v2}/soumission", {}, format="json")
    decideur.post(f"/api/ptba/{v2}/decision", {"statut": "rejete", "motif": "Non"}, format="json")
    v3 = sante.post(f"/api/ptba/{v2}/revision", {}, format="json").data["id"]
    detail = decideur.get(f"/api/ptba/{v3}").data
    assert (detail["version"], detail["comparee_a"]) == (3, 1)
    assert detail["activites"][0]["avant"]["budget"] == "100.00"


def test_total_converti_seulement_si_tous_les_taux_existent(connecter):
    sante, decideur = connecter("resp.sante"), connecter("decideur")
    en_proprietaire("DELETE FROM taux_change")
    identifiant = ptba_approuve(sante, decideur)  # 400 USD et 300 EUR
    poser_taux("USD", "177.721")
    detail = sante.get(f"/api/ptba/{identifiant}").data
    assert (detail["total_reference"], detail["taux_manquant"]) == (None, True)
    poser_taux("EUR", "200")
    detail = sante.get(f"/api/ptba/{identifiant}").data
    total = detail["total_reference"]
    assert (total["devise"], total["budget"], detail["taux_manquant"]) == ("DJF", "131088.40", False)
    assert (total["reste"], total["taux_execution"], total["realise"]) == ("131088.40", "0.0", "0.0")
    feuille = load_workbook(BytesIO(sante.get(f"/api/exports/ptba.xlsx?ptba={identifiant}").content)).active
    derniere = [c.value for c in feuille[feuille.max_row]]
    assert derniere[1:5] == ["TOTAL CONVERTI", None, None, "DJF"]
    assert derniere[7] == 131088.4


def test_don_en_euros_reste_utilisable_seul(connecter):
    """Un PTBA dans une seule devise étrangère a lui aussi son total converti."""
    sante = connecter("resp.sante")
    poser_taux("EUR", "200")
    euros, identifiant = don_en_euros(P_SANTE), str(uuid.uuid4())
    sante.post("/api/ptba", {"id": identifiant, "projet_id": P_SANTE, "annee": AN}, format="json")
    vide = sante.get(f"/api/ptba/{identifiant}").data
    assert (vide["totaux"], vide["total_reference"], vide["taux_manquant"]) == ([], None, False)
    sante.post(f"/api/ptba/{identifiant}/activites", activite(euros, "1.50"), format="json")
    assert sante.get(f"/api/ptba/{identifiant}").data["total_reference"]["budget"] == "300.00"
