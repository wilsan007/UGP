"""Dossiers : visa, préparation, approbation du bailleur, preuve juridique ; dates limites et leur report."""
from pathlib import Path

from django.db import migrations

SQL = Path(__file__).parent / "sql" / "11_dossier_etapes.sql"


class Migration(migrations.Migration):
    dependencies = [("ugp", "0009_suivi_taches")]
    operations = [migrations.RunSQL(SQL.read_text(encoding="utf-8"), reverse_sql=migrations.RunSQL.noop)]
