"""La liste des projets ne calcule que les lignes montrées, sans changer ni l'ordre ni les chiffres."""
import pytest
from django.contrib.sessions.backends.base import UpdateError
from django.db import connection
from django.test.utils import CaptureQueriesContext

from ugp.models import ProjetVue
from ugp.sessions import SessionStore
from ugp.vues.projets import TRIS


@pytest.mark.parametrize("tri", TRIS)
def test_projets_meme_ordre_que_la_vue(connecter, tri):
    gestion = connecter("gestion")
    with CaptureQueriesContext(connection) as requetes:
        lu = gestion.get("/api/projets", {"tri": tri}).json()
    ordre = TRIS[tri]
    attendus = list(ProjetVue.objects.order_by(*([ordre] if isinstance(ordre, str) else ordre), "pk"))
    assert attendus, "sans projet, ce test ne prouverait rien"
    assert [x["id"] for x in lu["lignes"]] == [str(p.id) for p in attendus][:50]
    assert lu["total"] == len(attendus)
    assert [x["taux_physique"] for x in lu["lignes"]] == [
        None if p.taux_physique is None else str(p.taux_physique) for p in attendus][:50]
    assert not [q for q in requetes.captured_queries if "COUNT(*)" in q["sql"] and '"v_projet"' in q["sql"]]


def test_la_base_ne_compile_pas_les_requetes(db):
    with connection.cursor() as c:
        c.execute("SHOW jit")
        assert c.fetchone()[0] == "off"


def test_une_session_se_prolonge_en_un_trajet_et_ne_renait_pas(db):
    session = SessionStore()
    session["cle"] = "valeur"
    session.save()
    session["cle"] = "autre"
    with CaptureQueriesContext(connection) as requetes:
        session.save()
    assert len(requetes) == 1
    assert SessionStore(session.session_key)["cle"] == "autre"
    SessionStore(session.session_key).delete()  # une déconnexion, dans un autre onglet
    with pytest.raises(UpdateError):
        session.save()
    assert not SessionStore().exists(session.session_key)


def test_les_pieces_d_un_projet_se_lisent_par_un_index(db):
    with connection.cursor() as c:
        c.execute("SELECT indexname FROM pg_indexes WHERE schemaname = 'ugp' AND tablename = 'document'")
        noms = {nom for nom, in c.fetchall()}
    assert {"ix_document_projet", "ix_document_don", "ix_document_dossier"} <= noms
