"""Schéma, sécurité et règles : le SQL vérifié par plan/sql/verifier.sh, joué tel quel.

Utilisateur est déclaré dès cette migration car django_otp en dépend (« __first__ »).
Après la première mise en production, ce fichier et son SQL ne changent plus : on ajoute 0003, 0004…
"""
import uuid
from pathlib import Path

from django.db import migrations, models

SQL = Path(__file__).parent / "sql"


def lire(nom):
    return migrations.RunSQL((SQL / nom).read_text(encoding="utf-8"), reverse_sql=migrations.RunSQL.noop)


class Migration(migrations.Migration):
    initial = True
    dependencies = []
    operations = [
        lire("01_tables.sql"),
        lire("02_securite.sql"),
        lire("03_regles.sql"),
        migrations.CreateModel(
            name="Utilisateur",
            fields=[
                ("password", models.CharField(max_length=128, verbose_name="password")),
                ("last_login", models.DateTimeField(blank=True, null=True, verbose_name="last login")),
                ("id", models.UUIDField(default=uuid.uuid4, primary_key=True, serialize=False)),
                ("courriel", models.TextField(unique=True)),
                ("nom_complet", models.TextField()),
                ("fonction", models.TextField(default="")),
                ("org_id", models.UUIDField()),
                ("entite_id", models.UUIDField()),
                ("role", models.TextField()),
                ("is_active", models.BooleanField(default=True)),
                ("doit_changer_mdp", models.BooleanField(default=True)),
                ("langue", models.CharField(default="fr", max_length=2)),
            ],
            options={"db_table": "utilisateur", "managed": False},
        ),
    ]
