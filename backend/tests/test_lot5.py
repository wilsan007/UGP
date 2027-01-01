"""Lot 5 — documents, projets, allocations, jalons, feu d'un projet."""
import uuid
from datetime import date, timedelta
from decimal import Decimal
from types import SimpleNamespace

import pytest
from django.core.files.uploadedfile import SimpleUploadedFile
from django.core.management import call_command
from django.db import connection

from tests.conftest import fermer_contexte
from ugp.feu import feu, paye_plus_que_realise, trimestre_attendu
from ugp.models import ProjetVue

ORG_A = "00000000-0000-0000-0000-000000000001"
ENTITE_SANTE = "00000000-0000-0000-0000-0000000000c1"
ENTITE_EAU = "00000000-0000-0000-0000-0000000000c2"
DOMAINE = "00000000-0000-0000-0000-0000000000dd"
DON_A = "00000000-0000-0000-0000-0000000000d1"
P_SANTE = "00000000-0000-0000-0000-0000000000e1"
P_EAU = "00000000-0000-0000-0000-0000000000e2"
PDF = b"%PDF-1.4\n% fichier de test\n" + b"x" * 200


def en_proprietaire(sql, params=None):
    with connection.cursor() as c:
        c.execute("RESET ROLE")
        c.execute(sql, params)
        c.execute("SET LOCAL ROLE ugp_app")


def ouvrir(courriel):
    fermer_contexte()  # d'un contexte ouvert, le compte d'une autre organisation ne se lit pas
    with connection.cursor() as c:
        c.execute("""SELECT ouvrir_contexte(u.id, '') FROM utilisateur u WHERE u.courriel = %s""", [courriel])


def televerser(client, contenu=PDF, nom="convention.pdf", **champs):
    corps = {"id": str(uuid.uuid4()), "type": "convention", "don_id": DON_A,
             "fichier": SimpleUploadedFile(nom, contenu, content_type="application/pdf")} | champs
    corps = {cle: valeur for cle, valeur in corps.items() if valeur is not None}
    return client.post("/api/documents", corps, format="multipart")


@pytest.fixture
def dossier(tmp_path, settings):
    settings.DOSSIER_FICHIERS = tmp_path
    return tmp_path


def test_depot_pdf_puis_telechargement(dossier, connecter):
    c = connecter("gestion")
    r = televerser(c)
    assert (r.status_code, r.data["mime"], r.data["nom"]) == (201, "application/pdf", "convention.pdf")
    assert len(r.data["sha256"]) == 64
    assert (dossier / r.data["id"]).is_file()  # le nom sur disque est l'UUID
    telechargement = c.get(f"/api/documents/{r.data['id']}")
    assert telechargement.status_code == 200
    assert telechargement["Content-Disposition"].startswith("attachment")
    assert telechargement["X-Content-Type-Options"] == "nosniff"
    assert b"".join(telechargement.streaming_content) == PDF


def test_faux_pdf_refuse(dossier, connecter):
    r = televerser(connecter("gestion"), contenu=b"ceci n'est pas un pdf", nom="faux.pdf")
    assert (r.status_code, r.data["code"], r.data["champ"]) == (422, "FICHIER_REFUSE", "fichier")
    assert list(dossier.iterdir()) == []  # rien n'est écrit


def test_fichier_trop_gros_refuse(dossier, connecter):
    r = televerser(connecter("gestion"), contenu=PDF + b"x" * (10 * 1024 * 1024))
    assert (r.status_code, r.data["champ"]) == (422, "fichier")


def test_le_nom_d_origine_ne_sort_pas_du_dossier(dossier, connecter):
    r = televerser(connecter("gestion"), nom="../../x.pdf")
    assert (r.status_code, r.data["nom"]) == (201, "x.pdf")
    assert not (dossier.parent / "x.pdf").exists()
    assert sorted(p.name for p in dossier.iterdir()) == [r.data["id"]]


def test_depot_rejoue_ne_donne_pas_de_doublon(dossier, connecter):
    c, corps = connecter("gestion"), {"id": str(uuid.uuid4())}
    assert televerser(c, **corps).status_code == 201
    assert televerser(c, **corps).status_code == 409


