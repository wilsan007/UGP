"""Les codes attribués par la base : compteur par organisation et par préfixe, registre qui ne rend jamais un code
(demande du 01/01/2027). Un dossier, un don et un projet sans code reçoivent PRÉFIXE-ANNÉE-NUMÉRO ; le gestionnaire
peut le remplacer avant que le dossier n'avance.
"""
from pathlib import Path

from django.db import migrations

SQL = Path(__file__).parent / "sql" / "25_codes.sql"


class Migration(migrations.Migration):
    dependencies = [("ugp", "0021_vitesse_pieces")]
    operations = [migrations.RunSQL(SQL.read_text(encoding="utf-8"), reverse_sql=migrations.RunSQL.noop)]
