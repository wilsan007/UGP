"""Le tableau de bord en trois temps : à venir, en cours, clos."""
import uuid
from decimal import Decimal

from .test_dossiers import ouvrir_dossier
from .test_lot5 import ENTITE_SANTE, P_EAU, P_SANTE, en_proprietaire


def tableau(client):
    r = client.get("/api/tableau-de-bord")
    assert r.status_code == 200, r.data
    return r.data


def patch(client, chemin, **corps):
    r = client.patch(chemin, corps, format="json")
    assert r.status_code == 200, r.data
    return r.data


def part_de(client, projet):
    return client.get(f"/api/projets/{projet}/allocations").data["lignes"][0]["id"]


def test_a_venir_les_besoins_et_les_requetes_par_ministere(connecter):
    gestion = connecter("gestion")
    besoin = gestion.get("/api/besoins").data["lignes"][0]
    assert patch(gestion, f"/api/besoins/{besoin['id']}", entite_id=ENTITE_SANTE)["entite_id"] == ENTITE_SANTE
    don, pret = ouvrir_dossier(gestion), ouvrir_dossier(gestion, nature="pret")
    vu = tableau(gestion)["a_venir"]
    [sante] = vu["ministeres"]
    assert (sante["nom"], sante["besoins"]) == ("Santé", {"nombre": 1, "montant": "900000.00"})
    assert (sante["dons"]["nombre"], sante["prets"]["nombre"]) == (1, 1)  # jamais additionnés
    assert {str(r["id"]) for r in vu["requetes"]} == {str(don["id"]), str(pret["id"])}
    [domaine] = vu["domaines"]
    assert Decimal(domaine["besoin"]) - Decimal(domaine["mobilise"]) == Decimal(domaine["reste"]) > 0


def test_un_ministere_ne_voit_que_ses_besoins_et_aucune_couverture(connecter):
    gestion, resp = connecter("gestion"), connecter("resp.sante")
    besoin = gestion.get("/api/besoins").data["lignes"][0]
    assert tableau(resp)["a_venir"]["besoins"] == []  # besoin national
    patch(gestion, f"/api/besoins/{besoin['id']}", entite_id=ENTITE_SANTE)
    sante, eau = tableau(resp)["a_venir"], tableau(connecter("resp.eau"))["a_venir"]
    assert ([b["intitule"] for b in sante["besoins"]], sante["domaines"]) == (["Plan santé"], [])
    assert (eau["besoins"], eau["ministeres"], eau["domaines"]) == ([], [], [])
    assert resp.patch(f"/api/besoins/{besoin['id']}", {}, format="json").status_code == 403
    r = gestion.patch(f"/api/besoins/{besoin['id']}", {"entite_id": str(uuid.uuid4())}, format="json")
    assert (r.status_code, r.data["champ"]) == (422, "entite_id")


def test_un_projet_clos_quitte_l_en_cours_et_compte_ce_qu_il_rend(connecter):
    gestion = connecter("gestion")
    avant = tableau(gestion)
    assert avant["en_cours"]["chiffres"] == [
        {"devise": "USD", "mobilise": "1400.00", "decaisse": "0.00", "recu": "1000.00"}]
    assert avant["clos"]["chiffres"] == []
    part = part_de(gestion, P_SANTE)
    patch(gestion, f"/api/allocations/{part}", montant_alloue="550.00")  # avant la clôture : une simple révision
    patch(gestion, f"/api/projets/{P_SANTE}", statut="clos")
    patch(gestion, f"/api/allocations/{part}", montant_alloue="400.00")
    patch(gestion, f"/api/allocations/{part}", montant_alloue="100.00")
    apres = tableau(gestion)
    assert apres["en_cours"]["chiffres"] == [
        {"devise": "USD", "mobilise": "800.00", "decaisse": "0.00", "recu": "500.00"}]
    assert apres["clos"]["chiffres"] == [{"devise": "USD", "mobilise": "550.00", "decaisse": "0.00",
                                          "realloue": "450.00", "reste": "100.00"}]
    assert apres["clos"]["total_converti"]["realloue"] == "79974.45"
    projet = next(p for p in apres["projets"] if str(p["id"]) == P_SANTE)
    assert projet["montants"] == apres["clos"]["chiffres"]
    assert tableau(connecter("resp.eau"))["clos"]["chiffres"] == []


def test_la_part_rendue_ne_s_ecrit_pas_a_la_main(connecter):
    en_proprietaire("UPDATE projet_don SET montant_rendu=999 WHERE projet_id=%s", [P_EAU])
    ligne = next(p for p in tableau(connecter("gestion"))["projets"] if str(p["id"]) == P_EAU)
    assert ligne["montants"][0]["realloue"] == "0.00"


def test_sans_taux_aucun_total_converti(connecter):
    en_proprietaire("DELETE FROM taux_change")
    vu = tableau(connecter("gestion"))
    assert vu["en_cours"]["total_converti"] is None and vu["en_cours"]["chiffres"]
    assert vu["a_venir"]["domaines"][0]["mobilise"] is None and vu["a_venir"]["domaines"][0]["reste"] is None