def test_document_d_un_autre_ministere_est_introuvable(dossier, connecter):
    sante = connecter("focal.sante")
    r = televerser(sante, type="facture", don_id=None, projet_id=P_SANTE)
    assert r.status_code == 201
    eau = connecter("resp.eau")
    assert eau.get(f"/api/documents/{r.data['id']}").status_code == 404
    # et l'Eau ne dépose rien sur le projet de la Santé
    assert televerser(eau, type="facture", don_id=None, projet_id=P_SANTE).status_code == 404


def test_un_ministere_ne_depose_pas_de_piece_de_don(dossier, connecter):
    r = televerser(connecter("focal.sante"), type="avenant")
    assert (r.status_code, r.data["code"]) == (403, "ROLE_NON_AUTORISE")
    assert list(dossier.iterdir()) == []


def test_purger_fichiers_efface_les_orphelins_de_plus_de_24_h(dossier, connecter):
    import os
    import time

    vivant = televerser(connecter("gestion")).data["id"]
    orphelin_vieux, orphelin_neuf = dossier / str(uuid.uuid4()), dossier / str(uuid.uuid4())
    orphelin_vieux.write_bytes(b"x")
    orphelin_neuf.write_bytes(b"x")
    vieux = time.time() - 48 * 3600
    os.utime(orphelin_vieux, (vieux, vieux))
    call_command("purger_fichiers")
    assert not orphelin_vieux.exists()
    assert orphelin_neuf.exists() and (dossier / vivant).exists()


def test_liste_des_projets_avec_feu(connecter):
    r = connecter("gestion").get("/api/projets")
    assert (r.status_code, r.data["total"]) == (200, 2)
    assert all(ligne["feu"]["couleur"] and ligne["feu"]["mot"] for ligne in r.data["lignes"])


def test_creation_de_projet_puis_rejeu(connecter):
    c = connecter("gestion")
    corps = {"id": str(uuid.uuid4()), "entite_id": ENTITE_SANTE, "code": "P-N", "intitule": "Nouveau projet",
             "domaine_id": DOMAINE, "responsable": "Chef", "date_debut": "2027-01-01", "date_fin": "2028-01-01"}
    assert c.post("/api/projets", corps, format="json").status_code == 201
    assert c.post("/api/projets", corps, format="json").status_code == 409


def test_un_ministere_ne_cree_pas_de_projet(connecter):
    corps = {"id": str(uuid.uuid4()), "entite_id": ENTITE_SANTE, "code": "P-N", "intitule": "X",
             "domaine_id": DOMAINE, "responsable": "Chef", "date_debut": "2027-01-01", "date_fin": "2028-01-01"}
    assert connecter("focal.sante").post("/api/projets", corps, format="json").status_code == 403


def test_jalons_saisis_par_le_ministere_seulement(connecter):
    sante = connecter("resp.sante")
    corps = {"id": str(uuid.uuid4()), "intitule": "Réception provisoire", "etape": "reception",
             "date_prevue": "2027-06-30"}
    assert sante.post(f"/api/projets/{P_SANTE}/jalons", corps, format="json").status_code == 201
    r = sante.patch(f"/api/jalons/{corps['id']}", {"date_reelle": "2027-06-20"}, format="json")
    assert (r.status_code, r.data["date_reelle"]) == (200, "2027-06-20")
    assert connecter("resp.eau").post(f"/api/projets/{P_SANTE}/jalons", corps | {"id": str(uuid.uuid4())},
                                      format="json").status_code == 404
    assert connecter("lecteur.sante").post(f"/api/projets/{P_SANTE}/jalons", corps | {"id": str(uuid.uuid4())},
                                            format="json").status_code == 403


