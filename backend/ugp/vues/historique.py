"""L'historique d'un projet et d'une tâche, relu dans le journal d'audit (demande du 01/01/2027).

Rien ne s'écrit ici : la base a déjà enregistré chaque création, chaque modification et chaque suppression,
avec l'auteur, l'instant, l'adresse et la session. `historique_projet` et `historique_tache` rassemblent ces
lignes pour l'objet **et pour tout ce qui s'y rattache** (jalons, PTBA, pièces, tâches, échanges…), après avoir
vérifié que l'objet est dans le périmètre du lecteur (`app_voit`). Hors de son ministère : 404.
"""
import json

from django.db import connection
from rest_framework.decorators import api_view, permission_classes
from rest_framework.exceptions import ValidationError
from rest_framework.response import Response

from .. import audit as journal_lisible
from ..acces import SessionComplete
from ..models import JournalAudit
from .comptes import AuditLecture

LIGNES = 50
LIGNES_MAX = 200
# Deux textes constants, jamais composés : celle des deux fonctions qui sera lue est choisie dans cette liste.
REQUETES = {
    "projet": """SELECT id, survenu_le, acteur_id, adresse_ip, action, table_nom, objet_id, avant::text, apres::text
                 FROM historique_projet(%s, %s, %s)""",
    "tache": """SELECT id, survenu_le, acteur_id, adresse_ip, action, table_nom, objet_id, avant::text, apres::text
                FROM historique_tache(%s, %s, %s)""",
}


def _json(texte):
    """Un montant relu sans flottant : un centime perdu ne se voit pas, et ne se rattrape pas."""
    return None if texte is None else json.loads(texte, cls=journal_lisible.SansFlottant)


def _lire(genre, identifiant, request):
    """Une page de l'historique. `suite` dit qu'il en reste : l'écran redemande avec `?avant=<dernier id>`."""
    avant = request.query_params.get("avant")
    try:
        curseur = int(avant) if avant not in (None, "") else None
        limite = max(1, min(int(request.query_params.get("limite", LIGNES)), LIGNES_MAX))
    except (TypeError, ValueError):
        raise ValidationError({"avant": "Curseur invalide."}) from None
    with connection.cursor() as c:
        c.execute(REQUETES[genre], [identifiant, limite + 1, curseur])
        lignes = c.fetchall()
    suite = len(lignes) > limite
    modeles = [JournalAudit(id=ligne[0], survenu_le=ligne[1], acteur_id=ligne[2], adresse_ip=ligne[3],
                            action=ligne[4], table_nom=ligne[5], objet_id=ligne[6], avant=_json(ligne[7]),
                            apres=_json(ligne[8])) for ligne in lignes[:limite]]
    contexte = {"noms": journal_lisible.noms(modeles)}  # les identifiants changés, nommés en une requête
    return Response({"lignes": AuditLecture(modeles, many=True, context=contexte).data, "suite": suite})


@api_view(["GET"])
@permission_classes([SessionComplete])
def historique_projet(request, id):
    return _lire("projet", id, request)


@api_view(["GET"])
@permission_classes([SessionComplete])
def historique_tache(request, id):
    return _lire("tache", id, request)
