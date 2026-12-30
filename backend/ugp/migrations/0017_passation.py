"""Passation : seuil daté, consultation et offres reçues (plan, §7.7, lot 18a).

La procédure (commission ou interne) découle du seuil converti à la date du TDR ; le mieux-disant se calcule.
"""
from pathlib import Path

from django.db import migrations

SQL = Path(__file__).parent / "sql" / "18_passation.sql"


class Migration(migrations.Migration):
    dependencies = [("ugp", "0016_indicateurs")]
    operations = [migrations.RunSQL(SQL.read_text(encoding="utf-8"), reverse_sql=migrations.RunSQL.noop)]
