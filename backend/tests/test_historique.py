"""Historique par projet et par tâche, et journal des connexions (demande du 01/01/2027).

Le journal d'audit est écrit par la base, chaîné ; on vérifie ici qu'il se relit pour un projet et pour une
tâche, sans sortir du périmètre du lecteur, et que les connexions disent qui, quand, d'où et combien de temps.
"""
import uuid

from django.db import connection

from tests.conftest import Client
from tests.test_lot2 import admin  # noqa: F401

P_SANTE = "00000000-0000-0000-0000-0000000000e1"
PLUS_TARD = "2027-06-30"


def sql(requete, params=None):
    with connection.cursor() as c:
        c.execute(requete, params)
        return c.fetchall() if c.description else None


def renommer(client, projet=P_SANTE, nom="Projet santé renommé"):
    return client.patch(f"/api/projets/{projet}", {"intitule": nom}, format="json")


def test_l_historique_d_un_projet_dit_qui_a_fait_quoi_et_quand(connecter):
    gestion = connecter("gestion")
    assert renommer(gestion).status_code == 200
    r = gestion.get(f"/api/projets/{P_SANTE}/historique")
    assert r.status_code == 200
    ligne = r.data["lignes"][0]
    assert (ligne["action"], ligne["table_nom"], ligne["objet"], ligne["acteur"]) == (
        "UPDATE", "projet", "P-SANTE", "Gestion")
    assert any(c["champ"] == "intitule" and c["apres"] == "Projet santé renommé" for c in ligne["changements"])
    assert ligne["adresse_ip"] and ligne["survenu_le"]


def test_l_historique_est_borne_au_perimetre_du_lecteur(connecter):
    assert renommer(connecter("gestion")).status_code == 200
    assert connecter("resp.sante").get(f"/api/projets/{P_SANTE}/historique").status_code == 200
    assert connecter("resp.eau").get(f"/api/projets/{P_SANTE}/historique").status_code == 404  # autre ministère
    assert connecter("gestion.b").get(f"/api/projets/{P_SANTE}/historique").status_code == 404  # autre organisation
    assert Client().get(f"/api/projets/{P_SANTE}/historique").status_code == 401


def test_un_jalon_du_projet_entre_dans_son_historique(connecter):
    sante = connecter("resp.sante")
    r = sante.post(f"/api/projets/{P_SANTE}/jalons",
                   {"id": str(uuid.uuid4()), "intitule": "Signature de la convention", "etape": "financement",
                    "date_prevue": PLUS_TARD}, format="json")
    assert r.status_code == 201, r.data
    lignes = sante.get(f"/api/projets/{P_SANTE}/historique").data["lignes"]
    assert any(x["table_nom"] == "jalon" and x["action"] == "INSERT" for x in lignes)


def test_l_historique_d_une_tache_suit_ses_echanges(connecter):
    sante = connecter("focal.sante")
    r = sante.post("/api/taches", {"id": str(uuid.uuid4()), "projet_id": P_SANTE,
                                   "intitule": "Réception des équipements", "piece_attendue": "PV signé",
                                   "responsable": "Chef", "echeance": PLUS_TARD}, format="json")
    assert r.status_code == 201, r.data
    tache = r.data["id"]
    r = sante.post(f"/api/taches/{tache}/evenements",
                   {"id": str(uuid.uuid4()), "genre": "echange", "chez": "ministere", "note": "Dossier transmis"},
                   format="json")
    assert r.status_code == 201, r.data
    r = sante.get(f"/api/taches/{tache}/historique")
    assert r.status_code == 200
    tables = [x["table_nom"] for x in r.data["lignes"]]
    assert "tache" in tables and "tache_evenement" in tables
    assert any(x["table_nom"] == "tache_evenement" and x["action"] == "INSERT" for x in r.data["lignes"])
    assert connecter("resp.eau").get(f"/api/taches/{tache}/historique").status_code == 404


def test_l_historique_se_suit_par_curseur(connecter):
    gestion = connecter("gestion")
    assert renommer(gestion, nom="Premier nom").status_code == 200
    assert renommer(gestion, nom="Second nom").status_code == 200
    page = gestion.get(f"/api/projets/{P_SANTE}/historique?limite=1").data
    assert len(page["lignes"]) == 1 and page["suite"] is True
    suite = gestion.get(f"/api/projets/{P_SANTE}/historique?limite=1&avant={page['lignes'][0]['id']}").data
    assert suite["lignes"][0]["id"] < page["lignes"][0]["id"]
    assert gestion.get(f"/api/projets/{P_SANTE}/historique?avant=abc").status_code == 422


