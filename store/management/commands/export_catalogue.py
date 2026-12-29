"""Write the demo catalogue of THIS database to a bundle folder (see
store/catalogue_bundle.py for what is and isn't included).

    python manage.py export_catalogue                  # -> demo_catalogue/
    python manage.py export_catalogue --out some/dir

Commit the folder; build.sh imports it on every Render deploy.
"""
from django.conf import settings
from django.core.management.base import BaseCommand

from store.catalogue_bundle import export_bundle


class Command(BaseCommand):
    help = "Export the catalogue and demo accounts to a portable bundle folder."

    def add_arguments(self, parser):
        parser.add_argument("--out", default=str(settings.BASE_DIR / "demo_catalogue"))

    def handle(self, *args, **opts):
        self.stdout.write(f"Exporting catalogue to {opts['out']}")
        export_bundle(opts["out"], log=self.stdout.write)
        self.stdout.write(self.style.SUCCESS("Done."))
