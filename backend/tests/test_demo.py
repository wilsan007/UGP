"""Les données de démonstration se chargent quel que soit le jour (elles cessaient de marcher en 2027)."""
from datetime import date

import pytest
from django.core.management import call_command
from django.db import connection

from ugp.management.commands import donnees_demo
from ugp.models import ActiviteVue, Decaissement, Don, Dossier, Rapport, Tache
from ugp.vues.dossiers import ETAPES


def figer(jour):
    """La base croit être ce jour-là : `current_date` est remplacé dans la liste de contrôle."""
    with connection.cursor() as c:
        c.execute("RESET ROLE; TRUNCATE organisation CASCADE; TRUNCATE devise CASCADE")
        c.execute("SELECT pg_get_functiondef('controler_decaissement(uuid)'::regprocedure)")
        c.execute(c.fetchone()[0].replace("current_date", f"DATE '{jour}'"))
        c.execute("SELECT pg_get_functiondef('regle_evenement()'::regprocedure)")
        c.execute(c.fetchone()[0].replace("(now() AT TIME ZONE 'Africa/Djibouti')::date", f"DATE '{jour}'"))


@pytest.mark.parametrize("jour", [date(2026, 12, 29), date(2027, 1, 1), date(2027, 2, 15), date(2027, 5, 10),
                                  date(2028, 2, 29), date(2031, 8, 31)])
def test_la_demonstration_se_charge(jour, settings, monkeypatch, tmp_path):
    settings.DOSSIER_FICHIERS = tmp_path
    settings.PROPRIETAIRE = settings.DEBUG = True
    figer(jour)
    monkeypatch.setattr(donnees_demo, "aujourdhui", lambda: jour)
    call_command("amorcer")
    call_command("donnees_demo")
    etats = [decaissement[4] for decaissement in donnees_demo.DECAISSEMENTS]
    assert Decaissement.objects.filter(statut="paye").count() == etats.count("paye")
    assert Decaissement.objects.filter(statut="signe").count() == etats.count("signe")
    assert not Decaissement.objects.filter(paye_le__gt=jour).exists()  # rien n'est payé dans le futur
    assert Rapport.objects.filter(statut="valide").count() == 8
    # le tableau de bord lit le PTBA de l'année en cours : il n'est jamais vide, et chaque activité
    # du projet y figure (voir ACTIVITES dans la commande)
    assert ActiviteVue.objects.filter(statut_ptba="approuve", annee=jour.year).count() == len(
        donnees_demo.ACTIVITES) * 8
    # un dossier attend à chaque étape, un prêt est en vigueur, et aucun prêt n'a donné de don
    en_cours = Dossier.objects.filter(statut="en_cours")
    assert set(en_cours.values_list("etape", flat=True)) == set(ETAPES)
    assert [d.nature for d in Dossier.objects.filter(statut="en_vigueur")] == ["pret"]
    prets = Dossier.objects.filter(nature="pret").values_list("id", flat=True)
    assert not Don.objects.filter(dossier_id__in=list(prets)).exists()
    faites = Tache.objects.filter(statut="faite")
    assert faites.count() == 2 and all((tmp_path / str(t.document_id)).is_file() for t in faites)
    assert set(Tache.objects.values_list("statut", flat=True)) == {"a_faire", "en_cours", "a_corriger", "faite"}
