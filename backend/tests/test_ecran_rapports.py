"""Ce que l'écran des mises à jour trimestrielles lit : la page d'un trimestre et la liste à valider."""
import uuid
from datetime import date

import pytest

from .test_lot6 import AN, P_SANTE, en_proprietaire, ptba_approuve
from .test_lot8 import rapport_cree


@pytest.fixture(autouse=True)
def fin_d_annee(monkeypatch):
    monkeypatch.setattr("ugp.vues.rapports.aujourdhui", lambda: date(AN, 12, 31))


def page(client, trimestre, annee=AN):
    return client.get(f"/api/rapports/modele?projet={P_SANTE}&annee={annee}&trimestre={trimestre}")


def envoyer(client, rapport):
    return client.post(f"/api/rapports/{rapport}/soumission", {}, format="json")


def decider(client, rapport, statut="valide", motif=""):
    return client.post(f"/api/rapports/{rapport}/decision", {"statut": statut, "motif": motif}, format="json")


def test_la_page_vierge_porte_les_activites_du_plan_et_rien_n_est_cree(connecter):
    sante, decideur = connecter("resp.sante"), connecter("decideur")
    vide = page(sante, 2).data
    assert (vide["id"], vide["statut"], vide["ptba_approuve"], vide["activites"]) == (None, None, False, [])
    ptba_approuve(sante, decideur)
    vierge = page(sante, 2).data
    assert vierge["ptba_approuve"] and vierge["avant"] is None and vierge["avancement_global"] == "0.00"
    assert [(a["avant"], a["realise"], a["hors_plan"]) for a in vierge["activites"]][0] == ("0.00", "0.00", False)
    assert vierge["projet_code"] and vierge["entite_nom"] and vierge["activites"][0]["intitule"]
    assert sante.get("/api/rapports").data["total"] == 0
    assert page(sante, 1, AN + 1).data["champ"] == "trimestre"
    assert page(sante, 5).status_code == 422


def test_tout_s_enregistre_en_une_fois_ou_pas_du_tout(connecter):
    sante, decideur = connecter("resp.sante"), connecter("decideur")
    ptba_approuve(sante, decideur)
    cle = str(page(sante, 2).data["activites"][0]["cle_activite"])
    r = rapport_cree(sante, P_SANTE, AN, 2, activites=[{"cle_activite": str(uuid.uuid4()), "realise": "10"}])
    assert (r.status_code, r.data["champ"]) == (422, "activites")
    assert sante.get("/api/rapports").data["total"] == 0
    r = rapport_cree(sante, P_SANTE, AN, 2, activites=[{"cle_activite": cle, "realise": "101"}])
    assert r.status_code == 422
    r = rapport_cree(sante, P_SANTE, AN, 2, activites=[{"cle_activite": cle, "realise": "30", "commentaire": "Oui"}])
    assert r.status_code == 201
    lue = page(sante, 2).data
    assert (lue["id"], lue["statut"], lue["activites"][0]["realise"]) == (r.data["id"], "brouillon", "30.00")
    assert lue["cree_par_nom"]


def test_sans_taux_de_change_l_avancement_reste_vide_plutot_que_faux(connecter):
    """Deux devises et aucun taux pour l'euro : la part programmée est inconnue, donc l'avancement aussi."""
    sante, decideur, gestion = connecter("resp.sante"), connecter("decideur"), connecter("gestion")
    ptba_approuve(sante, decideur)
    cle = str(page(sante, 2).data["activites"][0]["cle_activite"])
    premier = rapport_cree(sante, P_SANTE, AN, 2, activites=[{"cle_activite": cle, "realise": "30"}]).data["id"]
    envoyer(sante, premier)
    decider(gestion, premier)
    assert page(sante, 3).data["avant"]["avancement_global"] is None