def test_chaque_ecriture_d_audit_retient_sa_session(connecter):
    assert renommer(connecter("gestion"), nom="Renommé une fois").status_code == 200
    sql("RESET ROLE")
    lignes = sql("SELECT session_id FROM journal_audit WHERE table_nom = 'projet' AND apres->>'intitule' = %s",
                 ["Renommé une fois"])
    sql("SET LOCAL ROLE ugp_app")
    assert lignes and all(session for (session,) in lignes)

def test_le_journal_des_connexions_dit_qui_quand_d_ou(admin, connecter):  # noqa: F811
    gestion = connecter("gestion")
    assert gestion.get("/api/moi").status_code == 200
    lignes = connecter(admin).get("/api/connexions").data["lignes"]
    ligne = next(x for x in lignes if x["acteur"] == "Gestion")
    assert (ligne["resultat"], ligne["adresse_ip"]) == ("reussie", "127.0.0.1")
    assert ligne["duree_secondes"] >= 0 and ligne["nb_requetes"] >= 0 and ligne["debut"]


def test_le_journal_des_connexions_est_reserve_a_la_centrale(connecter):
    assert connecter("gestion").get("/api/connexions").status_code == 403
    assert connecter("resp.sante").get("/api/connexions").status_code == 403
    assert Client().get("/api/connexions").status_code == 401


def test_une_tentative_refusee_est_notee_sans_le_courriel(admin, connecter):  # noqa: F811
    refus = Client().post("/api/connexion", {"courriel": "focal.sante@test.dj", "mot_de_passe": "mauvais"},
                          format="json")
    assert refus.status_code == 401
    lignes = connecter(admin).get("/api/connexions").data["lignes"]
    ligne = next(x for x in lignes if x["resultat"] == "refusee")
    assert (ligne["motif"], ligne["acteur"], ligne["duree_secondes"]) == ("IDENTIFIANTS_INVALIDES", "Focal Santé", 0)
    # le courriel saisi ne s'écrit jamais en clair : son empreinte seulement
    sql("RESET ROLE")
    empreintes = sql("SELECT courriel_empreinte FROM session_utilisateur WHERE resultat = 'refusee'")
    sql("SET LOCAL ROLE ugp_app")
    assert empreintes and all(len(e) == 64 and "@" not in e for (e,) in empreintes)


def test_la_deconnexion_ferme_la_session(admin, connecter):  # noqa: F811
    gestion = connecter("gestion")
    assert gestion.post("/api/deconnexion").status_code == 204
    lignes = connecter(admin).get("/api/connexions").data["lignes"]
    fermee = next(x for x in lignes if x["acteur"] == "Gestion" and x["fin"])
    assert fermee["ferme_par"] == "deconnexion"


def test_une_lecture_sensible_s_ecrit_dans_la_chaine(admin, connecter):  # noqa: F811
    c = connecter(admin)
    assert c.get("/api/audit/integrite").data["intacte"] is True
    assert c.get("/api/exports/projets.xlsx").status_code == 200
    assert c.get("/api/audit/integrite").data["intacte"] is True  # la chaîne tient, session comprise
    ligne = c.get("/api/audit?table=export").data["lignes"][0]
    assert (ligne["action"], ligne["acteur"]) == ("SELECT", "Admin")
    assert ligne["objet"].startswith("Export")


def test_la_trace_detaille_s_allume_a_la_demande(admin, connecter, settings):  # noqa: F811
    settings.TRACE_DETAILLEE = True
    gestion = connecter("gestion")
    assert gestion.get("/api/moi").status_code == 200
    c = connecter(admin)
    session = next(x for x in c.get("/api/connexions").data["lignes"] if x["acteur"] == "Gestion")
    r = c.get(f"/api/connexions/{session['id']}/requetes")
    assert r.status_code == 200 and r.data["total"] >= 1
    assert any(x["chemin"] == "/api/moi" for x in r.data["lignes"])


def test_un_refus_depuis_un_navigateur_deja_connecte_est_notee(admin, connecter):  # noqa: F811
    """La requête rejetée est annulée en base ; la trace du refus, elle, doit survivre."""
    c = connecter(admin)
    r = c.post("/api/connexion", {"courriel": "gestion@test.dj", "mot_de_passe": "mauvais"}, format="json")
    assert r.status_code == 401
    sql("RESET ROLE")
    motifs = sql("SELECT motif FROM session_utilisateur WHERE resultat = 'refusee'")
    sql("SET LOCAL ROLE ugp_app")
    assert ("IDENTIFIANTS_INVALIDES",) in motifs

