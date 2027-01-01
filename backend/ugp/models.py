"""Le SQL des migrations fait autorité : tous les modèles sont `managed = False`.

Pièges du §4 du plan, tenus ici :
- les clés étrangères composites ne sont pas des `ForeignKey` mais de simples `UUIDField` ;
- les colonnes remplies par la base (`cree_le`, `depose_le`, `signe_le`, `survenu_le`) ne sont pas
  déclarées, sinon Django les enverrait vides ;
- les montants des vues sont en `(20, 2)` et non en `(10, 5)` ; la clé `id` d'une vue est `primary_key`.
"""
import uuid

from django.contrib.auth.models import AbstractBaseUser, BaseUserManager
from django.db import models

from .audit import SansFlottant


def uuid4():
    return uuid.uuid4()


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


class Devise(models.Model):
    code = models.CharField(max_length=3, primary_key=True)
    nom = models.TextField()
    decimales = models.SmallIntegerField(default=2)

    class Meta:
        managed = False
        db_table = "devise"


class Organisation(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid4)
    nom = models.TextField()
    devise_reference = models.CharField(max_length=3)
    actif = models.BooleanField(default=True)  # faux : suspendue, aucun de ses comptes n'ouvre de contexte

    class Meta:
        managed = False
        db_table = "organisation"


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


class Domaine(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid4)
    org_id = models.UUIDField()
    code = models.TextField()
    nom = models.TextField()
    actif = models.BooleanField(default=True)

    class Meta:
        managed = False
        db_table = "domaine"


class Besoin(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid4)
    org_id = models.UUIDField()
    domaine_id = models.UUIDField()
    entite_id = models.UUIDField(null=True)  # le ministère qui l'exprime ; vide : besoin national
    annee_debut = models.SmallIntegerField()
    annee_fin = models.SmallIntegerField()
    intitule = models.TextField()
    source = models.TextField()
    montant = models.DecimalField(max_digits=20, decimal_places=2)
    actif = models.BooleanField(default=True)

    class Meta:
        managed = False
        db_table = "besoin"


class TauxChange(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid4)
    org_id = models.UUIDField()
    devise = models.CharField(max_length=3)
    date_taux = models.DateField()
    taux = models.DecimalField(max_digits=20, decimal_places=10)
    source = models.TextField()

    class Meta:
        managed = False
        db_table = "taux_change"


class Donateur(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid4)
    org_id = models.UUIDField()
    code = models.TextField()
    nom = models.TextField()
    type = models.TextField()
    pays = models.CharField(max_length=2, null=True)
    contact = models.TextField(default="")
    actif = models.BooleanField(default=True)

    class Meta:
        managed = False
        db_table = "donateur"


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
    dossier_id = models.UUIDField(null=True)  # posé par la signature du dossier, jamais par une saisie
    sans_dossier_motif = models.TextField(default="")
    accord_bailleur = models.TextField(default="jamais")  # jamais, seuil ou toujours
    accord_seuil = models.DecimalField(max_digits=20, decimal_places=2, null=True)
    ugp = models.TextField(default="")  # l'unité de gestion en charge ; se règle aussi sur un don signé
    agence_execution = models.TextField(default="")

    class Meta:
        managed = False
        db_table = "don"


class Dossier(models.Model):
    """Du visa à l'entrée en vigueur. `etape` à `date_limite` sont tenus par la base (08_dossiers.sql)."""

    id = models.UUIDField(primary_key=True, default=uuid4)
    org_id = models.UUIDField()
    entite_id = models.UUIDField()  # le ministère demandeur
    code = models.TextField()
    intitule = models.TextField()
    nature = models.TextField()  # don ou pret
    donateur_id = models.UUIDField()
    besoin_id = models.UUIDField(null=True)
    devise = models.CharField(max_length=3)
    montant_demande = models.DecimalField(max_digits=20, decimal_places=2)
    etape = models.TextField(default="visa")
    chez = models.TextField(default="centrale")
    statut = models.TextField(default="en_cours")
    signe = models.BooleanField(default=False)
    depuis = models.DateField(null=True)
    evenements = models.SmallIntegerField(default=0)
    date_limite = models.DateField(null=True)  # pour signer, puis pour entrer en vigueur
    cree_par = models.UUIDField()

    class Meta:
        managed = False
        db_table = "dossier"


class CompteurCode(models.Model):
    """Le dernier numéro attribué, par organisation, préfixe et année. Tenu par la base (25_codes.sql)."""

    org_id = models.UUIDField(primary_key=True)  # la clé réelle est (org_id, prefixe, annee), lue en entier
    prefixe = models.TextField()
    annee = models.SmallIntegerField()
    dernier = models.IntegerField()

    class Meta:
        managed = False
        db_table = "compteur_code"


class CodeAttribue(models.Model):
    """Un code inscrit ne sert plus jamais : le registre dit qui le détient aujourd'hui."""

    org_id = models.UUIDField(primary_key=True)  # la clé réelle est (org_id, code)
    code = models.TextField()
    genre = models.TextField()
    objet = models.UUIDField()
    attribue_le = models.DateTimeField()

    class Meta:
        managed = False
        db_table = "code_attribue"


class ActionFinancement(models.Model):
    """Une colonne d'action du tableau des financements : le gestionnaire en crée autant qu'il veut."""

    id = models.UUIDField(primary_key=True, default=uuid4)
    org_id = models.UUIDField()
    numero = models.SmallIntegerField(default=0)  # posé par la base
    intitule = models.TextField()
    poids = models.SmallIntegerField(default=100)
    cree_par = models.UUIDField()
    cree_le = models.DateTimeField(auto_now_add=True)

    class Meta:
        managed = False
        db_table = "action_financement"


