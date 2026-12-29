"""Montants : positifs, sans plus de décimales que la devise (plan, §8.1).

La base ne contrôle que « positif » (CHECK) et deux décimales (NUMERIC(20,2)) : le franc de Djibouti
n'en accepte aucune, c'est donc à l'API de le vérifier.
"""
from decimal import Decimal

from rest_framework import serializers

from .models import Devise


def verifier_montant(valeur, devise, champ, strict=True):
    """`strict` : un montant strictement positif. Une allocation, elle, peut valoir 0 (retirée)."""
    if valeur is None or (valeur <= 0 if strict else valeur < 0):
        raise serializers.ValidationError({champ: ["Le montant doit être positif."]})
    decimales = Devise.objects.filter(pk=devise).values_list("decimales", flat=True).first()
    if decimales is None:
        raise serializers.ValidationError({"devise": ["Devise inconnue."]})
    if valeur.quantize(Decimal(1).scaleb(-decimales)) != valeur:
        motif = f"Pas plus de {decimales} décimales" if decimales else "Pas de décimale"
        raise serializers.ValidationError({champ: [f"{motif} pour cette devise."]})
    return valeur


def montant_positif():
    """Champ de saisie d'un montant : texte JSON, 20 chiffres, 2 décimales (plan, §2 règle 1)."""
    return serializers.DecimalField(max_digits=20, decimal_places=2, coerce_to_string=True)
