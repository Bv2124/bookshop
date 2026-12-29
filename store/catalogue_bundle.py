"""Copy the demo catalogue from one database to another as a portable bundle.

``export_catalogue`` writes the local catalogue (books and their files, authors,
categories, collections, chapters, quizzes, promos, publishers) together with the
``@example.com`` demo accounts and everything they did (reviews, purchases,
payments, progress, bookmarks, certificates...) into a folder:

    demo_catalogue/
        catalogue.json      rows, keyed by natural keys (never by database id)
        media/...           public files (covers, collection art, logos)
        protected/...       paid files (PDFs, audio, video, captions)

``import_catalogue`` loads that folder into any database, so production can show
exactly what local shows. Rows are matched on natural keys (a book by title, a
payment by gateway order id...), so importing twice changes nothing and ids may
differ freely between databases.

Never exported: staff or superuser accounts, real (non ``@example.com``) people and
anything they did, passwords, one-time codes and analytics events (their props
hold raw database ids that mean nothing in another database).
"""
import hashlib
import json
from datetime import date, datetime
from decimal import Decimal
from pathlib import Path

from django.apps import apps
from django.contrib.auth import get_user_model
from django.core.files.base import ContentFile
from django.db import models, transaction

FORMAT_VERSION = 1

# (model label, natural key fields). Dependency order: a row only points at rows
# listed before it (Category's self-reference is handled by exporting parents
# first; Book.related_books is set after every book exists).
SPEC = [
    ("auth.User", ("username",)),
    ("store.EmailVerification", ("user",)),
    ("store.UserProfile", ("user",)),
    ("store.Author", ("name",)),
    ("store.Category", ("slug",)),
    ("store.Publisher", ("slug",)),
    ("store.Book", ("title",)),
    ("store.BookChapter", ("book", "position")),
    ("store.BookLink", ("book", "url")),
    ("store.Collection", ("slug",)),
    ("store.CollectionItem", ("collection", "book")),
    ("store.Quiz", ("book",)),
    ("store.QuizQuestion", ("quiz", "position")),
    ("store.QuizChoice", ("question", "position")),
    ("store.PromoCode", ("code",)),
    ("store.Review", ("user", "book")),
    ("store.Purchase", ("user", "book")),
    ("store.CollectionPurchase", ("user", "collection")),
    ("store.ReadingProgress", ("user", "book")),
    ("store.Bookmark", ("user", "book", "created_at")),
    ("store.Annotation", ("user", "book", "created_at")),
    ("store.WishlistItem", ("user", "book")),
    ("store.ReadingActivity", ("user", "date")),
    ("store.Payment", ("gateway_order_id",)),
    ("store.Payout", ("reference",)),
    ("store.EarningEntry", ("payment", "book", "kind")),
    ("store.PromoRedemption", ("payment",)),
    ("store.QuizAttempt", ("user", "quiz", "created_at")),
    ("store.Certificate", ("code",)),
]

# The only User fields that travel. Passwords, staff flags and logins never do.
USER_FIELDS = ("username", "email", "first_name", "last_name", "is_active", "date_joined")

# Fields rebuilt on the target instead of copied.
SKIP_FIELDS = {
    "store.Book": {"cover_thumb"},  # regenerated from the cover
}

# What the placeholder seed scripts (seed_demo / seed_videos / seed_extras /
# seed_collections) create. import_catalogue --hide-placeholders unpublishes
# exactly these platform titles, never anything an admin added by hand.
PLACEHOLDER_BOOK_TITLES = {
    "The Midnight Library", "Atomic Habits", "Project Hail Mary", "Dune",
    "The Pragmatic Programmer", "Educated", "Sapiens", "The Silent Patient",
    "Getting Things Done", "Mini Habits", "Big Buck Bunny", "Elephants Dream",
    "Sintel", "Tears Of Steel", "Harry Potter", "QA Streaming Book",
}
PLACEHOLDER_COLLECTION_TITLES = {"1 Year MBA", "Software Engineer in a Week", "Be Positive"}


def is_demo_user(user) -> bool:
    return (
        not user.is_staff
        and not user.is_superuser
        and (user.email or "").lower().endswith("@example.com")
    )


def _model(label):
    return apps.get_model(label)


def _fields(model):
    """Concrete, non-pk fields that travel for ``model``."""
    label = model._meta.label
    skip = SKIP_FIELDS.get(label, set())
    out = []
    for f in model._meta.concrete_fields:
        if f.primary_key or f.name in skip:
            continue
        if model is get_user_model() and f.name not in USER_FIELDS:
            continue
        out.append(f)
    return out


# FileFields on the protected (paid) storage; every other FileField is public media.
PROTECTED_FILE_FIELDS = {
    ("store.Book", "pdf_file"),
    ("store.Book", "audio_file"),
    ("store.Book", "video_file"),
    ("store.Book", "video_captions"),
}


