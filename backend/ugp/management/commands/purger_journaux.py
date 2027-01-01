"""Efface la trace détaillée au-delà de sept jours et les connexions au-delà de douze mois (plan, §11).

Le journal d'audit, lui, ne s'efface pas : c'est la mémoire des gestes. Seules la trace des requêtes
(quand `TRACE_DETAILLEE` a été allumé pour une enquête) et les sessions anciennes s'en vont.
"""
from datetime import timedelta

from django.conf import settings
from django.core.management.base import BaseCommand, CommandError
from django.db import connection
from django.utils import timezone

JOURS_TRACE = 7
JOURS_CONNEXIONS = 365


class Command(BaseCommand):
    help = "Purge `journal_requete` (7 jours) et `session_utilisateur` (12 mois)."

    def handle(self, *args, **options):
        if not settings.PROPRIETAIRE:
            raise CommandError("Lancez avec UGP_ROLE=proprietaire : sous ugp_app la RLS cache ces journaux.")
        maintenant = timezone.now()
        with connection.cursor() as c:
            c.execute("DELETE FROM journal_requete WHERE survenu_le < %s",
                      [maintenant - timedelta(days=JOURS_TRACE)])
            trace = c.rowcount
            c.execute("DELETE FROM session_utilisateur WHERE debut < %s",
                      [maintenant - timedelta(days=JOURS_CONNEXIONS)])
            connexions = c.rowcount
        self.stdout.write(f"{trace} requête(s) de plus de {JOURS_TRACE} jours et {connexions} connexion(s) de plus "
                          f"de {JOURS_CONNEXIONS // 30} mois effacée(s).")
