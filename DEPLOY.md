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
   migrate → **seed a demo catalogue** → create admin) and starts gunicorn.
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

> **Order tip:** `.onrender.com` in `ALLOWED_HOSTS` lets the service boot before you know the
> exact URL. Come back and fill `DJANGO_MEDIA_URL` and the Vercel host once you have them
> (each change triggers a quick redeploy).

**Manual setup instead of the Blueprint?** New → Web Service → your repo →
Build Command `bash build.sh` · Start Command
`gunicorn bookshop.wsgi --bind 0.0.0.0:$PORT --workers 2 --timeout 120` → add the env vars above.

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
- **Django admin:** `https://your-api.onrender.com/admin/` (same credentials).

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

## Known limitations of the free tier

- **Cold starts:** the Render free service sleeps after ~15 min idle; the first request then
  takes ~30–60s to wake. (Fine for a demo; a paid instance or a keep-alive ping avoids it.)
- **Ephemeral media:** files uploaded through the admin **after** deploy live on a disk that
  resets on the next deploy. The demo catalogue is safe because `build.sh` regenerates it every
  deploy; the **database** (users, purchases, payments) is persistent on Neon. For durable
  uploads, move media to object storage (S3/Cloudinary) — see the architecture report in the
  audit dossier.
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
