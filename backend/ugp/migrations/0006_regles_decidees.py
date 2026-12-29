"""PTBA sous l'engagé refusé à la soumission, projet fermé figé, dérogation liée au bénéficiaire et à l'objet."""
from pathlib import Path

from django.db import migrations

SQL = Path(__file__).parent / "sql" / "07_regles_decidees.sql"


class Migration(migrations.Migration):
    dependencies = [("ugp", "0005_circuit")]
    operations = [migrations.RunSQL(SQL.read_text(encoding="utf-8"), reverse_sql=migrations.RunSQL.noop)]
