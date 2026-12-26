"""Public media storage that keeps every file in the database as well as on disk.

Render's free tier wipes the local disk on every deploy and whenever the instance
sleeps, while the database survives both. This storage writes each file to disk
(so WhiteNoise serves it fast) AND to a ``StoredMediaFile`` row. Whenever the disk
copy is missing - opening a file, building a thumbnail, or a browser asking for
``/media/...`` (see ``bookshop/whitenoise.py``) - it is written back from the row.

It is a ``FileSystemStorage`` subclass, so URLs, paths and the WhiteNoise mount are
unchanged. Enabled by ``DJANGO_MEDIA_IN_DB`` (on by default in production when no
object-storage bucket is configured); see settings.py.
"""
import os
import tempfile

from django.core.exceptions import SuspiciousFileOperation
from django.core.files.storage import FileSystemStorage
from django.db import transaction
from django.utils.deconstruct import deconstructible


def _model():
    # Imported lazily: storages can be built before the app registry is ready.
    from store.models import StoredMediaFile

    return StoredMediaFile


@deconstructible
class DatabaseBackedStorage(FileSystemStorage):
    def _save(self, name, content):
        name = super()._save(name, content)
        path = self.path(name)
        with open(path, "rb") as fh:
            data = fh.read()
        try:
            with transaction.atomic():
                _model().objects.update_or_create(
                    name=name, defaults={"data": data, "size": len(data)}
                )
        except Exception:
            # No durable copy means the file would vanish on the next deploy, so
            # fail the save rather than leave a disk-only file behind.
            try:
                os.remove(path)
            except OSError:
                pass
            raise
        return name

    def _open(self, name, mode="rb"):
        self.restore_to_disk(name)
        return super()._open(name, mode)

    def exists(self, name):
        return super().exists(name) or _model().objects.filter(name=name).exists()

    def delete(self, name):
        if not name:
            raise ValueError("The name must be given to delete().")
        super().delete(name)
        _model().objects.filter(name=name).delete()

    def size(self, name):
        self.restore_to_disk(name)
        return super().size(name)

    def restore_to_disk(self, name) -> bool:
        """Write the stored copy of ``name`` to disk if the disk copy is missing.

        Returns True when the file is on disk afterwards.
        """
        try:
            path = self.path(name)
        except SuspiciousFileOperation:
            return False
        if os.path.isfile(path):
            return True
        data = (
            _model().objects.filter(name=name).values_list("data", flat=True).first()
        )
        if data is None:
            return False
        directory = os.path.dirname(path)
        os.makedirs(directory, exist_ok=True)
        # Write to a temp file and rename, so a concurrent request (another worker
        # or thread) never serves a half-written image.
        fd, tmp = tempfile.mkstemp(dir=directory, prefix=".restore-")
        try:
            with os.fdopen(fd, "wb") as fh:
                fh.write(bytes(data))
            os.chmod(tmp, 0o644)  # mkstemp makes it owner-only
            os.replace(tmp, path)
        except BaseException:
            try:
                os.remove(tmp)
            except OSError:
                pass
            raise
        return True
