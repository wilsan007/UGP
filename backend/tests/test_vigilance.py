"""Les points de vigilance du tableau de bord : ce qui compte, pour qui, sans jamais inventer un montant."""
from datetime import date, timedelta
from decimal import Decimal

from ugp.vigilance import _paiements

from .test_lot4 import en_proprietaire


def lire(connecter, nom="gestion"):
    return connecter(nom).get("/api/tableau-de-bord").data["vigilance"]


def test_un_versement_prevu_et_non_recu_est_signale_avec_son_retard(connecter):
    hier = date.today() - timedelta(days=1)
    en_proprietaire("INSERT INTO versement(org_id,don_id,numero,date_prevue,montant_prevu) "
                    "SELECT org_id,id,2,%s,200 FROM don WHERE code='DON-A'", [hier])
    versements = lire(connecter)["versements"]
    assert versements["nombre"] == 1
    assert versements["lignes"][0]["code"] == "DON-A" and versements["lignes"][0]["jours"] == 1
    assert Decimal(versements["montant"]) == Decimal("35544.20")  # 200 USD à 177,721
    assert lire(connecter, "resp.eau")["versements"]["nombre"] == 0  # DON-A n'est pas celui de l'Eau


def test_seules_les_conventions_qui_finissent_dans_l_annee_comptent(connecter):
    gestion = connecter("gestion")  # un code à usage unique ne sert qu'une fois : une seule connexion
    echeances = gestion.get("/api/tableau-de-bord").data["vigilance"]["echeances"]
    assert echeances == {"nombre": 0, "montant": "0", "lignes": []}
    en_proprietaire("INSERT INTO don_avenant(org_id,don_id,numero,date_avenant,montant,date_fin,motif,cree_par) "
                    "SELECT d.org_id,d.id,1,current_date,1000,current_date + 40,'Fin avancée',d.cree_par "
                    "FROM don d WHERE d.code='DON-A'")
    echeances = gestion.get("/api/tableau-de-bord").data["vigilance"]["echeances"]
    assert echeances["nombre"] == 1 and echeances["lignes"][0]["jours"] == 40
    assert Decimal(echeances["lignes"][0]["montant"]) == Decimal("1000.00")


def test_sans_paiement_ni_indicateur_rien_n_est_invente(connecter):
    vigilance = lire(connecter)
    assert vigilance["paiements"] == {"delai_median": None, "payes": 0, "en_attente": 0, "lignes": []}
    assert vigilance["resultats"] == {"total": 0, "atteints": 0, "sans_mesure": 0, "lignes": []}


def test_les_projets_signales_suivent_le_feu(connecter):
    tableau = connecter("gestion").get("/api/tableau-de-bord").data
    couleurs = [p["feu"]["couleur"] for p in tableau["projets"]]
    signales = tableau["vigilance"]["projets"]
    assert (signales["rouge"], signales["orange"]) == (couleurs.count("rouge"), couleurs.count("orange"))


def test_un_paiement_saisi_avant_l_envoi_ne_mesure_aucun_delai():
    """Sinon une reprise de l'historique afficherait un délai de paiement de zéro jour."""
    def paye(numero, envoi, le):
        return {"id": numero, "numero": numero, "statut": "paye", "soumis_le": f"{envoi}T08:00:00+00:00", "paye_le": le}

    mesures = _paiements([paye("a", "2026-03-01", "2026-03-11"), paye("b", "2026-06-01", "2026-05-01")],
                         date(2026, 12, 30))
    assert (mesures["delai_median"], mesures["payes"]) == (10, 1)
