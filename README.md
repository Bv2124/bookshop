# Bookshop — read, listen & watch books online

A full-stack digital bookstore. Users browse a catalogue, "buy" a book (simulated
checkout), and then **read** the PDF, **listen** to the audiobook, or **watch** the
video edition in the browser — with reading progress, bookmarks, highlights, and
reviews. Paid content is never publicly reachable: PDFs, audio, and video are
streamed only to users who own the book, through ownership-checked endpoints with
HTTP Range support (so audio/video can seek and resume).

- **Backend** — Django 6 + Django REST Framework, token authentication, SQLite by
  default (PostgreSQL optional).
- **Frontend** — Next.js 16 (App Router) + React 19 + Tailwind CSS 4, with
  `react-pdf` for in-browser reading.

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
│   ├── models.py         #   Author, Book, Purchase, ReadingProgress,
│   │                     #   Bookmark, Annotation, Review
│   ├── views.py          #   Auth, catalogue, commerce, protected streaming
│   ├── serializers.py    #   DRF serializers (paid file URLs deliberately hidden)
│   ├── urls.py           #   DRF router + auth/library routes
│   └── admin.py          #   Admin with media-upload fieldsets
├── frontend/             # Next.js app (App Router)
│   ├── app/              #   pages: /, /books, /books/[id], /library,
│   │                     #   /read/[id], /listen/[id], /watch/[id], /login, /register
│   ├── components/       #   Navbar, PdfReader, AudioPlayer, VideoPlayer, etc.
│   ├── lib/              #   api.ts (fetch wrapper), auth.tsx, types.ts
│   └── next.config.mjs   #   /api/* → Django proxy rewrite
├── media/                # Public cover images (gitignored)
├── protected_media/      # Private PDFs / audio / video (gitignored)
├── requirements.txt      # Django, DRF, Pillow
├── manage.py
├── seed_demo.py          # Seed demo books + covers + reviews
├── seed_videos.py        # Seed sample video books (external CDN URLs)
├── make_demo_media.py    # Generate placeholder PDF/audio media
├── fix_video_urls.py     # One-off maintenance helper
└── bookshop.postman_collection.json   # Importable API requests
```

---

## Prerequisites

- **Python 3.12+** (Django 6 requires it)
- **Node.js 18.18+** (Next.js 16 requirement; Node 20 LTS recommended)
- No external database needed for local dev — SQLite is the default.

---

## Setup & run

You need **two terminals**: one for the Django API, one for the Next.js frontend.

### 1. Backend (Django) — port 8000

```powershell
# From the repo root: d:\Sources\bookshop

# Create & activate a virtualenv (PowerShell)
python -m venv venv
.\venv\Scripts\Activate.ps1

# Install dependencies
pip install -r requirements.txt

# Configure environment (optional for dev — sane defaults are built in)
copy .env.example .env        # then edit if you want Postgres / a real secret key

# Apply database migrations
python manage.py migrate

# Create an admin user (lets you upload books at /admin/ and preview any title)
python manage.py createsuperuser

# (Optional) Seed demo data so the catalogue isn't empty
python manage.py shell -c "exec(open('seed_demo.py').read())"
python manage.py shell -c "exec(open('seed_videos.py').read())"

# Run the API
python manage.py runserver        # http://127.0.0.1:8000
```

> Bash/macOS/Linux equivalent: `source venv/bin/activate` and `cp .env.example .env`.

### 2. Frontend (Next.js) — port 3000

```powershell
cd frontend

# Install dependencies
npm install

# (Optional) point the proxy at a non-default backend
copy .env.local.example .env.local    # DJANGO_API_URL=http://127.0.0.1:8000

