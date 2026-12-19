"""Cheap liveness probe for the load balancer / uptime monitor.

``GET /healthz/``        -> {"status": "ok"}   (touches nothing: no auth, no DB, no throttle)
``GET /healthz/?db=1``   -> also runs ``SELECT 1``; 503 {"status": "error"} when the DB is down.

A plain Django view on purpose (not DRF) so none of the API throttles,
authentication or content negotiation run for it.
"""
from django.db import connection
from django.http import JsonResponse
from django.views.decorators.cache import never_cache
from django.views.decorators.http import require_safe


@require_safe
@never_cache
def healthz(request):
    if request.GET.get("db") in ("1", "true"):
        try:
            with connection.cursor() as cur:
                cur.execute("SELECT 1")
                cur.fetchone()
        except Exception:  # noqa: BLE001 - any DB failure means "not healthy"
            return JsonResponse({"status": "error", "db": "down"}, status=503)
    return JsonResponse({"status": "ok"})
