"""UGP en charge et agence d'exécution d'un don ; dates, UGP, agence et décaissements cumulés d'un don du PIP."""
from pathlib import Path

from django.db import migrations

SQL = Path(__file__).parent / "sql" / "20_suivi_don.sql"


class Migration(migrations.Migration):
    dependencies = [("ugp", "0018_isolation")]
    operations = [migrations.RunSQL(SQL.read_text(encoding="utf-8"), reverse_sql=migrations.RunSQL.noop)]
