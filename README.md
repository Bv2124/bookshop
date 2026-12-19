# Bookshop — read, listen & watch books online

A full-stack digital bookstore. Users browse a catalogue, **buy** a book or a whole
collection through a real **Razorpay** checkout (priced in **Indian Rupees, ₹**), and
then **read** the PDF, **listen** to the audiobook, or **watch** the video edition in
the browser — with reading progress, bookmarks, highlights, and reviews. Paid content
is never publicly reachable: PDFs, audio, and video are streamed only to users who own
the book, through ownership-checked endpoints with HTTP Range support (so audio/video
can seek and resume).

- **Backend** — Django 6 + Django REST Framework, token authentication, Razorpay
  payments (server-verified), DRF rate limiting, structured logging, SQLite by default
  (PostgreSQL optional).
- **Frontend** — Next.js 16 (App Router) + React 19 + Tailwind CSS 4, with
  `react-pdf` for in-browser reading and a dedicated Razorpay checkout screen.

> **Currency.** The store sells in **INR (₹)**. Prices are formatted everywhere through
> [frontend/lib/format.ts](frontend/lib/format.ts) (`formatPrice`), and the charged
> currency is set by `PAYMENTS_CURRENCY` (default `INR`) on the backend — switching
> currency is a one-place change on each side.

---

## Quick start (TL;DR)

Already have Python 3.12+ and Node 18.18+? Copy-paste this from the repo root
(**Windows PowerShell**). Use two terminals, one per server.

```powershell
# ── Terminal 1: backend (one-time setup, then it runs) ─────────────────────
python -m venv venv
.\venv\Scripts\python.exe -m pip install -r requirements.txt
copy .env.example .env                                   # REQUIRED: turns on dev mode
.\venv\Scripts\python.exe manage.py migrate
.\venv\Scripts\python.exe manage.py shell -c "exec(open('seed_demo.py').read())"
.\venv\Scripts\python.exe manage.py runserver            # → http://127.0.0.1:8000

# ── Terminal 2: frontend ───────────────────────────────────────────────────
cd frontend
npm install
npm run dev                                              # → http://localhost:3000
```

Then open **http://localhost:3000**. You'll see a catalogue of demo books. Register an
account and buy something: with no payment keys set, checkout is free.

**Every time after that**, you only need these two commands:

```powershell
.\venv\Scripts\python.exe manage.py runserver     # terminal 1, repo root
cd frontend; npm run dev                          # terminal 2
```

