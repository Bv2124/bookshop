"""Build the small cover (cover_thumb) for books that need one.

    python manage.py backfill_cover_thumbs          # missing thumbnails only
    python manage.py backfill_cover_thumbs --all    # rebuild every thumbnail

"Missing" means the thumbnail FILE is missing, not just the DB field: on Render's
free tier the disk is wiped on every deploy while Postgres keeps the old names,
so build.sh runs this on every deploy (after seed_covers has restored covers).
Books whose full cover file is itself missing are skipped and counted.
"""
from django.core.management.base import BaseCommand

from store.management.commands.seed_covers import file_missing
from store.models import Book


class Command(BaseCommand):
    help = "Generate cover thumbnails for books whose thumbnail file is missing."

    def add_arguments(self, parser):
        parser.add_argument("--all", action="store_true", help="Rebuild existing thumbnails too.")

    def handle(self, *args, **opts):
        built = no_cover = failed = 0
        for book in Book.objects.exclude(cover_image="").exclude(cover_image=None):
            if not opts["all"] and not file_missing(book.cover_thumb):
                continue
            if file_missing(book.cover_image):
                no_cover += 1
                continue
            book._make_cover_thumb()
            book.refresh_from_db(fields=["cover_thumb"])
            if file_missing(book.cover_thumb):
                failed += 1
            else:
                built += 1
        msg = f"Thumbnails built: {built}, failed: {failed}, skipped (cover file missing): {no_cover}"
        self.stdout.write(self.style.SUCCESS(msg) if not (failed or no_cover) else self.style.WARNING(msg))
