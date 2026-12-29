# Deploying Bookshop for free — Vercel + Render + Neon

A no-cost, no-credit-card way to put this online:

```
 Browser
    │
    ▼
 Vercel  ──(rewrites /api/* )──►  Render  ──►  Neon
 Next.js frontend                 Django API    Postgres (persistent)
 (your-app.vercel.app)            (…onrender.com)
                                     │
                                     └─ serves /media/ (covers) + streams paid files
```

| Piece | Host | Free? |
| --- | --- | --- |
| Frontend (Next.js) | **Vercel** | Yes |
| Backend (Django API) | **Render** (web service) | Yes (sleeps when idle) |
| Database (Postgres) | **Neon** | Yes (persistent) |

> The frontend only ever talks to its own Vercel origin; `next.config.mjs` rewrites `/api/*`
> to the Render backend, so there's **no CORS to configure**. The repo was just made
> production-ready (gunicorn, WhiteNoise for static, `/media/` serving, `DATABASE_URL` support).

---

## 0. Prerequisite — push to GitHub

Vercel and Render both deploy *from a Git repo*, so the new deploy files must be committed first.

```bash
git add -A
git commit -m "Add production deploy config (Render + Vercel + Neon)"
git push        # to a GitHub repo you own
```

---

## 1. Database — Neon (2 min)

1. Sign up at **neon.tech** → **Create project** (pick a region near you).
2. On the dashboard, copy the **connection string** (the *Pooled* one), e.g.
   `postgresql://user:pass@ep-xxx-pooler.region.aws.neon.tech/neondb?sslmode=require`
3. Keep it — it becomes `DATABASE_URL` on Render.

> Supabase works too (its "Connection string → URI"). Any Postgres URL is fine.

---

## 2. Backend — Render (5 min)

**Easiest: the Blueprint.** The repo ships a [`render.yaml`](render.yaml).

1. **render.com** → **New → Blueprint** → connect your GitHub repo → Apply.
   It creates a free web service that runs [`build.sh`](build.sh) (install → collectstatic →
   migrate → **import the demo catalogue** → create admin) and starts gunicorn.
2. It will ask you to fill the secret env vars (below). Set them, deploy, and note your URL —
   something like `https://bookshop-api.onrender.com`.

**Environment variables** (Render → your service → *Environment*):

| Key | Value |
| --- | --- |
| `DJANGO_DEBUG` | `False` |
| `DJANGO_SECRET_KEY` | *(Blueprint auto-generates one; else paste a long random string)* |
| `DATABASE_URL` | *your Neon URL from step 1* |
| `DJANGO_ALLOWED_HOSTS` | `.onrender.com,your-app.vercel.app` |
| `DJANGO_CSRF_TRUSTED_ORIGINS` | `https://your-api.onrender.com,https://your-app.vercel.app` |
| `DJANGO_MEDIA_URL` | `https://your-api.onrender.com/media/` |
| `DJANGO_SUPERUSER_PASSWORD` | *a password for the `admin` user* |
| `DJANGO_NUM_PROXIES` | `1` — Render is one trusted proxy, so the IP rate limits read the real client address from `X-Forwarded-For` (unset = DRF default; login is also throttled per username, so brute force is covered either way) |
| `DJANGO_THROTTLE_AUTH_USER` | *(optional)* login attempts allowed per username, default `10/min` |
| `DJANGO_BREVO_API_KEY` | **Required for signup.** Brevo API key (`xkeysib-…`, Brevo → *SMTP & API* → *API keys*). Render's free plan blocks outbound SMTP, so mail goes over Brevo's HTTPS API instead. |
| `DJANGO_DEFAULT_FROM_EMAIL` | The From address. It must be a sender verified in Brevo (*Senders, Domains & Dedicated IPs* → *Senders*). |

Also on the service (all optional unless noted):

| Key | Value |
| --- | --- |
| `IMPORT_CATALOGUE` | `1` (default) imports [`demo_catalogue/`](demo_catalogue) on every deploy: the same books, covers, PDFs, audio, video, quizzes, collections, publishers and `@example.com` demo accounts as your local database, and unpublishes the old placeholder books. Set **`0`** once you manage the catalogue on the live site, or each deploy resets the imported books. To refresh the bundle from local: `python manage.py export_catalogue`, then commit `demo_catalogue/`. |
| `DEMO_USER_PASSWORD` | *(optional)* sign-in password for every imported demo account (`demo_reader`, `demo_codeleaf`, …). Unset = the accounts exist but nobody can sign in as them. Staff and real accounts are never exported. |
| `SEED_DEMO` | Only used when `IMPORT_CATALOGUE=0`: `1` seeds the old *placeholder* catalogue (generated covers, 30-second audio). Leave at `0`. |
| `SENTRY_DSN` | Enables Sentry error reporting (no PII, no tracing). Blank = off. |
| `DJANGO_ADMIN_PATH` | Serve the admin somewhere other than `/admin/`, e.g. `ops-9f3k/`. Obscurity only — 2FA is out of scope. |
| `DJANGO_THROTTLE_MEDIA_TICKET` / `DJANGO_THROTTLE_MEDIA_STREAM` | Per-user limits for opening and streaming books (`60/min`, `300/min`). |
| `AWS_*` | Object storage — see "Object storage" below. |