[Setup & run (step by step)](#setup--run-step-by-step) below explains each step and covers macOS/Linux.

---

## Architecture at a glance

```
                 ┌──────────────────────────────────────────┐
   Browser  ───► │  Next.js (port 3000)                      │
                 │   • App Router pages & React components    │
                 │   • lib/api.ts  (token in localStorage)    │
                 │   • /api/* rewrite ──► proxies to Django   │  ← sidesteps CORS
                 └───────────────┬────────────────────────────┘
                                 │  /api/:path*  →  http://127.0.0.1:8000/api/:path*/
                                 ▼
                 ┌──────────────────────────────────────────┐
                 │  Django + DRF (port 8000)                  │
                 │   • store/ app: models, views, serializers │
                 │   • TokenAuth (+ ?token= for media tags)   │
                 │   • public  /media/    → cover images       │
                 │   • private protected_media/ → streamed     │
                 │            only to owners (Range support)   │
                 └───────────────┬────────────────────────────┘
                                 ▼
                          SQLite (db.sqlite3)  ·  or PostgreSQL
```

**Why the proxy?** The browser only ever talks to the Next.js origin. `next.config.mjs`
rewrites `/api/*` to the Django backend, so there is no CORS configuration to manage in
development.

**Why two media folders?**
- `media/` — public (cover images), served at `/media/` in dev.
- `protected_media/` — paid PDFs/audio/video, stored **outside** `MEDIA_ROOT` so they
  are never served statically. They are only ever streamed through the
  ownership-checked views in [store/views.py](store/views.py).

---

## Project structure

```
bookshop/
├── bookshop/             # Django project (settings, urls, wsgi/asgi)
│   ├── settings.py       #   .env loader, DRF config, sqlite/postgres switch
│   └── urls.py           #   /admin/ and /api/ (+ /media/ in DEBUG)
├── store/                # The main Django app
│   ├── models.py         #   Author, Book, Purchase, Payment, ReadingProgress,
│   │                     #   Bookmark, Annotation, Review, Collection(+Purchase)
│   ├── views.py          #   Auth, catalogue, payments, protected streaming
│   ├── payments.py       #   Razorpay gateway (orders + HMAC signature verify)
│   ├── commerce.py       #   Checkout rules + atomic, idempotent ownership grants
│   ├── access.py         #   Single "can this user read this book?" rule
│   ├── serializers.py    #   DRF serializers (paid file URLs deliberately hidden)
│   ├── urls.py           #   DRF router + auth/library/payments routes
│   └── admin.py          #   Admin with media-upload fieldsets + payment audit
├── frontend/             # Next.js app (App Router)
│   ├── app/              #   pages: /, /books, /books/[id], /collections, /library,
│   │                     #   /checkout, /read/[id], /listen/[id], /watch/[id], /login
│   ├── components/       #   Navbar, BuyButton, PdfReader, AudioPlayer, VideoPlayer…
│   ├── lib/              #   api.ts (fetch wrapper), auth.tsx, types.ts,
│   │                     #   format.ts (INR formatting), razorpay.ts (checkout loader)
│   └── next.config.mjs   #   /api/* → Django proxy rewrite
├── media/                # Public cover images (gitignored)
├── protected_media/      # Private PDFs / audio / video (gitignored)
├── requirements.txt      # Django, DRF, Pillow
├── manage.py
├── seed_demo.py          # Seed demo books + covers + reviews
├── seed_videos.py        # Seed sample video books (external CDN URLs)
├── seed_extras.py        # Seed the standalone Harry Potter + QA sample books
├── store/covers.py       # "Duskbind" cover generator (manage.py seed_covers)
├── make_demo_media.py    # Generate placeholder PDF/audio media
├── fix_video_urls.py     # One-off maintenance helper
└── bookshop.postman_collection.json   # Importable API requests
```

---

## Prerequisites

| Tool | Version | Check with |
| --- | --- | --- |
| **Python** | 3.12 or newer (Django 6 needs it) | `python --version` |
| **Node.js** | 18.18 or newer (Node 20/22 LTS recommended) | `node --version` |
| **npm** | ships with Node | `npm --version` |
| **Git** | any | `git --version` |

You don't need a database server. Local dev uses SQLite, a single `db.sqlite3` file
that gets created for you.

---

## Setup & run (step by step)

Run the API and the website in **two separate terminals**. Every command below runs
from the **repo root** (the folder that contains `manage.py`) unless it says otherwise.

### 1. Backend (Django API): port 8000

**Step 1: create a virtual environment and install dependencies** (one time)

```powershell
# Windows (PowerShell)
python -m venv venv
.\venv\Scripts\python.exe -m pip install -r requirements.txt
```

```bash
# macOS / Linux
python3 -m venv venv
./venv/bin/python -m pip install -r requirements.txt
```

> You don't have to *activate* the venv. Calling `.\venv\Scripts\python.exe`
> (or `./venv/bin/python`) directly always uses the right interpreter, and it avoids
> PowerShell's "running scripts is disabled" error. If you'd rather activate it, run
> `.\venv\Scripts\Activate.ps1` (or `source venv/bin/activate`) and then use plain
> `python ...` in place of the full path everywhere below.

**Step 2: create your `.env` file** (one time, **required**)

```powershell
copy .env.example .env       # Windows
```

```bash
cp .env.example .env         # macOS / Linux
```

This step matters. The settings are **secure by default**: without a `.env` that
contains `DJANGO_DEBUG=True`, Django refuses to start with
`ImproperlyConfigured: DJANGO_SECRET_KEY must be set when DEBUG is off.`
The example file already has dev-friendly values, so you don't need to edit it. The
`.env` file is gitignored.

**Step 3: create the database** (one time, and again after anyone adds migrations)

```powershell
.\venv\Scripts\python.exe manage.py migrate
```

**Step 4: load demo content** (optional, but without it the shop is empty)

```powershell
.\venv\Scripts\python.exe manage.py shell -c "exec(open('seed_demo.py').read())"         # 8 books + reviews
.\venv\Scripts\python.exe manage.py shell -c "exec(open('seed_videos.py').read())"       # 12 video books
.\venv\Scripts\python.exe manage.py shell -c "exec(open('seed_extras.py').read())"       # 2 extra books
.\venv\Scripts\python.exe manage.py shell -c "exec(open('seed_collections.py').read())"  # themed bundles (run last)
.\venv\Scripts\python.exe manage.py seed_covers                                          # covers for any book missing one
```

All seed scripts are safe to re-run. They skip anything that already exists.

**Step 5: create an admin account** (optional)

```powershell
.\venv\Scripts\python.exe manage.py createsuperuser
```

It prompts for a username, email and password. An admin can upload books, manage
users, and read, listen to or watch any book without buying it.

**Step 6: start the API**

```powershell
.\venv\Scripts\python.exe manage.py runserver
```

Leave this terminal open. To check that it works, open http://127.0.0.1:8000/api/books/
in a browser. You should see JSON.

### 2. Frontend (Next.js website): port 3000

Open a **second terminal**:

```powershell
cd frontend
npm install        # one time (and again whenever package.json changes)
npm run dev
```

Open **http://localhost:3000**. That's it.

> The frontend forwards every `/api/*` call to `http://127.0.0.1:8000` by default.
> If your backend runs somewhere else, create `frontend/.env.local` containing
> `DJANGO_API_URL=http://<host>:<port>` and restart `npm run dev`.

### 3. Using the app

1. **Register** an account on the site. Or log in with your `createsuperuser` account.
2. **Browse** books and collections, then click **Buy**. With no Razorpay keys
   configured, a clearly labelled *developer checkout* gives you the book instantly
   with **no real charge**.
3. Open the book from **My Library** to **read** the PDF, **listen** to the
   audiobook, or **watch** the video.

**Admin console.** Sign in as a **staff** user (your `createsuperuser` account) and an
**⚙ Admin** link appears in the navbar, opening the in-app console at `/admin`:

- **Dashboard** — books / users / purchases / revenue, media coverage, recent activity.
- **Books** — searchable table; edit, publish/unpublish, delete.
- **Add books** — three modes:
  - *Single* — full form with cover / PDF / audio / video uploads.
  - *Multiple* — add several books at once (metadata rows; attach media later).
  - *From YouTube* — paste one or more links; we auto-fetch the title, channel, and
    thumbnail and add each as a watchable book (embedded player, nothing downloaded).
- **Users** — search, promote/revoke admin, enable/disable, delete (with guards that
  stop you locking yourself out).

Django's built-in admin is still available at http://127.0.0.1:8000/admin/ if you
prefer it.

### Frontend production build

```powershell
cd frontend
npm run build
npm run start      # serves the production build
npm run lint       # eslint
```

---

## Command quick reference

| Task | Command |
| --- | --- |
| Activate venv (PowerShell) | `.\venv\Scripts\Activate.ps1` |
| Install backend deps | `pip install -r requirements.txt` |
| Migrate DB | `python manage.py migrate` |
| Make migrations after model changes | `python manage.py makemigrations` |
| Create admin user | `python manage.py createsuperuser` |
| Seed demo books | `python manage.py shell -c "exec(open('seed_demo.py').read())"` |
| Seed video books | `python manage.py shell -c "exec(open('seed_videos.py').read())"` |
| Seed demo collections | `python manage.py shell -c "exec(open('seed_collections.py').read())"` |
| Smoke-test a running local stack (API + site) | `venv\Scripts\python.exe scripts\smoke_test.py` (needs both servers up; local SQLite only; creates and removes a throwaway member) |
| Seed extra books (Harry Potter + QA sample) | `python manage.py shell -c "exec(open('seed_extras.py').read())"` |
| Generate / backfill book covers | `python manage.py seed_covers` (`--force` redoes all; `--collections` adds collection art) |
| Run Django API | `python manage.py runserver` |
| Run Django API (no venv activation) | `.\venv\Scripts\python.exe manage.py runserver` |
| Run backend tests | `python manage.py test` |
| Send reminder / new-release emails | `python manage.py send_engagement_emails [--dry-run] [--kind abandoned\|continue\|digest\|all] [--limit N]` |
| Delete old analytics events | `python manage.py prune_events --days 90` |
| Install frontend deps | `cd frontend && npm install` |
| Run frontend (dev) | `cd frontend && npm run dev` |
| Build / start frontend | `cd frontend && npm run build && npm run start` |

---

## API overview

All endpoints are under `/api/`. Authentication is **token-based**: send
`Authorization: Token <key>` (the frontend stores the token in `localStorage`).

HTML media elements and the PDF worker can't send that header, so streaming
endpoints instead accept a `?ticket=<signed>` query parameter. Mint one with
`POST /api/books/{id}/media-ticket/`. A ticket is scoped to a single book **and**
medium and expires in minutes (`DJANGO_MEDIA_TICKET_TTL_SECONDS`), so one leaking
into an access log or browser history is harmless. The raw account token is **not**
accepted in the query string — see `store/signing.py`.

| Method | Endpoint | Purpose |
| --- | --- | --- |
| `POST` | `/api/auth/register/` | Create account (email required) → `{ verification_required, username, email }`; mails a code. **No token yet** |
| `POST` | `/api/auth/email/confirm/` | Finish signup with `{ username, code }` → `{ token, user }` |
| `POST` | `/api/auth/email/resend/` | Mail a new signup code (`{ username }`); always answers the same way |
| `POST` | `/api/auth/login/` | Log in → `{ token, user }`. 429 when the account is locked out |
| `GET`  | `/api/auth/me/` | Current user (incl. `email_verified`, `is_superuser`) |
| `POST` | `/api/auth/logout/` | Invalidate the token |
| `POST` | `/api/auth/email/send-code/` | Mail a fresh verification code (signed in) |
| `POST` | `/api/auth/email/verify/` | Confirm your address with `{ code }` |
| `POST` | `/api/auth/password/reset/` | Start a reset with `{ email }`. Response never reveals whether the account exists |
| `POST` | `/api/auth/password/reset/confirm/` | Finish with `{ email, code, new_password }` |
| `POST` | `/api/auth/password/change/` | `{ current_password, new_password }` (signed in) |
| `GET`  | `/api/books/` | Catalogue (search, ordering, paginated 20/page; filters: `category`, `format=pdf\|audio\|video`, `price=free\|paid`, `min_price`, `max_price`, `publisher`) |
| `GET`  | `/api/books/{id}/` | Book detail (rating, `review_count`, `readers_count`, `in_wishlist`, `category`, `has_sample`) |
| `GET`  | `/api/categories/` | Categories with published-book counts (public, not paginated) |
| `GET`  | `/api/books/{id}/sample/` | Free sample: a PDF of the first pages (public, throttled `sample`) |
| `GET/POST` | `/api/wishlist/` | Saved books (paginated) / save one `{ book }` (idempotent) |
| `DELETE` | `/api/wishlist/{book_id}/` | Remove a saved book |
| `POST` | `/api/promo/validate/` | `{ code, type: "book"\|"collection", id }` → `{ valid, code, discount, original, final }` or 400 with a reason |
| `GET`  | `/api/books/{id}/certificate/` | Your quiz certificate for the book (404 until you pass) |
| `GET`  | `/api/certificates/{code}/` | Public certificate check (name shown as first name + last initial) |
| `GET`  | `/api/me/streak/` | `{ current_streak, longest_streak, active_days_last_30, today_active, last_7 }` |
| `PATCH` | `/api/auth/me/` | Change preferences: `{ marketing_opt_in }` |
| `GET`  | `/api/auth/config/` | `{ google_client_id }` (null = Google sign-in off) |
| `POST` | `/api/auth/google/` | `{ credential }` → `{ token, user }` (404 unless `GOOGLE_CLIENT_ID` is set) |
| `GET`  | `/api/unsubscribe/?token=` | One-click email unsubscribe (no login) |
| `POST` | `/api/events/` | First-party analytics event → always `204` (anonymous allowed) |
| `GET`  | `/api/sitemap-data/` | `{ books, collections, publishers }` for a server-rendered sitemap |
| `GET/PUT` | `/api/books/{id}/progress/` | Read/save reading position (owners only) |
| `POST` | `/api/books/{id}/media-ticket/` | Mint a short-lived streaming ticket (`{ kind }`) |
| `GET`  | `/api/books/{id}/file/` | Stream the PDF (owners only) |
| `GET`  | `/api/books/{id}/audio/` | Stream the audiobook (owners only, Range) |
| `GET`  | `/api/books/{id}/video/` | Stream/redirect the video (owners only) |
| `GET`  | `/api/payments/config/` | Checkout mode: `live` / `dev` / `unavailable` |
| `POST` | `/api/payments/checkout/` | Start a purchase → gateway order + checkout config (optional `promo_code`) |
| `POST` | `/api/payments/verify/` | Verify the payment signature → grants ownership |
| `POST` | `/api/payments/webhook/razorpay/` | Razorpay → server settlement (signed; grants ownership) |
| `GET`  | `/api/payments/` | The current user's order history |
| `GET`  | `/api/library/` | Owned books + progress + `last_opened_at` (incl. books from bought collections). `?q=`, `?kind=pdf\|audio\|video`, `?ordering=added\|recent\|title` |
| `GET`  | `/api/collections/` | Browse collections (public, paginated) |
| `GET`  | `/api/collections/{slug}/` | Collection detail + its ordered books |
| `GET`  | `/api/collections/featured/` | Featured collections for the home brochure |
| `GET`  | `/api/authors/` | Authors (+ their books) |
| `*`    | `/api/bookmarks/`, `/api/annotations/`, `/api/reviews/` | Per-user reading aids (filter with `?book=<id>`) |

> Buying a book or a collection both go through the same flow:
> `POST /api/payments/checkout/` with either `{"item_type":"book","book_id":N}` or
> `{"item_type":"collection","collection_slug":"…"}`, then complete payment and call
> `/api/payments/verify/`. See **Payments (Razorpay)** below.

**Admin (staff only):**

| Method | Endpoint | Purpose |
| --- | --- | --- |
| `GET`  | `/api/admin/stats/` | Dashboard counts + recent purchases |
| `GET`  | `/api/admin/analytics/funnel/?days=30` | Event counts, view → checkout → purchase funnel, top viewed books, client errors |
| `POST` | `/api/books/` | Create a book (multipart: cover/PDF/audio/video, or `author_name`) |
| `PATCH`/`DELETE` | `/api/books/{id}/` | Edit / delete a book |
| `POST` | `/api/books/bulk/` | Create many books from metadata rows |
| `GET`  | `/api/admin/youtube-info/?url=` | Preview a YouTube link (title, channel, thumb) |
| `POST` | `/api/admin/import-youtube/` | Import video book(s) from YouTube link(s) |
| `GET`  | `/api/admin/users/` | List/search users (any staff) |
| `PATCH`/`DELETE` | `/api/admin/users/{id}/` | Promote/(de)activate/delete — **superusers only** |

Import [bookshop.postman_collection.json](bookshop.postman_collection.json) into Postman
to try these interactively.

### Access-control model

- **Catalogue** is public-readable; only **staff** can create/update/delete books and
  authors (`IsAdminOrReadOnly`).
- **Paid media** (PDF/audio/video) is streamed only to users with a `Purchase`. Staff
  implicitly own everything so admins can preview.
- **Reading aids** (bookmarks, annotations, reviews) are scoped to the requesting user.
  You can only create them for — or review — a book you own, the book they point at is
  re-checked on every update, and you can only edit or delete **your own** review
  (staff may moderate any).
- Paid file URLs are **never serialized**; reading happens only through the streaming
  endpoints, and only with a scoped, short-lived ticket or a valid auth header.
- **Draft** (unpublished) books and collections are hidden from the catalogue *and*
  cannot be checked out or streamed by non-staff — an id guess doesn't buy early access.
- **Two admin tiers.** `is_staff` manages the catalogue and can *view* the user list.
  Only `is_superuser` can promote, deactivate, or delete accounts, so a compromised
  editor account can't escalate to full control.
- A **deactivated account authenticates nowhere** — header auth and media tickets both
  refuse it.

### Brute-force and account-recovery defences

- Two independent rate limits on sign-in: DRF's per-**IP** throttle
  (`DJANGO_THROTTLE_AUTH`, default 30/min) and a per-**account** lockout
  (`DJANGO_LOGIN_MAX_FAILURES`, default 10 → locked for 15 min). The second is what
  stops a distributed attack on one account, which a per-IP limit can't see.
- Both keep their counters in the **cache**. With the default per-process
  `LocMemCache` each worker counts separately, so set `DJANGO_REDIS_URL` in production
  or the real limits are `configured x worker count`.
- Password reset is by emailed 6-digit code. The code is **never stored** — only a
  salted hash — and is bounded by a short expiry, an attempt cap
  (`DJANGO_OTP_MAX_ATTEMPTS`), and single use. Requesting a reset returns the same
  response for registered and unregistered addresses.
- Changing or resetting a password **deletes the auth token**, so a session stolen
  beforehand doesn't survive the change.
- One account per email address (enforced case-insensitively at registration and in the
  admin console), because an ambiguous address makes email-based reset a takeover path.

---

## Payments (Razorpay)

Purchases run through a real, server-verified **Razorpay** flow. The server is always
authoritative about the amount (it's read from the database, never the browser), and
ownership is only ever granted after a payment is cryptographically verified.

### Flow

```
 Browser                         Django                         Razorpay
   │  POST /payments/checkout/      │                               │
   │ ─────────────────────────────►│  create order (amount in paise)│
   │                                │ ─────────────────────────────►│
   │  { order_id, key_id, amount }  │◄───────────────────────────── │
   │◄───────────────────────────── │   Payment row: status=created  │
   │                                                                 │
   │  open Razorpay Checkout ──────────────────────────────────────►│
   │  pay by UPI / card / netbanking / wallet                        │
   │◄──── order_id, payment_id, signature ───────────────────────── │
   │                                                                 │
   │  POST /payments/verify/        │                                │
   │ ─────────────────────────────►│  HMAC-verify signature         │
   │                                │  → mark PAID + grant ownership  │
   │◄──── { status: paid } ──────── │  (atomic + idempotent)         │
   │                                                                 │
   │                       Razorpay ─── webhook (signed) ───────────►│  also grants
   │                                │  POST /payments/webhook/razorpay/  (idempotent)
```

The **webhook** is the authoritative settlement signal: even if the buyer closes the
tab before the verify call returns, the signed `payment.captured` / `order.paid` event
still grants access. Both paths funnel through `commerce.complete_payment`, which locks
the row and no-ops if it's already paid — so granting twice is harmless.

Implementation: [store/payments.py](store/payments.py) (gateway + HMAC verification,
standard-library HTTP — no SDK required), [store/commerce.py](store/commerce.py)
(checkout rules + atomic grants), the *Payments* section of
[store/views.py](store/views.py), and the checkout screen at
[frontend/app/checkout/page.tsx](frontend/app/checkout/page.tsx).

### Going live (or testing with test keys)

1. Create a Razorpay account → **Settings → API Keys** → generate a key pair. Use the
   `rzp_test_*` pair for testing; `rzp_live_*` for production.
2. Set `RAZORPAY_KEY_ID` and `RAZORPAY_KEY_SECRET` in `.env` (backend). The frontend
   needs **no** key — it receives `key_id` from the checkout response.
3. **Webhooks** → add `https://<your-backend>/api/payments/webhook/razorpay/`, subscribe
   to `payment.captured` (and optionally `order.paid`), set a secret, and put that same
   value in `RAZORPAY_WEBHOOK_SECRET`.
4. Restart the backend. Real charges are now enabled; the developer flow disables itself.

### Developer checkout (no keys)

With **no** Razorpay keys and `DJANGO_DEBUG=True`, a clearly-labelled *developer checkout*
is active: it records a real `Payment` (gateway `dev`) and grants ownership **without a
real charge**, so you can exercise the whole flow locally. The checkout screen shows a
"TEST MODE" banner and Orders marks these rows as test purchases. It **fails closed**:
with `DEBUG` off and no keys, checkout reports payments as unavailable instead of granting
content. Real keys always switch it off. `PAYMENTS_DEV_CHECKOUT=True/False` forces it on/off
(tests use `True`). `GET /api/payments/config/` reports the current mode
(`live` / `dev` / `unavailable`).

A full refund (`refund.processed`) withdraws the buyer's access; set
`REFUND_REVOKES_ACCESS=False` to keep it and decide case by case. A confirmation email
is sent when a paid order settles.

---

## Publishers (marketplace)

Any verified member can apply at `/publisher/apply`. Flow:

1. **Apply** - name, bio, payout details, accept terms. Status `pending`.
2. **Admin approves** (Admin -> Publishers). Rejected applicants see the reason and can re-apply;
   suspending a publisher takes their books offline (buyers keep what they bought).
3. **Add books** - a new book is a private draft. *Submit* sends it to Admin -> Book review;
   approval makes it live. Changing the price or uploading new content on a live book sends it
   back to review (it goes offline meanwhile).
4. **Sales** - buyers pay the platform through the normal checkout. Each sale writes a ledger
   row (`EarningEntry`): gross, commission at that moment's rate, and the publisher's net.
   Collection/bundle sales are split across books in proportion to their prices. A **full**
   refund writes the negative twin; a partial refund does not touch earnings.
5. **Payouts are manual.** Admin -> Publishers -> *Record payout* (superuser only): send the
   money yourself by UPI/bank, then enter the transfer reference. It settles the whole
   outstanding balance. A refund after a payout makes the next balance smaller (or negative).

Notes: amounts exclude gateway fees (the platform absorbs them); no GST/TDS/KYC handling;
`/api/admin/reports/publishers/?export=csv` and the publisher's own sales report export CSV.
After deploying, run `python manage.py migrate` (migration `0009_publishers`).

## Performance

- **Pagination** - `/api/library/`, `/api/payments/` and `/api/reviews/` return
  `{count, next, previous, results}` (20 per page, `?page_size=` up to 50; reviews use 10).
  `GET /api/reviews/?book=ID&mine=1` finds the signed-in user's own review.
- **Cover thumbnails** - `Book.cover_thumb` is a ~400px webp built on save and sent in list
  responses (about 7 KB instead of about 50 KB). For books that already exist run
  `python manage.py backfill_cover_thumbs` once (`--all` rebuilds every thumbnail).
- **HTTP caching** - anonymous catalogue GETs carry `Cache-Control: public, max-age=30,
  stale-while-revalidate=120`; signed-in GETs are `private, no-cache` with an ETag (a repeat
  request gets an empty `304`). `/api/auth/` and `/api/payments/` are `no-store`. JSON is gzipped;
  media and range requests are never compressed.
- **Database** - indexes on the catalogue, collection, review and payment lookups, and (Postgres
  only) trigram indexes for title/name search. Connections are health-checked before reuse.
- **Query budget** - the book detail page runs ~10 queries (it was ~45: related books did a
  rating aggregate and ownership checks per card); the library, collection and author endpoints
  stay flat as the catalogue grows. The library orders and paginates in the database and only
  loads the page it returns. Book *list* responses truncate `description` to 240 characters (the
  detail endpoint keeps the full text); collection previews use the small cover thumbnail; an
  author's nested `books` is capped at the 12 newest.
- **Workers** - gunicorn runs `--workers 2 --worker-class gthread --threads 8`, so a few slow PDF
  or audio streams cannot starve the API. Health checks hit `GET /healthz/` (no auth, no
  throttle; `?db=1` also runs `SELECT 1`).
- **Offline reading** - protected files carry a weak `ETag` + `Last-Modified` (size and mtime, no
  hashing) and answer `If-None-Match` / `If-Modified-Since` with `304`. `GET
  /api/library/offline-manifest/` (signed in, `private, no-cache`) lists up to 500 readable
  books with their stored files (`pdf` / `audio` / `video`, size, a `version` that changes when
  the file does, and the API path), plus `external_video` for books that only link a video.
- **Object storage** - set `AWS_STORAGE_BUCKET_NAME` (S3 or Cloudflare R2) and covers go to the
  bucket while PDFs/audio/video go to a private location; owners are redirected (`302`) to a
  5-minute presigned URL after the usual ownership check. See DEPLOY.md.
- **After deploying**, run `python manage.py migrate` (migrations `0009` to `0014`) and then
  `python manage.py backfill_cover_thumbs`. (`build.sh` does both.)

## Security & operations

- **Uploads** are checked by content as well as extension: a PDF must contain `%PDF-` in its first
  KB, audio must look like MP3/M4A/OGG/WAV/FLAC, video like MP4/MOV/WebM/MKV. Publishers may only
  link videos hosted on YouTube or Vimeo over https (`DJANGO_VIDEO_URL_ALLOWED_HOSTS`); admins are
  unrestricted.
- **Throttle scopes** - besides `anon`, `user`, `auth`, `auth_user`, `auth_sensitive` and
  `payments`, two media scopes are per *user* (also when the request only carries a `?ticket=`):
  `media_ticket` (`60/min`, `DJANGO_THROTTLE_MEDIA_TICKET`) and `media_stream` (`300/min`,
  `DJANGO_THROTTLE_MEDIA_STREAM`; range requests are frequent). Each ticket issued logs one line,
  `media_ticket user_id=.. book_id=.. kind=..`, on the `store.media` logger so opens are countable.
- **Admin path** - the Django admin lives at `/admin/` unless `DJANGO_ADMIN_PATH` says otherwise
  (e.g. `ops-9f3k/`). That is obscurity, not authentication: two-factor login for staff is out of
  scope for this project, so use a strong password and keep the path private.
- **Sentry** - set `SENTRY_DSN` to report errors (no PII, no performance tracing). Off when unset.
- **Startup audit** - with `DEBUG` off the app logs WARNINGs (never crashes) for a missing SMTP
  user/password, Razorpay keys, `DJANGO_REDIS_URL`, or media left on a local disk with no bucket.
- **Demo seeding** - `build.sh` only runs the seed scripts when `SEED_DEMO=1` (set in
  `render.yaml`; switch it to `0` once real content is live). Migrations, collectstatic and the
  thumbnail backfill always run.

## Data model

- **Author** — name, bio.
- **Book** — title, price, author, description, cover image (public), and protected
  `pdf_file` / `audio_file` / `video_file` (or an external `video_url`), plus
  durations, page count, and an `is_published` draft flag.
- **Collection** — a curated, openly-browsable bundle of books (ordered via
  `CollectionItem`). Has a bundle `price`, an `is_open` (free-to-read) flag, and
  brochure fields (`is_featured`, `tagline`, `promo_image/video/audio`) for the
  home carousel.
- **Purchase** / **CollectionPurchase** — a user's ownership of a book, or of a
  whole collection (which grants every book inside it). See `store/access.py` for
  the single "can this user read this book?" rule.
- **Payment** — a full audit trail for each checkout attempt: kind (book/collection),
  amount + currency (recorded server-side at checkout time), gateway + order/payment
  ids, and status (`created → paid/failed/refunded`). A verified payment is what
  creates the `Purchase`/`CollectionPurchase`. All money columns are
  `Decimal(10,2)` (up to ₹99,999,999.99).
- **ReadingProgress** — per-user, per-book position: last page, audio/video position,
  percent complete.
- **Bookmark** / **Annotation** — per-page bookmarks and highlights/notes.
- **Review** — 1–5 star rating + comment, one per user per book.
- **Category** — a browsable shelf (`Book.category`, optional); `sample_pages` on a book
  says how many opening pages are free.
- **WishlistItem** — a book a user saved for later (unique per user + book).
- **PromoCode** / **PromoRedemption** — discount codes (percent *or* flat, validity window,
  usage limits, minimum price, optional item restriction) and one row per *completed*
  use. `Payment` also stores `promo`, `promo_code`, `discount_amount` and
  `reminder_sent_at`.
- **Certificate** — awarded the first time a reader passes a book's quiz; public `code`.
- **ReadingActivity** — one row per user per active day (streaks).
- **AnalyticsEvent** — first-party product events (see "Product features" below).
- **UserProfile** — `marketing_opt_in` (default on) and `last_engagement_email_at`; created
  lazily, a user with no row has the defaults.

---

## Product features

Everything here lives in `store/feature_views.py` and small helper modules; each is
covered by `store/tests_features.py` / `store/tests_engagement.py`.

- **Categories & filters** — `Book.category` (admin-managed `Category`), filters on
  `/api/books/`: `?category=<slug>`, `?format=pdf|audio|video`, `?price=free|paid`,
  `?min_price=&max_price=`, `?publisher=<slug>` (they combine with search/ordering).
  `REST_FRAMEWORK["URL_FORMAT_OVERRIDE"]` is `None` so `?format=` is ours, not DRF's.
- **Social proof & wishlist** — book cards carry `review_count`, `readers_count` (purchases of
  the book) and `in_wishlist`, all computed in bulk (`store/bookstats.py`), so lists stay
  at a constant query count. You can't wishlist an unpublished book or one you own.
- **Free sample** — `GET /api/books/{id}/sample/` returns the first `sample_pages` pages
  (default 5, `0` = off) built with `pypdf`, **never more than total − 1 pages**, cached,
  works with local and S3/R2 storage.
- **Promo codes** — the amount charged is always recomputed on the server from the catalogue
  price and the code. `Payment.amount` is what was *actually charged*; the discount and code are
  stored next to it, so publisher earnings, the gateway amount checks and refunds all work off
  the paid figure (a full refund is "refund ≥ paid amount"). A redemption is written only when
  the payment completes (inside the idempotent `complete_payment`, so verify + webhook can't
  double count). Limited codes are protected from simultaneous checkouts: unpaid discounted
  payments from the last hour hold a slot while an order is created. A code that makes the
  price 0 skips the gateway entirely (a `free` payment, access granted, receipt sent; no
  publisher earnings). Admin: **Promo codes** with redemption counts.
- **Library** — `?q=`, `?kind=`, `?ordering=recent` (last opened first, never-opened last).
- **Certificates** — created on the first passing quiz attempt; the quiz submit response
  includes `certificate_code`.
- **Streaks** — every reading-progress save upserts one `ReadingActivity` row for the day. The
  app has no per-user timezone, so the day is computed in `ACTIVITY_TIMEZONE` (UTC by default).
- **Analytics** — `POST /api/events/` stores allow-listed events (`view_book`, `begin_checkout`,
  `purchase`, `read_start`, `listen_start`, `watch_start`, `quiz_complete`, `signup_verify`,
  `download_offline`, `client_error`, `wishlist_add`, `search`, `sample_open`, `promo_applied`);
  anything else is ignored, props are capped at 2 KB, `client_error` messages at 300 chars.
  Events are **first-party and contain no PII**: no emails, names or IP addresses, only the
  numeric user id (when signed in), a client-generated random session id, the page path and
  small props. Nothing is sent to a third party. `prune_events --days 90` removes old rows.
- **Engagement emails** — `send_engagement_emails` (cron; see the commented example in
  `render.yaml`): abandoned checkout (1–48 h), continue reading (idle 7–30 days) and a weekly
  new-release digest (≤ 5 titles, preferring categories the user bought from). Only verified,
  opted-in users, max one engagement email per user per 3 days; receipts/codes are unaffected.
  Every email has a signed one-click unsubscribe link and a `List-Unsubscribe` header.
- **Google sign-in** — set `GOOGLE_CLIENT_ID`; the ID token is verified server-side against
  Google's `tokeninfo` endpoint (audience, issuer, verified email). New accounts are created
  verified with an unusable password; an existing account with the same email is linked.
- **Sitemap feed** — `GET /api/sitemap-data/` (cached 5 min) for a server-rendered sitemap.

---

## Configuration (`.env`)

Copy `.env.example` → `.env`. This is **required**: without it `DEBUG` is off and
the app refuses to start without a secret key. The example values are
dev-friendly. For production you **must** set a real `DJANGO_SECRET_KEY` and
`DJANGO_DEBUG=False`.

| Variable | Default | Notes |
| --- | --- | --- |
| `DJANGO_SECRET_KEY` | dev throwaway (DEBUG only) | Required when `DEBUG=False` |
| `DJANGO_DEBUG` | `False` (`.env.example` sets `True`) | Must be `True` for local dev; `False` in production |
| `DJANGO_ALLOWED_HOSTS` | localhost (DEBUG) | Comma-separated; required in prod |
| `DJANGO_CSRF_TRUSTED_ORIGINS` | — | e.g. `https://example.com` |
| `DJANGO_DB_ENGINE` | `sqlite` | Set to `postgresql` to use the `DJANGO_DB_*` vars |
| `DJANGO_DB_NAME/USER/PASSWORD/HOST/PORT` | — | PostgreSQL connection |
| `DJANGO_SECURE_SSL_REDIRECT`, `DJANGO_HSTS_SECONDS` | on | HTTPS hardening (prod only) |
| `RAZORPAY_KEY_ID` / `RAZORPAY_KEY_SECRET` | — | Razorpay API keys; both required for real charges |
| `RAZORPAY_WEBHOOK_SECRET` | — | Secret for verifying Razorpay webhooks |
| `PAYMENTS_CURRENCY` | `INR` | ISO-4217 currency charged at checkout |
| `PAYMENTS_BUSINESS_NAME` | `Vaasi` | Merchant name on the Razorpay modal |
| `PAYMENTS_DEV_CHECKOUT` | auto | No-charge dev checkout; auto-on only when no keys set. Never `True` in prod |
| `PLATFORM_COMMISSION_PERCENT` | `20` | Platform's cut of publisher sales (per-publisher override in admin) |
| `PUBLISHER_COUNT_DEV_SALES` | = `DEBUG` | Whether no-charge dev checkouts create publisher earnings |
| `DJANGO_THROTTLE_ANON/USER/AUTH/PAYMENTS` | `60/min` · `1000/hour` · `30/min` · `20/min` | DRF rate limits |
| `DJANGO_THROTTLE_MEDIA_TICKET` / `DJANGO_THROTTLE_MEDIA_STREAM` | `60/min` · `300/min` | Per-user media limits |
| `DJANGO_THROTTLE_SAMPLE` / `_PROMO` / `_EVENTS` | `30/min` · `20/min` · `120/min` | Free samples, promo-code checks, analytics events |
| `GOOGLE_CLIENT_ID` | — | Google OAuth web client id. Unset = Google sign-in disabled |
| `API_PUBLIC_URL` / `SITE_URL` | `http://localhost:8000` / `http://localhost:3000` | Public API + website URLs used in emails (unsubscribe + book links) |
| `ACTIVITY_TIMEZONE` | `TIME_ZONE` (UTC) | Timezone a reading "day" (streak) is counted in, e.g. `Asia/Kolkata` |
| `ENGAGEMENT_EMAIL_GAP_DAYS` | `3` | Max one engagement email per user per this many days |
| `DJANGO_ADMIN_PATH` | `admin/` | Where the Django admin is served |
| `DJANGO_VIDEO_URL_ALLOWED_HOSTS` | YouTube + Vimeo hosts | Hosts a publisher may link a video from (https only) |
| `SENTRY_DSN` (+ `SENTRY_ENVIRONMENT`, `SENTRY_RELEASE`) | — | Enables Sentry error reporting |
| `AWS_STORAGE_BUCKET_NAME` | — | Turns on S3/R2 object storage (everything below needs it) |
| `AWS_ACCESS_KEY_ID` / `AWS_SECRET_ACCESS_KEY` | — | Bucket credentials |
| `AWS_S3_ENDPOINT_URL` / `AWS_S3_REGION_NAME` | — | R2 / S3-compatible endpoint, region |
| `AWS_S3_CUSTOM_DOMAIN` | — | Public domain for covers (CDN / R2 public bucket) |
| `AWS_PROTECTED_BUCKET_NAME` | same bucket, `protected/` prefix | Private bucket for PDFs/audio/video |
| `AWS_PROTECTED_DEFAULT_ACL` | `private` | Empty for providers without ACLs (R2) |
| `DJANGO_PROTECTED_PRESIGN_SECONDS` | `300` | Lifetime of the presigned download URL |
| `SEED_DEMO` | `0` (`render.yaml`: `1`) | Build-time: seed the demo catalogue |
| `DJANGO_LOG_LEVEL` | `INFO` | App log verbosity |
| `DJANGO_LOG_DIR` | — | If set, also writes rotating `bookshop.log` files there |

Frontend: `frontend/.env.local` → `DJANGO_API_URL` (where `/api/*` is proxied). No
Razorpay key is needed on the frontend — it comes from the checkout response.

---

## Overall plan & status

### Where the project is now (implemented)

- ✅ Token auth: register / login / logout / me (with brute-force rate limiting).
- ✅ Catalogue with search, ordering, and pagination; admin-managed via Django admin.
- ✅ **Real Razorpay payments** in **INR (₹)** — server-created orders, HMAC signature
  verification, webhook settlement, and an atomic + idempotent ownership grant, with a
  no-charge developer checkout for local dev. Full order audit trail (`Payment` model).
- ✅ In-browser **PDF reader**, **audio player**, and **video player**.
- ✅ Reading progress, bookmarks, highlights/annotations, and reviews.
- ✅ Secure protected-media streaming with HTTP Range support and token-in-query access.
- ✅ **In-app admin console** — dashboard, book CRUD with media uploads, bulk add,
  YouTube import (embedded player), and user management (all staff-gated).
- ✅ **Collections** — curated bundles (e.g. "1 Year MBA"), openly browsable; buy the
  whole bundle to unlock all its books or buy individually; optional free/open
  collections; admin CRUD with an ordered book picker; auto-rotating home-screen
  **brochure carousel** (image / video / audio) advertising featured collections.
- ✅ Production hardening — HTTPS redirect, HSTS, secure cookies (gated on `DEBUG`),
  DRF rate limiting (anon/user/auth/payments scopes), and structured + rotating logging.
- ✅ **Automated tests** — 500 backend tests plus 187 frontend unit tests and a live smoke test (`scripts/smoke_test.py`) covering auth, the full payment flow (dev + live
  signature verification, idempotency, webhooks), ownership, streaming, publishers, quizzes,
  query budgets and the hardening features above.
- ✅ Seed scripts and a Postman collection for quick exploration.

### Suggested roadmap (not yet built)

1. **Production media** — move protected files to object storage (S3/GCS) with signed
   URLs, and serve via a CDN instead of streaming through Django.
2. **Refunds & receipts** — admin-initiated refunds (Razorpay refund API + the
   `refunded` status already modelled) and emailed invoices/receipts.
3. **Search & discovery** — recommendations on the home page and full-text search
   (categories, filters, wishlist and samples are built).
4. **Account features** — email verification, password reset, profile (order history is
   already exposed at `/api/payments/`).
5. **Deployment** — containerize (Docker), switch to PostgreSQL, run Django under
   gunicorn/uvicorn behind Nginx, and deploy the Next.js app (e.g. Vercel or Node host).
   See **Production deployment** below.
6. **CI/CD** — lint + test + build pipeline on every push.
7. **Offline/EPUB** — EPUB support and downloadable-for-offline reading.

---

## Production deployment

A senior-engineer checklist for taking this live. Most of the machinery is already in
place — this is mostly configuration.

1. **Secrets & debug** — set a strong `DJANGO_SECRET_KEY`, `DJANGO_DEBUG=False`, and
   `DJANGO_ALLOWED_HOSTS` / `DJANGO_CSRF_TRUSTED_ORIGINS` for your domain(s). With
   `DEBUG=False` the app refuses to start without a secret key (fail-safe).
2. **Database** — set `DJANGO_DB_ENGINE=postgresql` and the `DJANGO_DB_*` vars; run
   `python manage.py migrate`. (Connections are pooled via `CONN_MAX_AGE`.)
3. **Payments** — add live Razorpay keys + webhook secret (see **Payments (Razorpay)**).
   Confirm `PAYMENTS_DEV_CHECKOUT` is unset/`False`. Register the webhook URL.
4. **HTTPS** — the app enables SSL redirect, HSTS, secure cookies, and trusts
   `X-Forwarded-Proto` automatically when `DEBUG=False`. Terminate TLS at Nginx/your LB.
5. **Static & media** — run `python manage.py collectstatic`; serve `protected_media/`
   **only** through the streaming views (never statically). Back media with durable
   storage (volume or object storage).
6. **Process model** — run Django under `gunicorn`/`uvicorn` behind Nginx; run the
   Next.js app with `npm run build && npm run start` (or host it on Vercel) and point
   `DJANGO_API_URL` at the backend.
7. **Rate limits & logs** — tune `DJANGO_THROTTLE_*`; set `DJANGO_LOG_DIR` to capture
   rotating logs (payment events are logged under the `store.payments` logger).
8. **Verify** — `python manage.py check --deploy` and `python manage.py test` before
   shipping.

---

## Troubleshooting

- **`ImproperlyConfigured: DJANGO_SECRET_KEY must be set when DEBUG is off`** → you
  have no `.env` file. Run `copy .env.example .env` (or `cp` on macOS/Linux) in the
  repo root and start the server again.
- **`Activate.ps1 cannot be loaded because running scripts is disabled`** → skip
  activation and call `.\venv\Scripts\python.exe` directly (as this README does), or
  run `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned` once.
- **`'python' is not recognized`** → install Python 3.12+ from python.org and tick
  *Add python.exe to PATH*, or use `py -3 -m venv venv`.
- **`no such table: ...`** → the database isn't set up yet. Run
  `.\venv\Scripts\python.exe manage.py migrate`.
- **"Port is already in use" / `EADDRINUSE`** → another copy is already running. Close
  it, or use another port: `manage.py runserver 8001` (and set
  `DJANGO_API_URL=http://127.0.0.1:8001` in `frontend/.env.local`), or
  `npm run dev -- -p 3001`.
- **`'next' is not recognized`** → you skipped `npm install` in `frontend/`.
- **"Could not reach the server"** in the UI → the Django backend isn't running on
  port 8000. Start it with `.\venv\Scripts\python.exe manage.py runserver`.
- **403 on read/listen/watch** → you don't own that book. Purchase it first, or sign in
  as a staff user (staff preview everything).
- **Empty catalogue** → run the seed scripts above, or add books via `/admin/`.
- **Checkout shows "Pay" but nothing happens / dev mode** → with no Razorpay keys set,
  checkout uses the no-charge developer flow (ownership is granted instantly). Add
  `RAZORPAY_KEY_ID`/`RAZORPAY_KEY_SECRET` to `.env` and restart for the real modal.
- **"Payment verification failed"** → the signature didn't match (wrong key secret, or a
  tampered callback). Confirm `RAZORPAY_KEY_SECRET` matches the key id in use.
- **Webhook 400s** → `RAZORPAY_WEBHOOK_SECRET` must equal the secret set on the Razorpay
  dashboard webhook; the body must reach Django unmodified (don't let a proxy rewrite it).
- **Trailing-slash redirect loops** → handled by `skipTrailingSlashRedirect` and the
  rewrite in `next.config.mjs`; keep API paths ending in `/`.
