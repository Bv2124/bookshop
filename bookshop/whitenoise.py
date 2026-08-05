"""WhiteNoise middleware that also serves public media (audit L1).

``django.views.static.serve`` — what ``bookshop/urls.py`` used to route
``/media/`` through unconditionally — is documented by Django as "not suitable
for production use": no conditional-GET handling, no range support, no caching
headers, and it blocks a worker thread per byte. It stays wired up in DEBUG only.

WhiteNoise is already in the stack for static files and is built for exactly this
job, so we point it at ``MEDIA_ROOT`` as well using its documented ``add_files``
hook. ``prefix=MEDIA_URL`` keeps the public cover URLs unchanged.

Only PUBLIC media lives here. Paid PDFs/audio/video are under
``PROTECTED_MEDIA_ROOT``, outside ``MEDIA_ROOT`` entirely, and are only reachable
through the ownership-checked streaming views — WhiteNoise never sees them.

When ``DJANGO_MEDIA_URL`` points at a CDN or object store, the prefix won't match
inbound request paths and this simply never fires.
"""
from django.conf import settings
from whitenoise.middleware import WhiteNoiseMiddleware


class MediaWhiteNoiseMiddleware(WhiteNoiseMiddleware):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        media_root = getattr(settings, "MEDIA_ROOT", None)
        media_url = getattr(settings, "MEDIA_URL", "") or ""
        # Only mount a local, app-relative MEDIA_URL. An absolute URL means media
        # is hosted elsewhere and there is nothing for us to serve.
        if media_root and media_url.startswith("/"):
            self.add_files(str(media_root), prefix=media_url)
