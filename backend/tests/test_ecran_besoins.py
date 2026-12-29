"""Le détail d'un domaine : ses besoins et ses projets, et eux seuls."""
import uuid

DOMAINE = "00000000-0000-0000-0000-0000000000dd"


def test_le_detail_d_un_domaine_ne_montre_que_les_siens(connecter):
    gestion = connecter("gestion")
    autre = str(uuid.uuid4())
    assert gestion.post("/api/domaines", {"id": autre, "code": "EDU", "nom": "Éducation"},
                        format="json").status_code == 201
    assert gestion.get(f"/api/besoins?domaine={DOMAINE}").data["total"] >= 1
    assert gestion.get(f"/api/besoins?domaine={autre}").data["total"] == 0
    assert gestion.get(f"/api/projets?domaine={DOMAINE}").data["total"] >= 1
    assert gestion.get(f"/api/projets?domaine={autre}").data["total"] == 0


def test_un_domaine_mal_ecrit_est_refuse(connecter):
    gestion = connecter("gestion")
    assert gestion.get("/api/besoins?domaine=abc").status_code == 422
    assert gestion.get("/api/projets?domaine=abc").status_code == 422
