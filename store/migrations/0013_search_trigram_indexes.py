"""Speed up catalogue search on PostgreSQL.

The search box does case-insensitive substring matches (``icontains``) on book
titles, author names and publisher names. A normal b-tree index can't help with
``LIKE '%word%'``, so every search scans the table. On PostgreSQL, trigram (GIN)
indexes on the same ``UPPER(column)`` expression Django generates make those
searches index-assisted as the catalogue grows.

SQLite (local dev) has no equivalent and is skipped. If the database user isn't
allowed to ``CREATE EXTENSION pg_trgm`` the migration quietly does nothing and
search keeps working (just without the index) instead of failing the deploy.
"""
import logging

from django.db import migrations, transaction

log = logging.getLogger("store")

INDEXES = (
    ("store_book_title_trgm", "store_book", "title"),
    ("store_author_name_trgm", "store_author", "name"),
    ("store_publisher_name_trgm", "store_publisher", "display_name"),
)


def add_trigram_indexes(apps, schema_editor):
    if schema_editor.connection.vendor != "postgresql":
        return
    try:
        with transaction.atomic(using=schema_editor.connection.alias):  # savepoint
            schema_editor.execute("CREATE EXTENSION IF NOT EXISTS pg_trgm")
    except Exception:  # noqa: BLE001
        log.warning("pg_trgm is unavailable; skipping trigram search indexes.")
        return
    for name, table, column in INDEXES:
        schema_editor.execute(
            f"CREATE INDEX IF NOT EXISTS {name} ON {table} "
            f"USING gin (upper({column}) gin_trgm_ops)"
        )


def drop_trigram_indexes(apps, schema_editor):
    if schema_editor.connection.vendor != "postgresql":
        return
    for name, _table, _column in INDEXES:
        schema_editor.execute(f"DROP INDEX IF EXISTS {name}")


class Migration(migrations.Migration):
    dependencies = [("store", "0012_performance_indexes_and_cover_thumbs")]

    operations = [migrations.RunPython(add_trigram_indexes, drop_trigram_indexes)]
