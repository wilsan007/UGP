"""Une table par famille de documents, chacune avec ses droits ; besoin d'un ministère ; part rendue par un projet clos."""
from pathlib import Path

from django.db import migrations

SQL = Path(__file__).parent / "sql" / "12_documents.sql"


class Migration(migrations.Migration):
    dependencies = [("ugp", "0010_dossier_etapes")]
    operations = [migrations.RunSQL(SQL.read_text(encoding="utf-8"), reverse_sql=migrations.RunSQL.noop)]