class DossierAction(models.Model):
    """La case d'un dossier pour une action : cochée avec sa preuve, une pièce du dossier."""

    id = models.UUIDField(primary_key=True, default=uuid4)
    org_id = models.UUIDField()
    entite_id = models.UUIDField()
    dossier_id = models.UUIDField()
    action_id = models.UUIDField()
    faite = models.BooleanField(default=False)
    faite_le = models.DateTimeField(null=True)
    faite_par = models.UUIDField(null=True)
    preuve_id = models.UUIDField(null=True)
    cree_le = models.DateTimeField(auto_now_add=True)

    class Meta:
        managed = False
        db_table = "dossier_action"


class DossierEvenement(models.Model):
    """En ajout seul : un retour en arrière est un événement de plus."""

    id = models.UUIDField(primary_key=True, default=uuid4)
    org_id = models.UUIDField()
    entite_id = models.UUIDField()
    dossier_id = models.UUIDField()
    numero = models.SmallIntegerField(default=0)  # donné par le déclencheur
    genre = models.TextField()
    etape = models.TextField()
    chez = models.TextField()
    date_evenement = models.DateField()
    note = models.TextField(default="")
    reference = models.TextField(default="")
    document_id = models.UUIDField(null=True)
    montant = models.DecimalField(max_digits=20, decimal_places=2, null=True)
    devise = models.CharField(max_length=3, null=True)
    date_debut = models.DateField(null=True)
    date_fin = models.DateField(null=True)
    date_limite = models.DateField(null=True)
    par = models.UUIDField()

    class Meta:
        managed = False
        db_table = "dossier_evenement"


class Tache(models.Model):
    """Une tâche d'un projet ou d'un dossier. `statut` à `bouge_le` sont tenus par la base (10_suivi_taches.sql)."""

    id = models.UUIDField(primary_key=True, default=uuid4)
    org_id = models.UUIDField()
    entite_id = models.UUIDField()
    projet_id = models.UUIDField(null=True)
    dossier_id = models.UUIDField(null=True)
    cle_activite = models.UUIDField(null=True)
    intitule = models.TextField()
    piece_attendue = models.TextField(default="")
    condition = models.TextField(null=True)  # ce que la tâche bloque : voir 14_mise_en_place.sql
    responsable = models.TextField()
    echeance = models.DateField()
    statut = models.TextField(default="a_faire")
    chez = models.TextField(default="ministere")
    evenements = models.SmallIntegerField(default=0)
    renvois = models.SmallIntegerField(default=0)
    document_id = models.UUIDField(null=True)
    faite_le = models.DateTimeField(null=True)
    bouge_le = models.DateTimeField(auto_now_add=True)
    cree_par = models.UUIDField()

    class Meta:
        managed = False
        db_table = "tache"


class TacheEvenement(models.Model):
    """Les échanges, en ajout seul."""

    id = models.UUIDField(primary_key=True, default=uuid4)
    org_id = models.UUIDField()
    entite_id = models.UUIDField()
    tache_id = models.UUIDField()
    numero = models.SmallIntegerField(default=0)  # donné par le déclencheur
    genre = models.TextField()
    chez = models.TextField()
    note = models.TextField(default="")
    document_id = models.UUIDField(null=True)
    par = models.UUIDField()
    cree_le = models.DateTimeField(auto_now_add=True)

    class Meta:
        managed = False
        db_table = "tache_evenement"


class TacheAction(models.Model):
    """Une action d'une tâche : une étape qu'on coche avant sa finalisation (16_tache_actions.sql)."""

    id = models.UUIDField(primary_key=True, default=uuid4)
    org_id = models.UUIDField()
    entite_id = models.UUIDField()
    tache_id = models.UUIDField()
    numero = models.SmallIntegerField(default=0)  # donné par le déclencheur
    intitule = models.TextField()
    poids = models.SmallIntegerField(default=100)  # sa part dans l'avancement de la tâche
    faite = models.BooleanField(default=False)
    faite_le = models.DateTimeField(null=True)
    faite_par = models.UUIDField(null=True)
    cree_par = models.UUIDField()
    cree_le = models.DateTimeField(auto_now_add=True)

    class Meta:
        managed = False
        db_table = "tache_action"


class DonAvenant(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid4)
    org_id = models.UUIDField()
    don_id = models.UUIDField()
    numero = models.SmallIntegerField()
    date_avenant = models.DateField()
    montant = models.DecimalField(max_digits=20, decimal_places=2)
    date_fin = models.DateField()
    motif = models.TextField()
    cree_par = models.UUIDField()

    class Meta:
        managed = False
        db_table = "don_avenant"


class DonObligation(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid4)
    org_id = models.UUIDField()
    don_id = models.UUIDField()
    intitule = models.TextField()
    echeance = models.DateField()
    remplie_le = models.DateField(null=True)

    class Meta:
        managed = False
        db_table = "don_obligation"


