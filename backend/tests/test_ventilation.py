"""L'arithmétique de la ventilation (reprise de TOMOTO). Sans base de données.

Contrôle obligatoire : la ventilation conserve TOUJOURS le total, au pas de la devise.
"""
import random
from decimal import ROUND_DOWN, Decimal

import pytest

from ugp.ventilation import CENTIME, VentilationImpossible, normaliser_parts, pas_de_devise, ventiler

D = Decimal


def cle(poids):
    """Une clé normalisée : `[(clé, part)]`, la première portant l'arrondi."""
    return list(zip(range(len(poids)), normaliser_parts(poids), strict=True))


def test_la_ventilation_conserve_toujours_le_total():
    hasard = random.Random(42)  # noqa: S311 - générateur reproductible, pas un usage de sécurité
    reliquat_max = D(0)
    for _ in range(20_000):
        montant = D(hasard.randint(1, 10**11)) / 100
        poids = [hasard.randint(1, 99) for _ in range(hasard.randint(2, 6))]
        parts = cle(poids)
        porteur = hasard.randrange(len(parts))
        ventile = ventiler(montant, parts, porteur)
        assert sum(m for _, m in ventile) == montant
        assert all(m >= 0 for _, m in ventile)
        assert [c for c, _ in ventile] == [c for c, _ in parts]
        sans = sum((montant * p).quantize(CENTIME, rounding=ROUND_DOWN) for _, p in parts)
        reliquat_max = max(reliquat_max, montant - sans)
    assert reliquat_max < 6 * CENTIME  # moins d'un pas perdu par part


def test_les_parts_normalisees_somment_exactement_a_un():
    for poids in ([1, 1, 1], [45, 30, 10, 10, 5], [7, 3], [1] * 12):
        parts = normaliser_parts(poids)
        assert sum(parts) == D(1) and all(p > 0 for p in parts)


def test_un_remboursement_est_le_miroir_exact_de_la_depense():
    parts = cle([45, 30, 10, 10, 5])
    avant = ventiler(D("1234.56"), parts, porteur=1)
    apres = ventiler(D("-1234.56"), parts, porteur=1)
    assert apres == [(c, -m) for c, m in avant]
    assert sum(m for _, m in apres) == D("-1234.56")


def test_le_pas_est_celui_de_la_devise():
    """En franc de Djibouti (0 décimale) les montants sont entiers ; en dollar, au centime."""
    franc = pas_de_devise(0)
    assert franc == D(1)
    parts = cle([50, 25, 25])
    ventile = ventiler(D(1001), parts, porteur=0, pas=franc)
    assert sum(m for _, m in ventile) == D(1001)
    assert all(m == m.quantize(franc) for _, m in ventile)
    assert [str(m) for _, m in ventiler(D(100), parts, porteur=0, pas=franc)] == ["50", "25", "25"]


def test_exemple_a_la_main():
    parts = [("IDA", D("0.6")), ("GOV", D("0.4"))]
    assert ventiler(D("100.01"), parts, porteur="GOV") == [("IDA", D("60.00")), ("GOV", D("40.01"))]
    tiers = normaliser_parts([1, 1, 1])
    assert tiers[0] == D("0.3333333333") and tiers[2] == D("0.3333333334")
    assert ventiler(D(100), list(zip("abc", tiers, strict=True)), porteur="c") == [
        ("a", D("33.33")),
        ("b", D("33.33")),
        ("c", D("33.34")),
    ]


@pytest.mark.parametrize(
    "parts, porteur, montant, message",
    [
        ([], "a", "1", "au moins une part"),
        ([("a", "0.5"), ("b", "0.4")], "a", "1", "sommer exactement à 1"),
        ([("a", "1.5"), ("b", "-0.5")], "a", "1", "positives"),
        ([("a", "0.5"), ("b", "0.5")], "z", "1", "porteur"),
        ([("a", "0.5"), ("b", "0.5")], "a", "1.005", "multiple du pas"),
    ],
)
def test_des_entrees_incoherentes_sont_refusees(parts, porteur, montant, message):
    with pytest.raises(VentilationImpossible, match=message):
        ventiler(D(montant), [(a, D(p)) for a, p in parts], porteur)


@pytest.mark.parametrize("poids", [[], [0, 1], [-1, 2]])
def test_normaliser_refuse_des_poids_invalides(poids):
    with pytest.raises(VentilationImpossible):
        normaliser_parts(poids)