def test_allocation_ajoutee_puis_retiree(connecter):
    c = connecter("gestion")
    corps = {"id": str(uuid.uuid4()), "don_id": DON_A, "montant_alloue": "300.00"}
    r = c.post(f"/api/projets/{P_EAU}/allocations", corps, format="json")
    assert (r.status_code, r.data["don_code"], r.data["montant_alloue"]) == (201, "DON-A", "300.00")
    r = c.patch(f"/api/allocations/{corps['id']}", {"montant_alloue": "0"}, format="json")
    assert (r.status_code, r.data["montant_alloue"]) == (200, "0.00")  # 0 = allocation retirée
    r = c.patch(f"/api/allocations/{corps['id']}", {"montant_alloue": "1200.00"}, format="json")
    assert (r.status_code, r.data["code"]) == (422, "DON_DEPASSE")


def test_changement_de_ministere_demande_confirmation(connecter):
    jalon = {"id": str(uuid.uuid4()), "intitule": "Jalon à déplacer", "etape": "execution",
             "date_prevue": "2027-01-01"}
    assert connecter("resp.sante").post(f"/api/projets/{P_SANTE}/jalons", jalon, format="json").status_code == 201
    c = connecter("gestion")
    r = c.patch(f"/api/projets/{P_SANTE}", {"entite_id": ENTITE_EAU}, format="json")
    assert (r.status_code, r.data["code"]) == (422, "CONFIRMATION_REQUISE")
    assert "Santé" in r.data["message"] and "Eau" in r.data["message"]
    r = c.patch(f"/api/projets/{P_SANTE}", {"entite_id": ENTITE_EAU, "confirmer": True}, format="json")
    assert (r.status_code, r.data["entite_id"]) == (200, ENTITE_EAU)
    with connection.cursor() as cur:  # la clé étrangère composite a tout propagé
        cur.execute("RESET ROLE")
        cur.execute("SELECT entite_id FROM jalon WHERE id = %s", [jalon["id"]])
        assert str(cur.fetchone()[0]) == ENTITE_EAU
        cur.execute("SET LOCAL ROLE ugp_app")


# ---------- feu d'un projet : un test par ligne du §7.5 ----------

def projet_vue(**k):
    """Une ligne de `v_projet` non enregistrée : pour les cas qui ne lisent rien en base."""
    base = {"id": uuid.uuid4(), "org_id": ORG_A, "entite_id": ENTITE_SANTE, "code": "P-X", "intitule": "X",
            "description": "", "domaine_id": DOMAINE, "responsable": "Chef",
            "date_debut": date.today() - timedelta(days=400), "date_fin": date.today() + timedelta(days=400),
            "etape": "execution", "statut": "actif", "alloue": Decimal("1000.00"), "paye": Decimal("0.00"),
            "taux_financier": Decimal("0.0"), "taux_physique": Decimal("0.00")}
    return ProjetVue(**{**base, **k})


def projet_reel():
    identifiant = uuid.uuid4()
    en_proprietaire("""INSERT INTO projet(id, org_id, entite_id, code, intitule, domaine_id, responsable,
        date_debut, date_fin, cree_par) VALUES (%s, %s, %s, %s, 'Projet de test', %s, 'Chef', %s, %s,
        (SELECT id FROM utilisateur WHERE courriel = 'gestion@test.dj'))""",
        [identifiant, ORG_A, ENTITE_SANTE, f"P-{identifiant.hex[:6]}", DOMAINE,
         date.today() - timedelta(days=400), date.today() + timedelta(days=400)])
    ouvrir("gestion@test.dj")
    return ProjetVue.objects.get(pk=identifiant)


def rapport_valide(projet, annee, trimestre):
    """Un rapport validé : le ministère le soumet, la centrale le valide (séparation des tâches)."""
    with connection.cursor() as c:
        c.execute("SELECT ouvrir_contexte(u.id, '') FROM utilisateur u WHERE u.courriel = 'focal.sante@test.dj'")
        c.execute("""INSERT INTO rapport(org_id, entite_id, projet_id, annee, trimestre, cree_par)
            VALUES (%s, %s, %s, %s, %s, (SELECT id FROM utilisateur WHERE courriel = 'focal.sante@test.dj'))
            RETURNING id""", [ORG_A, ENTITE_SANTE, projet.id, annee, trimestre])
        identifiant = c.fetchone()[0]
        c.execute("UPDATE rapport SET statut = 'soumis' WHERE id = %s", [identifiant])
        c.execute("SELECT ouvrir_contexte(u.id, '') FROM utilisateur u WHERE u.courriel = 'gestion@test.dj'")
        c.execute("UPDATE rapport SET statut = 'valide' WHERE id = %s", [identifiant])


