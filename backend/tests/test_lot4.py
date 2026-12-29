"""Lot 4 — dons : liste, création, PATCH, état, avenants, versements, obligations, donateurs."""
import uuid

from django.db import connection

DON_A = "00000000-0000-0000-0000-0000000000d1"
DON_B = "00000000-0000-0000-0000-0000000000d2"
DONATEUR = "00000000-0000-0000-0000-0000000000d0"
P_EAU = "00000000-0000-0000-0000-0000000000e2"
ENTITE_EAU = "00000000-0000-0000-0000-0000000000c2"
ORG_A = "00000000-0000-0000-0000-000000000001"


def corps_don(**k):
    return {"id": str(uuid.uuid4()), "code": "DON-N", "intitule": "Nouveau don", "devise": "USD",
            "montant_initial": "1000.00", "donateur_id": DONATEUR, "date_debut": "2027-01-01",
            "date_fin": "2028-01-01", "sans_dossier_motif": "Don de test"} | k


def en_proprietaire(sql, params=None):
    """Écrit hors RLS, comme le fait une commande d'administration, puis rend la main à ugp_app."""
    with connection.cursor() as c:
        c.execute("RESET ROLE")
        c.execute(sql, params)
        c.execute("SET LOCAL ROLE ugp_app")


def test_liste_paginee_triee_et_filtree(connecter):
    c = connecter("gestion")
    r = c.get("/api/dons")
    assert (r.status_code, r.data["total"], [d["code"] for d in r.data["lignes"]]) == (200, 2, ["DON-A", "DON-B"])
    assert [d["code"] for d in c.get("/api/dons", {"q": "DON-B"}).data["lignes"]] == ["DON-B"]
    assert c.get("/api/dons", {"page": 2}).data["lignes"] == []
    assert c.get("/api/dons", {"tri": "inconnu"}).data["champ"] == "tri"


def test_montant_avec_trop_de_decimales(connecter):
    c = connecter("gestion")
    r = c.post("/api/dons", corps_don(montant_initial="10.505"), format="json")
    assert (r.status_code, r.data["champ"]) == (422, "montant_initial")
    r = c.post("/api/dons", corps_don(devise="DJF", montant_initial="1000.50"), format="json")
    assert (r.status_code, r.data["champ"]) == (422, "montant_initial")
    assert c.post("/api/dons", corps_don(devise="DJF", montant_initial="1000000"), format="json").status_code == 201


def test_un_don_actif_ne_se_modifie_plus(connecter):
    r = connecter("gestion").patch(f"/api/dons/{DON_A}", {"intitule": "Autre titre"}, format="json")
    assert (r.status_code, r.data["code"]) == (422, "DON_FIGE_PASSER_PAR_UN_AVENANT")


def test_un_brouillon_se_modifie(connecter):
    c = connecter("gestion")
    don = c.post("/api/dons", corps_don(), format="json").data
    r = c.patch(f"/api/dons/{don['id']}", {"intitule": "Titre corrigé"}, format="json")
    assert (r.status_code, r.data["intitule"]) == (200, "Titre corrigé")


def test_activation_refusee_sans_convention_puis_acceptee(connecter):
    c = connecter("gestion")
    don = c.post("/api/dons", corps_don(date_signature="2026-12-01"), format="json").data
    r = c.post(f"/api/dons/{don['id']}/etat", {"etat": "actif"}, format="json")
    assert (r.status_code, r.data["code"]) == (422, "CONVENTION_ABSENTE")
    en_proprietaire("""INSERT INTO document(org_id, don_id, type, nom, mime, taille, sha256, depose_par)
        SELECT %s, %s, 'convention', 'convention.pdf', 'application/pdf', 1000, repeat('a', 64), id
        FROM utilisateur WHERE courriel = 'gestion@test.dj'""", [ORG_A, don["id"]])
    r = c.post(f"/api/dons/{don['id']}/etat", {"etat": "actif"}, format="json")
    assert (r.status_code, r.data["statut"]) == (200, "actif")


def test_transition_interdite_est_refusee(connecter):
    r = connecter("gestion").post(f"/api/dons/{DON_A}/etat", {"etat": "brouillon"}, format="json")
    assert r.status_code == 422


def test_avenant_sous_le_montant_reparti_est_refuse(connecter):
    c = connecter("gestion")
    corps = {"id": str(uuid.uuid4()), "date_avenant": "2026-01-01", "montant": "500.00",
             "date_fin": "2029-01-01", "motif": "Baisse"}
    r = c.post(f"/api/dons/{DON_A}/avenants", corps, format="json")
    assert (r.status_code, r.data["code"]) == (422, "MONTANT_INFERIEUR_AUX_ALLOCATIONS")
    corps |= {"id": str(uuid.uuid4()), "montant": "1200.00"}
    assert c.post(f"/api/dons/{DON_A}/avenants", corps, format="json").status_code == 201
    assert c.get(f"/api/dons/{DON_A}").data["montant"] == "1200.00"


