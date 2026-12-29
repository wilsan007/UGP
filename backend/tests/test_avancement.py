"""Avancement, dépense et composantes (plan, §7.4) : ce sont les activités planifiées qui font les chiffres."""
import uuid
from datetime import date
from decimal import Decimal

import pytest
from django.db import DatabaseError, connection, transaction

from ugp.models import ProjetVue, Ptba, Rapport

from .test_lot6 import AN, DON_A, P_SANTE, activite, don_en_euros, en_proprietaire
from .test_lot8 import rapport_cree


@pytest.fixture(autouse=True)
def fin_d_annee(monkeypatch):
    monkeypatch.setattr("ugp.vues.rapports.aujourdhui", lambda: date(AN, 12, 31))


def plan(sante, decideur, lignes, annee=AN, approuver=True):
    """`lignes` : (budget, importance[, quantité, unité]) dans le don de 600 USD de P-SANTE. Rend les activités."""
    identifiant = str(uuid.uuid4())
    assert sante.post("/api/ptba", {"id": identifiant, "projet_id": P_SANTE, "annee": annee},
                      format="json").status_code == 201
    for budget, importance, *prevu in lignes:
        corps = activite(DON_A, budget) | {"importance": importance} | (
            {"quantite": prevu[0], "unite": prevu[1]} if prevu else {})
        r = sante.post(f"/api/ptba/{identifiant}/activites", corps, format="json")
        assert r.status_code == 201, r.data
    if approuver:
        assert sante.post(f"/api/ptba/{identifiant}/soumission", {}, format="json").status_code == 200
        assert decideur.post(f"/api/ptba/{identifiant}/decision", {"statut": "approuve"},
                             format="json").status_code == 200
    return sante.get(f"/api/ptba/{identifiant}").data["activites"]


def realiser(sante, gestion, activites, pourcents, annee=AN, trimestre=3):
    r = rapport_cree(sante, P_SANTE, annee, trimestre, activites=[
        {"cle_activite": str(a["cle"]), "realise": p} for a, p in zip(activites, pourcents, strict=True)])
    assert r.status_code == 201, r.data
    envoi = sante.post(f"/api/rapports/{r.data['id']}/soumission", {}, format="json")
    assert envoi.status_code == 200, envoi.data
    decision = gestion.post(f"/api/rapports/{r.data['id']}/decision", {"statut": "valide"}, format="json")
    assert decision.status_code == 200, decision.data
    return envoi.data


def tableau(client):
    """Le PTBA approuvé de l'année, avec ses lignes."""
    return client.get(f"/api/ptba/{Ptba.objects.get(projet_id=P_SANTE, annee=AN, statut='approuve').id}").data


def payer(activite_, montant):
    """Un paiement enregistré, sans rejouer le circuit : seul le calcul est en cause ici."""
    en_proprietaire("""ALTER TABLE decaissement DISABLE TRIGGER USER;
        INSERT INTO decaissement(org_id, entite_id, projet_id, don_id, activite_id, numero, objet, beneficiaire,
          montant, date_operation, statut, cree_par, paye_le, reference_paiement)
        SELECT org_id, entite_id, projet_id, don_id, id, 'T-'||gen_random_uuid(), 'Test', 'Test', %s, current_date,
          'paye', (SELECT id FROM utilisateur WHERE courriel = 'focal.sante@test.dj'), current_date, 'VIR'
          FROM ptba_activite WHERE id = %s;
        ALTER TABLE decaissement ENABLE TRIGGER USER""", [montant, str(activite_["id"])])


def projet(client):
    return client.get(f"/api/projets/{P_SANTE}").data


def test_deux_activites_de_meme_importance_et_de_montants_differents(connecter):
    """La petite activité est finie et payée : la moitié du travail est faite, un dixième de l'argent est parti."""
    sante, decideur, gestion = connecter("resp.sante"), connecter("decideur"), connecter("gestion")
    petite, grande = plan(sante, decideur, [("60.00", 1), ("540.00", 1)])
    realiser(sante, gestion, [petite, grande], ["100", "0"])
    payer(petite, "60.00")
    p = projet(gestion)
    assert (p["taux_physique"], p["taux_financier"], p["taux_acquis"]) == ("50.00", "10.0", "10.0")
    assert (p["activites"], p["activites_terminees"], p["programmation"]) == (2, 1, "100.0")


