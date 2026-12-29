"""Défauts de l'audit du 29/12/2026, deuxième lot : saisies invalides, chiffres, dates, connexion, exports."""
import uuid
from datetime import date, timedelta
from io import BytesIO

import pytest
from django.core.files.uploadedfile import SimpleUploadedFile
from django.db import connection
from openpyxl import load_workbook

from tests.conftest import MDP, Client
from tests.test_lot6 import AN, DON_A, DONATEUR, P_SANTE, en_proprietaire, ptba_approuve
from tests.test_lot7 import DOMAINE, activite_usd, demande, dossier, signer, soumettre  # noqa: F401
from tests.test_lot8 import rapport_cree

ENTITE_EAU = "00000000-0000-0000-0000-0000000000c2"
JOUR = date.today()
HIER, DEMAIN = (JOUR - timedelta(days=1)).isoformat(), (JOUR + timedelta(days=1)).isoformat()


def uid():
    return str(uuid.uuid4())


def poster(client, adresse, corps=None):
    return client.post(adresse, corps or {}, format="json")


def modifier(client, adresse, corps=None):
    return client.patch(adresse, corps or {}, format="json")


def refus(reponse):
    return reponse.status_code, reponse.data["code"], reponse.data["champ"]


def creer_don(gestion, **k):
    corps = {"id": uid(), "code": f"D-{uid()[:6]}", "intitule": "Don", "devise": "USD", "donateur_id": DONATEUR,
             "montant_initial": "5000.00", "date_debut": "2020-01-01", "date_fin": "2040-01-01",
             "sans_dossier_motif": "Don de test"} | k
    assert poster(gestion, "/api/dons", corps).status_code == 201
    return corps["id"]


def feuille(reponse):
    assert reponse.status_code == 200
    return [list(ligne) for ligne in load_workbook(BytesIO(reponse.content)).active.iter_rows(values_only=True)]


# ---------- Saisies invalides : un refus lisible, jamais une erreur 500 ----------
@pytest.mark.parametrize("adresse", [
    "/api/ptba?projet=abc", "/api/decaissements?projet=abc", "/api/rapports?projet=abc",
    "/api/rapports/modele?projet=abc&annee=2026&trimestre=1",
    "/api/exports/ptba.xlsx?ptba=abc", "/api/exports/decaissements.xlsx?projet=abc",
    "/api/dons?page=99999999999999999999", "/api/dons?q=%00"])
def test_une_adresse_invalide_donne_422(connecter, adresse):
    r = connecter("gestion").get(adresse)
    assert (r.status_code, r.data["code"]) == (422, "SAISIE_INVALIDE")


def test_un_corps_qui_n_est_pas_un_objet_est_refuse(connecter):
    for r in (poster(connecter("gestion"), f"/api/dons/{DON_A}/etat", [1]),
              poster(Client(), "/api/connexion", [1])):
        assert (r.status_code, r.data["code"]) == (400, "REQUETE_INVALIDE")


def test_un_document_au_don_invalide_est_refuse(dossier, connecter):  # noqa: F811
    r = connecter("gestion").post("/api/documents", {
        "id": uid(), "type": "convention", "don_id": "abc",
        "fichier": SimpleUploadedFile("a.pdf", b"%PDF-1.4 x")}, format="multipart")
    assert (r.status_code, r.data["code"]) == (422, "SAISIE_INVALIDE")


# ---------- Chiffres du tableau de bord ----------
def test_accorde_ignore_les_brouillons_et_les_dons_annules(connecter):
    gestion = connecter("gestion")

    def accorde():
        t = gestion.get("/api/tableau-de-bord").data
        return t["chiffres"], t["total_converti"], t["repartitions"]["donateurs"]

    avant = accorde()
    don = creer_don(gestion)
    assert accorde() == avant
    assert poster(gestion, f"/api/dons/{don}/etat", {"etat": "annule"}).status_code == 200
    assert accorde() == avant


