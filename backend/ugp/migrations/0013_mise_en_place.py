"""Conditions de l'accord, équipe et compte du projet, passage en exécution contrôlé.

`0012` (accord du bailleur) la précède : l'ordre des fichiers SQL le suit (13, 14, 15).
"""
from pathlib import Path

from django.db import migrations

SQL = Path(__file__).parent / "sql" / "14_mise_en_place.sql"


class Migration(migrations.Migration):
    dependencies = [("ugp", "0012_avis_bailleur")]
    operations = [migrations.RunSQL(SQL.read_text(encoding="utf-8"), reverse_sql=migrations.RunSQL.noop)]
