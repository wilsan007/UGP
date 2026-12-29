"""Ce que l'écran Décaissements lit : noms, étape attendue, ce qui attend chaque compte."""
import uuid

from django.core.management import call_command

from ugp import alertes

from .test_lot6 import ptba_approuve
from .test_lot7 import activite_usd, demande, dossier, signer, soumettre

__all__ = ["dossier"]  # la fixture


def ids(client, requete):
    return [ligne["id"] for ligne in client.get(f"/api/decaissements?{requete}").data["lignes"]]


def test_la_liste_et_la_fiche_nomment_tout(dossier, connecter):
    focal, sante, decideur = connecter("focal.sante"), connecter("resp.sante"), connecter("decideur")
    identifiant = demande(focal, activite_usd(sante, decideur))
    ligne = next(x for x in decideur.get("/api/decaissements").data["lignes"] if x["id"] == identifiant)
    assert (ligne["devise"], ligne["etape"]) == ("USD", None)
    assert ligne["projet_code"] and ligne["projet_intitule"] and ligne["entite_nom"] and ligne["don_code"]
    fiche = focal.get(f"/api/decaissements/{identifiant}").data
    assert fiche["cree_le"] and fiche["cree_par_nom"] and fiche["activite_intitule"]
    assert (fiche["activite_numero"], fiche["ptba_version"], fiche["a_signer"]) == (1, 1, False)
    assert fiche["documents"][0]["taille"] > 0
    # un objet, pas du texte : l'écran en tire les phrases, et les montants restent des chaînes exactes
    details = {c["code"]: c["detail"] for c in fiche["controles"]}
    assert details["PROJET_ACTIF"] == {"statut": "actif"}
    assert set(details["BUDGET_ACTIVITE"]) == {"reste", "demande"}
    assert all(isinstance(v, str) for v in details["BUDGET_ACTIVITE"].values())


def test_l_etape_attendue_avance_avec_les_signatures(dossier, connecter):
    focal, sante, decideur = connecter("focal.sante"), connecter("resp.sante"), connecter("decideur")
    identifiant = demande(focal, activite_usd(sante, decideur))
    premiere = soumettre(focal, identifiant).data
    libelles = [e["libelle"] for e in focal.get(f"/api/decaissements/{identifiant}").data["etapes"]]
    assert premiere["etape"] == libelles[0]
    assert signer(sante, identifiant, premiere["empreinte"]).data["etape"] == libelles[1]


def test_a_signer_ne_propose_que_ce_que_la_base_accepte(dossier, connecter):
    focal, sante, decideur = connecter("focal.sante"), connecter("resp.sante"), connecter("decideur")
    gestion = connecter("gestion")
    activite = activite_usd(sante, decideur)
    du_focal, du_responsable = demande(focal, activite, "10.00"), demande(sante, activite, "10.00")
    empreinte = soumettre(focal, du_focal).data["empreinte"]
    soumettre(sante, du_responsable)
    # sa propre demande ne lui est pas proposée : la base refuserait sa signature
    assert ids(sante, "a_signer=1") == [du_focal]
    assert sante.get(f"/api/decaissements/{du_focal}").data["a_signer"] is True
    assert sante.get(f"/api/decaissements/{du_responsable}").data["a_signer"] is False
    assert [x["id"] for x in sante.get("/api/tableau-de-bord").data["a_faire"]["signatures"]] == [uuid.UUID(du_focal)]
    assert ids(gestion, "a_signer=1") == []  # pas encore son tour
    signer(sante, du_focal, empreinte)
    assert ids(sante, "a_signer=1") == []
    assert ids(gestion, "a_signer=1") == [du_focal]


def test_les_derogations_a_decider_ne_portent_que_sur_le_montant_actuel(dossier, connecter):
    focal, sante, decideur = connecter("focal.sante"), connecter("resp.sante"), connecter("decideur")
    identifiant = demande(focal, activite_usd(sante, decideur), montant="500.00")
    assert ids(decideur, "a_deroger=1") == []
    focal.post(f"/api/decaissements/{identifiant}/derogations",
               {"id": str(uuid.uuid4()), "controle": "BUDGET_ACTIVITE", "motif": "Dépassement"}, format="json")
    assert ids(decideur, "a_deroger=1") == [identifiant]
    focal.patch(f"/api/decaissements/{identifiant}", {"montant": "550.00"}, format="json")
    assert ids(decideur, "a_deroger=1") == []


def test_les_plans_payables_sont_les_siens_et_approuves(connecter):
    sante, decideur = connecter("resp.sante"), connecter("decideur")
    plan = ptba_approuve(sante, decideur)
    sante.post(f"/api/ptba/{plan}/revision", {}, format="json")  # le brouillon n'ouvre aucun paiement
    autres = [decideur, connecter("resp.eau"), connecter("gestion"), connecter("lecteur.sante")]
    lus = [[p["id"] for p in c.get("/api/ptba?payables=1").data["lignes"]] for c in (sante, *autres)]
    assert lus == [[plan], [], [], [], []]


def test_l_alerte_de_signature_ne_vise_pas_le_createur(dossier, connecter, monkeypatch):
    monkeypatch.setattr(alertes, "JOURS_SIGNATURE_EN_ATTENTE", -1)  # comme si la demande attendait déjà
    focal, sante, decideur = connecter("focal.sante"), connecter("resp.sante"), connecter("decideur")
    activite = activite_usd(sante, decideur)
    du_focal, du_responsable = demande(focal, activite, "10.00"), demande(sante, activite, "10.00")
    soumettre(focal, du_focal), soumettre(sante, du_responsable)
    call_command("alertes")
    liens = [n["lien"] for n in sante.get("/api/notifications").data["lignes"] if n["type"] == "SIGNATURE"]
    assert liens == [f"/decaissements/{du_focal}"]