def test_l_inverse_la_grosse_activite_finie_n_est_pas_une_alerte(connecter):
    sante, decideur, gestion = connecter("resp.sante"), connecter("decideur"), connecter("gestion")
    petite, grande = plan(sante, decideur, [("60.00", 1), ("540.00", 1)])
    realiser(sante, gestion, [petite, grande], ["0", "100"])
    payer(grande, "540.00")
    p = projet(gestion)
    assert (p["taux_physique"], p["taux_financier"], p["taux_acquis"]) == ("50.00", "90.0", "90.0")
    assert not any("payée à" in raison for raison in p["feu"]["raisons"])


def test_une_depense_sans_travaux_alerte(connecter):
    sante, decideur, gestion = connecter("resp.sante"), connecter("decideur"), connecter("gestion")
    petite, grande = plan(sante, decideur, [("60.00", 1), ("540.00", 1)])
    realiser(sante, gestion, [petite, grande], ["100", "0"])
    payer(grande, "300.00")
    raisons = projet(gestion)["feu"]["raisons"]
    assert any(grande["intitule"] in raison and "payée à 55,6 %, réalisée à 0,0 %" in raison for raison in raisons)


def test_une_ligne_trop_payee_ne_se_cache_pas_derriere_une_autre(connecter):
    """Au total, la dépense égale l'attendu (300 pour 300) : seule la lecture par ligne montre le problème."""
    sante, decideur, gestion = connecter("resp.sante"), connecter("decideur"), connecter("gestion")
    faite, payee = plan(sante, decideur, [("300.00", 1), ("300.00", 1)])
    realiser(sante, gestion, [faite, payee], ["100", "0"])
    payer(payee, "300.00")
    p = projet(gestion)
    assert p["taux_financier"] == p["taux_acquis"] == "50.0"
    assert sum("payée à 100,0 %, réalisée à 0,0 %" in raison for raison in p["feu"]["raisons"]) == 1
    detail = tableau(gestion)
    assert [(a["paye"], a["attendu"], a["paye_plus_que_realise"]) for a in detail["activites"]] == [
        ("0.00", "300.00", False), ("300.00", "0.00", True)]
    assert (detail["totaux"][0]["paye"], detail["totaux"][0]["attendu"]) == ("300.00", "300.00")


# ---------- Une ligne se mesure en quantité (méthode de TOMOTO) ----------
def compte_rendu(sante, activites, trimestre=3, commentaire=""):
    return rapport_cree(sante, P_SANTE, AN, trimestre, activites=[
        {"cle_activite": str(a["cle"]), "commentaire": commentaire} | mesure for a, mesure in activites])


def test_le_realise_d_une_ligne_est_la_quantite_faite_sur_la_quantite_prevue(connecter):
    sante, decideur, gestion = connecter("resp.sante"), connecter("decideur"), connecter("gestion")
    forages, etude = plan(sante, decideur, [("400.00", 1, "20", "forages"), ("200.00", 1)])
    # le pourcentage envoyé avec une quantité ne compte pas : la base le calcule
    r = compte_rendu(sante, [(forages, {"quantite": "5", "realise": "90"}), (etude, {"realise": "50"})])
    assert r.status_code == 201, r.data
    page = sante.get(f"/api/rapports/modele?projet={P_SANTE}&annee={AN}&trimestre=3").data["activites"][0]
    assert (page["realise"], page["quantite"], page["quantite_prevue"], page["unite"], page["quantite_avant"]) == (
        "25.00", "5.00", "20.00", "forages", None)
    sante.post(f"/api/rapports/{r.data['id']}/soumission", {}, format="json")
    gestion.post(f"/api/rapports/{r.data['id']}/decision", {"statut": "valide"}, format="json")
    a, b = tableau(gestion)["activites"]
    assert (a["realise"], a["quantite_realisee"], a["attendu"]) == ("25.00", "5.00", "100.00")
    assert (b["realise"], b["quantite_realisee"], b["attendu"]) == ("50.00", None, "100.00")
    assert projet(gestion)["taux_physique"] == "37.50"
    suivante = sante.get(f"/api/rapports/modele?projet={P_SANTE}&annee={AN}&trimestre=4").data["activites"][0]
    assert (suivante["quantite"], suivante["quantite_avant"]) == ("5.00", "5.00")  # un cumul, prérempli
    baisse = compte_rendu(sante, [(forages, {"quantite": "4"})], trimestre=4)
    assert baisse.status_code == 422
    assert compte_rendu(sante, [(forages, {"quantite": "4"})], 4, "Un forage à sec").status_code == 201


@pytest.mark.parametrize(("faite", "attendu"), [("2999.99", "99.99"), ("3000", "100.00"), ("4000", "100.00"),
                                                ("0", "0.00")])
