"""Une dérogation dépassée par une hausse du montant peut être redemandée."""
from pathlib import Path

from django.db import migrations

SQL = Path(__file__).parent / "sql" / "05_derogations.sql"


class Migration(migrations.Migration):
    dependencies = [("ugp", "0003_gardes")]
    operations = [migrations.RunSQL(SQL.read_text(encoding="utf-8"), reverse_sql=migrations.RunSQL.noop)]
