"""Ferme (ou rouvre) l'accès d'une organisation entière. Rien n'est effacé ; l'effet vaut dès la requête suivante."""
from django.conf import settings
from django.core.management.base import BaseCommand, CommandError

from ugp.models import Organisation


class Command(BaseCommand):
    help = "Suspend une organisation : aucun de ses comptes ne lit ni n'écrit plus rien."

    def add_arguments(self, parser):
        parser.add_argument("id", help="Identifiant de l'organisation")
        parser.add_argument("--rouvrir", action="store_true")

    def handle(self, *args, **options):
        if not settings.PROPRIETAIRE:
            raise CommandError("Lancez avec UGP_ROLE=proprietaire.")
        if not Organisation.objects.filter(pk=options["id"]).update(actif=options["rouvrir"]):
            raise CommandError("Organisation inconnue.")
        self.stdout.write("Organisation rouverte." if options["rouvrir"] else "Organisation suspendue.")
