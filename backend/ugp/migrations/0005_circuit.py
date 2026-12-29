"""Une étape du circuit de signature peut être supprimée, sauf la dernière."""
from pathlib import Path

from django.db import migrations

SQL = Path(__file__).parent / "sql" / "06_circuit.sql"


class Migration(migrations.Migration):
    dependencies = [("ugp", "0004_derogations")]
    operations = [migrations.RunSQL(SQL.read_text(encoding="utf-8"), reverse_sql=migrations.RunSQL.noop)]
