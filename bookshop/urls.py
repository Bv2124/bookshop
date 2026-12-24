"""
URL configuration for bookshop project.

The `urlpatterns` list routes URLs to views. For more information please see:
    https://docs.djangoproject.com/en/6.0/topics/http/urls/
Examples:
Function views
    1. Add an import:  from my_app import views
    2. Add a URL to urlpatterns:  path('', views.home, name='home')
Class-based views
    1. Add an import:  from other_app.views import Home
    2. Add a URL to urlpatterns:  path('', Home.as_view(), name='home')
Including another URLconf
    1. Import the include() function: from django.urls import include, path
    2. Add a URL to urlpatterns:  path('blog/', include('blog.urls'))
"""
import os

from django.conf import settings
from django.contrib import admin
from django.urls import include, path, re_path
from django.views.static import serve

from store.admin_login import LockoutAdminAuthenticationForm
from store.health import healthz


def _env_bool(name, default=False):
    return os.environ.get(name, str(default)).strip().lower() in ("1", "true", "yes", "on")

# Brand the Django admin site.
admin.site.site_header = "Vaasi administration"
admin.site.site_title = "Vaasi admin"
admin.site.index_title = "Dashboard"
admin.site.login_form = LockoutAdminAuthenticationForm

urlpatterns = [
    # Liveness probe for the platform health check (see store/health.py).
    path('healthz/', healthz, name='healthz'),
    # The admin URL is configurable (DJANGO_ADMIN_PATH) so it isn't at the
    # guessable /admin/ - see settings.ADMIN_PATH.
    path(settings.ADMIN_PATH, admin.site.urls),
    path('api/', include('store.urls')),
]

# Serve PUBLIC media (cover images) from MEDIA_ROOT.
#
# ``django.views.static.serve`` is explicitly documented as unhardened and
# inefficient, so it is only wired up for local development (audit L1). In
# production WhiteNoise serves MEDIA_ROOT instead — configured in settings via
# WHITENOISE_ROOT — or you point DJANGO_MEDIA_URL at a CDN / object store and
# nothing is served from the app at all. Set DJANGO_SERVE_MEDIA=True to force the
# old behaviour on a free-tier deploy with no better option.
#
# Protected files (PDFs/audio/video) live OUTSIDE MEDIA_ROOT and are only ever
# streamed through the ownership-checked views in store/views.py — none of these
# routes can reach them.
if settings.DEBUG or _env_bool("DJANGO_SERVE_MEDIA", False):
    urlpatterns += [
        re_path(r"^media/(?P<path>.*)$", serve, {"document_root": settings.MEDIA_ROOT}),
    ]
