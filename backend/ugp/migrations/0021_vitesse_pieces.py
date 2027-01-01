"""Les pièces d'un projet, d'un don ou d'un dossier se lisent par un index."""
from pathlib import Path

from django.db import migrations

SQL = Path(__file__).parent / "sql" / "24_vitesse_pieces.sql"


class Migration(migrations.Migration):
    dependencies = [("ugp", "0020_vitesse")]
    operations = [migrations.RunSQL(SQL.read_text(encoding="utf-8"), reverse_sql=migrations.RunSQL.noop)]
