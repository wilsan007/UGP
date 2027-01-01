"""Listes de l'API : une page de 50 lignes, un tri fermé, une recherche et des filtres de colonne (plan, §8.1).

`requete` arrive déjà filtrée par la RLS : on n'écrit jamais de filtre `org_id` ou `entite_id` ici.
"""
from django.db.models import Q
from rest_framework.exceptions import ValidationError

from .models import Devise

TAILLE_PAGE = 50
FILTRE = "filtre."


def rechercher(request, requete, champs):
    """Le filtre `?q=` : le même pour la liste à l'écran et pour son export."""
    q = (request.query_params.get("q") or "").strip()[:100]
    if not q or not champs:
        return requete
    filtre = Q()
    for champ in champs:
        filtre |= Q(**{f"{champ}__icontains": q})
    return requete.filter(filtre)


def filtrer_colonnes(request, requete, colonnes):
    """Les filtres `?filtre.<colonne>=valeur` : liste fermée, un nom ou une valeur inconnus donnent 422.

    `colonnes` : {nom: (genre, champ)} — genre « choix » (valeur de la liste donnée en 3ᵉ place),
    « booleen » (true/false) ou « devise » (code de la table `devise`). Une valeur vide est ignorée.
    """
    for cle, valeur in request.query_params.items():
        if not cle.startswith(FILTRE) or not valeur:
            continue
        regle = colonnes.get(cle[len(FILTRE):])
        if regle is None:
            raise ValidationError({"filtre": "Filtre inconnu."})
        genre, champ, *reste = regle
        if genre == "choix":
            if valeur not in reste[0]:
                raise ValidationError({"filtre": "Valeur de filtre inconnue."})
            requete = requete.filter(**{champ: valeur})
        elif genre == "booleen":
            if valeur not in ("true", "false"):
                raise ValidationError({"filtre": "Valeur de filtre inconnue."})
            requete = requete.filter(**{champ: valeur == "true"})
        elif genre == "devise":
            if not Devise.objects.filter(code=valeur).exists():
                raise ValidationError({"filtre": "Devise inconnue."})
            requete = requete.filter(**{champ: valeur})
        else:  # une règle mal écrite ne doit pas passer pour un filtre ignoré
            raise ValidationError({"filtre": "Filtre inconnu."})
    return requete


def lister(request, requete, serializer, tris, recherche=(), contexte=None, filtres=None, vue=None,
           tris_calcules=()):
    """`tris` : liste fermée des tris possibles, {nom public: expression}. Un nom inconnu donne 422.

    `contexte` : fonction (lignes de la page) → contexte du serializer, pour lire en une fois ce que
    chaque ligne lirait seule. `filtres` : ce que `filtrer_colonnes` accepte pour cette liste.
    `vue` : une vue coûteuse de la même table. On compte et on choisit la page sur la table, puis on ne calcule
    que les lignes montrées ; `tris_calcules` : les tris qui portent sur une colonne de la vue seule.
    """
    params = request.query_params
    nom_tri = params.get("tri") or next(iter(tris))
    if nom_tri not in tris:
        raise ValidationError({"tri": "Tri inconnu."})
    requete = rechercher(request, requete, recherche)
    if filtres is not None:
        requete = filtrer_colonnes(request, requete, filtres)
    try:
        page = max(1, int(params.get("page", 1)))
    except (TypeError, ValueError):
        raise ValidationError({"page": "Page invalide."}) from None
    total = requete.count()
    debut = (page - 1) * TAILLE_PAGE
    ordre = tris[nom_tri]
    if vue is not None and nom_tri in tris_calcules:
        requete, vue = vue.objects.filter(pk__in=requete.values("pk")), None
    # `pk` départage les ex æquo : sans lui, une ligne pourrait manquer ou revenir d'une page à l'autre.
    page_lue = requete.order_by(*((ordre,) if isinstance(ordre, str) else ordre), "pk")[debut:debut + TAILLE_PAGE]
    if vue is None:
        lignes = list(page_lue)
    else:
        cles = list(page_lue.values_list("pk", flat=True))
        calculees = vue.objects.in_bulk(cles)
        lignes = [calculees[cle] for cle in cles if cle in calculees]
    return {"lignes": serializer(lignes, many=True, context=contexte(lignes) if contexte else {}).data,
            "total": total}
