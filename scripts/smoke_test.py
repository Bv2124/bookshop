"""End-to-end smoke test for a LOCAL Vaasi stack (Django API + Next.js site).

It talks to the running servers over HTTP, the same way a browser does. To get a
signed-in user without going through email verification it creates a throwaway
member (and a throwaway purchase) straight in the local database, and removes
them again when it finishes.

    venv/Scripts/python.exe scripts/smoke_test.py
    venv/Scripts/python.exe scripts/smoke_test.py --api http://127.0.0.1:8000 --web http://127.0.0.1:3000
    venv/Scripts/python.exe scripts/smoke_test.py --no-web      # API only

Safety: it refuses to run unless DEBUG is on and the database is SQLite, because
it writes to the database. Exit status is 0 when everything passed, 1 otherwise.
"""
from __future__ import annotations

import argparse
import json
import os
import sys
import time
import urllib.error
import urllib.request
import uuid
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
os.environ.setdefault("DJANGO_SETTINGS_MODULE", "bookshop.settings")

import django  # noqa: E402

django.setup()

from django.conf import settings  # noqa: E402
from django.contrib.auth import get_user_model  # noqa: E402
from rest_framework.authtoken.models import Token  # noqa: E402

from store.models import (  # noqa: E402
    Book,
    EmailVerification,
    Purchase,
    Quiz,
)

GREEN, RED, YELLOW, DIM, END = "\033[32m", "\033[31m", "\033[33m", "\033[2m", "\033[0m"


class Result:
    def __init__(self):
        self.passed = 0
        self.failed: list[str] = []
        self.skipped: list[str] = []

    def ok(self, name, _why=""):
        self.passed += 1
        print(f"  {GREEN}PASS{END} {name}")

    def fail(self, name, why=""):
        self.failed.append(f"{name}: {why}")
        print(f"  {RED}FAIL{END} {name} {DIM}{why}{END}")

    def skip(self, name, why=""):
        self.skipped.append(f"{name}: {why}")
        print(f"  {YELLOW}SKIP{END} {name} {DIM}{why}{END}")

    def check(self, name, cond, why=""):
        (self.ok if cond else self.fail)(name, "" if cond else why)
        return bool(cond)


R = Result()


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *a, **k):
        return None


OPENER = urllib.request.build_opener(NoRedirect)


def _body(resp):
    raw = resp.read()
    if (resp.headers.get("Content-Encoding") or "").lower() == "gzip":
        import gzip

        raw = gzip.decompress(raw)
    return raw


def http(method, url, *, token=None, body=None, headers=None, timeout=30):
    """Returns (status, headers, bytes). Never raises on HTTP errors."""
    h = {"Accept": "application/json", **(headers or {})}
    data = None
    if token:
        h["Authorization"] = f"Token {token}"
    if body is not None:
        data = json.dumps(body).encode()
        h["Content-Type"] = "application/json"
    req = urllib.request.Request(url, data=data, method=method, headers=h)
    try:
        with OPENER.open(req, timeout=timeout) as r:
            return r.status, r.headers, _body(r)
    except urllib.error.HTTPError as e:
        return e.code, e.headers, _body(e)
    except Exception as e:  # connection refused etc.
        return 0, {}, str(e).encode()


def jget(api, path, **kw):
    status, headers, raw = http("GET", api + path, **kw)
    try:
        return status, headers, json.loads(raw or b"null")
    except ValueError:
        return status, headers, None


def section(title):
    print(f"\n{title}")


