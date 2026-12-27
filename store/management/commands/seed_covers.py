"""Generate attractive book (and optionally collection) cover images.

A store-owner / ops utility: backfill covers for books that have none, or
upgrade every cover to the generated "Duskbind" look. Deterministic and
idempotent — re-running produces identical output.

Examples:
    python manage.py seed_covers                 # books with no cover OR whose cover
                                                   # file is missing (wiped disk)
    python manage.py seed_covers --force         # regenerate ALL book covers
    python manage.py seed_covers --book 3         # just one book
    python manage.py seed_covers --force --collections   # + collection images
    python manage.py seed_covers --online         # try Open Library first (DEV
                                                   # ONLY: unlicensed cover art)

Titles with a bundled cover (store/real_covers/, see covers.real_cover: the
published covers of real works, and fitting public-domain art for the invented
demo titles) always get that cover: it fills a missing cover and replaces a
generated one, but never a cover someone uploaded. Every other book gets a
PIL-generated cover. `--online` pulls demo art from Open Library (publisher
copyright remains — not for production).
"""
import os

from django.core.management.base import BaseCommand

from store import covers
from store.models import Book, Collection


def file_missing(field) -> bool:
    """True when an image field is empty or its file is gone from storage.

    On Render's free tier the disk is wiped on every deploy while Postgres keeps
    the file names, so "has a cover" in the DB does not mean the file exists.
    """
    if not field:
        return True
    try:
        return not field.storage.exists(field.name)
    except Exception:  # noqa: BLE001 - an unreachable store counts as missing
        return True


REAL_PREFIX = "real-"
# Names our own seeders give generated covers: seed_covers ("cover_12.webp", and
# Django's "cover.webp" / "cover_AbC12xY.webp" variants) and seed_showcase
# ("showcase-alice.webp"). Anything else was uploaded by a person.
GENERATED_PREFIXES = ("cover.", "cover_", "showcase-")
# Collection images: seed_covers ("col_3.webp", "col_3_promo.webp"), seed_showcase
# ("showcase-gothic.webp") and the older seeders ("cover_x.webp", "promo_x.webp").
COLLECTION_GENERATED_PREFIXES = ("col_", "showcase-", "cover.", "cover_", "promo.", "promo_")


def wants_real_cover(field, real_bytes: bytes, generated=GENERATED_PREFIXES) -> bool:
    """Whether a book with a bundled real cover should have it (re)applied.

    Yes if the cover is missing, generated, or an outdated copy of the real one;
    no if it is already the real one or someone uploaded their own.
    """
    if file_missing(field):
        return True
    base = os.path.basename(field.name)
    if base.startswith(REAL_PREFIX):
        try:
            with field.storage.open(field.name, "rb") as fh:
                return fh.read() != real_bytes
        except Exception:  # noqa: BLE001 - unreadable counts as outdated
            return True
    return base.startswith(generated)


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

        ext = "jpg" if fmt in ("jpeg", "jpg") else fmt
        made = fetched = real = 0
        for book in qs:
            real_bytes = covers.real_cover_bytes(book.title)
            if real_bytes is not None:
                # Real works: the published cover, unless someone uploaded their own.
                if force or wants_real_cover(book.cover_image, real_bytes):
                    from django.core.files.base import ContentFile
                    if book.cover_image:
                        book.cover_image.delete(save=False)
                    book.cover_image.save(f"{REAL_PREFIX}cover_{book.pk}.webp",
                                          ContentFile(real_bytes), save=True)
                    book._make_cover_thumb()  # save() keeps the old thumbnail
                    real += 1
                    self.stdout.write(f"  real cover -> #{book.pk} {book.title}")
                continue
            # Default behaviour is safe: only fill missing covers (no row, or a row
            # whose file is gone) unless --force is given. Existing covers are kept.
            if not force and not file_missing(book.cover_image):
                continue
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
            book._make_cover_thumb()  # save() keeps the old thumbnail
            self.stdout.write(f"  cover -> #{book.pk} {book.title}")

        self.stdout.write(self.style.SUCCESS(
            f"Books: real {real}, generated {made}, fetched {fetched} (online)."
        ))

        if opts["collections"]:
            cmade = 0
            from django.core.files.base import ContentFile
            for col in Collection.objects.all():
                # Collections with bundled images (famous pictures of their books).
                real_imgs = {kind: covers.real_collection_bytes(col.title, kind)
                             for kind in ("cover", "promo")}
                for kind, field_name in (("cover", "cover_image"), ("promo", "promo_image")):
                    data, field = real_imgs[kind], getattr(col, field_name)
                    if data is None:
                        continue
                    if force or wants_real_cover(field, data, COLLECTION_GENERATED_PREFIXES):
                        if field:
                            field.delete(save=False)
                        suffix = "_promo" if kind == "promo" else ""
                        field.save(f"{REAL_PREFIX}col_{col.pk}{suffix}.webp",
                                   ContentFile(data), save=True)
                        cmade += 1
                        self.stdout.write(f"  real {kind} -> collection #{col.pk} {col.title}")
                if real_imgs["cover"] is None and (force or file_missing(col.cover_image)):
                    if col.cover_image:
                        col.cover_image.delete(save=False)
                    col.cover_image.save(
                        f"col_{col.pk}.{ext}",
                        covers.render_collection_cover(col.title, width=width, fmt=fmt),
                        save=True,
                    )
                    cmade += 1
                if real_imgs["promo"] is None and (force or file_missing(col.promo_image)):
                    if col.promo_image:
                        col.promo_image.delete(save=False)
                    col.promo_image.save(
                        f"col_{col.pk}_promo.{ext}",
                        covers.render_collection_promo(col.title, fmt=fmt),
                        save=True,
                    )
            self.stdout.write(self.style.SUCCESS(f"Collections: updated {cmade}."))
