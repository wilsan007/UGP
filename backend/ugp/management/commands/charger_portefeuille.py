"""Dépose le portefeuille d'une organisation (un PIP en classeur, et les études qui l'accompagnent).

Tourne sous `ugp_app`, avec le contexte du gestionnaire désigné : la RLS décide, comme à l'écran. Tout ou rien.
`uv run python manage.py charger_portefeuille --gestionnaire g@b.dj --classeur pip.xlsx [--piece etude.docx]`
"""
import uuid
from pathlib import Path

from django.core.management.base import BaseCommand, CommandError
from django.db import connection, transaction

from ugp import fichiers
from ugp.contexte import ouvrir, verrouiller_ecriture
from ugp.models import (
    Document,
    DocumentVue,
    Domaine,
    Donateur,
    PortefeuilleComplement,
    PortefeuilleConvention,
    PortefeuilleFlux,
    Utilisateur,
)
from ugp.portefeuille import BAILLEURS, Illisible, codes_domaines, lire


class Command(BaseCommand):
    help = "Charge un programme d'investissement publié et ses pièces dans l'organisation d'un gestionnaire."

    def add_arguments(self, parser):
        parser.add_argument("--gestionnaire", required=True, help="Courriel du gestionnaire de la centrale")
        parser.add_argument("--classeur", required=True, type=Path)
        parser.add_argument("--piece", action="append", default=[], type=Path)

    def handle(self, *args, **options):
        with connection.cursor() as c:
            c.execute("SELECT current_user")
            if c.fetchone()[0] != "ugp_app":
                raise CommandError("Lancez avec ugp_app : sous ugp_owner la RLS ne bornerait rien.")
        auteur = Utilisateur.objects.filter(courriel=options["gestionnaire"].strip().lower()).first()
        if auteur is None:
            raise CommandError("Gestionnaire inconnu.")
        try:
            lu = lire(options["classeur"].read_bytes())
            pieces = [(chemin, self._contenu(chemin)) for chemin in [options["classeur"], *options["piece"]]]
        except (Illisible, OSError) as erreur:
            raise CommandError(str(erreur)) from erreur
        ecrits = []
        try:
            with transaction.atomic():
                if not ouvrir(auteur.pk) or auteur.role != "gestionnaire" or not auteur.est_centrale:
                    raise CommandError("Ce compte n'est pas un gestionnaire actif de la centrale.")
                verrouiller_ecriture()
                deposes = [self._deposer(auteur, chemin, *contenu, ecrits) for chemin, contenu in pieces]
                self._conventions(auteur, deposes[0], lu.lignes)
        except BaseException:  # une transaction refusée ne laisse pas de fichier orphelin
            for identifiant in ecrits:
                fichiers.effacer(identifiant)
            raise
        self.stdout.write(f"{len(lu.lignes)} convention(s), {len(pieces)} document(s).")
        for ecart in lu.ecarts:
            self.stdout.write(f"Écart dans le fichier — {ecart}")
        for ligne in lu.lignes:
            if ligne.a_verifier:
                self.stdout.write(f"À vérifier — ligne {ligne.numero} : {ligne.a_verifier}")

    @staticmethod
    def _contenu(chemin):
        contenu = chemin.read_bytes()
        mime = fichiers.type_du_contenu(contenu)
        if mime is None or len(contenu) > fichiers.TAILLE_MAX:
            raise CommandError(f"{chemin.name} : type refusé ou plus de 10 Mo.")
        try:
            fichiers.analyser(contenu)
        except fichiers.Refus as refus:
            raise CommandError(f"{chemin.name} : {refus.code}") from refus
        return contenu, mime

    @staticmethod
    def _deposer(auteur, chemin, contenu, mime, ecrits):
        empreinte = fichiers.empreinte(contenu)
        if Document.objects.filter(type="portefeuille", sha256=empreinte).exists():
            raise CommandError(f"{chemin.name} est déjà dans cette organisation.")
        piece = Document(id=uuid.uuid4(), org_id=auteur.org_id, type="portefeuille",
                         nom=fichiers.nom_affiche(chemin.name), mime=mime, taille=len(contenu), sha256=empreinte,
                         depose_par=auteur.pk)
        ecrits.append(piece.id)
        fichiers.ecrire(piece.id, contenu)
        piece.save(force_insert=True)
        return piece

    @staticmethod
    def _conventions(auteur, classeur, lignes):
        org = auteur.org_id
        donateurs = dict(Donateur.objects.values_list("code", "id"))
        for code in sorted({x.bailleur for x in lignes} - set(donateurs)):
            nom, genre, pays = BAILLEURS.get(code, (code, "autre", None))
            donateurs[code] = Donateur.objects.create(org_id=org, code=code, nom=nom, type=genre, pays=pays).id
        domaines = dict(Domaine.objects.values_list("nom", "id"))
        nouveaux = [nom for nom in dict.fromkeys(x.secteur for x in lignes) if nom not in domaines]
        for nom, code in codes_domaines(nouveaux, Domaine.objects.values_list("code", flat=True)).items():
            domaines[nom] = Domaine.objects.create(org_id=org, code=code, nom=nom).id
        # un PIP mis à jour garde ce qui a été saisi sur le précédent : même intitulé, même donateur, et un seul
        anciens = {}
        for c in PortefeuilleConvention.objects.filter(nature="don", document_id=DocumentVue.objects.filter(
                id__in=PortefeuilleConvention.objects.values("document_id")).order_by("-depose_le", "nom")
                .values("id")[:1]):
            anciens.setdefault((c.intitule, c.donateur_id), []).append(c.id)
        saisis = PortefeuilleComplement.objects.in_bulk()
        for x in lignes:
            convention = PortefeuilleConvention.objects.create(
                org_id=org, document_id=classeur.id, ligne=x.numero, intitule=x.intitule, nature=x.nature,
                donateur_id=donateurs[x.bailleur], domaine_id=domaines[x.secteur], montant=x.montant,
                a_verifier=x.a_verifier)
            for annee, genre, montant in x.flux:
                PortefeuilleFlux.objects.create(org_id=org, convention_id=convention.id, annee=annee, genre=genre,
                                                montant=montant)
            precedents = anciens.get((x.intitule, donateurs[x.bailleur]), []) if x.nature == "don" else []
            if len(precedents) == 1 and (k := saisis.get(precedents[0])):
                # le cumul date d'avant ce fichier : il se ressaisit
                PortefeuilleComplement.objects.create(
                    id=convention.id, org_id=org, date_debut=k.date_debut, date_fin=k.date_fin, ugp=k.ugp,
                    agence_execution=k.agence_execution)