def test_cent_pour_cent_seulement_quand_tout_est_fait(connecter, faite, attendu):
    sante, decideur = connecter("resp.sante"), connecter("decideur")
    ligne, = plan(sante, decideur, [("400.00", 1, "3000", "mètres")])
    r = compte_rendu(sante, [(ligne, {"quantite": faite})])
    assert sante.get(f"/api/rapports/{r.data['id']}").data["activites"][0]["realise"] == attendu


def test_quantite_ou_pourcentage_selon_le_plan(connecter):
    sante, decideur = connecter("resp.sante"), connecter("decideur")
    forages, etude = plan(sante, decideur, [("400.00", 1, "20", "forages"), ("200.00", 1)])
    for ligne, mesure in ((forages, {"realise": "50"}), (etude, {"quantite": "5"}), (etude, {})):
        with transaction.atomic():
            assert compte_rendu(sante, [(ligne, mesure)]).status_code == 422
            transaction.set_rollback(True)


def test_une_revision_relit_la_quantite_avec_le_nouvel_objectif(connecter):
    sante, decideur, gestion = connecter("resp.sante"), connecter("decideur"), connecter("gestion")
    forages, = plan(sante, decideur, [("400.00", 1, "20", "forages")])
    r = compte_rendu(sante, [(forages, {"quantite": "10"})])
    sante.post(f"/api/rapports/{r.data['id']}/soumission", {}, format="json")
    gestion.post(f"/api/rapports/{r.data['id']}/decision", {"statut": "valide"}, format="json")
    ancien = tableau(gestion)
    assert ancien["activites"][0]["realise"] == "50.00"
    revision = sante.post(f"/api/ptba/{ancien['id']}/revision", {}, format="json").data
    ligne = sante.get(f"/api/ptba/{revision['id']}").data["activites"][0]
    assert (ligne["quantite"], ligne["unite"]) == ("20.00", "forages")
    chemin = f"/api/activites/{ligne['id']}"
    assert sante.patch(chemin, {"quantite": None}, format="json").status_code == 422  # l'unité resterait seule
    assert sante.patch(chemin, {"quantite": "40", "unite": "forages"}, format="json").status_code == 200
    sante.post(f"/api/ptba/{revision['id']}/soumission", {}, format="json")
    decideur.post(f"/api/ptba/{revision['id']}/decision", {"statut": "approuve"}, format="json")
    assert tableau(gestion)["activites"][0]["realise"] == "25.00"
    assert gestion.get(f"/api/exports/ptba.xlsx?ptba={revision['id']}").status_code == 200


def test_l_importance_pese_dans_l_avancement_pas_dans_la_depense(connecter):
    sante, decideur, gestion = connecter("resp.sante"), connecter("decideur"), connecter("gestion")
    a, b = plan(sante, decideur, [("300.00", 3), ("300.00", 1)])
    realiser(sante, gestion, [a, b], ["100", "0"])
    payer(a, "300.00")
    p = projet(gestion)
    assert (p["taux_physique"], p["taux_financier"]) == ("75.00", "50.0")


def test_ce_qui_n_est_pas_encore_planifie_compte_pour_zero(connecter):
    """Un tiers de la convention est programmé et tout est fait : le projet en est à un tiers, pas à 100 %."""
    sante, decideur, gestion = connecter("resp.sante"), connecter("decideur"), connecter("gestion")
    lignes = plan(sante, decideur, [("100.00", 1), ("100.00", 1)])
    realiser(sante, gestion, lignes, ["100", "100"])
    p = projet(gestion)
    assert (p["realise_plan"], p["programmation"], p["taux_physique"]) == ("100.0", "33.3", "33.33")
    plan(sante, decideur, [("400.00", 1)], annee=AN + 1, approuver=False)  # un brouillon ne compte pas
    assert projet(gestion)["taux_physique"] == "33.33"


def test_les_annees_se_cumulent(connecter):
    sante, decideur, gestion = connecter("resp.sante"), connecter("decideur"), connecter("gestion")
    passe = plan(sante, decideur, [("300.00", 1)], annee=AN - 1)
    realiser(sante, gestion, passe, ["100"], annee=AN - 1, trimestre=4)
    plan(sante, decideur, [("100.00", 1), ("200.00", 1)])
    p = projet(gestion)
    assert (p["activites"], p["realise_plan"], p["taux_physique"]) == (3, "33.3", "33.33")