class Versement(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid4)
    org_id = models.UUIDField()
    don_id = models.UUIDField()
    numero = models.SmallIntegerField()
    nature = models.TextField(default="versement")
    date_prevue = models.DateField()
    montant_prevu = models.DecimalField(max_digits=20, decimal_places=2)
    date_recue = models.DateField(null=True)
    montant_recu = models.DecimalField(max_digits=20, decimal_places=2, null=True)
    motif = models.TextField(default="")
    reference = models.TextField(default="")
    decaissement_id = models.UUIDField(null=True)  # paiement direct : ligne écrite par la base, avec le paiement

    class Meta:
        managed = False
        db_table = "versement"


class Projet(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid4)
    org_id = models.UUIDField()
    entite_id = models.UUIDField()
    code = models.TextField()
    intitule = models.TextField()
    description = models.TextField(default="")
    domaine_id = models.UUIDField()
    responsable = models.TextField()
    date_debut = models.DateField()
    date_fin = models.DateField()
    etape = models.TextField(default="identification")
    statut = models.TextField(default="actif")
    reprise_motif = models.TextField(default="")
    cree_par = models.UUIDField()

    class Meta:
        managed = False
        db_table = "projet"


class ProjetMembre(models.Model):
    """L'unité de gestion et le comité de pilotage : un nom, une fonction, un mandat."""

    id = models.UUIDField(primary_key=True, default=uuid4)
    org_id = models.UUIDField()
    entite_id = models.UUIDField()
    projet_id = models.UUIDField()
    nom = models.TextField()
    fonction = models.TextField()
    date_debut = models.DateField()
    date_fin = models.DateField(null=True)
    cree_par = models.UUIDField()

    class Meta:
        managed = False
        db_table = "projet_membre"


class CompteProjet(models.Model):
    """Le compte du projet, reconnu à ses quatre derniers caractères : le numéro entier n'est jamais gardé."""

    id = models.UUIDField(primary_key=True, default=uuid4)
    org_id = models.UUIDField()
    entite_id = models.UUIDField()
    projet_id = models.UUIDField()
    intitule = models.TextField()
    banque = models.TextField()
    devise = models.TextField()
    numero_fin = models.TextField()
    ouvert_le = models.DateField()
    ferme_le = models.DateField(null=True)
    cree_par = models.UUIDField()

    class Meta:
        managed = False
        db_table = "compte_projet"


class ProjetDon(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid4)
    org_id = models.UUIDField()
    entite_id = models.UUIDField()
    projet_id = models.UUIDField()
    don_id = models.UUIDField()
    montant_alloue = models.DecimalField(max_digits=20, decimal_places=2)
    avis_ptba = models.BooleanField(default=False)  # l'accord exige l'avis du bailleur sur le plan annuel

    class Meta:
        managed = False
        db_table = "projet_don"


class ProjetDonVue(models.Model):
    """`v_projet_don` : l'argent d'un projet, don par don, dans la devise du don."""

    id = models.UUIDField(primary_key=True)
    org_id = models.UUIDField()
    entite_id = models.UUIDField()
    projet_id = models.UUIDField()
    don_id = models.UUIDField()
    devise = models.CharField(max_length=3)
    dossier_id = models.UUIDField(null=True)
    alloue = models.DecimalField(max_digits=20, decimal_places=2)
    rendu = models.DecimalField(max_digits=20, decimal_places=2)  # par un projet fermé, à ses dons
    mobilise = models.DecimalField(max_digits=20, decimal_places=2)  # alloué + rendu
    paye = models.DecimalField(max_digits=20, decimal_places=2)

    class Meta:
        managed = False
        db_table = "v_projet_don"


class Jalon(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid4)
    org_id = models.UUIDField()
    entite_id = models.UUIDField()
    projet_id = models.UUIDField()
    intitule = models.TextField()
    etape = models.TextField()
    date_prevue = models.DateField()
    date_reelle = models.DateField(null=True)

    class Meta:
        managed = False
        db_table = "jalon"


class Ptba(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid4)
    org_id = models.UUIDField()
    entite_id = models.UUIDField()
    projet_id = models.UUIDField()
    annee = models.SmallIntegerField()
    version = models.SmallIntegerField(default=1)
    statut = models.TextField(default="brouillon")
    motif = models.TextField(default="")
    cree_par = models.UUIDField()
    soumis_par = models.UUIDField(null=True)
    soumis_le = models.DateTimeField(null=True)
    decide_par = models.UUIDField(null=True)
    decide_le = models.DateTimeField(null=True)

    class Meta:
        managed = False
        db_table = "ptba"


class PtbaAvis(models.Model):
    """L'adoption par le comité de pilotage (`don_id` vide) ou l'avis d'un bailleur. Ajout seul : le dernier compte."""

    id = models.UUIDField(primary_key=True, default=uuid4)
    org_id = models.UUIDField()
    entite_id = models.UUIDField()
    projet_id = models.UUIDField()
    ptba_id = models.UUIDField()
    don_id = models.UUIDField(null=True)
    avis = models.TextField()
    rendu_le = models.DateField()
    motif = models.TextField(default="")
    document_id = models.UUIDField()
    par = models.UUIDField()

    class Meta:
        managed = False
        db_table = "ptba_avis"


class PtbaActivite(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid4)
    org_id = models.UUIDField()
    entite_id = models.UUIDField()
    projet_id = models.UUIDField()
    ptba_id = models.UUIDField()
    cle = models.UUIDField(default=uuid4)  # la MÊME d'une version à l'autre
    numero = models.SmallIntegerField()
    intitule = models.TextField()
    responsable = models.TextField()
    don_id = models.UUIDField()
    trimestre_debut = models.SmallIntegerField()
    trimestre_fin = models.SmallIntegerField()
    budget = models.DecimalField(max_digits=20, decimal_places=2)
    importance = models.SmallIntegerField(default=1)  # son poids dans l'avancement, sans rapport avec le budget
    composante_id = models.UUIDField(null=True)
    unite = models.TextField(null=True)  # « forages » ; avec `quantite`, ou vides toutes les deux
    quantite = models.DecimalField(max_digits=18, decimal_places=2, null=True)

    class Meta:
        managed = False
        db_table = "ptba_activite"


