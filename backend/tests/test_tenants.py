"""Étanchéité entre organisations (migration 0018) : chaque table, chaque clé, chaque compte."""
import io
import uuid
from decimal import Decimal

import pytest
from django.conf import settings as reglages
from django.core.management import CommandError, call_command
from django.db import DatabaseError, connection, transaction
from django_otp.plugins.otp_static.models import StaticDevice, StaticToken
from django_otp.plugins.otp_totp.models import TOTPDevice
from openpyxl import Workbook

from tests.conftest import fermer_contexte
from ugp.contexte import ouvrir
from ugp.models import Document, Donateur, Organisation, PortefeuilleConvention, Utilisateur
from ugp.portefeuille import Illisible, lire

ORG_A, ORG_B = (f"00000000-0000-0000-0000-00000000000{n}" for n in (1, 2))
DON_A = "00000000-0000-0000-0000-0000000000d1"
ENTETES = ["Convention", "Bailleur", "Montant Alloué", "Type", "TIR 2024", "DECAN 2025"]
LIGNES = [["Don eau", "BAD", 5_000_000, "Don", 1_000_000.5, 0], ["Prêt eau", "FADES", 9_000_000, "Prêt", 0, 0],
          ["Eau", None, 14_000_000, None, 1_000_000.5, 0],
          ["Route", "BM", 240, "Don", 0, 100], ["Transport", None, 240, None, 0, 100],
          [None] * 6, ["TOTAL GENERAL", None, 14_000_240, None, 1_000_000.5, 100]]


def sql(texte, *parametres):
    with connection.cursor() as c:
        c.execute(texte, parametres)
        return c.fetchall() if c.description else None


def classeur(lignes=LIGNES, entetes=ENTETES):
    wb, flux = Workbook(), io.BytesIO()
    for rang in [entetes, *lignes]:
        wb.active.append(rang)
    wb.save(flux)
    return flux.getvalue()


@pytest.fixture
def contexte():
    def _(nom):
        fermer_contexte()
        u = Utilisateur.objects.get(courriel=f"{nom}@test.dj")
        assert ouvrir(u.pk)
        return u

    return _


@pytest.fixture
def charger(tmp_path, settings):
    settings.DOSSIER_FICHIERS = tmp_path / "fichiers"

    def _(qui, contenu=None, *pieces, nom="pip.xlsx"):
        chemin = tmp_path / nom
        chemin.write_bytes(contenu or classeur())
        fermer_contexte()
        sortie = io.StringIO()
        call_command("charger_portefeuille", gestionnaire=f"{qui}@test.dj", classeur=chemin, piece=list(pieces),
                     stdout=sortie)
        return sortie.getvalue()

    return _


def tables_d_organisation():
    return [t for t, in sql("""SELECT c.table_name FROM information_schema.columns c
        JOIN information_schema.tables x USING (table_schema, table_name)
        WHERE c.table_schema='ugp' AND c.column_name='org_id' AND x.table_type='BASE TABLE'""")]


def test_toute_table_d_organisation_est_sous_rls_forcee():
    """Une table ajoutée demain sans RLS fait échouer ce test."""
    assert sql("""SELECT c.relname FROM pg_class c JOIN pg_attribute a ON a.attrelid=c.oid AND a.attname='org_id'
        WHERE c.relnamespace='ugp'::regnamespace AND c.relkind='r'
          AND NOT (c.relrowsecurity AND c.relforcerowsecurity)""") == []
    assert sql("""SELECT relname FROM pg_class WHERE relnamespace='ugp'::regnamespace AND relkind='v'
        AND NOT ('security_invoker=true' = ANY(COALESCE(reloptions,'{}')))""") == []
    assert sql("SELECT rolbypassrls OR rolsuper FROM pg_roles WHERE rolname=current_user") == [(False,)]


def test_aucune_cle_ne_sort_de_l_organisation():
    """Une clé vers l'`id` d'une table à `org_id` doit être bornée à l'organisation (le contrôle ignore la RLS)."""
    assert sql("""SELECT k.conrelid::regclass::text, k.conname FROM pg_constraint k
        JOIN pg_attribute o ON o.attrelid=k.conrelid AND o.attname='org_id'
        JOIN pg_attribute m ON m.attrelid=k.confrelid AND m.attname='org_id'
        JOIN pg_attribute i ON i.attrelid=k.confrelid AND i.attname='id'
        WHERE k.contype='f' AND k.connamespace='ugp'::regnamespace AND i.attnum=ANY(k.confkey)
          AND NOT o.attnum=ANY(k.conkey)
          AND NOT EXISTS (SELECT 1 FROM pg_constraint b WHERE b.contype='f' AND b.conrelid=k.conrelid
            AND b.confrelid=k.confrelid AND o.attnum=ANY(b.conkey) AND m.attnum=ANY(b.confkey)
            AND k.conkey[array_position(k.confkey,i.attnum)]=ANY(b.conkey))""") == []


