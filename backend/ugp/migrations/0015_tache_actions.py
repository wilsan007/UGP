"""Actions d'une tâche : les étapes libres qu'on coche avant sa finalisation (plan, §7.2 ter).

La tâche reste faite par le dépôt de sa pièce : ses actions disent où l'on en est.
"""
from pathlib import Path

from django.db import migrations

SQL = Path(__file__).parent / "sql" / "16_tache_actions.sql"


class Migration(migrations.Migration):
    dependencies = [("ugp", "0014_avis_ptba")]
    operations = [migrations.RunSQL(SQL.read_text(encoding="utf-8"), reverse_sql=migrations.RunSQL.noop)]
