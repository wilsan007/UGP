"""Lot 1 — socle : tous les modèles lisibles sous `ugp_app`, liste fermée, amorçage."""
import pytest
from django.core.management import call_command
from django.core.management.base import CommandError
from django.db import connection
from django.db.models import Model
from django.test import RequestFactory, override_settings
from rest_framework import serializers
from rest_framework.exceptions import ValidationError
from rest_framework.request import Request

from ugp import models
from ugp.erreurs import gestionnaire
from ugp.liste import lister

MODELES = ["Devise", "Organisation", "Entite", "Utilisateur", "Domaine", "Besoin", "TauxChange", "Donateur",
           "Don", "DonAvenant", "DonObligation", "Versement", "Projet", "ProjetDon", "Jalon", "Ptba",
           "PtbaActivite", "Rapport", "RapportActivite", "CircuitEtape", "Decaissement", "DecaissementEtape",
           "Signature", "Derogation", "Document", "Notification", "JournalAudit", "Dossier", "CompteurCode",
           "CodeAttribue", "ActionFinancement", "DossierAction",
           "DossierEvenement", "Tache", "TacheEvenement", "TacheAction", "ProjetMembre", "CompteProjet", "PtbaAvis",
           "Composante", "ComposanteVue", "AvisBailleur", "Indicateur", "Mesure", "IndicateurVue",
           "SeuilPassation", "Consultation", "ConsultationVue", "Offre", "OffreVue",
           "PortefeuilleConvention", "PortefeuilleFlux", "PortefeuilleComplement",
           "UtilisateurVue", "DocumentVue", "ProjetDonVue", "DonVue", "ActiviteVue", "ProjetVue", "DomaineVue",
           "SessionVue", "RequeteVue"]


class SerialiseurDon(serializers.ModelSerializer):
    class Meta:
        model = models.Don
        fields = ["id", "code"]


def test_toutes_les_tables_et_les_vues_sont_declarees():
    declarees = {n for n, v in vars(models).items()
                 if isinstance(v, type) and issubclass(v, Model) and v.__module__ == models.__name__}
    assert declarees == set(MODELES)


@pytest.mark.parametrize("nom", MODELES)
def test_chaque_modele_se_lit_sous_ugp_app(nom):
    """Un GRANT manquant ou une vue oubliée se voit ici : `permission denied for table`."""
    assert list(getattr(models, nom).objects.all()[:1]) is not None


def test_un_tri_inconnu_donne_422():
    requete = Request(RequestFactory().get("/api/dons", {"tri": "inconnu"}))
    with pytest.raises(ValidationError) as erreur:
        lister(requete, models.Don.objects.all(), SerialiseurDon, {"code": "code"}, ("code",))
    reponse = gestionnaire(erreur.value, {})
    assert (reponse.status_code, reponse.data["code"], reponse.data["champ"]) == (422, "SAISIE_INVALIDE", "tri")


def test_liste_paginee_triee_et_filtree():
    u = models.Utilisateur.objects.get(courriel="gestion@test.dj")
    with connection.cursor() as c:
        c.execute("SELECT ouvrir_contexte(%s,'')", [u.pk])
    tris = {"code": "code", "intitule": "-intitule"}
    requete = Request(RequestFactory().get("/api/dons", {"q": "DON-A", "tri": "code"}))
    reponse = lister(requete, models.Don.objects.all(), SerialiseurDon, tris, ("code", "intitule"))
    assert (reponse["total"], [ligne["code"] for ligne in reponse["lignes"]]) == (1, ["DON-A"])
    requete = Request(RequestFactory().get("/api/dons", {"page": "9"}))
    assert lister(requete, models.Don.objects.all(), SerialiseurDon, tris, ("code",))["lignes"] == []


def test_amorcer_refuse_hors_du_role_proprietaire():
    with override_settings(PROPRIETAIRE=False):
        with pytest.raises(CommandError, match="proprietaire"):
            call_command("amorcer")


def test_amorcer_lance_deux_fois_echoue_proprement():
    with connection.cursor() as c:
        c.execute("RESET ROLE")  # l'amorçage écrit hors RLS, comme en production
    try:
        with pytest.raises(CommandError, match="existe déjà"):
            call_command("amorcer")
    finally:
        with connection.cursor() as c:
            c.execute("SET LOCAL ROLE ugp_app")


@override_settings(DEBUG=False)
def test_donnees_demo_refuse_quand_debug_est_faux():
    with pytest.raises(CommandError, match="DEBUG"):
        call_command("donnees_demo")
