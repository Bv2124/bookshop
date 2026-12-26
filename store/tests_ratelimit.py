"""Site-wide rate limit on every request (store/ratelimit.py) and the shared client
identity used by every DRF throttle."""
from django.core.cache import cache
from django.test import TestCase, override_settings
from rest_framework.throttling import ScopedRateThrottle
from rest_framework.test import APIRequestFactory

from store.ratelimit import client_ident, client_ip, is_trusted_ssr
from store.throttles import SiteAnonRateThrottle


def _limit(client="5/min", ssr="50/min", webhook="5/min"):
    return override_settings(SITE_RATE_LIMIT={
        "ENABLED": True, "CLIENT": client, "SSR": ssr, "WEBHOOK": webhook,
        "WEBHOOK_PREFIX": "/api/payments/webhook/",
    })


class SiteRateLimitTests(TestCase):
    def setUp(self):
        cache.clear()

    def _hammer(self, path, n, **extra):
        return [self.client.get(path, **extra).status_code for _ in range(n)]

    @_limit()
    def test_api_requests_are_limited_with_retry_after(self):
        codes = self._hammer("/api/books/", 6)
        self.assertEqual(codes[:5], [200] * 5)
        last = self.client.get("/api/books/")
        self.assertEqual(last.status_code, 429)
        self.assertTrue(last["Retry-After"].isdigit())
        self.assertIn("Too many requests", last.json()["detail"])

    @_limit()
    def test_non_api_requests_are_limited_too(self):
        # Health checks, media, admin and unknown paths all count against the budget.
        for path in ["/healthz/", "/media/covers/nope.webp", "/no-such-page/", "/healthz/", "/healthz/"]:
            self.client.get(path)
        res = self.client.get("/healthz/")
        self.assertEqual(res.status_code, 429)
        self.assertEqual(res["Content-Type"], "text/plain; charset=utf-8")

    @_limit()
    def test_clients_have_separate_budgets(self):
        self._hammer("/healthz/", 6, REMOTE_ADDR="10.0.0.1")
        self.assertEqual(self.client.get("/healthz/", REMOTE_ADDR="10.0.0.1").status_code, 429)
        self.assertEqual(self.client.get("/healthz/", REMOTE_ADDR="10.0.0.2").status_code, 200)

    @_limit(client="2/min", webhook="5/min")
    def test_payment_webhook_has_its_own_bucket(self):
        self._hammer("/healthz/", 3)  # the client's own budget is spent
        self.assertEqual(self.client.get("/healthz/").status_code, 429)
        res = self.client.post("/api/payments/webhook/razorpay/", data="{}", content_type="application/json")
        self.assertNotEqual(res.status_code, 429)

    @_limit(client="2/min", ssr="50/min")
    @override_settings(SSR_SHARED_SECRET="s3cret")
    def test_server_renders_use_their_own_bucket(self):
        codes = self._hammer("/api/books/", 10, HTTP_X_SSR_KEY="s3cret")
        self.assertEqual(set(codes), {200})
        # A wrong key is just another client.
        codes = self._hammer("/api/books/", 3, HTTP_X_SSR_KEY="guess")
        self.assertEqual(codes[-1], 429)

    @override_settings(SITE_RATE_LIMIT={"ENABLED": False})
    def test_can_be_switched_off(self):
        self.assertEqual(set(self._hammer("/healthz/", 20)), {200})


class ClientIdentTests(TestCase):
    def setUp(self):
        self.rf = APIRequestFactory()

    def _req(self, **meta):
        return self.rf.get("/", **meta)

    @override_settings(REST_FRAMEWORK={"NUM_PROXIES": 1})
    def test_one_proxy_uses_last_forwarded_address(self):
        r = self._req(HTTP_X_FORWARDED_FOR="6.6.6.6, 1.2.3.4", REMOTE_ADDR="10.0.0.9")
        self.assertEqual(client_ip(r), "1.2.3.4")

    @override_settings(REST_FRAMEWORK={"NUM_PROXIES": 2})
    def test_two_proxies_skip_the_vercel_hop(self):
        r = self._req(HTTP_X_FORWARDED_FOR="9.9.9.9, 1.2.3.4, 76.76.21.1", REMOTE_ADDR="10.0.0.9")
        self.assertEqual(client_ip(r), "1.2.3.4")

    @override_settings(REST_FRAMEWORK={"NUM_PROXIES": 0})
    def test_zero_proxies_ignore_the_header(self):
        r = self._req(HTTP_X_FORWARDED_FOR="1.2.3.4", REMOTE_ADDR="10.0.0.9")
        self.assertEqual(client_ip(r), "10.0.0.9")

    @override_settings(SSR_SHARED_SECRET="")
    def test_ssr_needs_a_configured_secret(self):
        self.assertFalse(is_trusted_ssr(self._req(HTTP_X_SSR_KEY="")))

    @override_settings(SSR_SHARED_SECRET="k")
    def test_every_drf_throttle_uses_the_same_identity(self):
        r = self._req(HTTP_X_SSR_KEY="k")
        self.assertEqual(client_ident(r), "ssr")
        self.assertEqual(ScopedRateThrottle().get_ident(r), "ssr")

    @override_settings(SSR_SHARED_SECRET="k")
    def test_default_anon_throttle_lets_server_renders_through(self):
        from rest_framework.request import Request

        self.assertTrue(SiteAnonRateThrottle().allow_request(Request(self._req(HTTP_X_SSR_KEY="k")), None))
