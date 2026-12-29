from django.apps import AppConfig


class UgpConfig(AppConfig):
    name = "ugp"

    def ready(self):
        from . import controles  # noqa: F401
