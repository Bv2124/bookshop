#!/usr/bin/env bash
# Render build script. Installs deps, collects static files, migrates, backfills
# cover thumbnails and - ONLY when SEED_DEMO=1 - seeds a demo catalogue so the
# store isn't empty on first boot. Idempotent.
#
#   SEED_DEMO=1   (default in render.yaml) seed demo books/covers/collections.
#   SEED_DEMO=0   (or unset) real content only: migrate + collectstatic + thumbs.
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

if [ "${SEED_DEMO:-0}" = "1" ]; then
  echo "SEED_DEMO=1: seeding demo catalogue"
  # Seed a demo catalogue (all idempotent - match on title).
  python manage.py shell -c "exec(open('seed_demo.py').read())"
  python manage.py shell -c "exec(open('seed_videos.py').read())"
  python manage.py shell -c "exec(open('seed_extras.py').read())"
  python manage.py shell -c "exec(open('make_demo_media.py').read())"   # valid PDF/audio
  python manage.py shell -c "exec(open('seed_collections.py').read())"
  python manage.py seed_covers --force --collections                    # covers + banners
  # --force is REQUIRED on the free tier: the DB (Postgres) is persistent and
  # remembers each cover's filename, but the media disk is EPHEMERAL and wiped on
  # every deploy. Without --force, seed_covers skips books that already have a
  # cover row and the fresh disk stays empty -> broken images.
else
  echo "SEED_DEMO is not 1: skipping demo seed scripts and cover regeneration"
fi

# Always: build any missing cover thumbnails (cheap no-op when none are missing).
python manage.py backfill_cover_thumbs

# Create/refresh the admin user (only if DJANGO_SUPERUSER_PASSWORD is set).
python manage.py shell -c "exec(open('create_admin.py').read())"
