"""Razorpay payment gateway integration — the single source of truth for
talking to Razorpay and for validating what comes back from it.

Design goals
------------
* **No third-party SDK.** Like the rest of this project (see ``store/youtube.py``
  and the hand-rolled ``.env`` loader in settings), we talk to Razorpay over
  plain HTTPS using only the Python standard library. This keeps the
  dependency surface tiny and lets the project run in restricted/offline
  environments. If you prefer the official ``razorpay`` SDK you can swap the
  body of :func:`create_order` for ``razorpay.Client(...).order.create(...)``
  without changing any caller.

* **Server is authoritative.** The amount charged is *always* computed on the
  server from the database price (see ``store/commerce.py``). The browser only
  ever tells us *which* item is being bought, never how much it costs.

* **Money is integers.** Razorpay (like Stripe) works in the currency's
  smallest unit — *paise* for INR (1 rupee = 100 paise). We keep human-facing
  prices as :class:`~decimal.Decimal` rupees in the database and convert to an
  integer number of paise only at the gateway boundary, via :func:`to_paise`.
  This avoids float rounding bugs in money math.

* **Fails safe.** When Razorpay credentials are not configured the gateway is
  "not configured": real charges are impossible. A clearly-labelled developer
  checkout (:func:`dev_checkout_allowed`) lets the app stay usable locally and
  in tests, and it switches itself OFF automatically the moment real keys are
  present — so a production deployment can never accidentally grant content for
  free.

Razorpay flow this module supports
----------------------------------
1. **Create order** (server): :func:`create_order` -> a Razorpay ``order_id``.
2. **Checkout** (browser): Razorpay Checkout collects payment against that
   order and returns ``razorpay_payment_id`` + ``razorpay_signature``.
3. **Verify** (server): :func:`verify_payment_signature` proves the callback
   really came from Razorpay before we grant access.
4. **Webhook** (server, out-of-band): :func:`verify_webhook_signature` confirms
   ``payment.captured`` / ``order.paid`` events so access is granted even if the
   browser closes before step 3 (the source of truth for settlement).

See ``docs``/README "Payments (Razorpay)" for the end-to-end picture.
"""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
import logging
from decimal import ROUND_HALF_UP, Decimal
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen

from django.conf import settings

logger = logging.getLogger("store.payments")

# Razorpay REST API base. Overridable in settings only for testing against a
# sandbox/mock; production should always use the real host.
API_BASE = getattr(settings, "RAZORPAY_API_BASE", "https://api.razorpay.com/v1")

# Network timeout (seconds) for outbound calls to Razorpay.
_TIMEOUT = 15


class PaymentError(Exception):
    """Raised when the gateway can't fulfil a request (network error, Razorpay
    rejected the order, or the gateway isn't configured). Callers turn this into
    a friendly HTTP 4xx/5xx response — never leak raw gateway internals."""


# ---------------------------------------------------------------------------
# Configuration helpers
# ---------------------------------------------------------------------------

def key_id() -> str:
    """Public Razorpay key id (safe to expose to the browser)."""
    return (getattr(settings, "RAZORPAY_KEY_ID", "") or "").strip()


def _key_secret() -> str:
    """Private Razorpay key secret (server-only; never sent to the client)."""
    return (getattr(settings, "RAZORPAY_KEY_SECRET", "") or "").strip()


def _webhook_secret() -> str:
    return (getattr(settings, "RAZORPAY_WEBHOOK_SECRET", "") or "").strip()


def currency() -> str:
    """ISO-4217 currency code charged at checkout. Defaults to Indian Rupee."""
    return (getattr(settings, "PAYMENTS_CURRENCY", "INR") or "INR").strip().upper()


def gateway_configured() -> bool:
    """True only when BOTH the key id and secret are set — i.e. we can take a
    real payment. Used everywhere to decide between the live flow and the
    developer flow."""
    return bool(key_id() and _key_secret())


def dev_checkout_allowed() -> bool:
    """Whether the no-gateway "developer checkout" is permitted.

    **Fails closed.** Without an explicit ``PAYMENTS_DEV_CHECKOUT`` it is
    available only when ``DEBUG`` is on *and* no real keys are configured, so a
    production deploy that forgot its Razorpay keys refuses payments ("payments
    unavailable") instead of silently handing out every book for free.

    Set ``PAYMENTS_DEV_CHECKOUT=True`` to force it on (demo deployments, tests);
    ``False`` to force it off. Real keys always win over the DEBUG default.
    """
    explicit = getattr(settings, "PAYMENTS_DEV_CHECKOUT", None)
    if explicit is None:
        return bool(getattr(settings, "DEBUG", False)) and not gateway_configured()
    return bool(explicit)


def mode() -> str:
    """What the checkout screen should do: ``"live"`` (Razorpay), ``"dev"``
    (no-charge test purchase) or ``"unavailable"`` (payments are off)."""
    if gateway_configured():
        return "live"
    if dev_checkout_allowed():
        return "dev"
    return "unavailable"


