"""Lot 14 ter — une table par famille de documents, chacune avec ses droits, prouvés en base et par l'API."""
import uuid

import pytest
from django.db import DatabaseError, connection, transaction
from psycopg import sql

from ugp.models import Document

from .test_lot5 import DON_A, ENTITE_EAU, ENTITE_SANTE, ORG_A, P_SANTE, dossier, en_proprietaire, ouvrir, televerser  # noqa: F401

FAMILLES = {"convention", "bailleur", "partenariat", "ptba", "decaissement", "tdr", "dao", "projet", "portefeuille"}
DU_DON = {"convention": "convention", "avenant": "convention", "correspondance": "bailleur", "rapport": "bailleur"}
DU_PROJET = {"convention_partenaire": "partenariat", "ptba": "ptba", "facture": "decaissement",
             "pv_reception": "decaissement", "tdr": "tdr", "dao": "dao", "preuve": "projet", "autre": "projet"}


def sur_projet(client, genre):
    return televerser(client, type=genre, don_id=None, projet_id=P_SANTE)


def lignes(client, **parametres):
    return client.get("/api/documents", parametres).data["lignes"]


def compter(table):
    with connection.cursor() as c:
        c.execute(sql.SQL("SELECT count(*) FROM {}").format(sql.Identifier(table)))
        return c.fetchone()[0]


def test_chaque_type_se_range_dans_la_table_de_sa_famille(dossier, connecter):  # noqa: F811
    gestion, resp = connecter("gestion"), connecter("resp.sante")
    for genre, famille in DU_DON.items():
        assert televerser(gestion, type=genre).data["famille"] == famille
    for genre, famille in DU_PROJET.items():
        r = sur_projet(resp, genre)
        assert (r.status_code, r.data["famille"]) == (201, famille)
        ouvrir("resp.sante@test.dj")
        with connection.cursor() as c:
            c.execute(sql.SQL("SELECT projet_id::text, entite_id::text FROM {} WHERE id=%s")
                      .format(sql.Identifier(f"document_{famille}")),
                      [r.data["id"]])
            assert c.fetchone() == (P_SANTE, ENTITE_SANTE)


def test_les_neuf_tables_ont_leur_rls_et_ne_se_modifient_pas():
    with connection.cursor() as c:
        c.execute("""SELECT relname FROM pg_class WHERE relname LIKE 'document\\_%%' AND relkind='r'
                     AND relrowsecurity AND relforcerowsecurity""")
        assert {nom for nom, in c.fetchall()} == {f"document_{f}" for f in FAMILLES}
        for famille in FAMILLES:
            for droit in ("UPDATE", "DELETE"):
                c.execute("SELECT has_table_privilege('ugp_app', %s, %s)", [f"ugp.document_{famille}", droit])
                assert c.fetchone() == (False,)


def test_sans_contexte_ou_d_un_autre_ministere_aucune_table_ne_montre_rien(dossier, connecter):  # noqa: F811
    gestion, resp = connecter("gestion"), connecter("resp.sante")
    televerser(gestion)
    televerser(gestion, type="correspondance")
    assert televerser(gestion, type="portefeuille", don_id=None).status_code == 201
    for genre in DU_PROJET:
        assert sur_projet(resp, genre).status_code == 201
    tables = ["document", *(f"document_{f}" for f in FAMILLES)]
    for courriel in (None, "resp.eau@test.dj", "gestion.b@test.dj"):
        with connection.cursor() as c:
            c.execute("SELECT set_config('app.org_id','',true), set_config('app.entite_id','',true)")
        if courriel:
            ouvrir(courriel)
        assert [compter(t) for t in tables] == [0] * 10, courriel
    ouvrir("gestion@test.dj")
    assert all(compter(t) for t in tables)


def test_tdr_et_dao_sont_caches_au_compte_de_lecture(dossier, connecter):  # noqa: F811
    resp, lecteur = connecter("resp.sante"), connecter("lecteur.sante")
    deposes = {genre: sur_projet(resp, genre).data["id"] for genre in ("tdr", "dao", "ptba")}
    assert {d["famille"] for d in lignes(lecteur, projet=P_SANTE)} == {"ptba"}
    for genre, attendu in (("tdr", 404), ("dao", 404), ("ptba", 200)):
        assert lecteur.get(f"/api/documents/{deposes[genre]}").status_code == attendu
    assert {d["famille"] for d in lignes(connecter("decideur"), projet=P_SANTE)} == {"tdr", "dao", "ptba"}


