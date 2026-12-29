"""Import de listes (Excel/CSV) : modèle, contrôle sans écriture, import tout ou rien, droits."""
import io
from datetime import date

from django.core.files.uploadedfile import SimpleUploadedFile
from openpyxl import Workbook, load_workbook

from ugp.models import Don, Donateur, Projet

CLASSEUR = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
ENTETES_DONS = "Code;Intitulé;Donateur;Devise;Montant;Début;Fin;Motif sans dossier"


def csv(*lignes):
    return SimpleUploadedFile("liste.csv", ("\n".join(lignes) + "\n").encode("utf-8"), content_type="text/csv")


def xlsx(entetes, lignes):
    classeur = Workbook()
    feuille = classeur.active
    feuille.append(entetes)
    for ligne in lignes:
        feuille.append(ligne)
    flux = io.BytesIO()
    classeur.save(flux)
    return SimpleUploadedFile("liste.xlsx", flux.getvalue(), content_type=CLASSEUR)


def controler(client, genre, fichier):
    return client.post(f"/api/imports/{genre}?controler=1", {"fichier": fichier}, format="multipart")


def importer(client, genre, fichier):
    return client.post(f"/api/imports/{genre}", {"fichier": fichier}, format="multipart")


def test_le_modele_se_telecharge_avec_les_colonnes_attendues(connecter):
    r = connecter("gestion").get("/api/imports/dons/modele.xlsx")
    assert r.status_code == 200
    feuilles = load_workbook(io.BytesIO(r.content)).worksheets
    assert [cellule.value for cellule in feuilles[0][1]] == [
        "Code", "Intitulé", "Donateur", "Devise", "Montant", "Date de signature", "Début", "Fin",
        "Motif sans dossier"]
    assert feuilles[1].title == "Notice"


def test_un_don_importe_passe_par_les_memes_regles_que_la_saisie(connecter):
    gestion = connecter("gestion")
    avant = gestion.get("/api/dons").data["total"]
    lignes = (ENTETES_DONS, "DON-IMP;Appui importé;F;USD;1500;2026-01-01;2028-12-31;Antérieur")
    rapport = controler(gestion, "dons", csv(*lignes))
    assert rapport.status_code == 200 and rapport.data == {"lignes": 1, "acceptees": 1, "refus": []}
    assert gestion.get("/api/dons").data["total"] == avant  # le contrôle n'écrit rien

    r = importer(gestion, "dons", csv(*lignes))
    assert (r.status_code, r.data["acceptees"]) == (201, 1)
    assert gestion.get("/api/dons").data["total"] == avant + 1
    don = Don.objects.get(code="DON-IMP")
    assert (don.statut, str(don.montant_initial)) == ("brouillon", "1500.00")


def test_une_ligne_refusee_et_rien_n_est_ecrit(connecter):
    gestion = connecter("gestion")
    avant = gestion.get("/api/dons").data["total"]
    fichier = csv(ENTETES_DONS,
                  "DON-OK;Bon;F;USD;1000;2026-01-01;2028-01-01;Antérieur",
                  "DON-KO;Donateur inconnu;ZZ;USD;1000;2026-01-01;2028-01-01;Antérieur",
                  "DON-KO2;Fin avant début;F;USD;1000;2026-01-01;2025-01-01;Antérieur")
    r = importer(gestion, "dons", fichier)
    assert (r.status_code, r.data["code"]) == (422, "IMPORT_REFUSE")
    assert [(refus["ligne"], refus["champ"]) for refus in r.data["refus"]] == [(3, "donateur"), (4, "date_fin")]
    assert gestion.get("/api/dons").data["total"] == avant  # rien n'est écrit, pas même la bonne ligne


def test_un_code_deja_pris_est_refuse(connecter):
    ligne = "DON-A;Doublon;F;USD;1000;2026-01-01;2028-01-01;Antérieur"
    rapport = controler(connecter("gestion"), "dons", csv(ENTETES_DONS, ligne))
    assert [(refus["ligne"], refus["champ"]) for refus in rapport.data["refus"]] == [(2, "code")]
    assert rapport.data["refus"][0]["message"] == "Le code « DON-A » existe déjà."