def test_un_avenant_ne_change_pas_un_don_brouillon(connecter):
    c = connecter("gestion")
    don = c.post("/api/dons", corps_don(), format="json").data
    corps = {"id": str(uuid.uuid4()), "date_avenant": "2026-01-01", "montant": "2000.00",
             "date_fin": "2029-01-01", "motif": "Hausse"}
    r = c.post(f"/api/dons/{don['id']}/avenants", corps, format="json")
    assert (r.status_code, r.data["code"]) == (422, "DON_NON_ACTIF")


def test_un_ministere_voit_sa_part_et_rien_de_plus(connecter):
    """Un don partagé : chaque ministère ne voit que l'allocation de ses projets."""
    en_proprietaire("""INSERT INTO projet_don(org_id, entite_id, projet_id, don_id, montant_alloue)
        VALUES (%s, %s, %s, %s, 300)""", [ORG_A, ENTITE_EAU, P_EAU, DON_A])
    gestion, sante, eau = connecter("gestion"), connecter("focal.sante"), connecter("resp.eau")
    assert gestion.get(f"/api/dons/{DON_A}").data["alloue"] == "900.00"
    assert sante.get(f"/api/dons/{DON_A}").data["alloue"] == "600.00"  # « Votre part »
    assert eau.get(f"/api/dons/{DON_A}").data["alloue"] == "300.00"
    assert sante.get(f"/api/dons/{DON_A}").data["montant"] == "1000.00"  # le montant total reste visible
    assert sante.get(f"/api/dons/{DON_B}").status_code == 404  # DON-B ne finance qu'un projet de l'Eau


def test_seul_un_gestionnaire_ecrit_sur_les_dons(connecter):
    for compte in ("decideur", "focal.sante", "lecteur.sante"):
        assert connecter(compte).post("/api/dons", corps_don(), format="json").status_code == 403
    assert connecter("focal.sante").patch(f"/api/dons/{DON_A}", {"intitule": "X"}, format="json").status_code == 403


def test_la_creation_rejouee_ne_fait_pas_de_doublon(connecter):
    c, corps = connecter("gestion"), corps_don()
    assert c.post("/api/dons", corps, format="json").status_code == 201
    r = c.post("/api/dons", corps, format="json")
    assert (r.status_code, r.data["code"]) == (409, "DEJA_EXISTANT")


def test_versement_prevu_puis_recu_une_seule_fois(connecter):
    c = connecter("gestion")
    corps = {"id": str(uuid.uuid4()), "date_prevue": "2026-02-01", "montant_prevu": "400.00"}
    versement = c.post(f"/api/dons/{DON_A}/versements", corps, format="json").data
    assert versement["numero"] == 2  # le jeu de test a déjà un versement reçu
    reception = {"date_recue": "2026-02-03", "montant_recu": "400.00", "reference": "VIR-1"}
    r = c.post(f"/api/versements/{versement['id']}/reception", reception, format="json")
    assert (r.status_code, r.data["montant_recu"]) == (200, "400.00")
    r = c.post(f"/api/versements/{versement['id']}/reception", reception, format="json")
    assert (r.status_code, r.data["code"]) == (409, "VERSEMENT_DEJA_RECU")


def test_regularisation_motivee_et_negative(connecter):
    c = connecter("gestion")
    versement = c.get(f"/api/dons/{DON_A}/versements").data[0]
    r = c.post(f"/api/versements/{versement['id']}/regularisation", {"montant": "100.00", "motif": ""},
               format="json")
    assert (r.status_code, r.data["champ"]) == (422, "motif")
    r = c.post(f"/api/versements/{versement['id']}/regularisation",
               {"montant": "100.00", "motif": "Virement rejeté par la banque"}, format="json")
    assert (r.status_code, r.data["nature"], r.data["montant_recu"]) == (201, "regularisation", "-100.00")
    assert c.get(f"/api/dons/{DON_A}").data["recu"] == "400.00"


def test_obligation_creee_puis_marquee_remplie(connecter):
    c = connecter("gestion")
    corps = {"id": str(uuid.uuid4()), "intitule": "Rapport annuel", "echeance": "2027-03-31"}
    obligation = c.post(f"/api/dons/{DON_A}/obligations", corps, format="json").data
    r = c.patch(f"/api/obligations/{obligation['id']}", {"remplie_le": "2027-03-15"}, format="json")
    assert (r.status_code, r.data["remplie_le"]) == (200, "2027-03-15")