class Composante(models.Model):
    """Le découpage de la part d'un don dans un projet : les PTBA s'en déduisent."""

    id = models.UUIDField(primary_key=True, default=uuid4)
    org_id = models.UUIDField()
    entite_id = models.UUIDField()
    projet_id = models.UUIDField()
    don_id = models.UUIDField()
    numero = models.SmallIntegerField()
    intitule = models.TextField()
    montant = models.DecimalField(max_digits=20, decimal_places=2)

    class Meta:
        managed = False
        db_table = "composante"


class Indicateur(models.Model):
    """Un indicateur de résultats : départ figé, cible révisée par ligne datée, mesure par la mise à jour (0016)."""

    id = models.UUIDField(primary_key=True, default=uuid4)
    org_id = models.UUIDField()
    entite_id = models.UUIDField()
    projet_id = models.UUIDField()
    composante_id = models.UUIDField(null=True)
    numero = models.SmallIntegerField()
    intitule = models.TextField()
    unite = models.TextField(default="")
    depart = models.DecimalField(max_digits=20, decimal_places=2)
    cree_par = models.UUIDField()
    cree_le = models.DateTimeField(auto_now_add=True)

    class Meta:
        managed = False
        db_table = "indicateur"


class Mesure(models.Model):
    """Une valeur datée d'un indicateur : une cible (date d'effet) ou une mesure (mise à jour trimestrielle)."""

    id = models.UUIDField(primary_key=True, default=uuid4)
    org_id = models.UUIDField()
    entite_id = models.UUIDField()
    projet_id = models.UUIDField()
    indicateur_id = models.UUIDField()
    genre = models.TextField()
    valeur = models.DecimalField(max_digits=20, decimal_places=2)
    date_effet = models.DateField(null=True)
    rapport_id = models.UUIDField(null=True)
    annee = models.SmallIntegerField(null=True)
    trimestre = models.SmallIntegerField(null=True)
    par = models.UUIDField()
    cree_le = models.DateTimeField(auto_now_add=True)

    class Meta:
        managed = False
        db_table = "mesure"


class IndicateurVue(models.Model):
    """`v_indicateur` : l'indicateur avec sa cible en vigueur et sa dernière mesure validée."""

    id = models.UUIDField(primary_key=True)
    org_id = models.UUIDField()
    entite_id = models.UUIDField()
    projet_id = models.UUIDField()
    composante_id = models.UUIDField(null=True)
    numero = models.SmallIntegerField()
    intitule = models.TextField()
    unite = models.TextField()
    depart = models.DecimalField(max_digits=20, decimal_places=2)
    cible = models.DecimalField(max_digits=20, decimal_places=2, null=True)
    cible_le = models.DateField(null=True)
    mesure = models.DecimalField(max_digits=20, decimal_places=2, null=True)
    annee_mesure = models.SmallIntegerField(null=True)
    trimestre_mesure = models.SmallIntegerField(null=True)

    class Meta:
        managed = False
        db_table = "v_indicateur"


class SeuilPassation(models.Model):
    """Le seuil des marchés, daté : à partir de lui, la commission vise le dossier (plan, §7.7, lot 18a)."""

    id = models.UUIDField(primary_key=True, default=uuid4)
    org_id = models.UUIDField()
    date_effet = models.DateField()
    montant = models.DecimalField(max_digits=20, decimal_places=2)
    par = models.UUIDField(null=True)
    cree_le = models.DateTimeField(auto_now_add=True)

    class Meta:
        managed = False
        db_table = "seuil_passation"


class Consultation(models.Model):
    """Un achat : une activité du PTBA, un montant estimé, une procédure qui découle du seuil."""

    id = models.UUIDField(primary_key=True, default=uuid4)
    org_id = models.UUIDField()
    entite_id = models.UUIDField()
    projet_id = models.UUIDField()
    cle_activite = models.UUIDField()
    numero = models.SmallIntegerField()
    intitule = models.TextField()
    montant_estime = models.DecimalField(max_digits=20, decimal_places=2)
    devise = models.CharField(max_length=3)
    date_tdr = models.DateField()
    procedure = models.TextField()
    publie_le = models.DateField(null=True)
    date_limite = models.DateField(null=True)
    poids_technique = models.SmallIntegerField(null=True)
    poids_financier = models.SmallIntegerField(null=True)
    statut = models.TextField()
    cree_par = models.UUIDField()
    cree_le = models.DateTimeField(auto_now_add=True)

    class Meta:
        managed = False
        db_table = "consultation"