def test_seul_le_decideur_voit_les_ptba_a_approuver(connecter):
    sante, decideur, gestion = connecter("resp.sante"), connecter("decideur"), connecter("gestion")
    v1 = ptba_approuve(sante, decideur)
    v2 = poster(sante, f"/api/ptba/{v1}/revision").data["id"]
    poster(sante, f"/api/ptba/{v2}/soumission")
    assert gestion.get("/api/tableau-de-bord").data["a_faire"]["ptba_a_approuver"] == []
    a_faire = decideur.get("/api/tableau-de-bord").data["a_faire"]["ptba_a_approuver"]
    assert [str(p["id"]) for p in a_faire] == [v2]
    assert poster(decideur, f"/api/ptba/{v2}/decision", {"statut": "approuve"}).status_code == 200
    # la version 1, remplacée, n'attend plus rien
    assert gestion.get("/api/tableau-de-bord").data["ptba"]["non_approuves"] == []


def test_un_projet_annule_n_est_pas_critique(connecter):
    sante, gestion = connecter("resp.sante"), connecter("gestion")
    poster(sante, f"/api/projets/{P_SANTE}/jalons",
           {"id": uid(), "intitule": "Étude", "etape": "execution", "date_prevue": "2024-01-01"})
    assert gestion.get(f"/api/projets/{P_SANTE}").data["feu"]["couleur"] == "rouge"
    r = modifier(gestion, f"/api/projets/{P_SANTE}", {"statut": "annule"})
    assert r.data["feu"] == {"couleur": "vert", "mot": "Annulé", "raisons": []}


def test_la_liste_des_projets_ne_fait_pas_une_requete_par_projet(connecter, django_assert_max_num_queries):
    gestion = connecter("gestion")

    def requetes():
        with django_assert_max_num_queries(500) as releve:
            assert gestion.get("/api/projets").status_code == 200
        return len(releve.captured_queries)

    avant = requetes()
    for rang in range(8):
        assert poster(gestion, "/api/projets", {
            "id": uid(), "code": f"N{rang}", "intitule": "Projet", "entite_id": ENTITE_EAU, "domaine_id": DOMAINE,
            "responsable": "Chef", "date_debut": "2026-01-01", "date_fin": "2040-01-01"}).status_code == 201
    assert requetes() == avant


def test_un_taux_futur_reste_un_taux_manquant(connecter):
    sante, decideur, gestion = connecter("resp.sante"), connecter("decideur"), connecter("gestion")
    ptba_approuve(sante, decideur)  # crée un don en euros
    assert poster(gestion, "/api/taux", {"id": uid(), "devise": "EUR", "date_taux": DEMAIN, "taux": "190",
                                         "source": "Test"}).status_code == 201
    assert gestion.get("/api/domaines/besoins").data["taux_manquants"] == ["EUR"]


# ---------- Dates et encaissements ----------
def test_un_encaissement_ou_une_regularisation_ne_se_date_pas_dans_le_futur(connecter):
    gestion = connecter("gestion")
    versement = poster(gestion, f"/api/dons/{DON_A}/versements",
                       {"id": uid(), "date_prevue": HIER, "montant_prevu": "100.00"}).data["id"]
    reception, retrait = f"/api/versements/{versement}/reception", f"/api/versements/{versement}/regularisation"
    r = poster(gestion, retrait, {"montant": "10.00", "motif": "Erreur"})
    assert (r.status_code, r.data["code"]) == (422, "VERSEMENT_NON_RECU")
    r = poster(gestion, reception, {"date_recue": DEMAIN, "montant_recu": "100.00"})
    assert refus(r) == (422, "SAISIE_INVALIDE", "date_recue")
    assert poster(gestion, reception, {"date_recue": JOUR.isoformat(), "montant_recu": "100.00"}).status_code == 200
    r = poster(gestion, retrait, {"montant": "10.00", "motif": "Erreur", "date_recue": DEMAIN})
    assert refus(r) == (422, "SAISIE_INVALIDE", "date_recue")
    assert poster(gestion, retrait, {"montant": "10.00", "motif": "Erreur"}).status_code == 201


