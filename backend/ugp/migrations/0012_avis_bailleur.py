"""Accord du bailleur sur un décaissement, et paiement direct par le bailleur.

`0011` (documents par famille) la précède : le type « non_objection » s'ajoute à sa liste, et sa pièce se range
dans la famille « projet » (12_documents.sql).
"""
from pathlib import Path

from django.db import migrations

SQL = Path(__file__).parent / "sql" / "13_avis_bailleur.sql"


class Migration(migrations.Migration):
    dependencies = [("ugp", "0011_documents")]
    operations = [migrations.RunSQL(SQL.read_text(encoding="utf-8"), reverse_sql=migrations.RunSQL.noop)]