The Blueprint's health check is `GET /healthz/` (no auth/DB/throttle). `GET /healthz/?db=1`
also runs `SELECT 1` and returns 503 if the database is unreachable — handy for an uptime monitor.
With `DEBUG` off, startup logs WARNINGs for missing SMTP credentials, Razorpay keys,
`DJANGO_REDIS_URL` and media left on local disk.

> **Order tip:** `.onrender.com` in `ALLOWED_HOSTS` lets the service boot before you know the
> exact URL. Come back and fill `DJANGO_MEDIA_URL` and the Vercel host once you have them
> (each change triggers a quick redeploy).

**Manual setup instead of the Blueprint?** New → Web Service → your repo →
Build Command `bash build.sh` · Start Command
`gunicorn bookshop.wsgi --bind 0.0.0.0:$PORT --workers 2 --worker-class gthread --threads 8 --timeout 120`
(2 processes × 8 threads, so slow PDF/audio streams don't starve the API) · Health Check Path
`/healthz/` → add the env vars above.

---

## 3. Frontend — Vercel (3 min)

1. **vercel.com** → **Add New → Project** → import the same repo.
2. **Root Directory: `frontend`** (important — the Next.js app is in that folder). Framework
   auto-detects as Next.js.
3. Add the environment variables:

   | Key | Value |
   | --- | --- |
   | `DJANGO_API_URL` | `https://your-api.onrender.com` |
   | `NEXT_PUBLIC_SITE_URL` | `https://your-app.vercel.app` — the canonical site URL, used for OpenGraph/Twitter preview images (fill it in once you know the URL, then Redeploy) |
   | `NEXT_PUBLIC_SUPPORT_EMAIL` | the address shown on the Contact page, e.g. `support@example.com` |

4. **Deploy.** Note your URL, e.g. `https://your-app.vercel.app`.

> The `/api/*` → backend rewrite is baked at **build time**, so if you ever change
> `DJANGO_API_URL`, hit **Redeploy**.

---

## 4. Wire them together

Go back to **Render** and make sure these reference your real URLs, then let it redeploy:

- `DJANGO_MEDIA_URL = https://your-api.onrender.com/media/`
- `DJANGO_ALLOWED_HOSTS = .onrender.com,your-app.vercel.app`
- `DJANGO_CSRF_TRUSTED_ORIGINS = https://your-api.onrender.com,https://your-app.vercel.app`

That's it — open `https://your-app.vercel.app`. 🎉

---

## 5. Logging in

- **Store / in-app admin:** register on the site, or sign in as **`admin`** with the
  `DJANGO_SUPERUSER_PASSWORD` you set. The ⚙ Admin link appears for staff users.
- **Django admin:** `https://your-api.onrender.com/admin/` (same credentials), or
  `/<DJANGO_ADMIN_PATH>/` if you set that variable.

---

## 6. Payments (optional)

With **no Razorpay keys** a production deploy (`DJANGO_DEBUG=False`) refuses payments:
checkout shows "Online payments are unavailable right now". It never falls back to
granting books for free. (The no-charge *developer checkout* only switches on locally with
`DJANGO_DEBUG=True`, or if you set `PAYMENTS_DEV_CHECKOUT=True` yourself — don't, on a
public site.) To take **real** payments:

1. Set `RAZORPAY_KEY_ID` + `RAZORPAY_KEY_SECRET` (test keys `rzp_test_*` are fine) on
   Render. `PAYMENTS_DEV_CHECKOUT=False` is already set in `render.yaml`.
2. In the Razorpay dashboard add a webhook to
   `https://your-api.onrender.com/api/payments/webhook/razorpay/` and set
   `RAZORPAY_WEBHOOK_SECRET` to match.

---

## 7. Object storage (durable uploads) — optional

Render's free disk is wiped on every deploy and whenever the free instance sleeps. To keep
covers, PDFs, audio and video, point the app at any S3-compatible bucket (AWS S3, Cloudflare R2,
…). With `AWS_STORAGE_BUCKET_NAME` unset, files stay on local disk, with one exception below.

**Covers without a bucket.** When `DEBUG` is off and no bucket is set, public images (covers,
thumbnails, collection images, publisher logos) are also saved in the database
(`store.StoredMediaFile`) and written back to disk whenever the disk copy is missing, so they
survive deploys and restarts with no extra service. Set `DJANGO_MEDIA_IN_DB=False` to turn this
off. To copy files that are already on disk into the database, run
`python manage.py media_to_db` once. Images take database space (Neon's free tier is 0.5 GB), and
PDFs, audio and video still need a bucket to be durable.

| Key | Meaning |
| --- | --- |
| `AWS_STORAGE_BUCKET_NAME` | **Turns the feature on.** Public bucket for covers/thumbnails/logos. |
| `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY` | Credentials with read/write on the bucket(s). |
| `AWS_S3_ENDPOINT_URL` | R2 / other providers: `https://<account>.r2.cloudflarestorage.com`. Blank for AWS. |
| `AWS_S3_REGION_NAME` | e.g. `ap-south-1` (R2: `auto`). |
| `AWS_S3_CUSTOM_DOMAIN` | Public domain that serves the covers (CDN, or R2 "public bucket" domain), no scheme. |
| `AWS_PROTECTED_BUCKET_NAME` | Optional second, **private** bucket for paid files. Blank = same bucket, `protected/` prefix. |
| `AWS_PROTECTED_DEFAULT_ACL` | `private` (default). Set empty on R2, which has no object ACLs. |

How it works: covers are public objects. PDFs/audio/video are uploaded as **private** objects; when a
reader opens one, the API runs the normal ownership/ticket checks and answers `302` to a **300-second
presigned URL** (`Cache-Control: private, no-store`), so the bucket serves the bytes and Range
requests. Keep the protected prefix/bucket private — never add it to a public-read policy; make only
the covers (`covers/`, `collections/`, `publishers/`) public.

**CORS on the bucket is required**, because the browser fetches the presigned URL cross-origin
(PDF.js, `<audio>`, `<video>`):

```json
[{
  "AllowedOrigins": ["https://your-app.vercel.app"],
  "AllowedMethods": ["GET", "HEAD"],
  "AllowedHeaders": ["Range", "If-None-Match", "If-Modified-Since"],
  "ExposeHeaders": ["Content-Range", "Content-Length", "Accept-Ranges", "ETag"],
  "MaxAgeSeconds": 3600
}]
```

New uploads (and their thumbnails) go straight to the bucket. Files already on local disk are not
migrated automatically — re-upload them or copy them into the bucket under the same names, then run
`python manage.py backfill_cover_thumbs --all` if thumbnails are missing.

---

## Offline reading support

`GET /api/library/offline-manifest/` (signed in) returns the books the reader can keep offline, with
each file's size, a `version` that changes when the file changes, and its API path. Protected files
answer `If-None-Match` / `If-Modified-Since` with `304`, so a client can revalidate a downloaded copy
cheaply. Streaming and ticket endpoints have per-user throttles (`media_stream`, `media_ticket`), and
every ticket issued writes a `media_ticket user_id=… book_id=… kind=…` INFO line on the `store.media`
logger — the countable record of opens/downloads.

---

## Known limitations of the free tier

- **Cold starts:** the Render free service sleeps after ~15 min idle; the first request then
  takes ~30–60s to wake. (Fine for a demo; a paid instance or a keep-alive ping avoids it.)
- **Ephemeral media:** PDFs, audio and video uploaded through the admin live on a disk that
  resets on every deploy and restart. Covers and other public images are kept in the database
  and survive (section 7); the **database** (users, purchases, payments) is persistent on Neon.
  For durable book files, turn on object storage (S3 / Cloudflare R2) — see section 7.
- **Streaming through the proxy:** small demo PDFs/audio are fine; heavy audio/video is better
  served directly from the backend or a CDN.
- This is a **demo-grade** deployment. The audit's Report 03 has the production-scale path
  (object storage + signed URLs + Redis + workers + read replica).

---

## Alternatives

- **Database:** Supabase (free Postgres).
- **Backend:** Fly.io (persistent volumes — needs a card) or Railway (trial credit). Both read
  the same `Procfile` / env vars this repo now ships.

## Redeploying

Push to GitHub → **Render and Vercel auto-deploy** the affected side.

## Keeping the free backend awake (optional)

Render's free web service sleeps after ~15 minutes without traffic and takes 30-60 s
to start again. The site copes (reads keep retrying for up to 90 s and a "Waking up
the server" notice is shown), but visitors still wait. To avoid the wait, the
`keep-warm` GitHub Action (`.github/workflows/keep-warm.yml`) pings `/healthz/` every
10 minutes. Turn it on by adding a repository **variable** (Settings -> Secrets and
variables -> Actions -> Variables): `KEEP_WARM_URL = https://<your-api>.onrender.com/healthz/`.
One always-on free service uses ~744 of Render's 750 free instance hours a month.
