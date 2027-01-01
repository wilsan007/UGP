"""Étanchéité entre organisations : comptes et seconds facteurs sous RLS, clés étrangères bornées à l'organisation,
suspension d'une organisation. Et le portefeuille (PIP) d'une organisation : ses fichiers, ses conventions, leurs flux.
"""
from pathlib import Path

from django.db import migrations

SQL = Path(__file__).parent / "sql" / "19_isolation.sql"


class Migration(migrations.Migration):
    # Les tables de Django et du double facteur doivent exister : leurs droits changent ici.
    dependencies = [("ugp", "0017_passation"), ("auth", "0012_alter_user_first_name_max_length"),
                    ("otp_totp", "0003_add_timestamps"), ("otp_static", "0003_add_timestamps")]
    operations = [migrations.RunSQL(SQL.read_text(encoding="utf-8"), reverse_sql=migrations.RunSQL.noop)]