# ---------------------------------------------------------------------------
# Money conversion
# ---------------------------------------------------------------------------

def to_paise(amount) -> int:
    """Convert a rupee amount (Decimal/str/number) to an integer of paise.

    Razorpay charges in the smallest currency unit. We round half-up to the
    nearest paisa so e.g. ``Decimal('199.995')`` -> ``20000``. Using Decimal
    (not float) keeps the arithmetic exact for money.
    """
    rupees = Decimal(str(amount)).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
    return int((rupees * 100).to_integral_value(rounding=ROUND_HALF_UP))


# ---------------------------------------------------------------------------
# Razorpay REST calls (stdlib HTTP with Basic auth)
# ---------------------------------------------------------------------------

def _auth_header() -> str:
    """HTTP Basic auth header value: base64('key_id:key_secret')."""
    raw = f"{key_id()}:{_key_secret()}".encode("utf-8")
    return "Basic " + base64.b64encode(raw).decode("ascii")


def _post(path: str, payload: dict) -> dict:
    """POST JSON to ``API_BASE + path`` with Basic auth; return parsed JSON.

    Isolated in one tiny function so tests can monkeypatch the single network
    boundary instead of standing up a fake HTTP server.
    """
    url = f"{API_BASE}{path}"
    body = json.dumps(payload).encode("utf-8")
    req = Request(
        url,
        data=body,
        method="POST",
        headers={
            "Authorization": _auth_header(),
            "Content-Type": "application/json",
            "Accept": "application/json",
        },
    )
    try:
        with urlopen(req, timeout=_TIMEOUT) as resp:  # noqa: S310 (trusted host)
            return json.loads(resp.read().decode("utf-8"))
    except HTTPError as exc:  # 4xx/5xx from Razorpay
        detail = exc.read().decode("utf-8", "replace") if exc.fp else str(exc)
        logger.error("Razorpay %s failed: HTTP %s %s", path, exc.code, detail)
        raise PaymentError("The payment provider rejected the request.") from exc
    except URLError as exc:  # DNS/connection failure / timeout
        logger.error("Razorpay %s unreachable: %s", path, exc)
        raise PaymentError("Couldn't reach the payment provider.") from exc


def create_order(amount, *, receipt: str, notes: dict | None = None) -> dict:
    """Create a Razorpay order for ``amount`` rupees and return its JSON.

    The returned dict's ``id`` (``order_<...>``) is what the browser hands to
    Razorpay Checkout. ``receipt`` is our own reference (we use the Payment row
    id) and ``notes`` are arbitrary key/values echoed back on the order &
    webhook — handy for reconciliation.

    Raises :class:`PaymentError` if the gateway isn't configured or the call
    fails. Never call this without checking :func:`gateway_configured` first.
    """
    if not gateway_configured():
        raise PaymentError("Payment gateway is not configured.")
    payload = {
        "amount": to_paise(amount),
        "currency": currency(),
        "receipt": str(receipt),
        # Capture funds immediately on success (vs. authorise-only).
        "payment_capture": 1,
        "notes": notes or {},
    }
    order = _post("/orders", payload)
    logger.info("Created Razorpay order %s for receipt %s", order.get("id"), receipt)
    return order


# ---------------------------------------------------------------------------
# Signature verification (HMAC-SHA256)
# ---------------------------------------------------------------------------

def _hmac_sha256_hex(secret: str, message: bytes) -> str:
    return hmac.new(secret.encode("utf-8"), message, hashlib.sha256).hexdigest()


def verify_payment_signature(order_id: str, payment_id: str, signature: str) -> bool:
    """Verify the Checkout callback came from Razorpay.

    Razorpay signs ``"<order_id>|<payment_id>"`` with our key *secret* using
    HMAC-SHA256. We recompute it and compare in constant time. A mismatch means
    the callback was forged or tampered with — never grant access on a failure.
    """
    if not (order_id and payment_id and signature) or not _key_secret():
        return False
    expected = _hmac_sha256_hex(_key_secret(), f"{order_id}|{payment_id}".encode("utf-8"))
    return hmac.compare_digest(expected, signature)


def verify_webhook_signature(raw_body: bytes, signature: str) -> bool:
    """Verify a Razorpay webhook POST.

    The webhook body is signed with the *webhook secret* (configured in the
    Razorpay dashboard, distinct from the API key secret) and delivered in the
    ``X-Razorpay-Signature`` header. We must hash the EXACT raw request body —
    not a re-serialised dict — so callers pass ``request.body`` straight in.
    """
    secret = _webhook_secret()
    if not secret or not signature or not raw_body:
        return False
    expected = _hmac_sha256_hex(secret, raw_body)
    return hmac.compare_digest(expected, signature)


def webhook_configured() -> bool:
    return bool(_webhook_secret())
