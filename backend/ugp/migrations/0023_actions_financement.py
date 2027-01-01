"""Les colonnes d'action du module Financements : le tableau dynamique repris de Compta — une colonne par action,
une case par dossier, la preuve obligatoire pour cocher (demande du 01/01/2027).
"""
from pathlib import Path

from django.db import migrations

SQL = Path(__file__).parent / "sql" / "26_actions_financement.sql"


class Migration(migrations.Migration):
    dependencies = [("ugp", "0022_codes")]
    operations = [migrations.RunSQL(SQL.read_text(encoding="utf-8"), reverse_sql=migrations.RunSQL.noop)]