def _is_protected(field) -> bool:
    return (field.model._meta.label, field.name) in PROTECTED_FILE_FIELDS


def _plain(value):
    if isinstance(value, datetime):
        return value.isoformat()
    if isinstance(value, date):
        return value.isoformat()
    if isinstance(value, Decimal):
        return str(value)
    return value


# --------------------------------------------------------------------------- export

class _Exporter:
    def __init__(self, out_dir: Path, log):
        self.out = Path(out_dir)
        self.log = log
        self.exported = set()  # (label, pk)
        self.keys = {}  # (label, pk) -> natural key (list)

    def natural_key(self, obj):
        label = obj._meta.label
        cached = self.keys.get((label, obj.pk))
        if cached is not None:
            return cached
        key_fields = dict(SPEC)[label]
        key = []
        for name in key_fields:
            f = obj._meta.get_field(name)
            if f.is_relation:
                target = getattr(obj, name)
                key.append(None if target is None else self.natural_key(target))
            else:
                key.append(_plain(f.value_from_object(obj)))
        self.keys[(label, obj.pk)] = key
        return key

    def rows_for(self, label):
        model = _model(label)
        qs = model.objects.all()
        if model is get_user_model():
            return [u for u in qs.order_by("username") if is_demo_user(u)]
        if label == "store.Category":
            # Parents before their sub-categories (NULL ordering differs by database).
            return sorted(qs.order_by("sort_order", "name"), key=lambda c: c.parent_id is not None)
        return list(qs.order_by("pk"))

    def copy_file(self, field, name):
        if not name:
            return None
        sub = "protected" if _is_protected(field) else "media"
        dest = self.out / sub / name
        dest.parent.mkdir(parents=True, exist_ok=True)
        with field.storage.open(name, "rb") as fh:
            dest.write_bytes(fh.read())
        return name

    def run(self):
        bundle = {"format": FORMAT_VERSION, "models": []}
        for label, _key in SPEC:
            model = _model(label)
            rows = []
            skipped = 0
            for obj in self.rows_for(label):
                row = self.serialize(obj)
                if row is None:
                    skipped += 1
                    continue
                self.exported.add((label, obj.pk))
                rows.append(row)
            bundle["models"].append({"model": label, "rows": rows})
            self.log(f"  {label}: {len(rows)}" + (f" ({skipped} skipped)" if skipped else ""))
        # Book.related_books, by title, limited to exported books.
        from store.models import Book

        related = {}
        for book in Book.objects.prefetch_related("related_books"):
            if ("store.Book", book.pk) not in self.exported:
                continue
            titles = [b.title for b in book.related_books.all() if ("store.Book", b.pk) in self.exported]
            if titles:
                related[book.title] = sorted(titles)
        bundle["related_books"] = related
        (self.out / "catalogue.json").write_text(
            json.dumps(bundle, indent=1, ensure_ascii=False, sort_keys=False), encoding="utf-8"
        )
        return bundle

    def serialize(self, obj):
        label = obj._meta.label
        row = {}
        for f in _fields(type(obj)):
            if f.is_relation:
                target_id = getattr(obj, f.attname)
                if target_id is None:
                    row[f.name] = None
                    continue
                target_label = f.related_model._meta.label
                if (target_label, target_id) not in self.exported:
                    # Points at something we don't ship (a real person, staff...).
                    if f.null:
                        row[f.name] = None
                        continue
                    return None
                row[f.name] = self.natural_key(getattr(obj, f.name))
            elif isinstance(f, models.FileField):
                value = f.value_from_object(obj)
                name = value.name if value else None
                try:
                    row[f.name] = self.copy_file(f, name)
                except FileNotFoundError:
                    self.log(f"  ! {label} {obj}: file {name} is missing, left empty")
                    row[f.name] = None
            else:
                row[f.name] = _plain(f.value_from_object(obj))
        return row


def export_bundle(out_dir, log=print):
    import shutil

    out = Path(out_dir)
    for sub in ("media", "protected"):
        if (out / sub).exists():
            shutil.rmtree(out / sub)  # drop files of rows that no longer exist
    out.mkdir(parents=True, exist_ok=True)
    return _Exporter(out, log).run()


# --------------------------------------------------------------------------- import