def test_un_avenant_ne_finit_pas_avant_le_debut_du_don(connecter):
    r = poster(connecter("gestion"), f"/api/dons/{DON_A}/avenants", {
        "id": uid(), "date_avenant": HIER, "montant": "1000.00", "date_fin": "1990-01-01", "motif": "Erreur"})
    assert refus(r) == (422, "SAISIE_INVALIDE", "date_fin")


def test_un_paiement_se_date_entre_le_debut_de_la_convention_et_aujourd_hui(dossier, connecter):  # noqa: F811
    focal, sante = connecter("focal.sante"), connecter("resp.sante")
    decideur, gestion = connecter("decideur"), connecter("gestion")
    identifiant = demande(focal, activite_usd(sante, decideur))
    empreinte = soumettre(focal, identifiant).data["empreinte"]
    for client in (sante, gestion, decideur):
        assert signer(client, identifiant, empreinte).status_code == 201
    adresse = f"/api/decaissements/{identifiant}/paiement"
    for jour in (DEMAIN, "2001-01-01"):  # la convention commence en 2020
        r = poster(gestion, adresse, {"reference_paiement": "VIR", "paye_le": jour})
        assert refus(r) == (422, "SAISIE_INVALIDE", "paye_le")
    assert poster(gestion, adresse, {"reference_paiement": "VIR", "paye_le": HIER}).status_code == 200


def test_un_patch_vide_n_efface_pas_la_date_d_une_obligation(connecter):
    gestion = connecter("gestion")
    obligation = poster(gestion, f"/api/dons/{DON_A}/obligations",
                        {"id": uid(), "intitule": "Audit", "echeance": DEMAIN}).data["id"]
    modifier(gestion, f"/api/obligations/{obligation}", {"remplie_le": HIER})
    assert modifier(gestion, f"/api/obligations/{obligation}").data["remplie_le"] == HIER
    assert modifier(gestion, f"/api/obligations/{obligation}", {"remplie_le": None}).data["remplie_le"] is None


# ---------- Rapports ----------
def test_un_rapport_ne_porte_pas_sur_un_trimestre_a_venir(connecter):
    r = rapport_cree(connecter("resp.sante"), P_SANTE, AN + 1, 1)
    assert refus(r) == (422, "SAISIE_INVALIDE", "trimestre")


def test_une_cle_d_activite_inconnue_est_refusee(connecter):
    sante = connecter("resp.sante")
    ptba_approuve(sante, connecter("decideur"))
    rapport = rapport_cree(sante, P_SANTE, AN - 1, 4).data["id"]
    r = modifier(sante, f"/api/rapports/{rapport}", {"activites": [{"cle_activite": uid(), "realise": "50"}]})
    assert refus(r) == (422, "SAISIE_INVALIDE", "activites")


def test_un_avancement_global_en_baisse_se_justifie(connecter):
    sante, gestion = connecter("resp.sante"), connecter("gestion")
    premier = rapport_cree(sante, P_SANTE, AN - 1, 3, avancement_global="80").data["id"]
    poster(sante, f"/api/rapports/{premier}/soumission")
    assert poster(gestion, f"/api/rapports/{premier}/decision", {"statut": "valide"}).status_code == 200
    second = rapport_cree(sante, P_SANTE, AN - 1, 4, avancement_global="10", difficultes="").data["id"]
    r = poster(sante, f"/api/rapports/{second}/soumission")
    assert refus(r) == (422, "BAISSE_A_EXPLIQUER", "difficultes")
    modifier(sante, f"/api/rapports/{second}", {"difficultes": "Chantier détruit par la crue"})
    assert poster(sante, f"/api/rapports/{second}/soumission").status_code == 200


# ---------- PTBA, décaissements, dérogations ----------
def test_on_revise_la_version_approuvee_apres_le_rejet_de_la_suivante(connecter):
    sante, decideur = connecter("resp.sante"), connecter("decideur")
    v1 = ptba_approuve(sante, decideur)
    v2 = poster(sante, f"/api/ptba/{v1}/revision").data["id"]
    poster(sante, f"/api/ptba/{v2}/soumission")
    poster(decideur, f"/api/ptba/{v2}/decision", {"statut": "rejete", "motif": "Incomplet"})
    r = poster(sante, f"/api/ptba/{v1}/revision")
    assert (r.status_code, r.data["version"]) == (201, 3)


