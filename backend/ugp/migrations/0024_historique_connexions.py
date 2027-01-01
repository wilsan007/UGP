"""Historique d'un projet et d'une tâche, et journal des connexions (demande du 01/01/2027).

La base écrit déjà tout dans `journal_audit`, chaîné par empreinte. Cette migration lui ajoute la session
qui a produit chaque écriture, la table des sessions (`session_utilisateur`), la trace détaillée
(`journal_requete`, éteinte par défaut) et les deux fonctions qui relisent l'audit pour un objet.
"""
from pathlib import Path

from django.db import migrations

SQL = Path(__file__).parent / "sql" / "27_historique_connexions.sql"


class Migration(migrations.Migration):
    dependencies = [("ugp", "0023_actions_financement")]
    operations = [migrations.RunSQL(SQL.read_text(encoding="utf-8"), reverse_sql=migrations.RunSQL.noop)]
