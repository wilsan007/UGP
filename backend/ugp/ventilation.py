"""Ventilation d'un montant sur des clés, sans jamais perdre un centime.

Repris de TOMOTO (`niveau1_socle/financements/cofinancement.py`, « l'arithmétique de la ventilation ») :
un montant global — l'allocation d'un projet — se répartit sur des années puis sur des activités,
et la somme des parts redonne EXACTEMENT le montant, au pas de la devise (1 pour le franc de
Djibouti, 0,01 pour le dollar).

Trois règles, toutes tenues par un test :
1. les poids sont normalisés pour sommer exactement à 1 : la dernière part est la différence ;
2. chaque part est arrondie VERS ZÉRO : la somme ne dépasse jamais le montant, le reliquat n'est
   jamais négatif ;
3. le reliquat (moins d'un pas par part) va à un porteur désigné, toujours le même : deux
   ventilations du même montant donnent le même résultat.
"""
from collections.abc import Iterable, Sequence
from decimal import ROUND_DOWN, Decimal

CENTIME = Decimal("0.01")
PRECISION_PART = Decimal("0.0000000001")  # dix décimales : assez fin pour 99 poids
UN = Decimal(1)
ZERO = Decimal(0)


class VentilationImpossible(ValueError):
    """Les entrées ne permettent pas une ventilation conservatrice."""


def pas_de_devise(decimales: int) -> Decimal:
    """Le plus petit montant exprimable dans une devise : 1 (DJF), 0,01 (USD), 0,001…"""
    return Decimal(1).scaleb(-decimales)


def normaliser_parts(poids: Sequence[int | Decimal]) -> list[Decimal]:
    """Transforme des poids (45, 30, 10, 10, 5) en parts qui somment EXACTEMENT à 1.

    Toutes les parts sauf la dernière sont arrondies vers zéro à dix décimales ; la dernière est la
    différence à 1. Jamais de division finale : la somme est exacte par construction.
    """
    poids = [Decimal(str(p)) for p in poids]
    if not poids or any(p <= 0 for p in poids):
        raise VentilationImpossible("au moins une part, et chaque poids doit être positif")
    total = sum(poids, ZERO)
    parts = [(p / total).quantize(PRECISION_PART, rounding=ROUND_DOWN) for p in poids[:-1]]
    parts.append(UN - sum(parts, ZERO))
    return parts


def ventiler(
    montant: Decimal,
    parts: Iterable[tuple[object, Decimal]],
    porteur,
    pas: Decimal = CENTIME,
) -> list[tuple[object, Decimal]]:
    """Répartit `montant` entre des clés selon `parts` `[(clé, part), …]`.

    Le total est conservé : la somme des montants rendus égale `montant`, exactement. Un montant
    négatif (regularisation) est le miroir exact de la ventilation de son opposé. Le montant doit
    être un multiple de `pas`.
    """
    montant = Decimal(montant)
    parts = [(cle, Decimal(part)) for cle, part in parts]
    if not parts:
        raise VentilationImpossible("au moins une part")
    if sum((part for _, part in parts), ZERO) != UN or any(part <= 0 for _, part in parts):
        raise VentilationImpossible("les parts doivent être positives et sommer exactement à 1")
    if porteur not in {cle for cle, _ in parts}:
        raise VentilationImpossible("le porteur d'arrondi doit être l'une des clés")
    if montant != montant.quantize(pas):
        raise VentilationImpossible(f"{montant} n'est pas un multiple du pas {pas}")
    if montant < 0:
        return [(cle, -part) for cle, part in ventiler(-montant, parts, porteur, pas)]

    ventile = [(cle, (montant * part).quantize(pas, rounding=ROUND_DOWN)) for cle, part in parts]
    reliquat = montant - sum((m for _, m in ventile), ZERO)  # jamais négatif avec ROUND_DOWN
    ventile = [(cle, m + reliquat) if cle == porteur else (cle, m) for cle, m in ventile]

    if sum((m for _, m in ventile), ZERO) != montant or any(m < 0 for _, m in ventile):
        raise VentilationImpossible("ventilation non conservative")  # ne doit jamais arriver
    return ventile
