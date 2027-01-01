"""La revue annuelle de l'audit : la chaîne est-elle intacte, et que dit l'année ?

Une fois par an (et avant toute remise), `manage.py revoir_audit` relit chaque organisation : l'intégrité de la
chaîne d'empreintes, le nombre d'écritures et de lectures sensibles, les connexions et les refus. Elle
**n'écrit rien** et affiche la dernière empreinte de chaque organisation, à copier hors du serveur (plan, §11) :
une copie gardée ailleurs est la seule preuve qu'un `ugp_owner` n'a pas réécrit sa propre histoire.
"""
from datetime import date

from django.conf import settings
from django.core.management.base import BaseCommand, CommandError
from django.db import connection
from django.utils import timezone


class Command(BaseCommand):
    help = "Revue annuelle : intégrité de la chaîne d'audit, écritures, lectures sensibles, connexions et refus."

    def add_arguments(self, parser):
        parser.add_argument("--annee", type=int, default=None,
                            help="L'année revue (par défaut : l'année en cours, dans le fuseau du serveur).")

    def handle(self, *args, **options):
        if not settings.PROPRIETAIRE:
            raise CommandError("Lancez avec UGP_ROLE=proprietaire : sous ugp_app la RLS bornerait la lecture.")
        annee = options["annee"] or timezone.localdate().year
        debut, fin = date(annee, 1, 1), date(annee + 1, 1, 1)
        with connection.cursor() as c:
            c.execute("SELECT id, nom FROM organisation ORDER BY nom")
            organisations = c.fetchall()
            if not organisations:
                self.stdout.write("Aucune organisation : rien à revoir.")
                return
            for identifiant, nom in organisations:
                c.execute("SELECT verifier_audit(%s)", [identifiant])
                alerte = c.fetchone()[0]
                c.execute("""SELECT count(*) FILTER (WHERE action <> 'SELECT'),
                                    count(*) FILTER (WHERE action = 'SELECT'),
                                    count(*) FILTER (WHERE adresse_ip IS NOT NULL)
                             FROM journal_audit WHERE org_id = %s AND survenu_le >= %s AND survenu_le < %s""",
                          [identifiant, debut, fin])
                ecritures, lectures, avec_ip = c.fetchone()
                c.execute("""SELECT count(*) FILTER (WHERE resultat = 'reussie'),
                                    count(*) FILTER (WHERE resultat = 'refusee')
                             FROM session_utilisateur WHERE org_id = %s AND debut >= %s AND debut < %s""",
                          [identifiant, debut, fin])
                sessions, refus = c.fetchone()
                c.execute("SELECT empreinte FROM journal_audit WHERE org_id = %s ORDER BY id DESC LIMIT 1",
                          [identifiant])
                derniere = c.fetchone()
                self.stdout.write(f"\n{nom} ({identifiant}) — année {annee}")
                self.stdout.write("  chaîne d'audit : "
                                  + ("intacte" if alerte is None else f"ALTÉRÉE à la ligne {alerte}"))
                self.stdout.write(f"  écritures : {ecritures}, lectures sensibles : {lectures}, "
                                  f"lignes avec adresse : {avec_ip}")
                self.stdout.write(f"  connexions : {sessions}, tentatives refusées : {refus}")
                self.stdout.write("  dernière empreinte : "
                                  + (derniere[0].hex() if derniere and derniere[0] else "(aucune)"))
