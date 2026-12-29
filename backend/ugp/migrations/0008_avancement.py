"""Avancement calculé sur les activités planifiées ; composantes de la convention ; importance d'une activité."""
from pathlib import Path

from django.db import migrations

SQL = Path(__file__).parent / "sql" / "09_avancement.sql"


class Migration(migrations.Migration):
    dependencies = [("ugp", "0007_dossiers")]
    operations = [migrations.RunSQL(SQL.read_text(encoding="utf-8"), reverse_sql=migrations.RunSQL.noop)]
