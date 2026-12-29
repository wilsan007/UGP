"""Suivi des tâches d'un projet ou d'un dossier : va-et-vient en ajout seul, « faite » avec un document (lot 14 bis)."""
from pathlib import Path

from django.db import migrations

SQL = Path(__file__).parent / "sql" / "10_suivi_taches.sql"


class Migration(migrations.Migration):
    dependencies = [("ugp", "0007_dossiers")]
    operations = [migrations.RunSQL(SQL.read_text(encoding="utf-8"), reverse_sql=migrations.RunSQL.noop)]
