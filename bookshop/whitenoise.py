"""WhiteNoise middleware that also serves public media (audit L1).

``django.views.static.serve`` — what ``bookshop/urls.py`` used to route
``/media/`` through unconditionally — is documented by Django as "not suitable
for production use": no conditional-GET handling, no range support, no caching
headers, and it blocks a worker thread per byte. It stays wired up in DEBUG only.

WhiteNoise is already in the stack for static files and is built for exactly this
job, so we point it at ``MEDIA_ROOT`` as well using its documented ``add_files``
hook.

Two production details matter here (both broke every cover on Render):

* ``DJANGO_MEDIA_URL`` is often ABSOLUTE (``https://api.example.com/media/``) so the
  API emits full cover URLs to a frontend on another domain. The files still live
  on this server's disk, so we mount the URL's *path* (``/media/``). Only when the
  default storage is not the local filesystem (S3/R2) is media hosted elsewhere,
  and then nothing is mounted.
* In production WhiteNoise indexes files once, when each worker starts. Covers and
  thumbnails written later (an admin upload, a thumbnail built on save) would 404
  until the next restart, so a miss under the media prefix falls back to a
  one-off disk lookup and the file is added to the index.
* With the database-backed storage (store/db_storage.py) that lookup also writes
  a file missing from a freshly wiped disk back from the database first.

Only PUBLIC media lives here. Paid PDFs/audio/video are under
``PROTECTED_MEDIA_ROOT``, outside ``MEDIA_ROOT`` entirely, and are only reachable
through the ownership-checked streaming views — WhiteNoise never sees them.
"""
import os
from urllib.parse import urlsplit

from django.conf import settings
from django.core.files.storage import FileSystemStorage, storages
from whitenoise.middleware import WhiteNoiseMiddleware


def media_mount_prefix(media_url: str, storage=None) -> str | None:
    """The URL path WhiteNoise should serve MEDIA_ROOT under, or None.

    "/media/" -> "/media/"; "https://api.example.com/media/" -> "/media/" when the
    files are on local disk; anything stored remotely (S3/R2) -> None.
    """
    backend = storages["default"] if storage is None else storage
    if not media_url or not isinstance(backend, FileSystemStorage):
        return None
    path = urlsplit(media_url).path if "://" in media_url else media_url
    if not path.startswith("/"):
        return None
    return path if path.endswith("/") else path + "/"


class MediaWhiteNoiseMiddleware(WhiteNoiseMiddleware):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        media_root = getattr(settings, "MEDIA_ROOT", None)
        self.media_prefix = None
        self.media_root = None
        prefix = media_mount_prefix(getattr(settings, "MEDIA_URL", "") or "")
        if media_root and prefix:
            self.media_prefix = prefix
            self.media_root = os.path.abspath(str(media_root))
            # add_files warns (and indexes nothing) if the folder is missing; on a
            # fresh disk it may not exist yet, so create it.
            os.makedirs(self.media_root, exist_ok=True)
            self.add_files(self.media_root, prefix=prefix)

    def __call__(self, request):
        if (
            self.media_prefix
            and request.path_info.startswith(self.media_prefix)
            and request.path_info not in self.files
        ):
            self._index_late_media_file(request.path_info)
        return super().__call__(request)

    def _index_late_media_file(self, url: str) -> None:
        """Make a media file that is not in the index servable, if it exists.

        The file may have been written after start-up, or (with the database-backed
        storage) be missing from a freshly wiped disk but kept in the database, in
        which case it is written back to disk first.
        """
        relative = url[len(self.media_prefix):]
        if not relative or not self.url_is_canonical(url):
            return
        path = os.path.join(self.media_root, *relative.split("/"))
        root = self.media_root.rstrip(os.sep) + os.sep
        if not self.path_is_child_of(path, root):
            return
        if not os.path.isfile(path):
            restore = getattr(storages["default"], "restore_to_disk", None)
            if restore is None or not restore(relative) or not os.path.isfile(path):
                return
        if not self.autorefresh:  # autorefresh finds files on disk by itself
            self.add_file_to_dictionary(url, path)
