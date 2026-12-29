"""Load a bundle written by export_catalogue into THIS database (idempotent).

    python manage.py import_catalogue                      # from demo_catalogue/
    python manage.py import_catalogue --hide-placeholders  # also unpublish the
                                                           # seed_demo placeholder books

Demo accounts get an unusable password unless DEMO_USER_PASSWORD is set, in which
case they all sign in with it. Staff and real accounts are never created or changed.
"""
import os

from django.conf import settings
from django.core.management.base import BaseCommand

from store.catalogue_bundle import import_bundle


class Command(BaseCommand):
    help = "Import a catalogue bundle (books, files, demo accounts) into this database."

    def add_arguments(self, parser):
        parser.add_argument("--src", default=str(settings.BASE_DIR / "demo_catalogue"))
        parser.add_argument(
            "--hide-placeholders",
            action="store_true",
            help="Unpublish the placeholder books/collections the seed_demo scripts create.",
        )

    def handle(self, *args, **opts):
        self.stdout.write(f"Importing catalogue from {opts['src']}")
        import_bundle(
            opts["src"],
            log=self.stdout.write,
            hide_placeholders=opts["hide_placeholders"],
            demo_password=os.environ.get("DEMO_USER_PASSWORD", "").strip() or None,
        )
        self.stdout.write(self.style.SUCCESS("Done."))
