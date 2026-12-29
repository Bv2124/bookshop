"""Startup configuration audit.

Misconfigurations that still let the app boot (no SMTP, no Razorpay keys, no
shared cache, uploads on a disk that vanishes on deploy) are easy to miss until a
user hits them. ``production_warnings`` returns one human-readable line per
problem and ``log_production_warnings`` writes them as WARNINGs - never raises, so
a half-configured deploy still comes up. Called from ``StoreConfig.ready``.
"""
import logging
import sys

from django.conf import settings

logger = logging.getLogger("store.config")


def production_warnings(conf=settings) -> list[str]:
    """Problems with the current settings. Empty when DEBUG is on (dev is fine)."""
    if conf.DEBUG:
        return []
    out = []

    if conf.EMAIL_BACKEND.endswith("console.EmailBackend"):
        out.append(
            "Neither DJANGO_BREVO_API_KEY nor DJANGO_EMAIL_HOST is set: verification and "
            "password-reset codes are only printed to the log, so new users cannot sign up."
        )
    elif conf.EMAIL_BACKEND.endswith("BrevoEmailBackend"):
        pass  # the key is what selected this backend; Brevo checks the sender itself
    elif not (getattr(conf, "EMAIL_HOST_USER", "") and getattr(conf, "EMAIL_HOST_PASSWORD", "")):
        out.append(
            "SMTP is configured without DJANGO_EMAIL_HOST_USER / DJANGO_EMAIL_HOST_PASSWORD: "
            "most providers will reject the mail, so signup codes may never arrive."
        )

    if getattr(conf, "PAYMENTS_DEV_CHECKOUT", None):
        out.append(
            "PAYMENTS_DEV_CHECKOUT is on with DEBUG off: every purchase is granted "
            "WITHOUT payment. Never leave this on in production."
        )
    if not (conf.RAZORPAY_KEY_ID and conf.RAZORPAY_KEY_SECRET) and not getattr(
        conf, "PAYMENTS_DEV_CHECKOUT", None
    ):
        out.append(
            "Razorpay keys are not set: checkout will report payments as unavailable "
            "until RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET are set."
        )

    cache_backend = conf.CACHES.get("default", {}).get("BACKEND", "")
    if cache_backend.endswith("LocMemCache"):
        out.append(
            "DJANGO_REDIS_URL is not set: rate limits and the login lockout use per-process "
            "memory, so with several workers they are weaker than configured."
        )

    if getattr(conf, "MEDIA_IN_DATABASE", False):
        out.append(
            "PDFs, audio and video are stored on the local disk (no "
            "AWS_STORAGE_BUCKET_NAME). Covers and other public images are kept in the "
            "database, but on an ephemeral host (e.g. Render free) uploaded book files "
            "are lost on every deploy."
        )
    elif not getattr(conf, "USE_OBJECT_STORAGE", False):
        out.append(
            "Media is stored on the local disk (no AWS_STORAGE_BUCKET_NAME). On an "
            "ephemeral host (e.g. Render free) uploaded covers, PDFs, audio and video "
            "are lost on every deploy."
        )
    return out


def log_production_warnings() -> None:
    # Keep test and management-command noise down: only real server starts.
    if "test" in sys.argv:
        return
    for line in production_warnings():
        logger.warning("Config: %s", line)
