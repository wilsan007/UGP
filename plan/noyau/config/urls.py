from django.urls import path

from ugp import vues

urlpatterns = [
    path("api/sante", vues.sante),
    path("api/connexion", vues.connexion),
    path("api/deconnexion", vues.deconnexion),
    path("api/moi", vues.moi),
    path("api/moi/mot-de-passe", vues.changer_mot_de_passe),
    path("api/moi/double-facteur", vues.double_facteur),
    path("api/dons", vues.dons),
    path("api/dons/<uuid:id>", vues.don),
]
