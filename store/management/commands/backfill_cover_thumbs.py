"""Build the small cover (cover_thumb) for every book that has a cover but no thumbnail.

    python manage.py backfill_cover_thumbs          # only the missing ones
    python manage.py backfill_cover_thumbs --all    # rebuild every thumbnail

Run once after deploying the migration; new and re-uploaded covers are handled
automatically when the book is saved.
"""
from django.core.management.base import BaseCommand

from store.models import Book


class Command(BaseCommand):
    help = "Generate cover thumbnails for existing books."

    def add_arguments(self, parser):
        parser.add_argument("--all", action="store_true", help="Rebuild existing thumbnails too.")

    def handle(self, *args, **opts):
        qs = Book.objects.exclude(cover_image="").exclude(cover_image=None)
        if not opts["all"]:
            qs = qs.filter(cover_thumb="") | qs.filter(cover_thumb__isnull=True)
        done = failed = 0
        for book in qs.distinct():
            book._make_cover_thumb()
            book.refresh_from_db(fields=["cover_thumb"])
            if book.cover_thumb:
                done += 1
            else:
                failed += 1
        self.stdout.write(self.style.SUCCESS(f"Thumbnails built: {done}, failed: {failed}"))
