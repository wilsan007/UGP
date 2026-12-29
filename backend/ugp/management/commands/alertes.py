"""Alertes de la nuit : une transaction par compte actif, son contexte ouvert, ses alertes (§7.6).

La commande tourne sous `ugp_app` : la RLS garantit que chacun ne reçoit que ce qu'il a le droit de voir.
"""
from django.core.management.base import BaseCommand, CommandError
from django.db import connection, transaction

from ugp.alertes import alertes_pour
from ugp.contexte import ouvrir
from ugp.models import Utilisateur


class Command(BaseCommand):
    help = "Crée les alertes du jour pour chaque compte actif ; `ON CONFLICT DO NOTHING` évite les doublons."

    def handle(self, *args, **options):
        with connection.cursor() as c:
            c.execute("SELECT current_user")
            if c.fetchone()[0] != "ugp_app":
                raise CommandError("Lancez avec ugp_app : sous ugp_owner la RLS ne bornerait rien.")
        crees = 0
        for utilisateur in Utilisateur.objects.filter(is_active=True).order_by("courriel"):
            with transaction.atomic():
                if not ouvrir(utilisateur.pk, ""):
                    continue  # compte désactivé ou entité fermée : aucune alerte
                for alerte in alertes_pour(utilisateur):
                    with connection.cursor() as c:
                        c.execute("""INSERT INTO notification(org_id, utilisateur_id, type, cle, message, lien)
                                     VALUES (app_org(), app_user(), %s, %s, %s, %s)
                                     ON CONFLICT (utilisateur_id, cle) DO NOTHING""",
                                  [alerte["type"], alerte["cle"], alerte["message"], alerte["lien"]])
                        crees += c.rowcount
        self.stdout.write(f"{crees} alerte(s) créée(s).")