def test_donateur_cree_et_modifie_par_le_gestionnaire(connecter):
    c = connecter("gestion")
    corps = {"id": str(uuid.uuid4()), "code": "UNICEF", "nom": "Fonds fictif", "type": "multilateral",
             "pays": "US"}
    donateur = c.post("/api/donateurs", corps, format="json")
    assert donateur.status_code == 201
    r = c.patch(f"/api/donateurs/{corps['id']}", {"contact": "contact@exemple.test"}, format="json")
    assert (r.status_code, r.data["code"]) == (200, "UNICEF")
    assert connecter("focal.sante").post("/api/donateurs", corps | {"id": str(uuid.uuid4()), "code": "X"},
                                        format="json").status_code == 403



def test_devises_et_leurs_decimales(connecter):
    lignes = connecter("focal.sante").get("/api/devises").data["lignes"]
    assert {d["code"]: d["decimales"] for d in lignes}["DJF"] == 0


def test_un_don_porte_le_nom_de_son_donateur(connecter):
    c = connecter("gestion")
    nom = c.get("/api/donateurs").data["lignes"][0]["nom"]
    assert c.get("/api/dons").data["lignes"][0]["donateur_nom"] == nom
    assert c.get(f"/api/dons/{DON_A}").data["donateur_nom"] == nom


def test_les_donateurs_inactifs_ne_se_proposent_plus(connecter):
    c = connecter("gestion")
    assert c.get("/api/donateurs", {"actif": "1"}).data["total"] == 1
    c.patch(f"/api/donateurs/{DONATEUR}", {"actif": False}, format="json")
    assert c.get("/api/donateurs", {"actif": "1"}).data["total"] == 0
    assert c.get("/api/donateurs").data["total"] == 1


def test_repartition_complete_pour_la_centrale_et_sa_part_pour_un_ministere(connecter):
    gestion = connecter("gestion")
    centrale = gestion.get(f"/api/dons/{DON_A}/allocations").data
    vue = gestion.get(f"/api/dons/{DON_A}").data
    assert sum(float(x["montant_alloue"]) for x in centrale["lignes"]) == float(vue["alloue"]) > 0
    sante = connecter("focal.sante")
    part = sante.get(f"/api/dons/{DON_A}/allocations").data
    assert part["total"] >= 1
    assert len({x["entite_nom"] for x in part["lignes"]}) == 1
    alloue = sante.get(f"/api/dons/{DON_A}").data["alloue"]
    assert sum(float(x["montant_alloue"]) for x in part["lignes"]) == float(alloue)
    assert sante.get(f"/api/dons/{DON_B}/allocations").status_code == 404
    assert connecter("gestion.b").get(f"/api/dons/{DON_A}/allocations").status_code == 404


def test_un_double_envoi_ne_corrige_pas_deux_fois(connecter):
    c = connecter("gestion")
    versement = c.get(f"/api/dons/{DON_A}/versements").data[0]
    corps = {"id": str(uuid.uuid4()), "montant": "100.00", "motif": "Erreur de saisie"}
    adresse = f"/api/versements/{versement['id']}/regularisation"
    assert c.post(adresse, corps, format="json").status_code == 201
    r = c.post(adresse, corps, format="json")
    assert (r.status_code, r.data["code"]) == (409, "DEJA_EXISTANT")
    assert len(c.get(f"/api/dons/{DON_A}/versements").data) == 2


def test_les_ex_aequo_ne_se_perdent_pas_entre_deux_pages(connecter):
    c = connecter("gestion")
    en_proprietaire("""INSERT INTO donateur(org_id, code, nom, type)
        SELECT %s, 'T' || n, 'Même nom', 'ong' FROM generate_series(1, 60) n""", [ORG_A])
    pages = [c.get("/api/donateurs", {"tri": "type", "page": n}).data["lignes"] for n in (1, 2)]
    assert len({d["id"] for page in pages for d in page}) == 61


def test_une_fin_avant_le_debut_se_dit_sur_le_champ(connecter):
    c = connecter("gestion")
    r = c.post("/api/dons", corps_don(date_fin="2026-01-01"), format="json")
    assert (r.status_code, r.data["champ"]) == (422, "date_fin")
    assert r.data["message"] == "La fin précède le début du don."
    don = c.post("/api/dons", corps_don(), format="json").data
    r = c.patch(f"/api/dons/{don['id']}", {"date_fin": "2026-01-01"}, format="json")
    assert (r.status_code, r.data["champ"]) == (422, "date_fin")


def test_un_champ_refuse_dit_pourquoi_en_francais(connecter):
    c = connecter("gestion")
    r = c.post("/api/dons", corps_don(devise="DJF", montant_initial="1000.50"), format="json")
    assert r.data["message"] == "Pas de décimale pour cette devise."
    r = c.post("/api/dons", corps_don(intitule=""), format="json")
    assert (r.data["champ"], "vide" in r.data["message"]) == ("intitule", True), r.data