def test_feu_vert_quand_tout_va_bien():
    projet = projet_reel()
    _, annee, trimestre = trimestre_attendu(date.today())
    rapport_valide(projet, annee, trimestre)
    resultat = feu(projet)
    assert (resultat.couleur, resultat.mot, resultat.raisons) == ("vert", "Sous contrôle", ())


def test_feu_rouge_date_de_fin_depassee():
    resultat = feu(projet_vue(date_fin=date.today() - timedelta(days=1)))
    assert resultat.couleur == "rouge" and any("Date de fin" in raison for raison in resultat.raisons)


def test_feu_rouge_jalon_en_retard_de_plus_de_14_jours():
    projet = projet_reel()
    en_proprietaire("""INSERT INTO jalon(org_id, entite_id, projet_id, intitule, etape, date_prevue)
        VALUES (%s, %s, %s, 'Jalon en retard', 'execution', %s)""",
        [ORG_A, ENTITE_SANTE, projet.id, date.today() - timedelta(days=20)])
    resultat = feu(projet)
    assert resultat.couleur == "rouge" and any("20 jours" in raison for raison in resultat.raisons)


def test_feu_rouge_depense_superieur_a_100():
    resultat = feu(projet_vue(taux_financier=Decimal("120.0"), taux_physique=Decimal("50.00")))
    assert resultat.couleur == "rouge" and any("120" in raison for raison in resultat.raisons)


def test_feu_orange_jalon_en_retard_de_moins_de_15_jours():
    projet = projet_reel()
    en_proprietaire("""INSERT INTO jalon(org_id, entite_id, projet_id, intitule, etape, date_prevue)
        VALUES (%s, %s, %s, 'Jalon tout juste en retard', 'execution', %s)""",
        [ORG_A, ENTITE_SANTE, projet.id, date.today() - timedelta(days=5)])
    resultat = feu(projet)
    assert resultat.couleur == "orange" and any("5 jours" in raison for raison in resultat.raisons)


def test_l_ecart_entre_paye_et_realise_se_juge_ligne_par_ligne():
    def ligne(paye, realise):
        return paye_plus_que_realise(SimpleNamespace(taux_depense=Decimal(paye), realise=Decimal(realise)))
    assert ligne("60.0", "30.00") and ligne("55.0", "30.00") and ligne("125.0", "100.00")
    assert not ligne("54.9", "30.00")  # moins de 25 points
    assert not ligne("29.0", "0.00")  # une avance de démarrage
    assert not ligne("100.0", "100.00")


def test_feu_orange_mise_a_jour_du_trimestre_manquante():
    resultat = feu(projet_vue())
    assert resultat.couleur == "orange" and any("trimestre" in raison for raison in resultat.raisons)


def test_feu_orange_convention_qui_finit_dans_moins_de_90_jours():
    projet = projet_reel()
    don = uuid.uuid4()
    en_proprietaire("""INSERT INTO don(id, org_id, code, intitule, donateur_id, devise, montant_initial,
        date_signature, date_debut, date_fin, statut, cree_par, sans_dossier_motif)
        SELECT %s, %s, 'DON-FIN', 'Convention qui finit', '00000000-0000-0000-0000-0000000000d0', 'USD', 1000,
        current_date, current_date - 100, %s, 'brouillon', id, 'Don de test' FROM utilisateur
        WHERE courriel = 'gestion@test.dj'""", [don, ORG_A, date.today() + timedelta(days=30)])
    en_proprietaire("UPDATE don SET statut = 'actif' WHERE id = %s", [don])
    en_proprietaire("""INSERT INTO projet_don(org_id, entite_id, projet_id, don_id, montant_alloue)
        VALUES (%s, %s, %s, %s, 100)""", [ORG_A, ENTITE_SANTE, projet.id, don])
    resultat = feu(projet)
    assert resultat.couleur == "orange" and any("Convention" in raison for raison in resultat.raisons)


