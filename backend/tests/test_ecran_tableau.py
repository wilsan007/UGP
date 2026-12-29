"""Ce que le tableau de bord met dans « À faire » : ce qui attend ce compte, et rien d'autre."""
from .test_lot6 import AN, P_SANTE, ptba_approuve
from .test_lot8 import rapport_cree


def a_faire(client):
    return client.get("/api/tableau-de-bord").data["a_faire"]


def cles(lignes):
    return [(str(x["projet_id"]), x["annee"], x["trimestre"], x["statut"]) for x in lignes]


def test_une_saisie_attend_le_ministere_pas_la_centrale(connecter):
    sante, gestion, eau = connecter("resp.sante"), connecter("gestion"), connecter("resp.eau")
    assert a_faire(sante)["mises_a_jour"] == []  # le projet commence aujourd'hui : rien n'est encore dû
    r = gestion.patch(f"/api/projets/{P_SANTE}", {"date_debut": f"{AN - 2}-01-01"}, format="json")
    assert r.status_code == 200
    attendues = a_faire(sante)["mises_a_jour"]
    assert [x[0] for x in cles(attendues)] == [P_SANTE] and attendues[0]["statut"] is None
    assert P_SANTE not in [x[0] for x in cles(a_faire(gestion)["mises_a_jour"])]
    assert P_SANTE not in [x[0] for x in cles(a_faire(eau)["mises_a_jour"])]


def test_un_brouillon_se_termine_un_envoi_se_valide_par_un_autre(connecter):
    sante, gestion = connecter("resp.sante"), connecter("gestion")
    rapport = rapport_cree(sante, P_SANTE, AN - 1, 1).data["id"]
    assert (P_SANTE, AN - 1, 1, "brouillon") in cles(a_faire(sante)["mises_a_jour"])
    assert a_faire(gestion)["rapports_a_valider"] == []
    sante.post(f"/api/rapports/{rapport}/soumission", {}, format="json")
    assert (P_SANTE, AN - 1, 1, "brouillon") not in cles(a_faire(sante)["mises_a_jour"])
    assert [str(x["id"]) for x in a_faire(gestion)["rapports_a_valider"]] == [rapport]
    assert a_faire(sante)["rapports_a_valider"] == []
    gestion.post(f"/api/rapports/{rapport}/decision", {"statut": "rejete", "motif": "Revoir"}, format="json")
    assert (P_SANTE, AN - 1, 1, "rejete") in cles(a_faire(sante)["mises_a_jour"])


def test_un_ptba_rejete_revient_a_son_ministere(connecter):
    sante, decideur = connecter("resp.sante"), connecter("decideur")
    plan = ptba_approuve(sante, decideur)
    assert a_faire(sante)["ptba_a_finir"] == []
    revision = sante.post(f"/api/ptba/{plan}/revision", {}, format="json").data["id"]
    assert [(str(x["id"]), x["statut"]) for x in a_faire(sante)["ptba_a_finir"]] == [(revision, "brouillon")]
    sante.post(f"/api/ptba/{revision}/soumission", {}, format="json")
    assert [str(x["id"]) for x in a_faire(decideur)["ptba_a_approuver"]] == [revision]
    assert a_faire(sante)["ptba_a_finir"] == []