def test_dans_un_contexte_aucune_ligne_d_une_autre_organisation(contexte, charger):
    charger("gestion")
    charger("gestion.b")
    for qui, org in (("gestion", ORG_A), ("gestion.b", ORG_B)):
        contexte(qui)
        for table in tables_d_organisation():
            with connection.cursor() as c:
                from psycopg import sql as compose
                c.execute(compose.SQL("SELECT count(*) FROM {} WHERE org_id <> %s").format(
                    compose.Identifier(table)), [org])
                assert c.fetchone()[0] == 0, (qui, table)
        assert [str(o.id) for o in Organisation.objects.all()] == [org]


def test_sans_contexte_aucune_donnee_metier(charger):
    charger("gestion.b")
    fermer_contexte()
    for table in set(tables_d_organisation()) - {"utilisateur"}:  # le compte se lit pour vérifier le mot de passe
        with connection.cursor() as c:
            from psycopg import sql as compose
            c.execute(compose.SQL("SELECT count(*) FROM {}").format(compose.Identifier(table)))
            assert c.fetchone()[0] == 0, table


def test_les_secrets_des_comptes_ne_traversent_pas(contexte):
    fermer_contexte()
    a = Utilisateur.objects.get(courriel="gestion@test.dj")
    TOTPDevice.objects.create(user=a, name="t", confirmed=True)
    StaticToken.objects.create(device=StaticDevice.objects.create(user=a, name="s"), token="secours-a")
    contexte("gestion")
    assert (TOTPDevice.objects.count(), StaticToken.objects.count()) == (1, 1)
    contexte("gestion.b")
    assert not Utilisateur.objects.filter(courriel="gestion@test.dj").exists()
    assert (TOTPDevice.objects.count(), StaticDevice.objects.count(), StaticToken.objects.count()) == (0, 0, 0)
    assert Utilisateur.objects.filter(pk=a.pk).update(password="!") == 0


def test_ecrire_dans_une_autre_organisation_est_refuse(contexte):
    contexte("gestion.b")
    with pytest.raises(DatabaseError), transaction.atomic():
        Donateur(org_id=ORG_A, code="X", nom="X", type="autre").save(force_insert=True)
    assert Donateur.objects.filter(org_id=ORG_A).update(nom="volé") == 0


def test_une_cle_vers_une_autre_organisation_est_refusee(contexte):
    b = contexte("gestion.b")
    with pytest.raises(DatabaseError), transaction.atomic():
        Document(org_id=b.org_id, don_id=DON_A, type="convention", nom="x", mime="application/pdf", taille=1,
                 sha256="0" * 64, depose_par=b.pk).save(force_insert=True)
    etranger = sql("SELECT '00000000-0000-0000-0000-0000000000d0'::uuid")[0][0]  # le donateur de A
    with pytest.raises(DatabaseError), transaction.atomic():
        sql("""INSERT INTO don(org_id,code,intitule,donateur_id,devise,montant_initial,date_debut,date_fin,cree_par)
               VALUES (%s,'D','D',%s,'USD',1,'2027-01-01','2028-01-01',%s)""", b.org_id, etranger, b.pk)


def test_le_site_ne_cree_ni_ne_suspend_une_organisation(contexte):
    contexte("gestion")
    for ordre in ("INSERT INTO organisation(nom,devise_reference) VALUES ('X','DJF')",
                  "UPDATE organisation SET actif=false", "DELETE FROM django_migrations",
                  "DELETE FROM portefeuille_convention"):
        with pytest.raises(DatabaseError), transaction.atomic():
            sql(ordre)
    for commande, options in (("creer_organisation", {"nom": "X", "admin": "x@test.dj"}),
                              ("suspendre_organisation", {"id": ORG_A})):
        ancien, reglages.PROPRIETAIRE = reglages.PROPRIETAIRE, False
        try:
            with pytest.raises(CommandError):
                call_command(commande, *([options["id"]] if "id" in options else []),
                             **{k: v for k, v in options.items() if k != "id"})
        finally:
            reglages.PROPRIETAIRE = ancien


