"""Le journal d'audit, lisible : qui, sur quoi, et ce qui a changé."""
import json
from uuid import UUID

from django.db import connection

IGNORES = {"id", "org_id"}  # déjà donnés par la ligne elle-même
LIBELLES = ("numero", "code", "courriel", "intitule", "libelle", "nom")  # le premier présent nomme l'objet


class SansFlottant(json.JSONDecoder):
    """Un montant gardé en jsonb est relu en texte : un nombre flottant perdrait des centimes."""

    def __init__(self, **options):
        super().__init__(**options | {"parse_float": str})


def changements(ligne):
    """Une modification ne rend que les champs modifiés ; une création ou une suppression, les champs remplis."""
    avant, apres = ligne.avant or {}, ligne.apres or {}
    return [(champ, avant.get(champ), apres.get(champ)) for champ in {**avant, **apres}
            if champ not in IGNORES and avant.get(champ) != apres.get(champ)]


def objet(ligne):
    valeurs = ligne.apres or ligne.avant or {}
    return next((str(valeurs[champ]) for champ in LIBELLES if valeurs.get(champ)), None)


def _uuid(valeur):
    try:
        return str(UUID(valeur)) if isinstance(valeur, str) and len(valeur) == 36 else None
    except ValueError:
        return None


def noms(lignes):
    """{identifiant: nom} pour toute la page, en une requête et sous la RLS du lecteur."""
    cherches = {_uuid(valeur) for ligne in lignes for _, *valeurs in changements(ligne) for valeur in valeurs}
    cherches |= {str(ligne.acteur_id) for ligne in lignes if ligne.acteur_id}
    with connection.cursor() as c:
        c.execute("""SELECT x.id::text, x.nom FROM (
                       SELECT id, nom_complet AS nom FROM v_utilisateur
                       UNION ALL SELECT id, nom FROM entite
                       UNION ALL SELECT id, nom FROM domaine
                       UNION ALL SELECT id, nom FROM donateur
                       UNION ALL SELECT id, code FROM don
                       UNION ALL SELECT id, code FROM dossier
                       UNION ALL SELECT id, code FROM projet
                       UNION ALL SELECT id, numero FROM decaissement
                       UNION ALL SELECT id, intitule FROM composante
                       UNION ALL SELECT id, intitule FROM tache
                       UNION ALL SELECT id, nom FROM projet_membre
                       UNION ALL SELECT id, intitule FROM compte_projet
                       UNION ALL SELECT id, nom FROM document
                       UNION ALL SELECT id, intitule FROM portefeuille_convention
                       UNION ALL SELECT id, intitule FROM ptba_activite
                       UNION ALL SELECT id, intitule FROM indicateur
                       UNION ALL SELECT id, intitule FROM consultation
                       UNION ALL SELECT id, soumissionnaire FROM offre
                       UNION ALL SELECT id, intitule FROM composante
                       UNION ALL SELECT id, intitule FROM jalon) x
                     WHERE x.id = ANY(%s::uuid[])""", [list(cherches - {None})])
        return dict(c.fetchall())