def test_la_mise_a_jour_garde_l_avancement_calcule_a_l_envoi(connecter):
    sante, decideur, gestion = connecter("resp.sante"), connecter("decideur"), connecter("gestion")
    lignes = plan(sante, decideur, [("300.00", 1), ("300.00", 1)])
    assert realiser(sante, gestion, lignes, ["50", "0"], trimestre=2)["avancement_global"] == "25.00"
    assert realiser(sante, gestion, lignes, ["100", "50"], trimestre=3)["avancement_global"] == "75.00"
    # un trimestre oublié, rempli après coup, ne lit rien de ce qui a suivi
    assert realiser(sante, gestion, lignes, ["40", "0"], trimestre=1)["avancement_global"] == "20.00"
    assert projet(gestion)["taux_physique"] == "75.00"
    assert Rapport.objects.count() == 3


def test_deux_trimestres_envoyes_avant_d_etre_valides_se_comptent_tous_les_deux(connecter):
    sante, decideur, gestion = connecter("resp.sante"), connecter("decideur"), connecter("gestion")
    lignes = plan(sante, decideur, [("300.00", 1), ("300.00", 1)])
    recus = []
    for trimestre, ligne in ((2, lignes[0]), (3, lignes[1])):
        r = rapport_cree(sante, P_SANTE, AN, trimestre,
                         activites=[{"cle_activite": str(ligne["cle"]), "realise": "100"}])
        assert r.status_code == 201, r.data
        envoi = sante.post(f"/api/rapports/{r.data['id']}/soumission", {}, format="json")
        assert envoi.status_code == 200, envoi.data
        recus.append(r.data["id"])
    for identifiant in recus:
        assert gestion.post(f"/api/rapports/{identifiant}/decision", {"statut": "valide", "motif": ""},
                            format="json").status_code == 200
    globaux = Rapport.objects.order_by("trimestre").values_list("avancement_global", flat=True)
    assert [str(g) for g in globaux] == ["50.00", "100.00"]  # et non 50, 50


def test_deux_devises_sans_taux_ne_donnent_pas_de_faux_chiffre(connecter):
    sante, decideur, gestion = connecter("resp.sante"), connecter("decideur"), connecter("gestion")
    plan(sante, decideur, [("300.00", 1)])
    assert projet(gestion)["taux_physique"] == "0.00"
    don_en_euros(P_SANTE)  # aucun taux EUR dans les données de test
    p = projet(gestion)
    # rien de réalisé : 0 est exact sans aucun taux ; la part programmée, elle, reste inconnue
    assert (p["taux_physique"], p["programmation"], p["taux_manquant"]) == ("0.00", None, True)
    assert gestion.get("/api/projets?tri=avancement").status_code == 200
    assert gestion.get("/api/tableau-de-bord").status_code == 200
    assert gestion.get("/api/exports/projets.xlsx").status_code == 200


# ---------- Composantes ----------
def composante(client, montant, intitule="Infrastructures", don=DON_A):
    corps = {"id": str(uuid.uuid4()), "don_id": don, "intitule": intitule, "montant": montant}
    return client.post(f"/api/projets/{P_SANTE}/composantes", corps, format="json")


def test_les_composantes_tiennent_dans_la_part_du_don(connecter):
    gestion = connecter("gestion")
    premiere = composante(gestion, "400.00")
    assert (premiere.status_code, premiere.data["numero"]) == (201, 1)
    r = composante(gestion, "200.01")
    assert (r.status_code, r.data["code"]) == (422, "COMPOSANTES_DEPASSENT_ALLOCATION")
    assert composante(gestion, "200.00").data["numero"] == 2
    part = gestion.get(f"/api/projets/{P_SANTE}/allocations").data["lignes"][0]["id"]
    r = gestion.patch(f"/api/allocations/{part}", {"montant_alloue": "500"}, format="json")
    assert (r.status_code, r.data["code"]) == (422, "ALLOCATION_INFERIEURE_AUX_COMPOSANTES")
    r = gestion.patch(f"/api/composantes/{premiere.data['id']}", {"montant": "0"}, format="json")
    assert (r.status_code, r.data["montant"]) == (200, "0.00")
    assert (r.data["taux_financier"], r.data["programmation"], r.data["taux_physique"]) == (None, None, None)
    autre = composante(gestion, "10", don="00000000-0000-0000-0000-0000000000d2")
    assert (autre.status_code, autre.data["champ"]) == (422, "don_id")


