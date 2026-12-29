"""Conditions de l'accord, équipe et compte du projet, passage en exécution contrôlé.

`0011` est prise par `lot-14c-documents`, `0012` par `lot-16-avis-bailleur` : à enchaîner à la fusion.
"""
from pathlib import Path

from django.db import migrations

SQL = Path(__file__).parent / "sql" / "14_mise_en_place.sql"


class Migration(migrations.Migration):
    dependencies = [("ugp", "0010_dossier_etapes")]
    operations = [migrations.RunSQL(SQL.read_text(encoding="utf-8"), reverse_sql=migrations.RunSQL.noop)]
