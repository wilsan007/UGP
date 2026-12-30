"""Amorçage d'une base vide : devises, organisation, entité centrale, circuit, premier administrateur.

Lancé par `ugp_owner` : `UGP_ROLE=proprietaire uv run python manage.py amorcer`.
Le mot de passe provisoire n'est affiché qu'une fois : il devra être changé à la première connexion.
"""
import secrets
import uuid

from django.conf import settings
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction

from ugp.models import CircuitEtape, Devise, Entite, Organisation, SeuilPassation, Utilisateur

DEVISES = [("DJF", "Franc de Djibouti", 0), ("USD", "Dollar des États-Unis", 2), ("EUR", "Euro", 2)]
# Le seuil des marchés (plan, §7.7) : une donnée datée, pas une constante du code. Posé à l'amorçage.
SEUIL_PASSATION = ("2000-01-01", "5000000")
CIRCUIT = [
    (1, "Responsable du ministère", "entite", "responsable_entite"),
    (2, "Contrôle de la centrale", "centrale", "gestionnaire"),
    (3, "Directeur", "centrale", "decideur"),
]


class Command(BaseCommand):
    help = "Crée la première organisation, son circuit de signature et son administrateur."

    def add_arguments(self, parser):
        parser.add_argument("--nom", default="Administration", help="Nom de l'organisation")
        parser.add_argument("--devise", default="DJF", help="Devise de référence")
        parser.add_argument("--courriel", default="admin@ugp.local", help="Courriel du premier administrateur")

    def handle(self, *args, **options):
        if not settings.PROPRIETAIRE:
            raise CommandError("Lancez avec UGP_ROLE=proprietaire : l'amorçage écrit hors RLS.")
        if Organisation.objects.exists():
            raise CommandError("Une organisation existe déjà : amorçage refusé.")
        courriel = options["courriel"].strip().lower()
        mdp = secrets.token_urlsafe(12)
        with transaction.atomic():
            for code, nom, decimales in DEVISES:  # les devises n'ont pas d'org_id : Rejouable
                Devise.objects.bulk_create([Devise(code=code, nom=nom, decimales=decimales)], ignore_conflicts=True)
            org = Organisation.objects.create(nom=options["nom"], devise_reference=options["devise"])
            centrale = Entite.objects.create(
                org_id=org.id, code="ADM", nom="Administration centrale", type="centrale")
            for rang, libelle, cote, role in CIRCUIT:
                CircuitEtape.objects.create(org_id=org.id, rang=rang, libelle=libelle, cote=cote, role=role)
            admin = Utilisateur(id=uuid.uuid4(), courriel=courriel, nom_complet="Administrateur",
                                fonction="Administrateur", org_id=org.id, entite_id=centrale.id,
                                role="administrateur")
            admin.set_password(mdp)
            admin.save(force_insert=True)
            SeuilPassation.objects.create(org_id=org.id, date_effet=SEUIL_PASSATION[0], montant=SEUIL_PASSATION[1],
                                           par=admin.id)
        self.stdout.write(self.style.SUCCESS("Organisation créée."))
        self.stdout.write(f"Administrateur : {courriel}")
        self.stdout.write(f"Mot de passe provisoire (affiché une seule fois) : {mdp}")