class ConsultationVue(models.Model):
    """`v_consultation` : la consultation avec son montant converti et le compte de ses offres."""

    id = models.UUIDField(primary_key=True)
    org_id = models.UUIDField()
    entite_id = models.UUIDField()
    projet_id = models.UUIDField()
    cle_activite = models.UUIDField()
    numero = models.SmallIntegerField()
    intitule = models.TextField()
    montant_estime = models.DecimalField(max_digits=20, decimal_places=2)
    devise = models.CharField(max_length=3)
    date_tdr = models.DateField()
    procedure = models.TextField()
    publie_le = models.DateField(null=True)
    date_limite = models.DateField(null=True)
    poids_technique = models.SmallIntegerField(null=True)
    poids_financier = models.SmallIntegerField(null=True)
    statut = models.TextField()
    montant_reference = models.DecimalField(max_digits=20, decimal_places=2, null=True)
    offres = models.IntegerField()
    offres_evaluees = models.IntegerField()

    class Meta:
        managed = False
        db_table = "v_consultation"


class Offre(models.Model):
    """Une offre reçue : son montant, sa note technique, et si elle est retenue (la moins chère a 100 en financier)."""

    id = models.UUIDField(primary_key=True, default=uuid4)
    org_id = models.UUIDField()
    entite_id = models.UUIDField()
    projet_id = models.UUIDField()
    consultation_id = models.UUIDField()
    soumissionnaire = models.TextField()
    montant = models.DecimalField(max_digits=20, decimal_places=2)
    devise = models.CharField(max_length=3)
    recue_le = models.DateField()
    hors_delai = models.BooleanField(default=False)
    note_technique = models.DecimalField(max_digits=5, decimal_places=2, null=True)
    retenue = models.BooleanField(default=False)
    motif = models.TextField(default="")
    par = models.UUIDField()
    cree_le = models.DateTimeField(auto_now_add=True)

    class Meta:
        managed = False
        db_table = "offre"


class OffreVue(models.Model):
    """`v_offre` : l'offre avec sa note financière (au prorata de la moins chère) et sa note totale pondérée."""

    id = models.UUIDField(primary_key=True)
    org_id = models.UUIDField()
    entite_id = models.UUIDField()
    projet_id = models.UUIDField()
    consultation_id = models.UUIDField()
    soumissionnaire = models.TextField()
    montant = models.DecimalField(max_digits=20, decimal_places=2)
    devise = models.CharField(max_length=3)
    recue_le = models.DateField()
    hors_delai = models.BooleanField()
    note_technique = models.DecimalField(max_digits=5, decimal_places=2, null=True)
    note_financiere = models.DecimalField(max_digits=20, decimal_places=2, null=True)
    note_totale = models.DecimalField(max_digits=20, decimal_places=2, null=True)
    retenue = models.BooleanField()
    motif = models.TextField()

    class Meta:
        managed = False
        db_table = "v_offre"


class Rapport(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid4)
    org_id = models.UUIDField()
    entite_id = models.UUIDField()
    projet_id = models.UUIDField()
    annee = models.SmallIntegerField()
    trimestre = models.SmallIntegerField()
    statut = models.TextField(default="brouillon")
    # posé par la base (09_avancement.sql) ; vide si un taux de change manque
    avancement_global = models.DecimalField(max_digits=5, decimal_places=2, default=0, null=True)
    realisations = models.TextField(default="")
    difficultes = models.TextField(default="")
    motif = models.TextField(default="")
    cree_par = models.UUIDField()
    soumis_le = models.DateTimeField(null=True)
    decide_par = models.UUIDField(null=True)
    decide_le = models.DateTimeField(null=True)

    class Meta:
        managed = False
        db_table = "rapport"


class RapportActivite(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid4)
    org_id = models.UUIDField()
    entite_id = models.UUIDField()
    projet_id = models.UUIDField()
    rapport_id = models.UUIDField()
    cle_activite = models.UUIDField()
    realise = models.DecimalField(max_digits=5, decimal_places=2)
    commentaire = models.TextField(default="")
    quantite = models.DecimalField(max_digits=18, decimal_places=2, null=True)  # cumul fait, dans `unite`
    unite = models.TextField(null=True)  # posée par la base, comme `realise` quand il y a une quantité

    class Meta:
        managed = False
        db_table = "rapport_activite"


class CircuitEtape(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid4)
    org_id = models.UUIDField()
    rang = models.SmallIntegerField()
    libelle = models.TextField()
    cote = models.TextField()
    role = models.TextField()

    class Meta:
        managed = False
        db_table = "circuit_etape"


class Decaissement(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid4)
    org_id = models.UUIDField()
    entite_id = models.UUIDField()
    projet_id = models.UUIDField()
    don_id = models.UUIDField()
    activite_id = models.UUIDField()
    numero = models.TextField(default="")  # donné par le déclencheur
    objet = models.TextField()
    beneficiaire = models.TextField()
    montant = models.DecimalField(max_digits=20, decimal_places=2)
    date_operation = models.DateField()
    statut = models.TextField(default="brouillon")
    empreinte = models.TextField(null=True)
    cree_par = models.UUIDField()
    soumis_le = models.DateTimeField(null=True)
    paye_le = models.DateField(null=True)
    reference_paiement = models.TextField(default="")
    motif_annulation = models.TextField(default="")
    accord_exige = models.BooleanField(default=False)  # posé par la base à la soumission
    paiement_direct = models.BooleanField(default=False)  # le bailleur paie lui-même le bénéficiaire

    class Meta:
        managed = False
        db_table = "decaissement"


class DecaissementEtape(models.Model):
    """Copie du circuit prise à la soumission : la modifier ensuite ne touche pas les demandes."""

    id = models.UUIDField(primary_key=True, default=uuid4)
    org_id = models.UUIDField()
    entite_id = models.UUIDField()
    projet_id = models.UUIDField()
    decaissement_id = models.UUIDField()
    rang = models.SmallIntegerField()
    libelle = models.TextField()
    cote = models.TextField()
    role = models.TextField()

    class Meta:
        managed = False
        db_table = "decaissement_etape"


