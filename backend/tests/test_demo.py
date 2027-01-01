"""Les données de démonstration se chargent quel que soit le jour (elles cessaient de marcher en 2027)."""
from datetime import date

import pytest
from django.core.management import call_command
from django.db import connection

from ugp.feu import trimestre_attendu
from ugp.management.commands import donnees_demo
from ugp.models import (
    ActiviteVue,
    AvisBailleur,
    Decaissement,
    DocumentVue,
    Don,
    Dossier,
    ProjetDonVue,
    ProjetVue,
    Ptba,
    PtbaAvis,
    Rapport,
    Tache,
    Versement,
)
from ugp.vues.documents import FAMILLES
from ugp.vues.dossiers import ETAPES


def figer(jour):
    """La base croit être ce jour-là : `current_date` est remplacé dans la liste de contrôle."""
    with connection.cursor() as c:
        c.execute("RESET ROLE; TRUNCATE organisation CASCADE; TRUNCATE devise CASCADE")
        c.execute("SELECT pg_get_functiondef('controler_decaissement(uuid)'::regprocedure)")
        c.execute(c.fetchone()[0].replace("current_date", f"DATE '{jour}'"))
        for regle in ("regle_evenement()", "regle_ptba_avis()", "regle_avis()"):
            c.execute("SELECT pg_get_functiondef(%s::regprocedure)", [regle])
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
    etats = [demande[4] for demande in donnees_demo.EN_CHEMIN]
    assert Decaissement.objects.filter(statut="signe").count() == etats.count("signe")
    assert Decaissement.objects.filter(statut="paye").count() >= 8
    assert not Decaissement.objects.filter(paye_le__gt=jour).exists()  # rien n'est payé dans le futur
    _, annee, _ = trimestre_attendu(jour)
    clos = ProjetVue.objects.get(statut="clos")  # il a sa propre histoire : obtenu, dépensé, rendu
    part = ProjetDonVue.objects.get(projet_id=clos.id)
    assert (part.mobilise, part.paye, part.rendu, clos.taux_physique > 90) == (400_000, 340_000, 50_000, True)
    assert set(DocumentVue.objects.values_list("famille", flat=True)) == set(FAMILLES) - {"portefeuille"}
    plans = Ptba.objects.filter(statut="approuve", annee__lte=annee).exclude(projet_id=clos.id)
    assert Rapport.objects.filter(statut="valide").exclude(projet_id=clos.id).count() == plans.count() >= 8
    # l'avancement se calcule sur les activités, la dépense sur l'argent : ils ne sont pas copiés l'un de l'autre
    projets = list(ProjetVue.objects.all())
    assert all(p.activites > 0 and p.activites_sans_composante == 0 for p in projets)
    assert sum(abs(p.taux_physique - p.taux_financier) >= 3 for p in projets) >= 6
    assert any(p.taux_physique > p.taux_financier for p in projets)
    assert any(p.taux_physique < p.taux_financier for p in projets)
    # le tableau de bord lit le PTBA de l'année en cours : il n'est jamais vide, et chaque activité
    # du projet y figure (voir ACTIVITES dans la commande)
    assert ActiviteVue.objects.filter(statut_ptba="approuve", annee=jour.year).count() == len(
        donnees_demo.ACTIVITES) * 8
    # un plan de l'an prochain, adopté par son comité, attend le bailleur
    assert [p.annee for p in Ptba.objects.filter(statut="soumis")] == [jour.year + 1]
    assert PtbaAvis.objects.filter(don_id__isnull=False).exists()
    # un dossier attend à chaque étape, un prêt est en vigueur, et aucun prêt n'a donné de don
    en_cours = Dossier.objects.filter(statut="en_cours")
    assert set(en_cours.values_list("etape", flat=True)) == set(ETAPES)
    assert [d.nature for d in Dossier.objects.filter(statut="en_vigueur")] == ["pret"]
    prets = Dossier.objects.filter(nature="pret").values_list("id", flat=True)
    assert not Don.objects.filter(dossier_id__in=list(prets)).exists()
    faites = Tache.objects.filter(statut="faite")
    assert faites.count() == 5 and all((tmp_path / str(t.document_id)).is_file() for t in faites)
    assert set(Tache.objects.values_list("statut", flat=True)) == {"a_faire", "en_cours", "a_corriger", "faite"}
    # chaque paiement d'un don qui exige l'accord du bailleur a le sien ; une demande l'attend encore
    exiges = Decaissement.objects.filter(accord_exige=True)
    obtenus = AvisBailleur.objects.filter(statut="obtenu")
    assert exiges.count() == obtenus.count() + 1 and AvisBailleur.objects.get(statut="demande")
    assert all((tmp_path / str(a.document_id)).is_file() for a in obtenus)
    direct = Decaissement.objects.get(paiement_direct=True)
    assert Versement.objects.get(decaissement_id=direct.id).montant_recu == direct.montant