def test_creer_puis_suspendre_une_organisation(connecter):
    """Le nouveau tenant est complet et vide ; suspendu, ses comptes ne lisent plus rien, les autres continuent."""
    sql("RESET ROLE")
    sortie = io.StringIO()
    call_command("creer_organisation", nom="Tenant C", admin="admin.c@test.dj", gestionnaire="gestion.c@test.dj",
                 stdout=sortie)
    assert "gestion.c@test.dj : " in sortie.getvalue()
    for doublon in ({"nom": "Tenant C", "admin": "z@test.dj"}, {"nom": "Tenant D", "admin": "gestion@test.dj"}):
        with pytest.raises(CommandError):
            call_command("creer_organisation", **doublon)
    compte = Utilisateur.objects.get(courriel="gestion.c@test.dj")
    assert compte.doit_changer_mdp
    compte.set_password("un-mot-de-passe-de-test")
    compte.doit_changer_mdp = False
    compte.save()
    sql("SET LOCAL ROLE ugp_app")
    c = connecter("gestion.c")
    assert c.get("/api/moi").data["organisation"] == "Tenant C"
    assert c.get("/api/dons").data["total"] == 0
    assert c.get(f"/api/dons/{DON_A}").status_code == 404
    sql("RESET ROLE")
    call_command("suspendre_organisation", str(compte.org_id), stdout=io.StringIO())
    sql("SET LOCAL ROLE ugp_app")
    assert c.get("/api/dons").status_code in (401, 403)
    assert connecter("gestion").get("/api/dons").status_code == 200
    sql("RESET ROLE")
    call_command("suspendre_organisation", str(compte.org_id), rouvrir=True, stdout=io.StringIO())
    sql("SET LOCAL ROLE ugp_app")
    assert c.get("/api/dons").status_code == 200


def test_le_portefeuille_se_lit_dans_son_organisation_seulement(connecter, charger):
    """Plusieurs bailleurs dans un tenant ; l'autre tenant ne voit ni les lignes ni le fichier."""
    sortie = charger("gestion.b")
    assert "ligne 5 : Montant invraisemblable" in sortie
    b = connecter("gestion.b")
    r = b.get("/api/portefeuille").data
    # les dons seulement : le prêt du fichier n'est ni listé ni compté
    assert [(d["intitule"], d["accorde"], d["depense"], d["reste"]) for d in r["dons"]] == [
        ("Don eau", "5000000.00", "1000000.50", "3999999.50"), ("Route", "240.00", "0.00", "240.00")]
    assert r["total"] == {"nombre": 2, "accorde": "5000240.00", "depense": "1000000.50", "prevu": "100.00",
                          "reste": "4000239.50", "sans_decaissement": 1, "montant_sans_decaissement": "240.00"}
    assert len(r["par_donateur"]) == len(r["par_domaine"]) == 2
    assert r["annees"] == {"depense": [2024], "prevu": [2025]}
    fichier = f"/api/documents/{r['source']}"
    assert b.get(fichier).status_code == 200
    a = connecter("gestion")
    assert a.get(fichier).status_code == 404
    assert a.get("/api/portefeuille").data["total"]["nombre"] == 0
    assert connecter("resp.sante").get("/api/portefeuille").status_code == 403


def test_le_tableau_de_bord_compte_les_dons_du_pip_comme_les_autres(connecter, charger):
    """Mêmes cases pour tous les tenants ; ce que le fichier ne dit pas est dit inconnu. L'autre tenant ne bouge pas."""
    a = connecter("gestion")
    avant = a.get("/api/tableau-de-bord").data
    charger("gestion.b")
    b = connecter("gestion.b")
    for depuis, depense in (({}, "1000000.50"), ({"depuis": "2024"}, "1000000.50"), ({"depuis": "2025"}, "0")):
        r = b.get("/api/tableau-de-bord", depuis).data
        total = r["total_converti"]
        assert Decimal(total["accorde"]) == Decimal("5000240") and Decimal(total["depense"]) == Decimal(depense)
        assert r["non_renseignes"] == ["recu", "engage"] and r["periode"]["premiere_annee"] == 2024
        assert sum(Decimal(x["montant"]) for x in r["repartitions"]["donateurs"]) == Decimal("5000240")
    apres = a.get("/api/tableau-de-bord").data
    assert apres["chiffres"] == avant["chiffres"] and apres["non_renseignes"] == []


