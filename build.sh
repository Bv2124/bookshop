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
python manage.py seed_covers --collections                            # covers + banners

# Create/refresh the admin user (only if DJANGO_SUPERUSER_PASSWORD is set).
python manage.py shell -c "exec(open('create_admin.py').read())"
