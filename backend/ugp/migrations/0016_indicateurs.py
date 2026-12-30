"""Indicateurs de résultats d'un projet : départ, cible révisée par ligne datée, mesure par la mise à jour (lot 17).

Seule une mise à jour validée compte dans les résultats (v_indicateur).
"""
from pathlib import Path

from django.db import migrations

SQL = Path(__file__).parent / "sql" / "17_indicateurs.sql"


class Migration(migrations.Migration):
    dependencies = [("ugp", "0015_tache_actions")]
    operations = [migrations.RunSQL(SQL.read_text(encoding="utf-8"), reverse_sql=migrations.RunSQL.noop)]
