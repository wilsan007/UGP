"""Créer une organisation (un tenant) : elle naît avec sa centrale, son circuit, son seuil et son administrateur.

Réservé aux commandes lancées par `ugp_owner`. Le site n'a aucune route pour cela : il ne lit que SA ligne.
"""
import secrets
import uuid

from .models import CircuitEtape, Devise, Entite, Organisation, SeuilPassation, Utilisateur

DEVISES = [("DJF", "Franc de Djibouti", 0), ("USD", "Dollar des États-Unis", 2), ("EUR", "Euro", 2)]
# Le seuil des marchés (plan, §7.7) : une donnée datée, pas une constante du code. Posé à l'amorçage.
SEUIL_PASSATION = ("2000-01-01", "5000000")
CIRCUIT = [
    (1, "Responsable du ministère", "entite", "responsable_entite"),
    (2, "Contrôle de la centrale", "centrale", "gestionnaire"),
    (3, "Directeur", "centrale", "decideur"),
]


def _compte(org, centrale, courriel, nom, role):
    mdp = secrets.token_urlsafe(12)
    compte = Utilisateur(id=uuid.uuid4(), courriel=courriel, nom_complet=nom, fonction=nom, org_id=org.id,
                         entite_id=centrale.id, role=role)
    compte.set_password(mdp)
    compte.save(force_insert=True)
    return compte, mdp


def creer(nom, devise, admin, gestionnaire=None):
    """(organisation, [(courriel, mot de passe provisoire)]). À appeler dans une transaction."""
    for code, libelle, decimales in DEVISES:  # les devises sont communes : rejouable
        Devise.objects.bulk_create([Devise(code=code, nom=libelle, decimales=decimales)], ignore_conflicts=True)
    org = Organisation.objects.create(nom=nom, devise_reference=devise)
    centrale = Entite.objects.create(org_id=org.id, code="ADM", nom="Administration centrale", type="centrale")
    for rang, libelle, cote, role in CIRCUIT:
        CircuitEtape.objects.create(org_id=org.id, rang=rang, libelle=libelle, cote=cote, role=role)
    compte, mdp = _compte(org, centrale, admin, "Administrateur", "administrateur")
    acces = [(admin, mdp)]
    if gestionnaire:
        acces.append((gestionnaire, _compte(org, centrale, gestionnaire, "Gestionnaire", "gestionnaire")[1]))
    SeuilPassation.objects.create(org_id=org.id, date_effet=SEUIL_PASSATION[0], montant=SEUIL_PASSATION[1],
                                  par=compte.id)
    return org, acces