def test_un_brouillon_suit_la_revision_du_ptba(dossier, connecter):  # noqa: F811
    focal, sante, decideur = connecter("focal.sante"), connecter("resp.sante"), connecter("decideur")
    ancienne = activite_usd(sante, decideur)
    identifiant = demande(focal, ancienne)
    v1 = sante.get("/api/ptba").data["lignes"][0]["id"]
    v2 = poster(sante, f"/api/ptba/{v1}/revision").data["id"]
    poster(sante, f"/api/ptba/{v2}/soumission")
    assert poster(decideur, f"/api/ptba/{v2}/decision", {"statut": "approuve"}).status_code == 200
    assert soumettre(focal, identifiant).data["code"] == "CONTROLE_ACTIVITE_PTBA"
    nouvelle = next(a for a in sante.get(f"/api/ptba/{v2}").data["activites"] if a["cle"] == ancienne["cle"])
    r = modifier(focal, f"/api/decaissements/{identifiant}", {"activite_id": nouvelle["id"]})
    assert (r.status_code, str(r.data["activite_id"])) == (200, nouvelle["id"])
    assert soumettre(focal, identifiant).status_code == 200


def test_une_derogation_ne_se_transporte_pas_sur_une_autre_activite(dossier, connecter):  # noqa: F811
    focal, sante, decideur = connecter("focal.sante"), connecter("resp.sante"), connecter("decideur")
    v1 = ptba_approuve(sante, decideur)
    dollars, euros = sante.get(f"/api/ptba/{v1}").data["activites"]
    identifiant = demande(focal, dollars, montant="450.00")
    assert modifier(focal, f"/api/decaissements/{identifiant}", {"activite_id": euros["id"]}).data["don_id"] == \
        euros["don_id"]  # sans dérogation, le brouillon change librement d'activité, et de don avec elle
    modifier(focal, f"/api/decaissements/{identifiant}", {"activite_id": dollars["id"]})
    poster(focal, f"/api/decaissements/{identifiant}/derogations",
           {"id": uid(), "controle": "BUDGET_ACTIVITE", "motif": "Urgence"})
    r = modifier(focal, f"/api/decaissements/{identifiant}", {"activite_id": euros["id"]})
    assert (r.status_code, r.data["code"]) == (422, "RATTACHEMENT_FIGE")


def test_une_derogation_depassee_se_redemande(dossier, connecter):  # noqa: F811
    focal, sante, decideur = connecter("focal.sante"), connecter("resp.sante"), connecter("decideur")
    identifiant = demande(focal, activite_usd(sante, decideur), montant="450.00")

    def demander():
        return poster(focal, f"/api/decaissements/{identifiant}/derogations",
                      {"id": uid(), "controle": "BUDGET_ACTIVITE", "motif": "Urgence"})

    def affichee():
        lignes = focal.get(f"/api/decaissements/{identifiant}/controles").data
        return next(ligne["derogation"] for ligne in lignes if ligne["code"] == "BUDGET_ACTIVITE")

    def accorder(derogation):
        return poster(decideur, f"/api/derogations/{derogation}/decision",
                      {"statut": "accordee", "motif_decision": "Accordé"}).status_code

    assert accorder(demander().data["id"]) == 200
    assert demander().status_code == 409  # pour le même montant : une seule demande
    assert affichee() == "accordee"
    modifier(focal, f"/api/decaissements/{identifiant}", {"montant": "460.00"})
    assert affichee() is None  # l'accord ne couvre plus ce montant
    seconde = demander()
    assert (seconde.status_code, affichee()) == (201, "demandee")
    assert accorder(seconde.data["id"]) == 200
    assert soumettre(focal, identifiant).status_code == 200


