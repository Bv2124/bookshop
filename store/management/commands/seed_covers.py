"""Generate attractive book (and optionally collection) cover images.

A store-owner / ops utility: backfill covers for books that have none, or
upgrade every cover to the generated "Duskbind" look. Deterministic and
idempotent — re-running produces identical output.

Examples:
    python manage.py seed_covers                 # only books with NO cover
    python manage.py seed_covers --force         # regenerate ALL book covers
    python manage.py seed_covers --book 3         # just one book
    python manage.py seed_covers --force --collections   # + collection images
    python manage.py seed_covers --online         # try Open Library first (DEV
                                                   # ONLY: unlicensed cover art)

Covers are PIL-generated and fully owned by default. `--online` pulls demo art
from Open Library (publisher copyright remains — not for production).
"""
from django.core.management.base import BaseCommand

from store import covers
from store.models import Book, Collection


class Command(BaseCommand):
    help = "Generate/backfill book (and optionally collection) cover images."

    def add_arguments(self, parser):
        parser.add_argument("--force", action="store_true",
                            help="Regenerate even for books that already have a cover.")
        parser.add_argument("--only-missing", action="store_true",
                            help="Only books with no cover (the default when no flag is given).")
        parser.add_argument("--online", action="store_true",
                            help="Try Open Library first (DEV/SEED only — unlicensed art).")
        parser.add_argument("--format", default="webp", choices=["webp", "jpeg", "png"],
                            help="Image format to write (default: webp).")
        parser.add_argument("--width", type=int, default=1200,
                            help="Cover width in px; height is 4:3 of this (default: 1200).")
        parser.add_argument("--book", type=int, help="Only (re)generate this book id.")
        parser.add_argument("--collections", action="store_true",
                            help="Also (re)generate Collection cover + promo images.")

    def handle(self, *args, **opts):
        fmt, width = opts["format"], opts["width"]
        force, online = opts["force"], opts["online"]

        qs = Book.objects.select_related("author").all()
        if opts.get("book"):
            qs = qs.filter(pk=opts["book"])
        # Default behaviour is safe: only fill missing unless --force is given.
        if not force:
            qs = qs.filter(cover_image="")

        ext = "jpg" if fmt in ("jpeg", "jpg") else fmt
        made = fetched = 0
        for book in qs:
            content = None
            if online:
                data = covers.fetch_cover(book.title, book.author.name)
                if data:
                    from django.core.files.base import ContentFile
                    content, fetched = ContentFile(data, name="cover.jpg"), fetched + 1
            if content is None:
                content = covers.render_book_cover(
                    book.title, book.author.name, width=width, fmt=fmt
                )
                made += 1
            if book.cover_image:
                book.cover_image.delete(save=False)  # avoid orphaned MEDIA files
            book.cover_image.save(f"cover_{book.pk}.{ext}", content, save=True)
            self.stdout.write(f"  cover -> #{book.pk} {book.title}")

        self.stdout.write(self.style.SUCCESS(
            f"Books: generated {made}, fetched {fetched} (online)."
        ))

        if opts["collections"]:
            cmade = 0
            for col in Collection.objects.all():
                if force or not col.cover_image:
                    if col.cover_image:
                        col.cover_image.delete(save=False)
                    col.cover_image.save(
                        f"col_{col.pk}.{ext}",
                        covers.render_collection_cover(col.title, width=width, fmt=fmt),
                        save=True,
                    )
                    cmade += 1
                if force or not col.promo_image:
                    if col.promo_image:
                        col.promo_image.delete(save=False)
                    col.promo_image.save(
                        f"col_{col.pk}_promo.{ext}",
                        covers.render_collection_promo(col.title, fmt=fmt),
                        save=True,
                    )
            self.stdout.write(self.style.SUCCESS(f"Collections: updated {cmade}."))