def test_la_page_montre_avant_et_apres_et_ne_dit_que_ce_qui_a_ete_envoye(connecter):
    sante, decideur, gestion = connecter("resp.sante"), connecter("decideur"), connecter("gestion")
    en_proprietaire("""INSERT INTO taux_change(org_id, devise, date_taux, taux, source)
        SELECT id, 'EUR', '2020-01-01', 193.5, 'fictif' FROM organisation""")
    ptba_approuve(sante, decideur)
    cle = str(page(sante, 2).data["activites"][0]["cle_activite"])
    premier = rapport_cree(sante, P_SANTE, AN, 2, activites=[{"cle_activite": cle, "realise": "30"}]).data["id"]
    envoyer(sante, premier)
    decider(gestion, premier)
    vierge = page(sante, 3).data
    # 15 % des activités planifiées × 63,5 % de la convention programmée (400 USD et 300 EUR sur 600 et 500)
    assert vierge["avant"] == {"avancement_global": "9.52", "annee": AN, "trimestre": 2}
    assert (vierge["avancement_global"], vierge["activites"][0]["realise"]) == ("9.52", "30.00")  # prérempli
    second = rapport_cree(sante, P_SANTE, AN, 3).data["id"]  # sans aucune activité
    envoyer(sante, second)
    assert page(gestion, 3).data["activites"] == []  # le valideur ne lit pas un chiffre que personne n'a donné


def test_une_baisse_apparue_depuis_la_saisie_se_justifie_a_l_envoi(connecter):
    sante, decideur, gestion = connecter("resp.sante"), connecter("decideur"), connecter("gestion")
    ptba_approuve(sante, decideur)
    cle = str(page(sante, 2).data["activites"][0]["cle_activite"])
    troisieme = rapport_cree(sante, P_SANTE, AN, 3, activites=[{"cle_activite": cle, "realise": "40"}]).data["id"]
    deuxieme = rapport_cree(sante, P_SANTE, AN, 2, activites=[{"cle_activite": cle, "realise": "80"}]).data["id"]
    envoyer(sante, deuxieme)
    decider(gestion, deuxieme)
    r = envoyer(sante, troisieme)
    assert (r.status_code, r.data["code"], r.data["champ"]) == (422, "BAISSE_A_EXPLIQUER", "activites")


def test_une_activite_retiree_du_plan_reste_lisible(connecter):
    sante, decideur = connecter("resp.sante"), connecter("decideur")
    plan = ptba_approuve(sante, decideur)
    lignes = page(sante, 2).data["activites"]
    rapport_cree(sante, P_SANTE, AN, 2, activites=[
        {"cle_activite": str(a["cle_activite"]), "realise": "10"} for a in lignes])
    revision = sante.post(f"/api/ptba/{plan}/revision", {}, format="json").data["id"]
    contenu = sante.get(f"/api/ptba/{revision}").data["activites"]
    modele = contenu[0]
    sante.post(f"/api/ptba/{revision}/activites", {
        "id": str(uuid.uuid4()), "intitule": "Remplaçante", "responsable": "Chef", "don_id": str(modele["don_id"]),
        "trimestre_debut": 1, "trimestre_fin": 2, "budget": "1.00"}, format="json")
    assert sante.delete(f"/api/activites/{modele['id']}").status_code in (200, 204)
    sante.post(f"/api/ptba/{revision}/soumission", {}, format="json")
    r = decideur.post(f"/api/ptba/{revision}/decision", {"statut": "approuve"}, format="json")
    assert r.data["statut"] == "approuve"
    apres = {a["intitule"]: a["hors_plan"] for a in page(sante, 2).data["activites"]}
    assert apres["Remplaçante"] is False and apres[modele["intitule"]] is True


def test_la_liste_met_devant_ce_qui_attend_et_cherche_par_projet(connecter):
    sante, gestion = connecter("resp.sante"), connecter("gestion")
    rapport_cree(sante, P_SANTE, AN, 3)
    ancien = rapport_cree(sante, P_SANTE, AN, 1).data["id"]
    envoyer(sante, ancien)
    lue = gestion.get("/api/rapports?tri=attente").data["lignes"]
    assert [x["trimestre"] for x in lue] == [1, 3]
    assert [x["trimestre"] for x in gestion.get("/api/rapports").data["lignes"]] == [3, 1]
    assert lue[0]["projet_code"] and lue[0]["entite_nom"]
    assert gestion.get(f"/api/rapports?q={lue[0]['projet_code']}").data["total"] == 2
    assert gestion.get("/api/rapports?q=introuvable").data["total"] == 0
    assert connecter("resp.eau").get("/api/rapports").data["total"] == 0
    r = decider(gestion, ancien, "rejete", "Chiffres à revoir")
    assert (r.data["statut"], r.data["motif"]) == ("rejete", "Chiffres à revoir")