class Signature(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid4)
    org_id = models.UUIDField()
    entite_id = models.UUIDField()
    projet_id = models.UUIDField()
    decaissement_id = models.UUIDField()
    rang = models.SmallIntegerField()
    utilisateur_id = models.UUIDField()  # relu en base par le déclencheur
    nom = models.TextField()
    fonction = models.TextField(default="")
    approuve = models.BooleanField()
    conforme_ptba = models.BooleanField()
    conforme_convention = models.BooleanField()
    motif = models.TextField(default="")
    empreinte = models.TextField()
    adresse_ip = models.GenericIPAddressField(null=True)

    class Meta:
        managed = False
        db_table = "signature"


class Derogation(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid4)
    org_id = models.UUIDField()
    entite_id = models.UUIDField()
    projet_id = models.UUIDField()
    decaissement_id = models.UUIDField()
    controle = models.TextField()
    motif = models.TextField()
    demande_par = models.UUIDField()  # imposé par le déclencheur
    montant_vise = models.DecimalField(max_digits=20, decimal_places=2, default=0)
    beneficiaire_vise = models.TextField(default="")  # posés par le déclencheur
    objet_vise = models.TextField(default="")
    statut = models.TextField(default="demandee")
    decide_par = models.UUIDField(null=True)
    decide_le = models.DateTimeField(null=True)
    motif_decision = models.TextField(default="")

    class Meta:
        managed = False
        db_table = "derogation"

    def porte_sur(self, demande):
        """Le même bénéficiaire et le même objet : sans cela l'accord ne dit rien de la demande."""
        return (self.beneficiaire_vise, self.objet_vise) == (demande.beneficiaire, demande.objet)


class AvisBailleur(models.Model):
    """L'accord demandé au bailleur sur une demande soumise. Répondu, il est figé (13_avis_bailleur.sql)."""

    id = models.UUIDField(primary_key=True, default=uuid4)
    org_id = models.UUIDField()
    entite_id = models.UUIDField()
    projet_id = models.UUIDField()
    decaissement_id = models.UUIDField()
    empreinte = models.TextField(default="")  # posée par le déclencheur
    statut = models.TextField(default="demande")
    demande_le = models.DateField()
    demande_par = models.UUIDField()
    repondu_le = models.DateField(null=True)
    reference = models.TextField(default="")
    motif = models.TextField(default="")
    document_id = models.UUIDField(null=True)
    decide_par = models.UUIDField(null=True)

    class Meta:
        managed = False
        db_table = "avis_bailleur"


class Document(models.Model):
    """`entite_id` vide : document de l'administration centrale (convention d'un don, par exemple)."""

    id = models.UUIDField(primary_key=True, default=uuid4)
    org_id = models.UUIDField()
    entite_id = models.UUIDField(null=True)
    don_id = models.UUIDField(null=True)
    projet_id = models.UUIDField(null=True)
    decaissement_id = models.UUIDField(null=True)
    dossier_id = models.UUIDField(null=True)
    tache_id = models.UUIDField(null=True)
    ptba_id = models.UUIDField(null=True)  # le document d'un avis sur ce plan
    avis_id = models.UUIDField(null=True)  # la réponse écrite du bailleur
    type = models.TextField()
    nom = models.TextField()
    mime = models.TextField()
    taille = models.IntegerField()
    sha256 = models.CharField(max_length=64)
    depose_par = models.UUIDField()

    class Meta:
        managed = False
        db_table = "document"


class DocumentVue(models.Model):
    """`v_document` : le registre, avec la famille calculée par la base. Une ligne ne s'y voit que si la table de sa
    famille la montre à ce compte (plan, §6.3)."""

    id = models.UUIDField(primary_key=True)
    org_id = models.UUIDField()
    entite_id = models.UUIDField(null=True)
    don_id = models.UUIDField(null=True)
    projet_id = models.UUIDField(null=True)
    decaissement_id = models.UUIDField(null=True)
    dossier_id = models.UUIDField(null=True)
    tache_id = models.UUIDField(null=True)
    avis_id = models.UUIDField(null=True)  # la réponse écrite du bailleur, lue par la requête `avis`
    famille = models.TextField()
    type = models.TextField()
    nom = models.TextField()
    mime = models.TextField()
    taille = models.IntegerField()
    sha256 = models.CharField(max_length=64)
    depose_par = models.UUIDField()
    depose_le = models.DateTimeField()

    class Meta:
        managed = False
        db_table = "v_document"


class Notification(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid4)
    org_id = models.UUIDField()
    utilisateur_id = models.UUIDField()
    type = models.TextField()
    cle = models.TextField()  # empêche d'envoyer deux fois la même alerte
    message = models.TextField()
    lien = models.TextField(default="")
    lu_le = models.DateTimeField(null=True)

    class Meta:
        managed = False
        db_table = "notification"


class JournalAudit(models.Model):
    """Écrit par la base seulement : personne ne peut y insérer (droits révoqués)."""

    id = models.BigIntegerField(primary_key=True)
    org_id = models.UUIDField()
    survenu_le = models.DateTimeField()
    acteur_id = models.UUIDField(null=True)
    adresse_ip = models.TextField(null=True)
    action = models.TextField()
    table_nom = models.TextField()
    objet_id = models.UUIDField(null=True)
    avant = models.JSONField(null=True, decoder=SansFlottant)
    apres = models.JSONField(null=True, decoder=SansFlottant)
    precedent = models.BinaryField()
    empreinte = models.BinaryField()

    class Meta:
        managed = False
        db_table = "journal_audit"


