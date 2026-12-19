# Bookshop Frontend

A [Next.js 16](https://nextjs.org) (App Router, TypeScript, Tailwind CSS v4)
storefront + e-reader for the Django REST Framework backend in the parent
directory. Users register, **buy** books, then **read** the PDF and **listen**
to the audiobook in the browser — with progress, bookmarks, highlights, and
reviews saved to their account.

## How it talks to the backend

The browser only ever talks to the Next.js origin. Every `/api/*` request is
**proxied to Django** by a rewrite in [`next.config.mjs`](./next.config.mjs),
so there is **no CORS configuration** in development.

```
Browser ──/api/…──▶ Next.js (:3000) ──proxy──▶ Django (:8000) /api/…
```

Auth uses a **DRF token** kept in `localStorage`; the API client attaches it as
`Authorization: Token …`. Protected files (PDF/audio) are fetched with the token
as a `?token=` query param, because `<audio>` and the PDF worker can't send headers.

## Run it (two terminals)

**Terminal 1 — Django backend** (from the repo root):

```powershell
python manage.py runserver
```

**Terminal 2 — frontend** (from this `frontend/` directory):

```powershell
npm install      # first time only
npm run dev
```

Open <http://localhost:3000>.

## Scripts

| Command         | Description                       |
| --------------- | --------------------------------- |
| `npm run dev`   | Dev server (Turbopack)            |
| `npm run build` | Production build + typecheck      |
| `npm run start` | Serve the production build        |
| `npm run lint`  | ESLint (flat config)              |
| `npm test`      | Vitest unit tests for `lib/`      |

Tests live in `lib/__tests__/` and run in Vitest's `node` environment (browser
globals such as `window`/`localStorage` are stubbed per test — no jsdom).

## Environment

Set these in `.env.local` (or on the host). `NEXT_PUBLIC_*` values are inlined at
build time, so rebuild after changing them; the others are read at runtime on the server.

| Variable                    | Purpose                                                              |
| --------------------------- | -------------------------------------------------------------------- |
| `DJANGO_API_URL`            | Where Django lives for the `/api/*` proxy rewrite (default `http://127.0.0.1:8000`). |
| `API_INTERNAL_URL`          | Server-only: origin the Next server uses to fetch public API data for SEO (metadata, JSON-LD, sitemap). Falls back to `DJANGO_API_URL`, then `NEXT_PUBLIC_API_URL`, then `http://127.0.0.1:8000`. Use a private network address in production. |
| `NEXT_PUBLIC_API_URL`       | Optional public API origin; widens the production Content-Security-Policy (`connect-src`/`img-src`/`media-src`) and is the last fallback for server fetches. |
| `NEXT_PUBLIC_SITE_URL`      | Public origin of the storefront: `metadataBase`, canonical/OG URLs, JSON-LD, `sitemap.xml` and `robots.txt`. Set it on a domain move. |
| `NEXT_PUBLIC_MEDIA_ORIGIN`  | Optional origin (CDN or the API host) that serves book files, so audio/video/PDF bytes skip the Next.js proxy. Must allow this site via CORS (offline downloads use `fetch`). Added to the CSP and preconnected. |
| `NEXT_PUBLIC_SUPPORT_EMAIL` | Customer support address for contact/refund links. Links are hidden when unset. |

## SEO

Public pages are rendered on the server so crawlers and link previews see real HTML:

- `/books/[id]`, `/collections/[slug]`, `/publishers/[slug]` are server components that
  fetch the public record (`lib/server/api.ts`, revalidated every 60 s), export
  `generateMetadata` (title, description, canonical, OpenGraph/Twitter) and embed
  JSON-LD (`Book`/`Product` with an INR offer and rating; `ItemList` for collections).
  They hydrate an interactive client island with the server copy as initial data;
  anything personal (ownership, wishlist) loads client-side with the token. An unknown
  id/slug gives the 404 page; if the API is down the page still renders and retries in the browser.
- `app/sitemap.ts` builds `/sitemap.xml` from `GET /api/sitemap-data/` (cached 1 h; static
  pages only while the API is unreachable). `app/robots.ts` serves `/robots.txt`, blocks
  private areas (`/admin`, `/publisher`, `/library`, `/checkout`, `/account`, `/orders`,
  `/read`, `/listen`, `/watch`, `/offline`, `/wishlist`) and links the sitemap.
- `/certificates/<code>` is a public, printable certificate of completion that anyone can use
  to verify a quiz pass.

## Google sign-in

The "Continue with Google" button on `/login` and `/register` appears only when
`GET /api/auth/config/` returns a `google_client_id`. That is driven by the backend
`GOOGLE_CLIENT_ID` setting; unset it and the button never renders. The production CSP allows
`accounts.google.com` (script, frame, connect).

## Emails

Marketing emails link to `/api/unsubscribe/?token=…`, a page served by the Django backend
itself. There is nothing to build in the frontend; users can also toggle email updates on `/account`.

## Pages

| Route            | Purpose                                                        |
| ---------------- | -------------------------------------------------------------- |
| `/`              | Landing                                                        |
| `/books`         | Store grid — search, category/format/price filters, sort (all in the URL) |
| `/books/[id]`    | Book detail — Buy / Read / Listen, free sample, wishlist + reviews |
| `/wishlist`      | **Protected** saved books                                      |
| `/certificates/[code]` | Public, printable certificate of completion              |
| `/login`, `/register` | Auth                                                      |
| `/library`       | **Protected** dashboard — owned books + progress bars          |
| `/read/[id]`     | **Protected** PDF reader (resume, bookmarks, highlights, themes, zoom, scroll/single, fullscreen, keyboard ←/→) |
| `/listen/[id]`   | **Protected** audiobook player (resume, seek, speed)           |

## Key files

```
lib/
├── api.ts        # typed fetch client, token storage, mediaUrl() helper
├── auth.tsx      # AuthProvider + useAuth() (token in localStorage)
├── storage.ts    # safeStorage — localStorage that never throws
├── navigation.ts # safeNext() — only same-origin ?next= redirects
├── site.ts       # SITE_URL / SUPPORT_EMAIL from env
└── types.ts      # Book, User, Progress, Bookmark, Annotation, Review …
components/
├── PdfReader.tsx     # react-pdf reader (loaded client-only via dynamic ssr:false)
├── AudioPlayer.tsx   # native <audio> with range streaming + resume
├── BuyButton.tsx, ReviewSection.tsx, ProtectedRoute.tsx, …
```

## Notes

- The PDF reader and audio player are loaded with `dynamic(…, { ssr: false })`
  because pdf.js / `<audio>` need the browser DOM.
- Admin uploads (PDF, audiobook, cover, price, publish) happen in **Django admin**
  at <http://127.0.0.1:8000/admin/>, not in this UI.
