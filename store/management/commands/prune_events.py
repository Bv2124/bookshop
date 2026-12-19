"""Delete old analytics events (keeps the table small).

    python manage.py prune_events --days 90
"""
from django.core.management.base import BaseCommand, CommandError

from store import analytics


class Command(BaseCommand):
    help = "Delete analytics events older than N days (default 90)."

    def add_arguments(self, parser):
        parser.add_argument("--days", type=int, default=90)

    def handle(self, *args, **opts):
        if opts["days"] < 1:
            raise CommandError("--days must be at least 1.")
        deleted = analytics.prune(opts["days"])
        self.stdout.write(self.style.SUCCESS(f"Deleted {deleted} event(s) older than {opts['days']} days."))