class _Importer:
    def __init__(self, src: Path, log, demo_password=None):
        self.src = Path(src)
        self.log = log
        self.demo_password = demo_password
        self.cache = {}  # (label, json key) -> obj
        self.stats = {}

    def resolve(self, label, key):
        """The target-database object for ``label`` with natural ``key``."""
        if key is None:
            return None
        ck = (label, json.dumps(key))
        if ck in self.cache:
            return self.cache[ck]
        model = _model(label)
        obj = model.objects.filter(**self.lookup(label, key)).first()
        if obj is None:
            raise LookupError(f"{label} {key} is not in the database")
        self.cache[ck] = obj
        return obj

    def lookup(self, label, key):
        model = _model(label)
        out = {}
        for name, value in zip(dict(SPEC)[label], key):
            f = model._meta.get_field(name)
            if f.is_relation:
                out[name] = None if value is None else self.resolve(f.related_model._meta.label, value)
            else:
                out[name] = f.to_python(value)
        return out

    def place_file(self, field, name):
        """Put the bundled file ``name`` into ``field``'s storage and return the
        name it is stored under (the same name unless a different file holds it)."""
        if not name:
            return None
        sub = "protected" if _is_protected(field) else "media"
        data = (self.src / sub / name).read_bytes()
        storage = field.storage
        if storage.exists(name):
            try:
                if storage.size(name) == len(data):
                    with storage.open(name, "rb") as fh:
                        if hashlib.sha256(fh.read()).digest() == hashlib.sha256(data).digest():
                            return name
            except OSError:
                pass
        return storage.save(name, ContentFile(data))

    def import_model(self, label, rows):
        model = _model(label)
        key_fields = dict(SPEC)[label]
        fields = {f.name: f for f in _fields(model)}
        created = updated = 0
        for row in rows:
            key = [row[k] for k in key_fields]
            lookup = self.lookup(label, key)
            values, files = {}, {}
            # auto_now(_add) fields are overwritten by save(), so write them
            # afterwards, including key fields (else the next lookup misses).
            stamps = {
                name: value
                for name, value in lookup.items()
                if getattr(fields.get(name), "auto_now", False)
                or getattr(fields.get(name), "auto_now_add", False)
            }
            for name, value in row.items():
                f = fields.get(name)
                if f is None or name in key_fields:
                    continue
                if f.is_relation:
                    values[name] = (
                        None if value is None else self.resolve(f.related_model._meta.label, value)
                    )
                elif isinstance(f, models.FileField):
                    files[name] = value
                elif getattr(f, "auto_now", False) or getattr(f, "auto_now_add", False):
                    stamps[name] = f.to_python(value)
                elif isinstance(f, models.JSONField):
                    values[name] = value
                else:
                    values[name] = f.to_python(value)

            obj = model.objects.filter(**lookup).first()
            is_new = obj is None
            if model is get_user_model() and not is_new and not is_demo_user(obj):
                # Never touch a real or staff account that happens to share a name.
                self.cache[(label, json.dumps(key))] = obj
                continue
            if is_new:
                obj = model(**lookup)
            for name, value in values.items():
                setattr(obj, name, value)
            for name, value in files.items():
                field = fields[name]
                stored = self.place_file(field, value)
                if label == "store.Book" and name == "cover_image" and (obj.cover_image.name or None) != stored:
                    obj.cover_thumb = None  # rebuilt by Book.save from the new cover
                setattr(obj, name, stored)
            if model is get_user_model():
                self.set_demo_password(obj, is_new)
            obj.save()
            if stamps:
                model.objects.filter(pk=obj.pk).update(**stamps)
            self.cache[(label, json.dumps(key))] = obj
            created += is_new
            updated += not is_new
        self.stats[label] = (created, updated)
        self.log(f"  {label}: {created} created, {updated} updated")

    def set_demo_password(self, user, is_new):
        if self.demo_password:
            if is_new or not user.check_password(self.demo_password):
                user.set_password(self.demo_password)
        elif is_new:
            user.set_unusable_password()

    def run(self, hide_placeholders=False):
        bundle = json.loads((self.src / "catalogue.json").read_text(encoding="utf-8"))
        if bundle.get("format") != FORMAT_VERSION:
            raise ValueError(f"Unsupported bundle format {bundle.get('format')!r}")
        with transaction.atomic():
            for block in bundle["models"]:
                self.import_model(block["model"], block["rows"])
            from store.models import Book, Collection

            for title, related in bundle.get("related_books", {}).items():
                book = self.resolve("store.Book", [title])
                book.related_books.set([self.resolve("store.Book", [t]) for t in related])
            if hide_placeholders:
                bundled = {row["title"] for b in bundle["models"] if b["model"] == "store.Book" for row in b["rows"]}
                hidden_books = Book.objects.filter(
                    title__in=PLACEHOLDER_BOOK_TITLES - bundled, publisher=None, is_published=True
                ).update(is_published=False)
                bundled_cols = {row["title"] for b in bundle["models"] if b["model"] == "store.Collection" for row in b["rows"]}
                hidden_cols = Collection.objects.filter(
                    title__in=PLACEHOLDER_COLLECTION_TITLES - bundled_cols
                ).exclude(is_published=False, is_featured=False).update(is_published=False, is_featured=False)
                self.log(f"  placeholder demo content hidden: {hidden_books} books, {hidden_cols} collections")
        return self.stats


def import_bundle(src_dir, log=print, hide_placeholders=False, demo_password=None):
    return _Importer(Path(src_dir), log, demo_password=demo_password).run(
        hide_placeholders=hide_placeholders
    )
