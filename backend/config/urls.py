from django.urls import path

from ugp.vues import comptes, dons, noyau

urlpatterns = [
    path("api/sante", noyau.sante),
    path("api/connexion", noyau.connexion),
    path("api/deconnexion", noyau.deconnexion),
    path("api/moi", noyau.moi),
    path("api/moi/mot-de-passe", noyau.changer_mot_de_passe),
    path("api/moi/double-facteur", noyau.double_facteur),
    path("api/moi/codes-secours", noyau.codes_secours),
    path("api/dons", dons.dons),
    path("api/dons/<uuid:id>", dons.don),
    path("api/dons/<uuid:id>/etat", dons.don_etat),
    path("api/dons/<uuid:id>/avenants", dons.don_avenants),
    path("api/dons/<uuid:id>/versements", dons.don_versements),
    path("api/dons/<uuid:id>/obligations", dons.don_obligations),
    path("api/donateurs", dons.donateurs),
    path("api/donateurs/<uuid:id>", dons.donateur),
    path("api/versements/<uuid:id>/reception", dons.versement_reception),
    path("api/versements/<uuid:id>/regularisation", dons.versement_regularisation),
    path("api/obligations/<uuid:id>", dons.obligation),
    path("api/utilisateurs", comptes.utilisateurs),
    path("api/utilisateurs/<uuid:id>", comptes.utilisateur),
    path("api/utilisateurs/<uuid:id>/reinitialisation", comptes.reinitialisation),
    path("api/circuit", comptes.circuit),
    path("api/circuit/<uuid:id>", comptes.circuit_etape),
    path("api/audit", comptes.audit),
    path("api/audit/integrite", comptes.audit_integrite),
]