# ---------- Alertes ----------
def test_une_nuit_manquee_ne_fait_pas_perdre_une_alerte(connecter):
    from ugp.alertes import _conventions, _obligations
    from ugp.contexte import ouvrir
    from ugp.models import DonVue, Utilisateur

    gestion = connecter("gestion")
    fin = date(2040, 1, 1)  # DON-A et DON-B
    poster(gestion, f"/api/dons/{DON_A}/obligations",
           {"id": uid(), "intitule": "Audit", "echeance": fin.isoformat()})
    ouvrir(Utilisateur.objects.get(courriel="gestion@test.dj").pk)
    assert DonVue.objects.count() == 2

    def paliers(calcul, jours):
        return {alerte["cle"].rsplit(":", 1)[1] for alerte in calcul(fin - timedelta(days=jours))}

    assert [paliers(_conventions, j) for j in (91, 90, 89, 30, 29, 7, 6, 0)] == [
        set(), {"90"}, {"90"}, {"30"}, {"30"}, {"7"}, {"7"}, {"7"}]
    assert [paliers(_obligations, j) for j in (31, 30, 29, 7, 0, -1)] == [
        set(), {"30"}, {"30"}, {"7"}, {"7"}, {"depassee"}]


# ---------- Connexion ----------
def test_le_mot_de_passe_provisoire_ne_se_remplace_pas_par_lui_meme(connecter):
    focal = connecter("focal.sante")
    en_proprietaire("UPDATE utilisateur SET doit_changer_mdp = true WHERE courriel = 'focal.sante@test.dj'")
    r = poster(focal, "/api/moi/mot-de-passe", {"actuel": MDP, "nouveau": MDP})
    assert refus(r) == (422, "SAISIE_INVALIDE", "nouveau")
    assert focal.get("/api/moi").data["etape"] == "MOT_DE_PASSE_A_CHANGER"


def test_les_codes_de_secours_exigent_un_double_facteur(connecter):
    r = poster(connecter("focal.sante"), "/api/moi/codes-secours")
    assert (r.status_code, r.data["code"]) == (403, "DOUBLE_FACTEUR_REQUIS")
    # sinon ce compte, sans application, ne pourrait plus se reconnecter une fois ses codes épuisés
    assert poster(Client(), "/api/connexion",
                  {"courriel": "focal.sante@test.dj", "mot_de_passe": MDP}).status_code == 204


def test_des_adresses_bidon_n_effacent_pas_le_compteur_d_un_compte():
    from django.core.cache import cache

    cache.set("a-compteur", 8, 3600)
    for rang in range(700):  # la table technique gardait 300 lignes au plus
        cache.set(f"bidon{rang}", 1, 3600)
    assert cache.get("a-compteur") == 8


def test_la_base_compte_les_jours_a_l_heure_de_djibouti():
    with connection.cursor() as c:
        c.execute("SELECT current_setting('timezone')")
        assert c.fetchone()[0] == "Africa/Djibouti"


# ---------- Exports ----------
def test_un_caractere_de_controle_ne_casse_pas_l_export(connecter):
    gestion = connecter("gestion")
    creer_don(gestion, code="CTRL", intitule="a\x0bb")
    lignes = feuille(gestion.get("/api/exports/dons.xlsx"))
    assert next(ligne for ligne in lignes if ligne[0] == "CTRL")[1] == "ab"


def test_l_export_suit_la_recherche_de_l_ecran(connecter):
    gestion = connecter("gestion")
    assert [ligne[0] for ligne in feuille(gestion.get("/api/exports/dons.xlsx?q=don-b"))[1:]] == ["DON-B"]
    assert [ligne[0] for ligne in feuille(gestion.get("/api/exports/projets.xlsx?q=eau"))[1:]] == ["P-EAU"]


def test_un_export_coupe_le_dit(connecter, monkeypatch):
    monkeypatch.setattr("ugp.export.MAX_LIGNES", 1)
    lignes = feuille(connecter("gestion").get("/api/exports/dons.xlsx"))
    assert len(lignes) == 3 and "1 ligne sur 2" in lignes[-1][0]


def test_l_export_du_ptba_donne_le_code_du_don(connecter):
    sante = connecter("resp.sante")
    ptba = ptba_approuve(sante, connecter("decideur"))
    assert feuille(sante.get(f"/api/exports/ptba.xlsx?ptba={ptba}"))[1][3] == "DON-A"
