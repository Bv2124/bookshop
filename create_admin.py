"""Create or refresh the admin (superuser) from environment variables.

Idempotent — safe to run on every deploy. Set DJANGO_SUPERUSER_PASSWORD (and
optionally DJANGO_SUPERUSER_USERNAME / _EMAIL); if no password is set this is a
no-op so a public build never ships a default-password admin.

    python manage.py shell -c "exec(open('create_admin.py').read())"
"""
import os

from django.contrib.auth import get_user_model

User = get_user_model()

username = os.environ.get("DJANGO_SUPERUSER_USERNAME", "admin")
email = os.environ.get("DJANGO_SUPERUSER_EMAIL", "admin@example.com")
password = os.environ.get("DJANGO_SUPERUSER_PASSWORD")

if password:
    user, _ = User.objects.get_or_create(username=username, defaults={"email": email})
    user.is_staff = user.is_superuser = user.is_active = True
    user.set_password(password)
    user.save()
    print(f"Admin ready: {username}")
else:
    print("DJANGO_SUPERUSER_PASSWORD not set — skipping admin creation.")
