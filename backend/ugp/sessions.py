"""Les sessions de Django, prolongées à chaque requête en un seul aller-retour vers la base au lieu de trois."""
from django.contrib.sessions.backends.base import UpdateError
from django.contrib.sessions.backends.db import SessionStore as SessionEnBase
from django.db import router


class SessionStore(SessionEnBase):  # même nom que celle de Django : les sessions déjà ouvertes restent valables
    def save(self, must_create=False):
        if must_create or self.session_key is None:
            return super().save(must_create)
        ligne = self.create_model_instance(self._get_session(no_load=False))
        modifiees = self.model.objects.using(router.db_for_write(self.model)).filter(pk=ligne.pk).update(
            session_data=ligne.session_data, expire_date=ligne.expire_date)
        if not modifiees:  # fermée entre-temps, par une déconnexion : ne jamais la recréer
            raise UpdateError
