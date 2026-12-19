from django.apps import AppConfig


class StoreConfig(AppConfig):
    name = 'store'

    def ready(self):
        from .config_checks import log_production_warnings

        log_production_warnings()
