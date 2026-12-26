from django.apps import AppConfig


class StoreConfig(AppConfig):
    name = 'store'

    def ready(self):
        from .config_checks import log_production_warnings

        log_production_warnings()

        # One definition of "the client" for every rate limit: DRF's throttles
        # (all of them, including ScopedRateThrottle and our own) identify a
        # visitor the same way as the site-wide middleware (store/ratelimit.py).
        from rest_framework.throttling import BaseThrottle

        from .ratelimit import client_ident

        BaseThrottle.get_ident = lambda self, request: client_ident(request)
