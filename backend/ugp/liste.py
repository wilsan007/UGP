"""Listes de l'API : une page de 50 lignes, un tri fermé, une recherche (plan, §8.1).

`requete` arrive déjà filtrée par la RLS : on n'écrit jamais de filtre `org_id` ou `entite_id` ici.
"""
from django.db.models import Q
from rest_framework.exceptions import ValidationError

TAILLE_PAGE = 50


def lister(request, requete, serializer, tris, recherche=()):
    """`tris` : liste fermée des tris possibles, {nom public: expression}. Un nom inconnu donne 422."""
    params = request.query_params
    nom_tri = params.get("tri") or next(iter(tris))
    if nom_tri not in tris:
        raise ValidationError({"tri": "Tri inconnu."})
    q = (params.get("q") or "").strip()[:100]
    if q and recherche:
        filtre = Q()
        for champ in recherche:
            filtre |= Q(**{f"{champ}__icontains": q})
        requete = requete.filter(filtre)
    try:
        page = max(1, int(params.get("page", 1)))
    except (TypeError, ValueError):
        raise ValidationError({"page": "Page invalide."}) from None
    total = requete.count()
    debut = (page - 1) * TAILLE_PAGE
    ordre = tris[nom_tri]
    lignes = requete.order_by(*((ordre,) if isinstance(ordre, str) else ordre))[debut:debut + TAILLE_PAGE]
    return {"lignes": serializer(lignes, many=True).data, "total": total}
