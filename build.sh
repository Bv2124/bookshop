#!/usr/bin/env bash
# Render build script. Installs deps, collects static files, migrates, and seeds
# a demo catalogue so the store isn't empty on first boot. Idempotent.
#
# Media lives on the free tier's EPHEMERAL disk, so we regenerate it on every
# deploy. The database (Postgres) is persistent — users, purchases and payments
# survive deploys.
set -o errexit

pip install -r requirements.txt

python manage.py collectstatic --no-input
python manage.py migrate

# Seed a demo catalogue (all idempotent — match on title).
python manage.py shell -c "exec(open('seed_demo.py').read())"
python manage.py shell -c "exec(open('seed_videos.py').read())"
python manage.py shell -c "exec(open('seed_extras.py').read())"
python manage.py shell -c "exec(open('make_demo_media.py').read())"   # valid PDF/audio
python manage.py shell -c "exec(open('seed_collections.py').read())"
python manage.py seed_covers --force --collections                    # covers + banners
# --force is REQUIRED on the free tier: the DB (Postgres) is persistent and
# remembers each cover's filename, but the media disk is EPHEMERAL and wiped on
# every deploy. Without --force, seed_covers skips books that already have a
# cover row and the fresh disk stays empty -> broken images. --force rewrites
# every cover file (and updates the DB path) so they always exist post-deploy.

# Create/refresh the admin user (only if DJANGO_SUPERUSER_PASSWORD is set).
python manage.py shell -c "exec(open('create_admin.py').read())"
