"""Écarts relevés par la recette du §13 (RECETTE.md) : audit, compteur de connexions, exports."""
import json
import re
import uuid
from io import BytesIO
from pathlib import Path

from django.db import connection
from openpyxl import load_workbook

from tests.conftest import MDP, Client
from tests.test_lot2 import admin  # noqa: F401
from ugp.vues import exports

ECRAN_AUDIT = Path(__file__).resolve().parents[2] / "frontend/src/ecrans/administration/Audit.tsx"


def test_le_filtre_d_audit_ne_propose_que_des_tables_journalisees_et_toutes():
    with connection.cursor() as c:
        c.execute("""SELECT DISTINCT r.relname FROM pg_trigger t JOIN pg_proc p ON p.oid = t.tgfoid
                     JOIN pg_class r ON r.oid = t.tgrelid WHERE NOT t.tgisinternal AND p.proname = 'auditer'
                     AND r.relnamespace = 'ugp'::regnamespace""")
        journalisees = {nom for (nom,) in c.fetchall()}
    liste = re.search(r"const TABLES = \[(.*?)\]", ECRAN_AUDIT.read_text(), re.S).group(1)
    assert set(re.findall(r'"(\w+)"', liste)) == journalisees


def test_l_administrateur_debloque_un_compte(admin, connecter):  # noqa: F811
    c, corps = Client(), {"courriel": "Focal.Sante@test.dj ", "mot_de_passe": MDP}
    assert [c.post("/api/connexion", corps, format="json").status_code for _ in range(9)] == [204] * 8 + [429]
    administrateur = connecter(admin)
    lignes = administrateur.get("/api/utilisateurs?q=focal.sante").data["lignes"]
    cible = next(u for u in lignes if u["courriel"] == "focal.sante@test.dj")["id"]
    assert administrateur.post(f"/api/utilisateurs/{cible}/deblocage", {}, format="json").status_code == 204
    assert Client().post("/api/connexion", corps, format="json").status_code == 204
    assert administrateur.post(f"/api/utilisateurs/{uuid.uuid4()}/deblocage", {}, format="json").status_code == 404
    for autre in ("gestion", "decideur", "focal.sante"):
        assert connecter(autre).post(f"/api/utilisateurs/{cible}/deblocage", {}, format="json").status_code == 403


def feuille(reponse):
    return [list(ligne) for ligne in load_workbook(BytesIO(reponse.content)).active.iter_rows(values_only=True)]


def test_les_exports_disent_la_devise_et_les_mots_de_l_ecran(connecter):
    gestion = connecter("gestion")
    projets = feuille(gestion.get("/api/exports/projets.xlsx"))
    assert projets[0][4:6] == ["Alloué (DJF)", "Payé (DJF)"]
    assert projets[1][2] in exports.ETAPES.values() and projets[1][3] == "Actif"
    assert feuille(gestion.get("/api/exports/dons.xlsx"))[1][-1] == "Actif"


def test_les_libelles_des_exports_sont_ceux_de_l_interface():
    textes = json.loads((ECRAN_AUDIT.parents[2] / "i18n/fr.json").read_text())
    for prefixe, libelles in (("don.etat.", exports.ETATS), ("decaissement.etat_", exports.ETATS_DEC),
                              ("projet.etape_", exports.ETAPES)):
        assert {code: textes[prefixe + code] for code in libelles} == libelles
    assert {c: textes[f"projet.etat.{c}"] for c in ("actif", "suspendu", "clos", "annule")} == {
        c: exports.ETATS[c] for c in ("actif", "suspendu", "clos", "annule")}
