"""Grandfather accounts that predate mandatory email verification.

Before signup verification was enforced, registering handed out a working token
straight away, so every existing account with an email address was never asked
to prove it. Enforcing the rule now would lock all of them out at their next
login (the login endpoint answers 403 ``email_not_verified``). This marks their
current address as verified so they keep working; only NEW signups are gated.

Deliberately skipped:
* staff accounts (never gated), and accounts with no email address;
* accounts that already have a verification record (nothing to do);
* signups made under the new flow that haven't confirmed yet. They are
  recognisable because they never received a token (register no longer issues
  one) and have a signup code waiting - those people must still enter their code.

Safe to run repeatedly. The reverse is a no-op: once granted, an account can't be
told apart from one that verified for real.
"""
from django.conf import settings
from django.db import migrations


def grandfather_existing_users(apps, schema_editor):
    User = apps.get_model(*settings.AUTH_USER_MODEL.split("."))
    EmailVerification = apps.get_model("store", "EmailVerification")
    EmailOTP = apps.get_model("store", "EmailOTP")
    Token = apps.get_model("authtoken", "Token")

    already = set(EmailVerification.objects.values_list("user_id", flat=True))
    has_token = set(Token.objects.values_list("user_id", flat=True))
    waiting_on_code = set(
        EmailOTP.objects.filter(purpose="signup", consumed_at__isnull=True)
        .values_list("user_id", flat=True)
    )

    rows = []
    for user in (
        User.objects.filter(is_staff=False)
        .exclude(email="")
        .only("id", "email")
        .iterator()
    ):
        if user.id in already:
            continue
        if user.id in waiting_on_code and user.id not in has_token:
            continue  # a new-flow signup that still has to confirm
        rows.append(EmailVerification(user_id=user.id, email=user.email))
    EmailVerification.objects.bulk_create(rows, batch_size=500)


class Migration(migrations.Migration):
    dependencies = [
        ("store", "0009_publishers"),
        ("authtoken", "0001_initial"),
        migrations.swappable_dependency(settings.AUTH_USER_MODEL),
    ]

    operations = [
        migrations.RunPython(grandfather_existing_users, migrations.RunPython.noop),
    ]
