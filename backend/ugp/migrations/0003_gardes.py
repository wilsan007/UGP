"""Gardes issues de l'audit : rang de signature manquant, entité centrale, dernier administrateur."""
from pathlib import Path

from django.db import migrations

SQL = Path(__file__).parent / "sql" / "04_gardes.sql"


class Migration(migrations.Migration):
    dependencies = [("ugp", "0002_tables_et_vues")]
    operations = [migrations.RunSQL(SQL.read_text(encoding="utf-8"), reverse_sql=migrations.RunSQL.noop)]
