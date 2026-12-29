"""Qui doit signer quoi : la même réponse pour la liste, la fiche, le tableau de bord et les alertes."""
from django.db import connection

COLONNES = ("id", "numero", "objet", "montant", "date_operation", "rang", "soumis_le", "don_id",
            "accord_manque")


def demandes_a_signer(utilisateur):
    """Les demandes dont l'étape en cours attend CE compte, les plus anciennes d'abord (une requête).

    Mêmes conditions que le déclencheur `regle_signature` : rôle, entité ou centrale, et séparation des
    tâches (ni le créateur de la demande, ni quelqu'un qui l'a déjà signée). `accord_manque` : la centrale ne peut
    pas encore approuver, seulement rejeter ; ces demandes attendent le bailleur, pas une signature.
    """
    with connection.cursor() as c:
        c.execute("""SELECT d.id, d.numero, d.objet, d.montant, d.date_operation, e.rang, d.soumis_le, d.don_id,
                       e.cote = 'centrale' AND accord_bailleur(d.id) NOT IN ('non_exige', 'obtenu')
                     FROM decaissement d JOIN decaissement_etape e ON e.decaissement_id = d.id
                      AND e.rang = 1 + (SELECT COALESCE(max(s.rang), 0) FROM signature s
                                         WHERE s.decaissement_id = d.id)
                     WHERE d.statut = 'en_signature' AND e.role = %s AND d.cree_par <> %s
                       AND ((e.cote = 'entite' AND d.entite_id = %s) OR (e.cote = 'centrale' AND %s))
                       AND NOT EXISTS (SELECT 1 FROM signature s
                                        WHERE s.decaissement_id = d.id AND s.utilisateur_id = %s)
                     ORDER BY d.date_operation, d.numero""",
                  [utilisateur.role, utilisateur.pk, utilisateur.entite_id, utilisateur.est_centrale, utilisateur.pk])
        return [dict(zip(COLONNES, ligne, strict=True)) for ligne in c.fetchall()]


def demandes_signables(utilisateur):
    """Celles que ce compte peut approuver aujourd'hui."""
    return [d for d in demandes_a_signer(utilisateur) if not d["accord_manque"]]


def demandes_sans_accord():
    """{demande: jour où l'accord du bailleur a été demandé} pour celles qu'il retient. `None` : à demander, ou à
    redemander après un refus. Une demande que le ministère n'a pas encore signée n'y est pas."""
    with connection.cursor() as c:
        c.execute("""SELECT x.id, a.demande_le FROM (
                       SELECT d.id, d.statut, (SELECT e.cote FROM decaissement_etape e WHERE e.decaissement_id = d.id
                          AND e.rang = 1 + (SELECT COALESCE(max(s.rang), 0) FROM signature s
                                             WHERE s.decaissement_id = d.id)) AS cote
                       FROM decaissement d WHERE d.statut IN ('en_signature', 'signe')) x
                     LEFT JOIN avis_bailleur a ON a.decaissement_id = x.id AND a.statut = 'demande'
                     WHERE (x.statut = 'signe' OR x.cote = 'centrale')
                       AND accord_bailleur(x.id) NOT IN ('non_exige', 'obtenu')""")
        return dict(c.fetchall())
