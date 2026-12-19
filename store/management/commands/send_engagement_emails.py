"""Send reminder / new-release emails. Run from cron (see render.yaml).

    python manage.py send_engagement_emails --dry-run
    python manage.py send_engagement_emails --kind abandoned --limit 50

Only verified, opted-in users; at most one email per user per 3 days.
"""
from django.core.management.base import BaseCommand

from store import engagement


class Command(BaseCommand):
    help = "Send abandoned-checkout, continue-reading and new-release emails."

    def add_arguments(self, parser):
        parser.add_argument("--dry-run", action="store_true", help="List who would be emailed; send nothing.")
        parser.add_argument(
            "--kind",
            choices=[*engagement.KINDS, "all"],
            default="all",
            help="Which emails to send (default: all).",
        )
        parser.add_argument("--limit", type=int, default=None, help="Send at most N emails in total.")

    def handle(self, *args, **opts):
        kinds = engagement.KINDS if opts["kind"] == "all" else (opts["kind"],)
        counts = engagement.run(
            kinds,
            dry_run=opts["dry_run"],
            limit=opts["limit"],
            log=lambda msg: self.stdout.write(msg),
        )
        verb = "Would send" if opts["dry_run"] else "Sent"
        self.stdout.write(
            self.style.SUCCESS(
                f"{verb}: " + ", ".join(f"{k}={v}" for k, v in counts.items())
            )
        )