def run(api: str, web: str | None) -> None:
    User = get_user_model()
    tag = uuid.uuid4().hex[:8]
    user = User.objects.create_user(
        username=f"smoke_{tag}", email=f"smoke_{tag}@example.test", password=uuid.uuid4().hex
    )
    EmailVerification.objects.create(user=user, email=user.email)
    token = Token.objects.create(user=user).key
    created_purchase = None
    try:
        # ------------------------------------------------------------------ API
        section("API: health and public catalogue")
        s, _, d = jget(api, "/healthz/")
        R.check("healthz ok", s == 200 and d and d.get("status") == "ok", f"{s} {d}")
        s, _, d = jget(api, "/healthz/?db=1")
        R.check("healthz with database ping", s == 200, str(s))

        s, h, d = jget(api, "/api/books/?page_size=5", headers={"Accept-Encoding": "gzip"})
        if not R.check("books list 200", s == 200 and isinstance(d, dict), str(s)):
            print(f"{RED}API is not answering: is `runserver 8000` up?{END}")
            return
        R.check("books list is paginated", {"count", "results"} <= set(d), str(list(d)))
        books = d["results"]
        R.check("books list has rows", len(books) > 0, "no books: run seed_learning_demo.py")
        R.check("list rows carry cover_thumb", all("cover_thumb" in b for b in books))
        R.check(
            "list rows carry category/review_count/in_wishlist",
            all({"category", "review_count", "in_wishlist"} <= set(b) for b in books),
        )
        R.check("catalogue is publicly cacheable", "public" in (h.get("Cache-Control") or ""), h.get("Cache-Control") or "")
        R.check("gzip applied to JSON", (h.get("Content-Encoding") or "") == "gzip", h.get("Content-Encoding") or "none")
        R.check("Vary: Authorization present", "authorization" in (h.get("Vary") or "").lower(), h.get("Vary") or "")

        s, _, d2 = jget(api, "/api/books/?page_size=50")
        R.check("page_size capped at 50", s == 200 and len(d2["results"]) <= 50)
        s, _, cats = jget(api, "/api/categories/")
        R.check("categories endpoint", s == 200 and isinstance(cats, list) and len(cats) > 0, f"{s}")
        if cats:
            s, _, f = jget(api, f"/api/books/?category={cats[0]['slug']}")
            R.check("filter by category", s == 200 and f["count"] >= 0)
        s, _, f = jget(api, "/api/books/?price=free")
        R.check("filter price=free only free books", s == 200 and all(float(b["price"]) == 0 for b in f["results"]), str(s))
        s, _, f = jget(api, "/api/books/?format=pdf")
        R.check("filter by format", s == 200)
        s, _, f = jget(api, "/api/books/?search=zzzz-no-such-book-zzzz")
        R.check("search with no hits returns empty page", s == 200 and f["count"] == 0)
        s, _, c = jget(api, "/api/collections/")
        R.check("collections endpoint", s == 200)
        s, _, sm = jget(api, "/api/sitemap-data/")
        R.check("sitemap data", s == 200 and sm and {"books", "collections", "publishers"} <= set(sm), str(s))

        quiz = Quiz.objects.select_related("book").filter(book__is_published=True).first()
        book = quiz.book if quiz else Book.objects.filter(is_published=True).first()
        if not book:
            R.fail("need at least one published book")
            return
        s, _, bd = jget(api, f"/api/books/{book.pk}/")
        R.check("book detail", s == 200 and bd["id"] == book.pk, str(s))
        R.check("detail carries has_quiz/related_books/links", {"has_quiz", "related_books", "links"} <= set(bd or {}))
        s, hh, _ = http("GET", f"{api}/api/books/{book.pk}/sample/")
        R.check("sample is a PDF or a clean 404", s in (200, 404), str(s))
        if s == 200:
            R.check("sample content type", "pdf" in (hh.get("Content-Type") or ""), hh.get("Content-Type") or "")

        # ------------------------------------------------------------- Auth rules
        section("API: access control")
        s, _, _ = jget(api, "/api/library/")
        R.check("library needs login", s in (401, 403), str(s))
        s, _, _ = jget(api, "/api/admin/stats/", token=token)
        R.check("admin stats refuses a normal member", s in (401, 403), str(s))
        s, _, _ = jget(api, "/api/admin/analytics/funnel/", token=token)
        R.check("analytics funnel refuses a normal member", s in (401, 403), str(s))
        s, _, _ = jget(api, f"/api/books/{book.pk}/quiz/", token=token)
        R.check("quiz is closed to non-owners", s in (401, 403, 404), str(s))
        s, _, _ = http("POST", f"{api}/api/books/{book.pk}/media-ticket/", token=token, body={"kind": "pdf"})
        R.check("no media ticket without owning the book", s in (401, 403, 404), str(s))

        s, _, me = jget(api, "/api/auth/me/", token=token)
        R.check("auth/me works with token", s == 200 and me.get("username") == user.username, str(s))
        R.check("auth/me exposes marketing_opt_in", me and "marketing_opt_in" in me)

        # ---------------------------------------------------------- Member features
        section("API: member features (wishlist, promo, events, library)")
        s, _, lib = jget(api, "/api/library/", token=token)
        # A new member still sees the open "Free Starter Shelf" collection, so the
        # library is not necessarily empty; it must just be a paginated page.
        R.check("library is a paginated page", s == 200 and {"count", "results"} <= set(lib or {}), str(s))
        free_before = lib["count"]
        s, _, mf = jget(api, "/api/library/offline-manifest/", token=token)
        R.check("offline manifest", s == 200 and "items" in (mf or {}), str(s))
        s, _, st = jget(api, "/api/me/streak/", token=token)
        R.check("streak endpoint", s == 200 and "current_streak" in (st or {}), str(s))

        priced = Book.objects.filter(is_published=True, price__gt=0).exclude(pk=book.pk).first() or book
        s = http("POST", f"{api}/api/wishlist/", token=token, body={"book": priced.pk})[0]
        R.check("wishlist add", s in (200, 201), str(s))
        s, _, wl = jget(api, "/api/wishlist/", token=token)
        R.check("wishlist lists the book", s == 200 and any(b["id"] == priced.pk for b in wl["results"]), str(s))
        s, _, bd2 = jget(api, f"/api/books/{priced.pk}/", token=token)
        R.check("in_wishlist flag true on detail", bd2 and bd2.get("in_wishlist") is True)
        s, _, _ = http("DELETE", f"{api}/api/wishlist/{priced.pk}/", token=token)
        R.check("wishlist remove", s == 204, str(s))

        s, _, raw = http("POST", f"{api}/api/promo/validate/", token=token, body={"code": "NOPE-NOT-REAL", "type": "book", "id": priced.pk})
        R.check("unknown promo code rejected", s == 400, str(s))

        s, _, _ = http("POST", f"{api}/api/events/", body={"name": "view_book", "props": {"book": book.pk}, "path": "/smoke"})
        R.check("analytics event accepted (204)", s == 204, str(s))
        s, _, _ = http("POST", f"{api}/api/events/", body={"name": "not-allowed", "props": {"x": 1}})
        R.check("unknown event ignored without error", s == 204, str(s))

        s, _, ac = jget(api, "/api/auth/config/")
        R.check("auth config", s == 200 and "google_client_id" in (ac or {}), str(s))
        s, _, _ = http("POST", f"{api}/api/auth/google/", body={"credential": "x"})
        R.check("google sign-in is off or rejects junk", s in (400, 401, 404), str(s))

        # ---------------------------------------------------------- Owned content
        section("API: owning a book (purchase granted directly in the DB)")
        created_purchase = Purchase.objects.create(user=user, book=book, price_paid=0)
        from urllib.parse import quote

        s, _, lib = jget(api, "/api/library/?q=" + quote(book.title), token=token)
        R.check(
            "owned book appears in library (searched by title)",
            s == 200 and any(e["book"]["id"] == book.pk for e in lib["results"]),
            str(s),
        )
        R.check("library entries carry last_opened_at", all("last_opened_at" in e for e in lib["results"]))
        s, _, lib2 = jget(api, "/api/library/?q=zzzz-nothing", token=token)
        R.check("library search filters", s == 200 and lib2["count"] == 0, str(s))
        s, _, mf = jget(api, "/api/library/offline-manifest/", token=token)
        R.check("offline manifest lists the owned book", s == 200 and any(i["book_id"] == book.pk for i in mf["items"]))

        # ETag revalidation for signed-in reads
        s, h1, _ = http("GET", f"{api}/api/library/", token=token)
        etag = h1.get("ETag")
        if etag:
            s2, _, _ = http("GET", f"{api}/api/library/", token=token, headers={"If-None-Match": etag})
            R.check("conditional GET returns 304", s2 == 304, str(s2))
        else:
            R.skip("conditional GET", "no ETag header")

        kinds = [k for i in mf["items"] if i["book_id"] == book.pk for k in i["kinds"]]
        if kinds:
            k = kinds[0]
            s, _, raw = http("POST", f"{api}/api/books/{book.pk}/media-ticket/", token=token, body={"kind": k["kind"]})
            tj = json.loads(raw or b"{}") if s == 200 else {}
            ticket = tj.get("ticket")
            R.check("media ticket issued to the owner", bool(ticket), f"{s} {raw[:120]!r}")
            if ticket:
                url = f"{api}{k['path']}?ticket={ticket}"
                s, hh, body = http("GET", url, headers={"Range": "bytes=0-99"})
                R.check("range request returns 206", s == 206, str(s))
                R.check("range body length is 100", len(body) == 100, str(len(body)))
                R.check("media is never stored by caches", "no-store" in (hh.get("Cache-Control") or ""), hh.get("Cache-Control") or "")
                R.check("ETag on media", bool(hh.get("ETag")), "missing")
                s, _, _ = http("GET", url.replace(ticket, ticket[:-3] + "xxx"), headers={"Range": "bytes=0-9"})
                R.check("tampered ticket refused", s in (401, 403), str(s))
        else:
            R.skip("media streaming", "book has no locally stored file (external video only)")

        if quiz:
            s, _, q = jget(api, f"/api/books/{book.pk}/quiz/", token=token)
            R.check("quiz available to the owner", s == 200 and q and q.get("questions"), str(s))
            blob = json.dumps(q)
            R.check("quiz does not leak correct answers", "is_correct" not in blob and "explanation" not in blob)
            answers = {}
            for qq in quiz.questions.all():
                good = qq.choices.filter(is_correct=True).first()
                answers[str(qq.pk)] = good.pk
            s, _, raw = http("POST", f"{api}/api/books/{book.pk}/quiz/submit/", token=token, body={"answers": answers})
            try:
                res = json.loads(raw or b"{}")
            except ValueError:
                res = {}
            R.check("perfect quiz passes", s == 200 and res.get("passed") is True, f"{s} {raw[:160]!r}")
            code = res.get("certificate_code")
            R.check("certificate issued on pass", bool(code), str(res.get("certificate_code")))
            if code:
                s, _, cert = jget(api, f"/api/certificates/{code}/")
                R.check("public certificate verification", s == 200 and cert.get("book_title"), str(s))
                R.check("public certificate hides the full name", "@" not in json.dumps(cert))
        else:
            R.skip("quiz flow", "no quiz in the database")

        # ------------------------------------------------------------------ Web
        if web:
            run_web(web, book)
    finally:
        if created_purchase:
            created_purchase.delete()
        user.delete()