def test_une_colonne_obligatoire_absente_arrete_le_fichier(connecter):
    entetes = "Code;Intitulé;Donateur;Devise;Début;Fin;Motif sans dossier"
    rapport = controler(connecter("gestion"), "dons",
                        csv(entetes, "DON-X;Sans montant;F;USD;2026-01-01;2028-01-01;Antérieur"))
    assert rapport.data["acceptees"] == 0
    assert rapport.data["refus"] == [
        {"ligne": 1, "champ": None, "message": "Colonne obligatoire absente : « Montant »."}]


def test_les_donateurs_et_les_projets_s_importent_aussi(connecter):
    gestion = connecter("gestion")
    r = importer(gestion, "donateurs", csv("Code;Nom;Type;Pays", "UE;Union européenne;bilateral;BE"))
    assert (r.status_code, Donateur.objects.filter(code="UE").count()) == (201, 1)
    fichier = csv("Code;Intitulé;Entité;Domaine;Responsable;Début;Fin",
                  "P-IMP;Projet importé;SAN;SAN;Chef;2026-01-01;2028-01-01")
    r = importer(gestion, "projets", fichier)
    assert (r.status_code, Projet.objects.filter(code="P-IMP").count()) == (201, 1)
    assert Projet.objects.get(code="P-IMP").etape == "identification"


def test_un_classeur_excel_se_lit_comme_un_csv(connecter):
    fichier = xlsx(["Code", "Intitulé", "Donateur", "Devise", "Montant", "Début", "Fin", "Sans dossier"],
                   [["DON-XLSX", "Depuis Excel", "F", "USD", 1500, date(2026, 1, 1), date(2028, 1, 1),
                     "Antérieur"]])
    r = importer(connecter("gestion"), "dons", fichier)
    assert (r.status_code, r.data["acceptees"]) == (201, 1)
    don = Don.objects.get(code="DON-XLSX")
    assert (str(don.montant_initial), don.date_debut) == ("1500.00", date(2026, 1, 1))


def test_seul_qui_tient_la_liste_importe(connecter):
    gestion = connecter("gestion")
    resp = connecter("resp.sante")
    r = importer(resp, "dons", csv(ENTETES_DONS, "DON-1;x;F;USD;1;2026-01-01;2028-01-01;Antérieur"))
    assert r.status_code == 403
    assert connecter("lecteur.sante").get("/api/imports/dons/modele.xlsx").status_code == 403
    assert gestion.get("/api/imports/inconnu/modele.xlsx").status_code == 404
    assert gestion.get("/api/imports/dons/modele.xlsx").status_code == 200


def test_un_fichier_qui_n_est_pas_un_tableur_est_refuse(connecter):
    gestion = connecter("gestion")
    r = importer(gestion, "dons", SimpleUploadedFile("liste.xlsx", b"pas un zip", content_type=CLASSEUR))
    assert (r.status_code, r.data["champ"]) == (422, "fichier")
    r = importer(gestion, "dons", SimpleUploadedFile("liste.pdf", b"%PDF-1.4", content_type="application/pdf"))
    assert (r.status_code, r.data["champ"]) == (422, "fichier")


def test_un_don_importe_dit_pourquoi_il_n_a_pas_de_dossier(connecter):
    ligne = "DON-S;Sans motif;F;USD;1;2026-01-01;2028-01-01;"
    rapport = controler(connecter("gestion"), "dons", csv(ENTETES_DONS, ligne))
    assert [(refus["ligne"], refus["champ"]) for refus in rapport.data["refus"]] == [(2, "sans_dossier_motif")]


def test_un_projet_importe_en_execution_dit_pourquoi(connecter):
    gestion = connecter("gestion")
    entetes = "Code;Intitulé;Entité;Domaine;Responsable;Début;Fin;Étape;Motif si déjà en exécution"
    ligne = "P-VIEUX;Projet ancien;SAN;SAN;Chef;2024-01-01;2028-01-01;execution;"
    refus = controler(gestion, "projets", csv(entetes, ligne)).data["refus"]
    assert [r["champ"] for r in refus] == ["reprise_motif"]
    assert importer(gestion, "projets", csv(entetes, ligne + "Commencé en 2024")).status_code == 201
    assert Projet.objects.get(code="P-VIEUX").reprise_motif == "Commencé en 2024"
