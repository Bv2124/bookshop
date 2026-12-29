#!/usr/bin/env bash
# Render build script. Installs deps, collects static files, migrates, backfills
# cover thumbnails and fills the demo catalogue. Idempotent.
#
#   IMPORT_CATALOGUE=1 (default) import demo_catalogue/ - see below.
#   IMPORT_CATALOGUE=0 skip it; then SEED_DEMO decides:
#   SEED_DEMO=1   seed PLACEHOLDER demo books, PDFs/audio, collections.
#   SEED_DEMO=0   (or unset) real content only.
# Either way, cover images and thumbnails whose files are missing are rebuilt.
#                 Flip it to 0 once your real catalogue is live.
#
# With the default free-tier setup media lives on the EPHEMERAL disk, so demo
# media is regenerated on every deploy. Set AWS_STORAGE_BUCKET_NAME (see
# DEPLOY.md "Object storage") to keep uploads durably. The database (Postgres) is
# persistent either way - users, purchases and payments survive deploys.
set -o errexit

pip install -r requirements.txt

python manage.py collectstatic --no-input
python manage.py migrate

if [ "${IMPORT_CATALOGUE:-1}" = "1" ] && [ -f demo_catalogue/catalogue.json ]; then
  # The real demo catalogue exported from a local database (export_catalogue):
  # books with their covers, PDFs, audio and video, collections, categories,
  # quizzes, publishers and the @example.com demo accounts. Idempotent, and it
  # re-copies the paid files the fresh deploy disk no longer has. The
  # placeholder books an earlier SEED_DEMO run created are unpublished.
  # Set IMPORT_CATALOGUE=0 once the catalogue is managed on the live site,
  # or each deploy resets the imported books to the bundled versions.
  echo "IMPORT_CATALOGUE: importing demo_catalogue/"
  python manage.py import_catalogue --hide-placeholders
elif [ "${SEED_DEMO:-0}" = "1" ]; then
  echo "SEED_DEMO=1: seeding demo catalogue"
  # Seed a demo catalogue (all idempotent - match on title).
  python manage.py shell -c "exec(open('seed_demo.py').read())"
  python manage.py shell -c "exec(open('seed_videos.py').read())"
  python manage.py shell -c "exec(open('seed_extras.py').read())"
  python manage.py shell -c "exec(open('make_demo_media.py').read())"   # valid PDF/audio
  python manage.py shell -c "exec(open('seed_collections.py').read())"
else
  echo "SEED_DEMO is not 1: skipping demo seed scripts"
fi

# Always: restore cover images whose FILES are missing. Render's free disk is wiped
# on every deploy while Postgres keeps each cover's file name, so without this every
# cover (and thumbnail) 404s after a deploy. Covers that still exist are untouched;
# with object storage (AWS_STORAGE_BUCKET_NAME) nothing is missing and this is a no-op.
python manage.py seed_covers --collections

# Always: rebuild thumbnails whose files are missing (after the covers above).
python manage.py backfill_cover_thumbs

# Create/refresh the admin user (only if DJANGO_SUPERUSER_PASSWORD is set).
python manage.py shell -c "exec(open('create_admin.py').read())"
