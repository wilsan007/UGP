"""Ajoute une organisation (un tenant) à une base déjà amorcée. Ses données sont invisibles des autres (RLS).

`UGP_ROLE=proprietaire uv run python manage.py creer_organisation --nom "…" --admin a@b.dj --gestionnaire g@b.dj`
Les mots de passe provisoires ne s'affichent qu'une fois ; chacun change le sien à la première connexion.
"""
from django.conf import settings
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction

from ugp.models import Organisation, Utilisateur
from ugp.organisations import creer


class Command(BaseCommand):
    help = "Crée une organisation isolée : centrale, circuit de signature, administrateur et gestionnaire."

    def add_arguments(self, parser):
        parser.add_argument("--nom", required=True)
        parser.add_argument("--devise", default="DJF", help="Devise de référence")
        parser.add_argument("--admin", required=True, help="Courriel de l'administrateur")
        parser.add_argument("--gestionnaire", help="Courriel du gestionnaire de la centrale")

    def handle(self, *args, **options):
        if not settings.PROPRIETAIRE:
            raise CommandError("Lancez avec UGP_ROLE=proprietaire : le site ne crée pas d'organisation.")
        nom = options["nom"].strip()
        courriels = [c.strip().lower() for c in (options["admin"], options["gestionnaire"]) if c and c.strip()]
        if not nom or Organisation.objects.filter(nom=nom).exists():
            raise CommandError("Ce nom est vide ou déjà pris.")
        if len(set(courriels)) != len(courriels) or Utilisateur.objects.filter(courriel__in=courriels).exists():
            raise CommandError("Un courriel ne sert qu'à un compte, toutes organisations confondues.")
        with transaction.atomic():
            org, acces = creer(nom, options["devise"], *courriels)
        self.stdout.write(f"Organisation créée : {org.nom} ({org.id})")
        for courriel, mdp in acces:
            self.stdout.write(f"{courriel} : {mdp}")