class UtilisateurVue(models.Model):
    """Les écrans lisent les comptes par cette vue : la table porte les mots de passe hachés."""

    id = models.UUIDField(primary_key=True)
    courriel = models.TextField()
    nom_complet = models.TextField()
    fonction = models.TextField()
    org_id = models.UUIDField()
    entite_id = models.UUIDField()
    role = models.TextField()
    is_active = models.BooleanField()
    last_login = models.DateTimeField(null=True)

    class Meta:
        managed = False
        db_table = "v_utilisateur"


class DonVue(models.Model):
    """Lecture seule : le don et ses totaux, calculés par la base."""

    id = models.UUIDField(primary_key=True)
    org_id = models.UUIDField()
    code = models.TextField()
    intitule = models.TextField()
    donateur_id = models.UUIDField()
    nature = models.TextField()
    devise = models.CharField(max_length=3)
    montant_initial = models.DecimalField(max_digits=20, decimal_places=2)
    date_signature = models.DateField(null=True)
    date_debut = models.DateField()
    date_fin = models.DateField()
    statut = models.TextField()
    date_fin_courante = models.DateField()
    montant = models.DecimalField(max_digits=20, decimal_places=2)
    recu = models.DecimalField(max_digits=20, decimal_places=2)
    alloue = models.DecimalField(max_digits=20, decimal_places=2)
    engage = models.DecimalField(max_digits=20, decimal_places=2)
    paye = models.DecimalField(max_digits=20, decimal_places=2)
    dossier_id = models.UUIDField(null=True)
    sans_dossier_motif = models.TextField()
    accord_bailleur = models.TextField()
    accord_seuil = models.DecimalField(max_digits=20, decimal_places=2, null=True)
    engage_direct = models.DecimalField(max_digits=20, decimal_places=2)  # part de l'engagé que le bailleur paiera
    ugp = models.TextField()
    agence_execution = models.TextField()

    class Meta:
        managed = False
        db_table = "v_don"


class ActiviteVue(models.Model):
    """`v_activite` : une ligne du PTBA avec son engagé, son payé, son reste et son réalisé."""

    id = models.UUIDField(primary_key=True)
    org_id = models.UUIDField()
    entite_id = models.UUIDField()
    projet_id = models.UUIDField()
    ptba_id = models.UUIDField()
    cle = models.UUIDField()
    numero = models.SmallIntegerField()
    intitule = models.TextField()
    responsable = models.TextField()
    don_id = models.UUIDField()
    trimestre_debut = models.SmallIntegerField()
    trimestre_fin = models.SmallIntegerField()
    budget = models.DecimalField(max_digits=20, decimal_places=2)
    annee = models.SmallIntegerField()
    version = models.SmallIntegerField()
    statut_ptba = models.TextField()
    devise = models.CharField(max_length=3)
    engage = models.DecimalField(max_digits=20, decimal_places=2)
    paye = models.DecimalField(max_digits=20, decimal_places=2)
    reste = models.DecimalField(max_digits=20, decimal_places=2)
    taux_depense = models.DecimalField(max_digits=8, decimal_places=1, null=True)
    realise = models.DecimalField(max_digits=5, decimal_places=2)
    importance = models.SmallIntegerField()
    composante_id = models.UUIDField(null=True)
    unite = models.TextField(null=True)
    quantite = models.DecimalField(max_digits=18, decimal_places=2, null=True)
    quantite_realisee = models.DecimalField(max_digits=18, decimal_places=2, null=True)
    attendu = models.DecimalField(max_digits=20, decimal_places=2)  # budget × % réalisé

    class Meta:
        managed = False
        db_table = "v_activite"


class ProjetVue(models.Model):
    """`v_projet` : la fiche projet avec ses taux, en devise de référence (vides si un taux manque)."""

    id = models.UUIDField(primary_key=True)
    org_id = models.UUIDField()
    entite_id = models.UUIDField()
    code = models.TextField()
    intitule = models.TextField()
    description = models.TextField()
    domaine_id = models.UUIDField()
    responsable = models.TextField()
    date_debut = models.DateField()
    date_fin = models.DateField()
    etape = models.TextField()
    statut = models.TextField()
    alloue = models.DecimalField(max_digits=20, decimal_places=2, null=True)
    paye = models.DecimalField(max_digits=20, decimal_places=2, null=True)
    taux_financier = models.DecimalField(max_digits=8, decimal_places=1, null=True)
    # calculés par `avancement_projet` (plan, §7.4) ; vides si un taux de change manque entre deux devises
    taux_physique = models.DecimalField(max_digits=5, decimal_places=2, null=True)
    activites = models.IntegerField()
    activites_terminees = models.IntegerField()
    activites_sans_composante = models.IntegerField()
    programme = models.DecimalField(max_digits=20, decimal_places=2, null=True)
    programmation = models.DecimalField(max_digits=5, decimal_places=1, null=True)
    realise_plan = models.DecimalField(max_digits=5, decimal_places=1, null=True)
    taux_acquis = models.DecimalField(max_digits=5, decimal_places=1, null=True)
    taux_execution = models.DecimalField(max_digits=8, decimal_places=1, null=True)

    class Meta:
        managed = False
        db_table = "v_projet"


