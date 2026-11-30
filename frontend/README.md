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

Optional `NEXT_PUBLIC_*` variables (set in `.env.local` or on Vercel; they are
inlined at build time, so rebuild after changing them):

| Variable                    | Purpose                                                              |
| --------------------------- | -------------------------------------------------------------------- |
| `NEXT_PUBLIC_SITE_URL`      | Public origin used as `metadataBase` for OG/Twitter images. Defaults to the current Vercel URL. |
| `NEXT_PUBLIC_SUPPORT_EMAIL` | Customer support address for contact/refund links. Links are hidden when unset. |

## Pages

| Route            | Purpose                                                        |
| ---------------- | -------------------------------------------------------------- |
| `/`              | Landing                                                        |
| `/books`         | Store grid — search, sort, covers, price, ratings              |
| `/books/[id]`    | Book detail — Buy / Read / Listen + reviews                    |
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