def test_le_ptba_se_deduit_des_composantes(connecter):
    sante, decideur, gestion = connecter("resp.sante"), connecter("decideur"), connecter("gestion")
    travaux = composante(gestion, "400.00").data["id"]
    formation = composante(gestion, "200.00", "Formation").data["id"]
    identifiant = str(uuid.uuid4())
    sante.post("/api/ptba", {"id": identifiant, "projet_id": P_SANTE, "annee": AN}, format="json")
    chemin = f"/api/ptba/{identifiant}"
    a = sante.post(f"{chemin}/activites", activite(DON_A, "300.00") | {"composante_id": travaux}, format="json").data
    b = sante.post(f"{chemin}/activites", activite(DON_A, "250.00"), format="json").data
    assert sante.post(f"{chemin}/soumission", {}, format="json").data["code"] == "ACTIVITE_SANS_COMPOSANTE"
    sante.patch(f"/api/activites/{b['id']}", {"composante_id": formation}, format="json")
    assert sante.post(f"{chemin}/soumission", {}, format="json").data["code"] == "PTBA_DEPASSE_COMPOSANTE"
    sante.patch(f"/api/activites/{b['id']}", {"budget": "100.00"}, format="json")
    assert sante.post(f"{chemin}/soumission", {}, format="json").status_code == 200
    decideur.post(f"{chemin}/decision", {"statut": "approuve"}, format="json")
    realiser(sante, gestion, [a, b], ["50", "100"])
    payer(a, "150.00")
    lignes = sante.get(f"/api/projets/{P_SANTE}/composantes").data["lignes"]
    assert [(x["programme"], x["a_programmer"], x["paye"], x["programmation"], x["realise_plan"], x["taux_physique"],
             x["taux_financier"]) for x in lignes] == [
        ("300.00", "100.00", "150.00", "75.0", "50.0", "37.50", "37.5"),
        ("100.00", "100.00", "0.00", "50.0", "100.0", "50.00", "0.0")]
    r = gestion.patch(f"/api/composantes/{travaux}", {"montant": "100"}, format="json")
    assert r.data["code"] == "COMPOSANTE_INFERIEURE_AUX_ENGAGEMENTS"
    # la révision garde la composante et l'importance
    revision = sante.post(f"{chemin}/revision", {}, format="json").data["id"]
    assert [x["composante"] for x in sante.get(f"/api/ptba/{revision}").data["activites"]] == [
        "1. Infrastructures", "2. Formation"]


def test_changer_de_don_oublie_la_composante(connecter):
    sante, gestion = connecter("resp.sante"), connecter("gestion")
    euros, travaux = don_en_euros(P_SANTE), composante(gestion, "400.00").data["id"]
    identifiant = str(uuid.uuid4())
    sante.post("/api/ptba", {"id": identifiant, "projet_id": P_SANTE, "annee": AN}, format="json")
    a = sante.post(f"/api/ptba/{identifiant}/activites", activite(DON_A, "10") | {"composante_id": travaux},
                   format="json").data
    assert sante.patch(f"/api/activites/{a['id']}", {"don_id": euros}, format="json").data["composante_id"] is None
    r = sante.patch(f"/api/activites/{a['id']}", {"composante_id": travaux}, format="json")
    assert (r.status_code, r.data["champ"]) == (422, "composante_id")
    r = sante.patch(f"/api/activites/{a['id']}", {"importance": 11}, format="json")
    assert (r.status_code, r.data["champ"]) == (422, "importance")


def test_les_composantes_restent_dans_leur_ministere(connecter):
    gestion, sante, eau = connecter("gestion"), connecter("resp.sante"), connecter("resp.eau")
    identifiant = composante(gestion, "100.00").data["id"]
    assert composante(sante, "10.00").status_code == 403  # le ministère lit, la centrale découpe
    assert sante.get(f"/api/projets/{P_SANTE}/composantes").data["total"] == 1
    assert eau.get(f"/api/projets/{P_SANTE}/composantes").status_code == 404
    assert eau.patch(f"/api/composantes/{identifiant}", {"montant": "1"}, format="json").status_code in (403, 404)
    with connection.cursor() as c:  # en SQL direct aussi
        c.execute("SELECT ouvrir_contexte(id, '') FROM utilisateur WHERE courriel = 'resp.eau@test.dj'")
        c.execute("SELECT (SELECT count(*) FROM composante), (SELECT count(*) FROM v_composante)")
        assert c.fetchone() == (0, 0)
        c.execute("SELECT ouvrir_contexte(id, '') FROM utilisateur WHERE courriel = 'resp.sante@test.dj'")
        with pytest.raises(DatabaseError), transaction.atomic():
            c.execute("DELETE FROM composante")
        c.execute("UPDATE composante SET montant = 1")
        assert c.rowcount == 0


def test_un_projet_sans_plan_est_a_zero(connecter):
    connecter("gestion").get("/api/projets")
    vue = ProjetVue.objects.get(pk=P_SANTE)
    assert (vue.activites, vue.taux_physique, vue.realise_plan, vue.taux_execution) == (0, Decimal("0.00"), None, None)
