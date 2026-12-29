"""Le SQL des migrations fait autorité : tous les modèles sont `managed = False`."""
import uuid

from django.contrib.auth.models import AbstractBaseUser, BaseUserManager
from django.db import models


class Comptes(BaseUserManager):
    def get_by_natural_key(self, courriel):
        return self.get(courriel=courriel.strip().lower())


class Utilisateur(AbstractBaseUser):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4)
    courriel = models.TextField(unique=True)
    nom_complet = models.TextField()
    fonction = models.TextField(default="")
    org_id = models.UUIDField()
    entite_id = models.UUIDField()
    role = models.TextField()
    is_active = models.BooleanField(default=True)
    doit_changer_mdp = models.BooleanField(default=True)
    langue = models.CharField(max_length=2, default="fr")

    USERNAME_FIELD = "courriel"
    objects = Comptes()

    class Meta:
        managed = False
        db_table = "utilisateur"

    @property
    def est_centrale(self):
        if not hasattr(self, "_centrale"):  # lu sous RLS : le contexte doit être ouvert
            self._centrale = Entite.objects.filter(pk=self.entite_id, type="centrale").exists()
        return self._centrale


class Entite(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4)
    org_id = models.UUIDField()
    code = models.TextField()
    nom = models.TextField()
    type = models.TextField()
    actif = models.BooleanField(default=True)

    class Meta:
        managed = False
        db_table = "entite"


class Don(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4)
    org_id = models.UUIDField()
    code = models.TextField()
    intitule = models.TextField()
    donateur_id = models.UUIDField()
    nature = models.TextField(default="financier")
    devise = models.CharField(max_length=3)
    montant_initial = models.DecimalField(max_digits=20, decimal_places=2)
    date_signature = models.DateField(null=True)
    date_debut = models.DateField()
    date_fin = models.DateField()
    statut = models.TextField(default="brouillon")
    cree_par = models.UUIDField()

    class Meta:
        managed = False
        db_table = "don"


class DonVue(models.Model):
    """Lecture seule : le don et ses totaux, calculés par la base."""

    id = models.UUIDField(primary_key=True)
    code = models.TextField()
    intitule = models.TextField()
    devise = models.CharField(max_length=3)
    statut = models.TextField()
    date_fin_courante = models.DateField()
    montant = models.DecimalField(max_digits=20, decimal_places=2)
    recu = models.DecimalField(max_digits=20, decimal_places=2)
    alloue = models.DecimalField(max_digits=20, decimal_places=2)
    engage = models.DecimalField(max_digits=20, decimal_places=2)
    paye = models.DecimalField(max_digits=20, decimal_places=2)

    class Meta:
        managed = False
        db_table = "v_don"