def test_ce_que_le_pip_ne_dit_pas_se_saisit_a_part(connecter, charger):
    """Dates, UGP, agence et cumul : saisis par la centrale du tenant, refusés s'ils contredisent le fichier."""
    charger("gestion.b")
    b = connecter("gestion.b")
    don = next(d for d in b.get("/api/portefeuille").data["dons"] if d["intitule"] == "Don eau")
    assert (don["date_debut"], don["ugp"], don["decaisse_cumule"]) == (None, "", None)
    url = f"/api/portefeuille/{don['id']}"
    corps = {"date_debut": "2022-01-01", "date_fin": "2027-12-31", "ugp": "UGP Eau", "agence_execution": "ONEAD",
             "decaisse_cumule": "3000000"}
    assert b.patch(url, corps, format="json").status_code == 200
    for faux, attendu in (({"date_fin": "2021-01-01"}, "SAISIE_INVALIDE"),
                          ({"decaisse_cumule": "5000001"}, "CUMUL_DEPASSE_ACCORDE"),
                          ({"decaisse_cumule": "999999"}, "CUMUL_SOUS_LE_CONNU")):
        r = b.patch(url, faux, format="json")
        assert (r.status_code, r.data["code"]) == (422, attendu)
    r = b.get("/api/portefeuille").data
    lu = next(d for d in r["dons"] if d["id"] == don["id"])
    assert {cle: str(lu[cle]) for cle in corps} == corps | {"decaisse_cumule": "3000000.00"}
    assert lu["reste"] == "2000000.00" and r["total"]["reste"] == "2000240.00"
    # le cumul n'a pas d'année : tout l'historique seulement
    for depuis, depense in (({}, "3000000"), ({"depuis": "2024"}, "1000000.50")):
        total = b.get("/api/tableau-de-bord", depuis).data["total_converti"]
        assert Decimal(total["depense"]) == Decimal(depense)
    assert b.patch(url, {"decaisse_cumule": None}, format="json").data["decaisse_cumule"] is None
    assert connecter("gestion").patch(url, {"ugp": "x"}, format="json").status_code == 404
    assert connecter("resp.sante").patch(url, {"ugp": "x"}, format="json").status_code == 403
    # un PIP mis à jour garde la saisie, sauf le cumul (même transaction, donc même heure : le nom départage)
    charger("gestion.b", classeur([["Don eau", "BAD", 5_000_000, "Don", 2_000_000, 0],
                                   ["Eau", None, 5_000_000, None, 2_000_000, 0]]), nom="a.xlsx")
    neuf, = b.get("/api/portefeuille").data["dons"]
    assert (neuf["id"] != don["id"], neuf["ugp"], str(neuf["date_fin"])) == (True, "UGP Eau", "2027-12-31")


def test_l_ugp_et_l_agence_se_reglent_sur_un_don_signe(connecter):
    gestion = connecter("gestion")
    corps = {"ugp": "UGP Eau", "agence_execution": "ONEAD"}
    r = gestion.patch(f"/api/dons/{DON_A}", corps, format="json")
    assert r.status_code == 200 and {cle: r.data[cle] for cle in corps} == corps
    fige = gestion.patch(f"/api/dons/{DON_A}", {"intitule": "Autre"}, format="json")
    assert fige.data["code"] == "DON_FIGE_PASSER_PAR_UN_AVENANT"


def test_le_meme_fichier_ne_se_charge_pas_deux_fois_et_rien_ne_reste(charger, settings):
    fichier = classeur()  # une seule fois : un classeur porte l'heure où il est fait
    charger("gestion.b", fichier)
    avant = len(list(settings.DOSSIER_FICHIERS.iterdir()))
    with pytest.raises(CommandError, match="déjà"):
        charger("gestion.b", fichier)
    assert len(list(settings.DOSSIER_FICHIERS.iterdir())) == avant
    with pytest.raises(CommandError, match="gestionnaire"):
        charger("decideur")
    assert PortefeuilleConvention.objects.count() in (0, 3)


def test_un_portefeuille_se_depose_sans_rattachement_par_la_centrale_seule(connecter, settings, tmp_path):
    settings.DOSSIER_FICHIERS = tmp_path
    from django.core.files.uploadedfile import SimpleUploadedFile

    def corps(**plus):
        return {"id": str(uuid.uuid4()), "type": "portefeuille",
                "fichier": SimpleUploadedFile("etude.xlsx", classeur())} | plus

    gestion = connecter("gestion")
    r = gestion.post("/api/documents", corps(), format="multipart")
    assert (r.status_code, r.data.get("famille")) == (201, "portefeuille")
    assert gestion.post("/api/documents", corps(don_id=DON_A), format="multipart").status_code == 422
    assert connecter("resp.sante").post("/api/documents", corps(), format="multipart").status_code == 403


def test_lire_signale_sans_corriger():
    faux = [["Don eau", "BAD", 5_000_000, "Don", 6_000_000, 0], ["Eau", None, 7_000_000, None, 6_000_000, 0]]
    lu = lire(classeur(faux))
    assert lu.lignes[0].montant == Decimal("5000000.00")
    assert "dépassent" in lu.lignes[0].a_verifier
    assert lu.ecarts == ["Eau : montant alloué écrit 7000000.00, somme des lignes 5000000.00."]


@pytest.mark.parametrize("contenu", [
    b"pas un classeur", classeur(entetes=["A", "B", "C", "D"]), classeur([["Sans secteur", "BM", 5, "Don", 0, 0]]),
    classeur([["Type faux", "BM", 5, "Autre", 0, 0]]), classeur([["Texte", "BM", "abc", "Don", 0, 0]]),
    classeur([["Négatif", "BM", -5, "Don", 0, 0]]), classeur([])])
def test_un_fichier_d_une_autre_forme_est_refuse(contenu):
    with pytest.raises(Illisible):
        lire(contenu)
