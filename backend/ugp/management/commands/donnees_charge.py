"""Jeu de CHARGE fictif pour vérifier le critère du lot 10 : 200 dons, 500 projets, 20 000 décaissements.

Les déclencheurs sont désactivés le temps de l'insertion en masse (ils sont réactivés dans la même
transaction) : ce sont des données de mesure, pas un parcours métier. Refuse si `DEBUG` est faux.
"""
from django.conf import settings
from django.core.management.base import BaseCommand, CommandError
from django.db import connection, transaction
from psycopg import sql

from ugp.models import Domaine, Donateur, Entite, Organisation, Utilisateur

A_DESACTIVER = ["decaissement", "ptba_activite", "ptba", "projet_don", "projet", "versement", "don"]

DONS = """
INSERT INTO don (id, org_id, code, intitule, donateur_id, devise, montant_initial, date_signature,
                 date_debut, date_fin, statut, cree_par, sans_dossier_motif)
SELECT gen_random_uuid(), %(org)s, 'CHG-DON-' || lpad(i::text, 4, '0'), 'Don de charge ' || i, %(donateur)s,
       'USD', 1000000, current_date - 100, current_date - 100, current_date + 3000, 'actif', %(gestion)s,
       'Donnée de mesure'
FROM generate_series(1, 200) i
"""

VERSEMENTS = """
INSERT INTO versement (id, org_id, don_id, numero, date_prevue, montant_prevu, date_recue, montant_recu)
SELECT gen_random_uuid(), org_id, id, 1, current_date - 50, 500000, current_date - 50, 500000
FROM don WHERE code LIKE 'CHG-DON-%%'
"""

PROJETS = """
INSERT INTO projet (id, org_id, entite_id, code, intitule, domaine_id, responsable, date_debut, date_fin,
                    etape, statut, cree_par, reprise_motif)
SELECT gen_random_uuid(), %(org)s, %(entite)s, 'CHG-P-' || lpad(i::text, 4, '0'), 'Projet de charge ' || i,
       %(domaine)s, 'Chef de projet', current_date - 400, current_date + 400, 'execution', 'actif',
       %(gestion)s, 'Projet de charge'
FROM generate_series(1, 500) i
"""

ALLOCATIONS = """
WITH p AS (SELECT id, row_number() OVER (ORDER BY code) AS rn FROM projet WHERE code LIKE 'CHG-P-%%'),
     d AS (SELECT id, row_number() OVER (ORDER BY code) AS rn FROM don WHERE code LIKE 'CHG-DON-%%')
INSERT INTO projet_don (id, org_id, entite_id, projet_id, don_id, montant_alloue)
SELECT gen_random_uuid(), %(org)s, %(entite)s, p.id, d.id, 4000
FROM p JOIN d ON d.rn = ((p.rn - 1) %% 200) + 1
"""

PTBAS = """
INSERT INTO ptba (id, org_id, entite_id, projet_id, annee, version, statut, cree_par)
SELECT gen_random_uuid(), org_id, entite_id, id, extract(year FROM current_date)::smallint, 1, 'approuve',
       %(gestion)s
FROM projet WHERE code LIKE 'CHG-P-%%'
"""

ACTIVITES = """
INSERT INTO ptba_activite (id, org_id, entite_id, projet_id, ptba_id, cle, numero, intitule, responsable,
                           don_id, trimestre_debut, trimestre_fin, budget)
SELECT gen_random_uuid(), t.org_id, t.entite_id, t.projet_id, t.id, gen_random_uuid(), 1,
       'Activité de charge', 'Chef de projet', pd.don_id, 1, 4, 16000
FROM ptba t JOIN projet_don pd ON pd.projet_id = t.projet_id
WHERE t.version = 1 AND t.statut = 'approuve' AND t.annee = extract(year FROM current_date)::smallint
  AND t.projet_id IN (SELECT id FROM projet WHERE code LIKE 'CHG-P-%%')
"""

DECAISSEMENTS = """
WITH lignes AS (
  SELECT row_number() OVER () AS n, a.id, a.org_id, a.entite_id, a.projet_id, a.don_id
  FROM ptba_activite a CROSS JOIN generate_series(1, 40) i
  WHERE a.intitule = 'Activité de charge'
)
INSERT INTO decaissement (id, org_id, entite_id, projet_id, don_id, activite_id, numero, objet,
                          beneficiaire, montant, date_operation, statut, cree_par, paye_le,
                          reference_paiement)
SELECT gen_random_uuid(), org_id, entite_id, projet_id, don_id, id,
       'CHG-' || lpad(n::text, 6, '0'), 'Paiement de charge ' || n, 'Fournisseur fictif', 10,
       current_date, 'paye', %(gestion)s, current_date, 'VIR-' || n
FROM lignes
"""


class Command(BaseCommand):
    help = "Insère 200 dons, 500 projets et 20 000 décaissements fictifs pour mesurer le tableau de bord."

    def handle(self, *args, **options):
        if not settings.DEBUG:
            raise CommandError("Refusé : DEBUG est faux. Ces données ne vont pas en production.")
        if not settings.PROPRIETAIRE:
            raise CommandError("Lancez avec UGP_ROLE=proprietaire : la charge s'insère hors déclencheurs.")
        org = Organisation.objects.first()
        if org is None:
            raise CommandError("Lancez d'abord `amorcer`.")
        if Organisation.objects.count() > 1:
            raise CommandError("Plusieurs organisations : la charge se mesure sur une base qui n'en a qu'une.")
        params = {"org": org.id, "gestion": Utilisateur.objects.filter(role="gestionnaire").first().pk,
                  "donateur": Donateur.objects.first().pk, "domaine": Domaine.objects.first().pk,
                  "entite": Entite.objects.filter(type="ministere").first().pk}
        with transaction.atomic():
            for table in A_DESACTIVER:  # noms fixes, jamais de saisie : psycopg échappe l'identifiant
                with connection.cursor() as c:
                    c.execute(sql.SQL("ALTER TABLE {} DISABLE TRIGGER USER").format(sql.Identifier(table)))
            for requete in (DONS, VERSEMENTS, PROJETS, ALLOCATIONS, PTBAS, ACTIVITES, DECAISSEMENTS):
                with connection.cursor() as c:
                    c.execute(requete, params)
            for table in A_DESACTIVER:  # réactivés dans la même transaction, même en cas d'échec
                with connection.cursor() as c:
                    c.execute(sql.SQL("ALTER TABLE {} ENABLE TRIGGER USER").format(sql.Identifier(table)))
        with connection.cursor() as c:
            c.execute("ANALYZE")
        self.stdout.write("Charge insérée : 200 dons, 500 projets, 20 000 décaissements.")