# Run the dev server
npm run dev        # http://localhost:3000
```

Open **http://localhost:3000**, register an account, and start browsing.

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
| Run Django API | `python manage.py runserver` |
| Run backend tests | `python manage.py test` |
| Install frontend deps | `cd frontend && npm install` |
| Run frontend (dev) | `cd frontend && npm run dev` |
| Build / start frontend | `cd frontend && npm run build && npm run start` |

---

## API overview

All endpoints are under `/api/`. Authentication is **token-based**: send
`Authorization: Token <key>` (the frontend stores the token in `localStorage`).
HTML media elements and the PDF worker can't send that header, so streaming endpoints
also accept a `?token=<key>` query parameter.

| Method | Endpoint | Purpose |
| --- | --- | --- |
| `POST` | `/api/auth/register/` | Create account → `{ token, user }` |
| `POST` | `/api/auth/login/` | Log in → `{ token, user }` |
| `GET`  | `/api/auth/me/` | Current user |
| `POST` | `/api/auth/logout/` | Invalidate the token |
| `GET`  | `/api/books/` | Catalogue (search, ordering, paginated 20/page) |
| `GET`  | `/api/books/{id}/` | Book detail + reviews |
| `POST` | `/api/books/{id}/purchase/` | Simulated purchase → grants ownership |
| `GET/PUT` | `/api/books/{id}/progress/` | Read/save reading position (owners only) |
| `GET`  | `/api/books/{id}/file/` | Stream the PDF (owners only) |
| `GET`  | `/api/books/{id}/audio/` | Stream the audiobook (owners only, Range) |
| `GET`  | `/api/books/{id}/video/` | Stream/redirect the video (owners only) |
| `GET`  | `/api/library/` | Owned books + progress (incl. books from bought collections) |
| `GET`  | `/api/collections/` | Browse collections (public, paginated) |
| `GET`  | `/api/collections/{slug}/` | Collection detail + its ordered books |
| `GET`  | `/api/collections/featured/` | Featured collections for the home brochure |
| `POST` | `/api/collections/{slug}/purchase/` | Buy the whole collection (grants all books) |
| `GET`  | `/api/authors/` | Authors (+ their books) |
| `*`    | `/api/bookmarks/`, `/api/annotations/`, `/api/reviews/` | Per-user reading aids (filter with `?book=<id>`) |

**Admin (staff only):**

| Method | Endpoint | Purpose |
| --- | --- | --- |
| `GET`  | `/api/admin/stats/` | Dashboard counts + recent purchases |
| `POST` | `/api/books/` | Create a book (multipart: cover/PDF/audio/video, or `author_name`) |
| `PATCH`/`DELETE` | `/api/books/{id}/` | Edit / delete a book |
| `POST` | `/api/books/bulk/` | Create many books from metadata rows |
| `GET`  | `/api/admin/youtube-info/?url=` | Preview a YouTube link (title, channel, thumb) |
| `POST` | `/api/admin/import-youtube/` | Import video book(s) from YouTube link(s) |
| `*`    | `/api/admin/users/` | List/search/update/delete users |

Import [bookshop.postman_collection.json](bookshop.postman_collection.json) into Postman
to try these interactively.

### Access-control model

- **Catalogue** is public-readable; only **staff** can create/update/delete books and
  authors (`IsAdminOrReadOnly`).
- **Paid media** (PDF/audio/video) is streamed only to users with a `Purchase`. Staff
  implicitly own everything so admins can preview.
- **Reading aids** (bookmarks, annotations, reviews) are scoped to the requesting user,
  and you can only create them for — or review — a book you own.
- Paid file URLs are **never serialized**; reading happens only through the streaming
  endpoints.

---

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
- **ReadingProgress** — per-user, per-book position: last page, audio/video position,
  percent complete.
- **Bookmark** / **Annotation** — per-page bookmarks and highlights/notes.
- **Review** — 1–5 star rating + comment, one per user per book.

---

## Configuration (`.env`)

Copy `.env.example` → `.env`. Defaults are dev-friendly; for production you **must**
set a real `DJANGO_SECRET_KEY` and turn `DJANGO_DEBUG=False`.

| Variable | Default | Notes |
| --- | --- | --- |
| `DJANGO_SECRET_KEY` | dev throwaway (DEBUG only) | Required when `DEBUG=False` |
| `DJANGO_DEBUG` | `True` | `False` in production |
| `DJANGO_ALLOWED_HOSTS` | localhost (DEBUG) | Comma-separated; required in prod |
| `DJANGO_CSRF_TRUSTED_ORIGINS` | — | e.g. `https://example.com` |
| `DJANGO_DB_ENGINE` | `sqlite` | Set to `postgresql` to use the `DJANGO_DB_*` vars |
| `DJANGO_DB_NAME/USER/PASSWORD/HOST/PORT` | — | PostgreSQL connection |
| `DJANGO_SECURE_SSL_REDIRECT`, `DJANGO_HSTS_SECONDS` | on | HTTPS hardening (prod only) |

Frontend: `frontend/.env.local` → `DJANGO_API_URL` (where `/api/*` is proxied).

---

## Overall plan & status

### Where the project is now (implemented)

- ✅ Token auth: register / login / logout / me.
- ✅ Catalogue with search, ordering, and pagination; admin-managed via Django admin.
- ✅ Simulated purchase flow granting per-user ownership.
- ✅ In-browser **PDF reader**, **audio player**, and **video player**.
- ✅ Reading progress, bookmarks, highlights/annotations, and reviews.
- ✅ Secure protected-media streaming with HTTP Range support and token-in-query access.
- ✅ **In-app admin console** — dashboard, book CRUD with media uploads, bulk add,
  YouTube import (embedded player), and user management (all staff-gated).
- ✅ **Collections** — curated bundles (e.g. "1 Year MBA"), openly browsable; buy the
  whole bundle to unlock all its books or buy individually; optional free/open
  collections; admin CRUD with an ordered book picker; auto-rotating home-screen
  **brochure carousel** (image / video / audio) advertising featured collections.
- ✅ Production hardening toggles (HTTPS redirect, HSTS, secure cookies) gated on `DEBUG`.
- ✅ Seed scripts and a Postman collection for quick exploration.

### Suggested roadmap (not yet built)

1. **Real payments** — replace the simulated purchase with Stripe (checkout + webhooks),
   recording real transactions instead of instantly granting ownership.
2. **Automated tests** — `store/tests.py` is currently a stub; add API tests for
   auth, ownership checks, and streaming, plus frontend component/e2e tests.
3. **Production media** — move protected files to object storage (S3/GCS) with signed
   URLs, and serve via a CDN instead of streaming through Django.
4. **Search & discovery** — categories/tags, "continue reading" and recommendations on
   the home page, full-text search.
5. **Account features** — email verification, password reset, profile, purchase history.
6. **Deployment** — containerize (Docker), switch to PostgreSQL, run Django under
   gunicorn/uvicorn behind Nginx, and deploy the Next.js app (e.g. Vercel or Node host).
7. **CI/CD** — lint + test + build pipeline on every push.
8. **Offline/EPUB** — EPUB support and downloadable-for-offline reading.

---

## Troubleshooting

- **"Could not reach the server"** in the UI → the Django backend isn't running on
  port 8000. Start it with `python manage.py runserver`.
- **403 on read/listen/watch** → you don't own that book. Purchase it first, or sign in
  as a staff user (staff preview everything).
- **Empty catalogue** → run the seed scripts above, or add books via `/admin/`.
- **Trailing-slash redirect loops** → handled by `skipTrailingSlashRedirect` and the
  rewrite in `next.config.mjs`; keep API paths ending in `/`.