def run_web(web: str, book) -> None:
    section(f"Website ({web})")
    s, h, body = http("GET", web + "/", headers={"Accept": "text/html"})
    if not R.check("home page 200", s == 200, f"{s}: is the Next dev server running?"):
        return
    text = body.decode("utf8", "replace")
    R.check("home HTML has a title", "<title>" in text)
    R.check("security header: nosniff", (h.get("X-Content-Type-Options") or "").lower() == "nosniff", h.get("X-Content-Type-Options") or "")
    R.check("security header: frame protection", bool(h.get("X-Frame-Options")) or "frame-ancestors" in (h.get("Content-Security-Policy") or ""))
    R.check("X-Powered-By is hidden", not h.get("X-Powered-By"))

    for path in ["/books", "/collections", "/publishers", "/login", "/register", "/library", "/offline", "/wishlist", "/forgot-password"]:
        s, _, _ = http("GET", web + path, headers={"Accept": "text/html"})
        R.check(f"page {path}", s == 200, str(s))

    s, _, body = http("GET", f"{web}/books/{book.pk}", headers={"Accept": "text/html"})
    text = body.decode("utf8", "replace")
    R.check(f"book page /books/{book.pk}", s == 200, str(s))
    if s == 200:
        R.check("book page HTML contains the book title (server-rendered)", book.title in text,
                "not server-rendered yet" if book.title not in text else "")
        R.check("book page has JSON-LD", "application/ld+json" in text)
        R.check("book page has og:title", 'property="og:title"' in text)
    # Known limitation: the unknown-id page streams behind the root loading UI, so
    # the HTTP status is 200 even though the page is the branded "not found" with a
    # noindex tag (search engines drop such pages). Check what a visitor and a
    # crawler actually get, and an honest 404 for a route that does not exist.
    s, _, body = http("GET", web + "/books/99999999", headers={"Accept": "text/html"})
    text = body.decode("utf8", "replace").lower()
    R.check("unknown book shows 'not found' and is noindex", "not found" in text and "noindex" in text, str(s))
    s, _, _ = http("GET", web + "/this-route-does-not-exist", headers={"Accept": "text/html"})
    R.check("unknown route gives HTTP 404", s == 404, str(s))

    s, h, _ = http("GET", web + "/sw.js")
    R.check("service worker is served", s == 200, str(s))
    R.check("service worker scope header", (h.get("Service-Worker-Allowed") or "") == "/", h.get("Service-Worker-Allowed") or "")
    s, _, body = http("GET", web + "/sitemap.xml")
    R.check("sitemap.xml", s == 200 and b"<urlset" in body, str(s))
    s, _, body = http("GET", web + "/robots.txt")
    R.check("robots.txt", s == 200 and b"Sitemap" in body, str(s))
    for asset in ["/icon_transparent.webp", "/vaasi-initial-load.webp", "/vaasi-loading-loop.webp"]:
        s, hh, body = http("GET", web + asset)
        R.check(f"static asset {asset}", s == 200 and len(body) > 1000, str(s))
        R.check(f"asset is cacheable {asset}", "max-age" in (hh.get("Cache-Control") or ""), hh.get("Cache-Control") or "")
    # The same API through the site's /api proxy (what the browser really uses).
    s, _, d = jget(web, "/api/books/?page_size=1")
    R.check("API reachable through the website's /api proxy", s == 200 and d and "results" in d, str(s))


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--api", default="http://127.0.0.1:8000")
    ap.add_argument("--web", default="http://127.0.0.1:3000")
    ap.add_argument("--no-web", action="store_true")
    args = ap.parse_args()

    engine = settings.DATABASES["default"]["ENGINE"]
    if not settings.DEBUG or "sqlite" not in engine:
        print(f"{RED}Refusing to run: this test writes to the database and is for local SQLite dev only.{END}")
        return 2

    t0 = time.time()
    run(args.api.rstrip("/"), None if args.no_web else args.web.rstrip("/"))
    print(
        f"\n{'=' * 60}\n{R.passed} passed, {len(R.failed)} failed, {len(R.skipped)} skipped "
        f"in {time.time() - t0:.1f}s"
    )
    for f in R.failed:
        print(f"  {RED}x{END} {f}")
    return 1 if R.failed else 0


if __name__ == "__main__":
    sys.exit(main())