class ComposanteVue(models.Model):
    """`v_composante` : ce qui est programmé, réalisé et payé sur une composante, dans la devise de son don."""

    id = models.UUIDField(primary_key=True)
    projet_id = models.UUIDField()
    don_id = models.UUIDField()
    don_code = models.TextField()
    devise = models.CharField(max_length=3)
    numero = models.SmallIntegerField()
    intitule = models.TextField()
    montant = models.DecimalField(max_digits=20, decimal_places=2)
    activites = models.IntegerField()
    activites_terminees = models.IntegerField()
    programme = models.DecimalField(max_digits=20, decimal_places=2)
    a_programmer = models.DecimalField(max_digits=20, decimal_places=2)
    engage = models.DecimalField(max_digits=20, decimal_places=2)
    paye = models.DecimalField(max_digits=20, decimal_places=2)
    programmation = models.DecimalField(max_digits=5, decimal_places=1, null=True)
    realise_plan = models.DecimalField(max_digits=5, decimal_places=1, null=True)
    taux_physique = models.DecimalField(max_digits=5, decimal_places=2, null=True)
    taux_financier = models.DecimalField(max_digits=8, decimal_places=1, null=True)

    class Meta:
        managed = False
        db_table = "v_composante"


class DomaineVue(models.Model):
    """`v_domaine` : besoins et acquis d'un domaine, pour l'écran des besoins de financement."""

    id = models.UUIDField(primary_key=True)
    org_id = models.UUIDField()
    code = models.TextField()
    nom = models.TextField()
    besoin = models.DecimalField(max_digits=20, decimal_places=2)
    acquis = models.DecimalField(max_digits=20, decimal_places=2, null=True)
    a_financer = models.DecimalField(max_digits=20, decimal_places=2, null=True)
    taux_couverture = models.DecimalField(max_digits=8, decimal_places=1, null=True)

    class Meta:
        managed = False
        db_table = "v_domaine"


class PortefeuilleConvention(models.Model):
    """Une ligne d'un programme d'investissement, telle que publiée (19_isolation.sql). Ajout seul."""

    id = models.UUIDField(primary_key=True, default=uuid4)
    org_id = models.UUIDField()
    document_id = models.UUIDField()  # le fichier dont elle vient
    ligne = models.SmallIntegerField()
    intitule = models.TextField()
    donateur_id = models.UUIDField()
    domaine_id = models.UUIDField()
    nature = models.TextField()  # don ou pret
    montant = models.DecimalField(max_digits=20, decimal_places=2)
    a_verifier = models.TextField(default="")

    class Meta:
        managed = False
        db_table = "portefeuille_convention"


class PortefeuilleComplement(models.Model):
    """Ce que le fichier ne dit pas d'un don du PIP, saisi à part (20_suivi_don.sql). `id` : celui de la convention."""

    id = models.UUIDField(primary_key=True)
    org_id = models.UUIDField()
    date_debut = models.DateField(null=True)
    date_fin = models.DateField(null=True)
    ugp = models.TextField(default="")
    agence_execution = models.TextField(default="")
    decaisse_cumule = models.DecimalField(max_digits=20, decimal_places=2, null=True)  # depuis le début du don

    class Meta:
        managed = False
        db_table = "portefeuille_complement"


class PortefeuilleFlux(models.Model):
    """Ce qu'une convention a tiré (`realise`) ou doit tirer (`prevu`) une année."""

    id = models.UUIDField(primary_key=True, default=uuid4)
    org_id = models.UUIDField()
    convention_id = models.UUIDField()
    annee = models.SmallIntegerField()
    genre = models.TextField()
    montant = models.DecimalField(max_digits=20, decimal_places=2)

    class Meta:
        managed = False
        db_table = "portefeuille_flux"


class SessionVue(models.Model):
    """Le journal des connexions (26_historique_connexions.sql) : qui, quand, d'où, combien de temps.

    Une ligne par session ouverte et par tentative refusée ; la clé de session et le courriel saisi n'y sont
    qu'en empreinte. `duree_secondes` s'arrête à la dernière activité (ou à la déconnexion).
    """

    id = models.UUIDField(primary_key=True)
    org_id = models.UUIDField(null=True)
    utilisateur_id = models.UUIDField(null=True)
    debut = models.DateTimeField()
    derniere_activite = models.DateTimeField()
    fin = models.DateTimeField(null=True)
    ferme_par = models.TextField(null=True)
    adresse_ip = models.TextField(null=True)
    agent = models.TextField()
    resultat = models.TextField()  # reussie ou refusee
    motif = models.TextField()
    nb_requetes = models.IntegerField()
    expiree = models.BooleanField()
    duree_secondes = models.IntegerField()

    class Meta:
        managed = False
        db_table = "v_session"


class RequeteVue(models.Model):
    """La trace détaillée d'une session, quand `TRACE_DETAILLEE` l'a enregistrée (7 jours au plus)."""

    id = models.BigIntegerField(primary_key=True)
    org_id = models.UUIDField(null=True)
    utilisateur_id = models.UUIDField(null=True)
    session_id = models.UUIDField(null=True)
    survenu_le = models.DateTimeField()
    methode = models.TextField()
    chemin = models.TextField()
    statut = models.IntegerField(null=True)
    duree_ms = models.IntegerField(null=True)
    adresse_ip = models.TextField(null=True)

    class Meta:
        managed = False
        db_table = "journal_requete"
