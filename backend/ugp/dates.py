"""Bornes des dates constatées : un fait déjà arrivé ne se date pas dans le futur."""
from django.utils import timezone
from rest_framework.exceptions import ValidationError


def aujourdhui():
    """Le jour à Djibouti. Point unique, que les tests peuvent figer."""
    return timezone.localdate()


def date_passee(jour, champ):
    if jour is not None and jour > aujourdhui():
        raise ValidationError({champ: ["Cette date est dans le futur."]})
    return jour