def test_un_point_focal_ne_depose_pas_de_convention_de_partenariat(dossier, connecter):  # noqa: F811
    focal = connecter("focal.sante")
    r = sur_projet(focal, "convention_partenaire")
    assert (r.status_code, r.data["code"]) == (403, "ACCES_REFUSE")
    assert list(dossier.iterdir()) == []  # aucun fichier orphelin
    assert sur_projet(focal, "tdr").status_code == 201
    assert sur_projet(connecter("lecteur.sante"), "tdr").status_code == 403


@pytest.mark.parametrize("courriel,genre", [("decideur", "convention"), ("focal.sante", "convention_partenaire")])
def test_la_base_refuse_meme_sans_l_api(courriel, genre):
    ouvrir(f"{courriel}@test.dj")
    projet = genre == "convention_partenaire"
    with connection.cursor() as c:
        c.execute("SELECT app_user()")
        moi = c.fetchone()[0]
    with pytest.raises(DatabaseError, match="document_"), transaction.atomic():
        Document.objects.create(
            org_id=ORG_A, type=genre, nom="x.pdf", mime="application/pdf", taille=1, sha256="0" * 64, depose_par=moi,
            **({"projet_id": P_SANTE, "entite_id": ENTITE_SANTE} if projet else {"don_id": DON_A}))


def test_une_piece_ne_se_range_pas_dans_une_autre_table(dossier, connecter):  # noqa: F811
    piece = sur_projet(connecter("resp.sante"), "dao").data["id"]
    ouvrir("resp.sante@test.dj")
    with pytest.raises(DatabaseError, match="INTROUVABLE"), transaction.atomic(), connection.cursor() as c:
        c.execute("INSERT INTO document_projet (id) VALUES (%s)", [piece])


def test_un_tdr_se_joint_a_un_projet(dossier, connecter):  # noqa: F811
    r = televerser(connecter("gestion"), type="tdr")
    assert (r.status_code, r.data["champ"]) == (422, "type")


def test_les_pieces_suivent_le_projet_qui_change_de_ministere(dossier, connecter):  # noqa: F811
    sante = connecter("resp.sante")
    for genre in DU_PROJET:
        sur_projet(sante, genre)
    en_proprietaire("UPDATE projet SET entite_id=%s WHERE id=%s", [ENTITE_EAU, P_SANTE])
    assert lignes(sante, projet=P_SANTE) == []
    assert len(lignes(connecter("resp.eau"), projet=P_SANTE)) == len(DU_PROJET)


def test_le_dossier_d_un_projet_reunit_ses_pieces_et_celles_de_ses_dons(dossier, connecter):  # noqa: F811
    televerser(connecter("gestion"))
    resp = connecter("resp.sante")
    sur_projet(resp, "dao")
    assert [d["famille"] for d in lignes(resp, projet=P_SANTE)] == ["dao"]
    assert {d["famille"] for d in lignes(resp, dossier_projet=P_SANTE)} == {"convention", "dao"}
    filtre = {"dossier_projet": P_SANTE, "filtre.famille": "convention"}
    assert [d["type"] for d in lignes(resp, **filtre)] == ["convention"]
    assert resp.get("/api/documents", filtre | {"filtre.famille": "secret"}).status_code == 422
    assert lignes(connecter("resp.eau"), dossier_projet=P_SANTE) == []
    projet = next(p for p in resp.get("/api/tableau-de-bord").data["projets"] if str(p["id"]) == P_SANTE)
    assert projet["documents"] == 2


def test_l_identifiant_reste_unique(dossier, connecter):  # noqa: F811
    cle, gestion = str(uuid.uuid4()), connecter("gestion")
    assert televerser(gestion, id=cle).status_code == 201
    assert televerser(gestion, id=cle, type="correspondance").status_code == 409
