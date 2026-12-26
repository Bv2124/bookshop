"""Copy public media files that are on disk but not yet in the database.

    python manage.py media_to_db              # add files the database lacks
    python manage.py media_to_db --overwrite  # also replace stored copies
    python manage.py media_to_db --dry-run    # only report what would happen

Use it once after turning on the database-backed media storage
(store/db_storage.py) while the old files are still on disk. New uploads are
stored automatically. Walks MEDIA_ROOT (covers, thumbnails, collection images,
publisher logos); protected PDFs, audio and video live elsewhere and are skipped.
"""
import os

from django.conf import settings
from django.core.management.base import BaseCommand

from store.models import StoredMediaFile


class Command(BaseCommand):
    help = "Store public media files from MEDIA_ROOT in the database."

    def add_arguments(self, parser):
        parser.add_argument("--overwrite", action="store_true", help="Replace copies already stored.")
        parser.add_argument("--dry-run", action="store_true", help="Report only; change nothing.")

    def handle(self, *args, **opts):
        root = os.path.abspath(str(settings.MEDIA_ROOT))
        if not os.path.isdir(root):
            self.stdout.write(self.style.WARNING(f"No media folder at {root}; nothing to do."))
            return
        stored = set(StoredMediaFile.objects.values_list("name", flat=True))
        added = replaced = skipped = 0
        for dirpath, dirnames, filenames in os.walk(root):
            dirnames[:] = [d for d in dirnames if not d.startswith(".")]
            for filename in filenames:
                if filename.startswith("."):  # temp files, .gitkeep and the like
                    continue
                path = os.path.join(dirpath, filename)
                name = os.path.relpath(path, root).replace(os.sep, "/")
                if name in stored and not opts["overwrite"]:
                    skipped += 1
                    continue
                if not opts["dry_run"]:
                    with open(path, "rb") as fh:
                        data = fh.read()
                    StoredMediaFile.objects.update_or_create(
                        name=name, defaults={"data": data, "size": len(data)}
                    )
                if name in stored:
                    replaced += 1
                else:
                    added += 1
        prefix = "Would store" if opts["dry_run"] else "Stored"
        self.stdout.write(self.style.SUCCESS(
            f"{prefix}: {added} new, {replaced} replaced; already stored: {skipped}"
        ))
