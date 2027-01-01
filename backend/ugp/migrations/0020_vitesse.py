"""Lectures plus rapides, mêmes chiffres : index des décaissements, avancement sans conversion inutile."""
from pathlib import Path

from django.db import migrations

SQL = Path(__file__).parent / "sql" / "23_vitesse.sql"


class Migration(migrations.Migration):
    dependencies = [("ugp", "0019_suivi_don")]
    operations = [migrations.RunSQL(SQL.read_text(encoding="utf-8"), reverse_sql=migrations.RunSQL.noop)]
