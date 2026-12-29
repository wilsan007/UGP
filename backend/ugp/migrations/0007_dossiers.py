"""Dossiers de financement : requête, ratification, entrée en vigueur ; le don en naît (lot 14)."""
from pathlib import Path

from django.db import migrations

SQL = Path(__file__).parent / "sql" / "08_dossiers.sql"


class Migration(migrations.Migration):
    dependencies = [("ugp", "0006_regles_decidees")]
    operations = [migrations.RunSQL(SQL.read_text(encoding="utf-8"), reverse_sql=migrations.RunSQL.noop)]
