"""La cloche : mes notifications, la plus récente d'abord (plan, §8, lot 8)."""
from django.db import connection
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework.decorators import api_view, permission_classes
from rest_framework.response import Response

from ..acces import SessionComplete
from ..models import Notification

LISIBLES = """SELECT id, type, cle, message, lien, cree_le, lu_le FROM notification
              WHERE (%s = false OR lu_le IS NULL) ORDER BY cree_le DESC LIMIT 50"""


@api_view(["GET"])
@permission_classes([SessionComplete])
def notifications(request):
    """`cree_le` est posé par la base et n'est pas dans le modèle : lecture directe, sous la RLS."""
    non_lues_seulement = bool(request.query_params.get("non_lues"))
    with connection.cursor() as c:
        c.execute(LISIBLES, [non_lues_seulement])
        lignes = [{"id": identifiant, "type": type_, "cle": cle, "message": message, "lien": lien,
                   "cree_le": cree_le, "lu_le": lu_le}
                  for identifiant, type_, cle, message, lien, cree_le, lu_le in c.fetchall()]
        c.execute("SELECT count(*) FROM notification WHERE lu_le IS NULL")
        non_lues = c.fetchone()[0]
    return Response({"lignes": lignes, "total": len(lignes), "non_lues": non_lues})


@api_view(["POST"])
@permission_classes([SessionComplete])
def notification_lue(request, id):
    cible = get_object_or_404(Notification, pk=id)  # RLS : les miennes seulement
    cible.lu_le = timezone.now()
    cible.save(update_fields=["lu_le"])  # seul `lu_le` est modifiable par ugp_app
    return Response({"id": cible.id, "lu_le": cible.lu_le})
