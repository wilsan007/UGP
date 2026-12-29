"""PTBA : préparation dès la signature, adoption par le comité de pilotage, avis du bailleur."""
from pathlib import Path

from django.db import migrations

SQL = Path(__file__).parent / "sql" / "15_avis_ptba.sql"


class Migration(migrations.Migration):
    dependencies = [("ugp", "0013_mise_en_place")]
    operations = [migrations.RunSQL(SQL.read_text(encoding="utf-8"), reverse_sql=migrations.RunSQL.noop)]
