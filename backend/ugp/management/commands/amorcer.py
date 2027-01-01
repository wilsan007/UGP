"""Amorçage d'une base vide : devises, organisation, entité centrale, circuit, premier administrateur.

Lancé par `ugp_owner` : `UGP_ROLE=proprietaire uv run python manage.py amorcer`.
Le mot de passe provisoire n'est affiché qu'une fois : il devra être changé à la première connexion.
"""
from django.conf import settings
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction

from ugp.models import Organisation
from ugp.organisations import creer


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
            raise CommandError("Une organisation existe déjà : pour en ajouter une, `creer_organisation`.")
        courriel = options["courriel"].strip().lower()
        with transaction.atomic():
            _, [(_, mdp)] = creer(options["nom"], options["devise"], courriel)
        self.stdout.write(self.style.SUCCESS("Organisation créée."))
        self.stdout.write(f"Administrateur : {courriel}")
        self.stdout.write(f"Mot de passe provisoire (affiché une seule fois) : {mdp}")
