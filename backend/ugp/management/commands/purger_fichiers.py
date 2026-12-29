"""Efface les fichiers déposés sans ligne en base, vieux de plus de 24 heures (plan, lot 5)."""
import time
from pathlib import Path

from django.conf import settings
from django.core.management.base import BaseCommand, CommandError

from ugp.models import Document

HEURES = 24


class Command(BaseCommand):
    help = "Efface les fichiers du dossier des pièces jointes qui n'ont plus de ligne `document`."

    def handle(self, *args, **options):
        if not settings.PROPRIETAIRE:
            raise CommandError("Lancez avec UGP_ROLE=proprietaire : sous ugp_app la RLS cache les documents.")
        dossier = Path(settings.DOSSIER_FICHIERS)
        if not dossier.exists():
            self.stdout.write("Aucun dossier de fichiers : rien à faire.")
            return
        connus = {str(identifiant) for identifiant in Document.objects.values_list("id", flat=True)}
        limite = time.time() - HEURES * 3600
        effaces = 0
        for fichier in dossier.iterdir():
            if not fichier.is_file() or fichier.name in connus or fichier.stat().st_mtime > limite:
                continue
            fichier.unlink()
            effaces += 1
        self.stdout.write(f"{effaces} fichier(s) sans ligne en base effacé(s).")
