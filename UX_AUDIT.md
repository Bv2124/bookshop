# Vaasi UX audit — 20 UX laws

Read-only audit of the frontend code (`frontend/`) — Dec 2026.
Covers four areas: **Home and global chrome**, **Browse and book detail**, **Checkout, account and players**, **Admin and publisher studio**.

Impact: **[H]** high · **[M]** medium · **[L]** low. Paths are relative to `frontend/` unless they start with `store/`.
Findings marked ✔ were checked again in the code after the review.

---

## Live-site visual check (vaasi.vercel.app, 27 Dec 2026)

Captured with Playwright (Chromium) at desktop 1440×900 and iPhone 13 (390×664), signed out.
Pages: first visit, home, /books, a book page (/books/2), /collections, /publishers, /login, /register, 404.
Signed-in pages (checkout, library, readers, admin) were **not** captured.

### New problems seen only on the live site
| Impact | Finding | Evidence / fix |
|---|---|---|
| **H** | **The sticky header doesn't stick, on any page, desktop or mobile.** After scrolling 2,500 px the header sits at top = −2,500 px. Cause: `html, body { overflow-x: hidden }` breaks `position: sticky` | `app/globals.css:784-788` → use `overflow-x: clip` (same effect, keeps sticky working). Jakob, Fitts |
| **H** | **"Lorem ipsum" is shown to visitors** in the home page "Read it in your browser" live demo | FormatShowcase Read tab → use a real sample page |
| **H** | **Demo/test content in the catalogue**: "QA Streaming Book" (Bookshop Studio), Google sample clips ("For Bigger Meltdowns", "For Bigger Joyrides"), Big Buck Bunny, Elephant Dream inside "Be Positive"; descriptions are template text ("Atomic Habits - a standout pick…"); Atomic Habits is "PDF · 8 pages, Audiobook · 1 min" | Aesthetic-usability, trust. Hide test items (unpublish) or tag them as demos |
| **H** | **Every cover is the generated letter placeholder**, so all shelves look the same and nothing stands out. Real covers (`store/real_covers/book-*.webp`) exist locally but aren't committed or deployed | Similarity, Von Restorff → deploy the real covers |
| **H** | **The same few books repeat across 7 home shelves** (Dune appears 5×, QA Streaming Book 5×; the catalogue has only 24 books). Top rated has 2 books and New arrivals 4, leaving large empty gaps on desktop | Occam, Hick → hide a shelf when it has fewer than ~5 unique books; cut the home page to 3–4 shelves |
| **M** | **The Peek pill covers the author name** on covers ("K HERBERT", "…ES CLEAR") | `components/sample/CardPeek.tsx` → move it to the top corner or the card footer |
| **M** | **Collection cards crop the cover titles** ("lephant Dream", "or Bigge Blazes", "Educatec") | `CollectionCard` fanned covers → smaller title font or no title text on the mini-covers |
| **M** | **/publishers is in the top nav but shows "No publishers yet."** | Occam, Hick → hide the nav item until there's at least one publisher |
| **M** | **No Log in / Sign up in the mobile header** (only menu, logo and theme). Signing up on mobile depends on the drawer or the sticky bar | Jakob → show a compact "Sign up" button in the mobile header |
| **M** | **Mobile book page: the first screen is only "Back to store" plus a giant cover.** Measured: Buy sits at y = 1,050 px on a 664 px screen and is **36 px tall** (desktop: 95×36 px) | Confirms Top-15 #3 |
| **M** | **Prices aren't formatted consistently**: "₹16.5", "₹11.25", "₹4.99" | Always show 2 decimals ("₹16.50"), or whole rupees |
| **M** | **Tap targets measured on mobile**: 63 of 151 controls on home, 29 of 70 on /books and 22 of 34 on the book page are under 44 px. Examples: theme buttons 28×28, menu and theme 36×36, Log in and Sign up 38 px tall, "Back to store" 20 px tall | Fitts |
| **L** | **Mobile header plus ticker = 98 px** (15% of the screen) on pages with the ticker | Visual hierarchy |
| **L** | **The ticker shows on home and /publishers but not on /books or book pages**, so it is inconsistent | Similarity |
| **L** | **The footer's "Made with ♥ by Bv2124"** reads like a personal project; legal links are tiny | Aesthetic, Jakob |

### Confirmed visually (already in the code review)
- **First visit**: the screen shows only the logo drawing itself. At 0.8 s and at 2.5 s there is still no content. → Top-15 #1
- **The hero has 4 CTAs**, and the gradient quiz button dominates both desktop and mobile. On mobile the H1 and paragraph fill the whole first screen. → #2
- **The red "NEW UPDATES" crawl** clashes with the violet brand.
- **Store**: "Sort: Title (A→Z)" puts "Big Buck Bunny" (a test video) in the 2nd slot. Unrated books show 5 grey stars. Emoji format icons.
- **Book page**: the price appears twice (₹16.5, then "Buy · ₹16.5"); format info appears twice (badges and "What you get"). Buy, sample and wishlist look alike. The page ends at Reviews with nothing below it (no related books).
- **Login asks for "Username"** only.
- **The footer has legal links only.**
- ✓ Login, register and 404 pages look clean and on-brand. The register page shows password rules up front.
- Note: the store currently shows only the Format and Price chip rows (the live data has no categories), so the "wall of category chips" concern is for later.

---

## Top 15 (do these first)

> **#0 (new, one-line fix):** the sticky header is broken site-wide; change `overflow-x: hidden` to `clip` (`app/globals.css:787`). Also remove the Lorem ipsum, the demo items and the placeholder covers from the live site.


| # | Fix | Laws | Where |
|---|-----|------|-------|
| 1 | ✔ Remove or shorten the **3.45 s first-visit splash** (allow ≤800 ms, dismiss on tap) | Doherty, Peak-end | `components/SplashScreen.tsx:30-31` |
| 2 | **Hero: one primary CTA**, not 4. ✔ The gradient "secondary" quiz button currently outshines the real primary | Hick, Visual hierarchy, Von Restorff | `components/home/HomeClient.tsx:207-253` |
| 3 | **Book page buy box**: a bigger, accent-coloured Buy button, a sticky price + Buy bar on mobile, and the description clamped to 4–5 lines | Fitts, Hierarchy, Von Restorff | `app/books/[id]/BookDetail.tsx:160-269`, `components/ui.tsx:9` |
| 4 | ✔ **Login: accept email or username, case-insensitively**, and add `autoCapitalize="none"`. Today mobile keyboards type "Alice" and the login fails | Jakob, Postel, Recognition | `app/login/page.tsx:116-128`, `store/views.py:463-490` |
| 5 | **Search in the navbar** (it only exists on /books and a few list pages), plus "See all →" on the shelves | Jakob, Recognition | `components/Navbar.tsx`, `components/BookShelf.tsx:31` |
| 6 | ✔ **Keep the shopper's place**: "← Back to store" drops filters and page; pagination doesn't scroll to the top | Jakob, Recognition, Feedback | `BookDetail.tsx:150`, `app/books/StoreClient.tsx:76-83` |
| 7 | **Cut the motion and noise**: CursorGlitter, the always-on ticker, auto-rotating carousels and ping rings. ✔ The ticker deliberately ignores reduced motion, which fails WCAG 2.2.2 | Occam, Von Restorff | `app/layout.tsx:81`, `components/NewsTicker.tsx:10-13`, `app/globals.css:84-93` |
| 8 | **Shorten the home page** from about 16 sections to about 8, and move BrowseLanes up | Hick, Serial position | `HomeClient.tsx:376-456` |
| 9 | **A real PDF finish moment**: replace the 6 s toast with FinishCard, confetti and "Take the quiz → earn certificate" | Peak-end, Similarity | `components/PdfReader.tsx:1700-1753` |
| 10 | **Certificates**: ✔ they print the *username* when no real name is set. Collect "Name on certificate", add a Certificates list in Account and Library, add Share/LinkedIn | Peak-end, Recognition | `store/feature_views.py:287-293`, `app/certificates/[code]/page.tsx` |
| 11 | **Declutter the reader toolbar** (20+ controls): move display settings into one "Aa" popover | Hick, Progressive disclosure, Occam | `PdfReader.tsx:1017-1233` |
| 12 | **One `<Button>` and one `<BookCard>`** component. There are 6 button radii and 3 primary colours, and the book card looks different on every surface | Similarity, Aesthetic | `ui.tsx`, `StoreClient.tsx:253-289`, `ShelfCard.tsx`, `CollectionClient.tsx:187-217` |
| 13 | ✔ **Admin book forms**: upload progress bar and cancel, an unsaved-changes guard, a sticky Save, scroll to the first error. Neither upload progress nor an unsaved-changes guard exists anywhere | Doherty, Feedback, Miller | `components/admin/BookForm.tsx`, `components/publisher/PublisherBookForm.tsx`, `lib/api.ts:1119` |
| 14 | ✔ **Bulk "add books": a blank price silently becomes ₹0 (free)** | Postel | `app/admin/books/new/page.tsx:110` |
| 15 | **Confirm or allow undo on risky admin actions** (Make admin, Disable, Approve), and add preview links for submitted files | Feedback, Recognition | `app/admin/users/page.tsx:183-200`, `components/admin/setup/SubmissionQueue.tsx` |

---

## 1. Aesthetic-usability effect
- **[M] Emoji used as UI icons** (🛒📚🔍📖🎧🎬📊⚙️💸…) next to clean SVG icons. They render differently per OS. `FormatSwitcher.tsx:16` already has SVG format icons → use one icon set (e.g. lucide). *Navbar.tsx:90-122, StoreClient.tsx:40,274, BookDetail.tsx:49-58, AdminSidebar.tsx:14-62*
- **[M] The red "NEW UPDATES" TV-style crawl clashes with the violet brand.** *NewsTicker.tsx:21-28*
- **[M] Each list page has its own header style** (Store `text-2xl` in a card, Collections `text-3xl` in a card, Publishers `PageHeader` without a card). *StoreClient.tsx:110, collections/page.tsx:58, publishers/page.tsx:49*
- **[L] The accent switches from violet (light) to emerald (dark)**, so the brand looks like a different product. Use violet-300 in dark mode.
- **[L] Admin cards that can't be clicked still lift on hover.**
- ✓ Careful dark mode, a branded 404, layout-matching skeletons, a shared card shell.

## 2. Hick's law
- **[H] Guest hero: 4 CTAs, 6 cover links and 5 stat chips** on the first screen. *HomeClient.tsx:207-281*
- **[H] About 16 home sections**, 7 of them near-identical shelves (Free, New, Top rated, Audio, Video, Quick reads, Read online). *HomeClient.tsx:376-441*
- **[H] The PDF reader toolbar has 20+ controls** in one wrapping row. *PdfReader.tsx:1017-1233*
- **[M] The quiz is promoted in 4 places** (hero, section, QuizNudge, drawer).
- **[M] Store filters**: every category chip plus a sub-category row, so desktop shows 4 chip rows at once → top 6–8 plus "More". *StoreClient.tsx:157-176*
- **[M] FinishCard offers up to 8 choices** → one primary action plus one "up next". *media/FinishCard.tsx:53-98*
- **[M] Admin dashboard: 3 buttons, 8 equal KPI tiles and 6 analytics cards**, and no "do this next". The admin sidebar has 9 flat items → group them. *admin/page.tsx, AdminSidebar.tsx*
- ✓ Sort has only 5 options; mobile filters collapse; checkout has a single action.

## 3. Fitts's law
- **[H] On mobile the Buy button is far below the fold** (full-width cover, then the full description, then "What you get", then Buy). No sticky bar. *BookDetail.tsx:160-269*
- **[H] Admin row actions are tiny `text-xs` links**, with Delete right next to Unpublish. *admin/books/page.tsx:165-198, users/page.tsx:182-210*
- **[M] Many targets under 44 px**:
  - Shared button `py-2`, about 36 px, including **Pay** (*ui.tsx:8, checkout/page.tsx:530*)
  - Chips about 30 px (*ChipGroup.tsx:7*)
  - Peek pill about 28 px sitting on top of the card link (*CardPeek.tsx:16*)
  - Theme buttons 28 px (*Navbar.tsx:344*)
  - Video controls `h-9` (*VideoPlayer.tsx*)
  - Reader zoom about 26 px (*PdfReader.tsx:1135*)
  - Toast ✕ about 20 px (*Toaster.tsx:68*)
  - Footer links (*Footer.tsx:54*)
  - Review stars (*RatingStars.tsx:34*)
- **[M] Shelf arrows are small and sit in the header corner**, and are hidden on mobile. *BookShelf.tsx:36-50*
- **[M] Long admin forms: Save only at the bottom** → sticky save bar.
- **[L] Reader on phones: the page-turn target is a 40 px button** → tap zones on the left and right thirds.
- ✓ Audio play button 80 px; StickyJoinBar dismiss 44 px.

## 4. Jakob's law
- **[H] No search in the header or drawer.** *Navbar.tsx*
- **[H] ✔ Login is username-only** (exact, case-sensitive). *login/page.tsx:116, store/views.py:463*
- **[H] ✔ "Back to store" always goes to plain `/books`**, losing search, filters and page. *BookDetail.tsx:150*
- **[M] Browser Back is inconsistent**: Store pushes history, but Collections and Publishers use `replaceState` for pagination. *collections/page.tsx:48, publishers/page.tsx:42*
- **[M] No heart on cards**, yet the empty wishlist says "Tap the heart on a book". *wishlist/page.tsx:56*
- **[M] Shelves have no "See all →"**; the footer has legal links only (no sitemap).
- **[M] No receipt or invoice on Orders.** *orders/page.tsx:462-503*
- **[M] Admin tables can't be sorted or filtered by status.** *admin/books/page.tsx:42, users/page.tsx:40*
- **[L] Forgot-password link sits below Submit**; no double-tap seek on mobile video; AdminGuard loses the deep link (*AdminGuard.tsx:19*); hidden scrollbars on shelves.
- ✓ URL holds the filter state; YouTube- and Audible-style player shortcuts; native `<dialog>` sample.

## 5. Miller's law
- **[H] BookForm is one undivided page** (~20 fields, 5 file inputs, chapters) → steps or sections. *BookForm.tsx:186-342*
- **[M] The hero packs badge, H1, a 3-sentence paragraph, 4 CTAs and 5 chips.** *HomeClient.tsx:192-281*
- **[M] Users must copy a long `order_…` ID** to contact support → copy button or pre-filled mailto. *orders/page.tsx:480*
- **[M] The admin dashboard shows about 14 blocks at once.**
- **[L] Ticker cycles 6 items; the store card has about 8 pieces of information; the quiz is one long page.**

## 6. Doherty threshold (< 400 ms)
- **[H] ✔ The first-visit splash blocks the screen for about 3.45 s.** *SplashScreen.tsx:30-31*
- **[H] ✔ Media uploads show no progress or cancel** (single `fetch`). *lib/api.ts:1119, BookForm.tsx:152-161*
- **[M] `Reveal`**: content hidden until 15% is visible, then a 700 ms fade on 12+ sections. *Reveal.tsx:41*
- **[M] Card stagger replays on every filter or page change**, up to 520–620 ms. *StoreClient.tsx:250, CollectionClient.tsx:191*; Library and Orders are similar.
- **[M] No "searching…" indicator during debounce plus request.** *SearchBar.tsx:27-36*
- **[M] The navbar's auth area renders `null` while loading**, so content shifts when it appears. *Navbar.tsx:200*
- **[M] Razorpay script loads only after Pay, then after `startCheckout`** (two waits in a row) → preload on mount. *checkout/page.tsx:210-232*
- **[M] StatCard counts up over 900 ms**, money figures included. *PageKit.tsx:75*
- **[M] Admin lists swap the whole table for a full-page loader** on every page or search change.
- **[L] 350 ms page fade on every navigation** (*template.tsx*); FormatSwitcher rings refetch without a cache.
- ✓ Server-rendered first page; stale results dimmed instead of blanked; optimistic wishlist, reviews, bookmarks and publish.

## 7. Law of proximity
- **[M] Price shown on its own line and again inside the Buy button**; sample and wishlist sit in the same row with the same weight. *BookDetail.tsx:257, BuyButton.tsx:47*
- **[M] Hero "Start reading free" text link is wedged between two pills.** *HomeClient.tsx:227-234*
- **[M] BookForm: "video file" and "or video URL" are split by the duration field**; captions sit far away. *BookForm.tsx:274-305*
- **[L] "Clear filters" sits far from the result count; Orders discount line is in a different column from the price; Published/Available checkboxes float near Save.**
- ✓ Field errors and hints sit directly under their inputs; checkout keeps price, promo and Pay together.

## 8. Law of similarity
- **[H] Button styles**: `rounded-md`/`-lg`/`-xl`/`-full`, and "primary" appears as black, gradient and violet. *ui.tsx:8, Navbar.tsx:270, SideDrawer.tsx:190, StartHereStrip.tsx:75*
- **[H] The book card differs per surface** (emoji vs pills vs nothing; "Free" vs badge; 5 grey stars vs "Not rated yet"). *StoreClient.tsx:268-285, ShelfCard.tsx:28-69, CollectionClient.tsx:203-215*
- **[H] Status colours: "Draft" is ✔ red in admin**, grey for publishers; green means Admin, Active, Published, Free and Verified. *admin/books/page.tsx:161, StatusBadge.tsx:30, users/page.tsx:164*
- **[M] Unrated books show 5 grey stars**, which reads as a bad rating.
- **[M] About 9 different signup labels** ("Sign up", "Join free", "Create free account →", "Sync it"…).
- **[M] Hero stat chips look like the CTA pills but can't be clicked.**
- **[M] The end-of-book and resume experiences differ** across PDF, audio and video.
- **[M] Two different StatCard components**; row actions are links in admin but buttons in the publisher studio.
- **[M] Publisher grid: ShelfCard `[&>a]:w-full` selector misses**, so card widths are uneven. *PublisherClient.tsx:105*
- **[L] "Owned" is shown 3 ways; Free and Offline share a green badge.**

## 9. Law of common region
- **[M] Home alternates big boxed `rounded-3xl` feature cards with unboxed shelves**, so section boundaries feel random.
- **[L] The book page has no contained "buy box"** around price, CTA and what you get.
- **[L] Publishers search floats outside its panel; the reader's view-mode pill also holds unrelated toggles; Pagination sits inside the card on some pages and outside on others; BookForm core fields have no fieldset.**
- ✓ Detail sections each have their own card; filters, search and table share one panel.

## 10. Visual hierarchy
- **[H] Home: the "secondary" quiz CTA is the most prominent element.** *HomeClient.tsx:216*
- **[H] The Buy button has the same size and colour as every other button**; the description outweighs it. *ui.tsx:9*
- **[H] Admin dashboard: no headline number**; Revenue sits 5th and "needs action" 6th–7th, styled like vanity counts. *admin/page.tsx:54-104*
- **[M] Four mid-page H2s at hero size (`text-3xl`/`4xl`); the header plus ticker take 96 px of the mobile screen.**
- **[M] Account page: "Apply to sell" uses the primary style**; the publisher dashboard tiles all have equal weight.
- **[L] Admin Users column "Books" actually shows purchases.**

## 11. Progressive disclosure
- **[H] The book forms always show advanced fields** (sample, durations in seconds, captions, chapters) → collapse them under "Advanced".
- **[M] The book description is never clamped.** *BookDetail.tsx:222*
- **[M] Desktop always shows every filter row.**
- **[M] The review form is silently hidden for non-owners** → say "Own this book to review". *ReviewSection.tsx:249*
- **[M] Reader display preferences are all at the top level.**
- **[M] Publisher application asks for bank or UPI details before approval** → ask after approval. *publisher/apply/page.tsx:161-182*
- **[M] All long-tail home shelves load at once.**
- ✓ "Have a code?" promo; offline save in `<details>`; quiz one question at a time; reader tip shown once.

## 12. Recognition over recall
- **[H] Users must remember filters** (back link) **and the exact username, including case** (reset success never shows it).
- **[H] Certificates can't be found again** after the quiz screen. *quiz/page.tsx:356*
- **[H] Admin reviewers can't preview submitted files** or see what changed. *admin/submissions/page.tsx, SubmissionQueue.tsx*
- **[M] No active-filter pills** (mobile shows only "Filters (2)"); no search suggestions.
- **[M] Search covers title and author only.** *store/views.py:785*
- **[M] Library "Continue" ignores `last_medium`** (it can say "reading" when the user was listening) → use `resumeMedium()`. *library/page.tsx:219*
- **[M] Guest "Pick up where you left off" opens the detail page**, not the position the user reached.
- **[M] Contact page makes users dig up their username and order ID**; admin durations must be typed in raw seconds.
- ✓ ContinueRow progress; guest "You peeked inside" labels; author datalist; saved quiz result.

## 13. Von Restorff effect
- **[H] Too many things try to stand out**: a red pulsing dot, a "Live demo" dot, ping rings, gradient CTAs, 6 coloured BrowseLanes tiles, a dark JoinBand. Reserve one accent for conversion.
- **[M] Nothing stands out on the book page**: Buy, sample and wishlist look the same.
- **[M] The collection bundle never shows its saving**, and partial owners see "still full price" → "Save ₹Y (Z%)". *CollectionClient.tsx:150-168*
- **[M] Pending admin queues look the same at 0 and at 12** → amber highlight and sidebar badges.
- **[L] "Get your certificate" and "Read free sample" use generic button styles.**

## 14. Peak-end rule
- **[H] The first impression is the splash wait; finishing a PDF gets only a 6 s toast; certificates show the username.**
- **[M] The home page ends with the guilt-trippy "Still scrolling?" and a legal-only footer.** *QuizNudge.tsx:14*
- **[M] ✔ The FormatShowcase demo players animate but play no sound**, which is false feedback. *FormatShowcase.tsx:362-536*
- **[M] Purchase success has no order reference or receipt; a cancelled payment shows a red error; after a password change the user is dropped on /login with no message.**
- **[M] Passing the quiz has no celebration or share option.**
- **[M] Admin "Book created" doesn't link to the new book; a new collection gets no confirmation.**
- **[L] The book page ends with "No reviews yet."; a guest who taps the heart and logs in doesn't get the book saved.**
- ✓ The sample reader's end CTA; the quiz archetype card; the audio and video FinishCard; the "Application sent" screen.

## 15. Goal-gradient effect
- **[M] The certificate is never presented as a goal**; a failed quiz doesn't say "2 more correct to pass".
- **[M] Library has no In progress / Finished states.** *library/page.tsx*
- **[M] Collection detail shows no `my_progress`** (only the list card does).
- **[M] Publisher: no Draft → Review → Live stepper or "ready to submit" checklist; no onboarding checklist for new publishers.**
- **[L] Quiz aria progress is off by one** (*BookMatchQuiz.tsx:343*); the signup path has no "1 step away" framing.
- ✓ Reader "% read · N min left"; the audio equivalent; format rings; streaks; "Step X of 4".

## 16. Serial position effect
- **[M] ✔ The store defaults to Title A→Z**, so the first slots go to books starting with "A" → Top rated or Popular. *lib/filters.ts:18*
- **[M] ✔ The Library defaults to "Recently added"** → "Recently opened" or a pinned Continue strip. *lib/filters.ts:125*
- **[M] BrowseLanes (the best wayfinding block) sits around position 15 of 16.**
- **[M] Admin sidebar: "System setup" takes slot 2**; daily work (Submissions, Payouts) sits at the end.
- **[L] Category chips are in API order; the drawer starts with "Home"; Contents and Bookmark are mid-toolbar.**

## 17. Tesler's law
- **[M] The hero makes guests choose between 4 paths** while the system already knows the best free book → one "Start reading *X* free".
- **[M] Bundle buyers pay full price for books they already own** → "complete the collection" pricing.
- **[M] Bulk-created books need N separate edits to add media; durations and page counts are typed by hand** (read them from the files).
- **[M] Support triage is pushed onto the user; ProtectedRoute drops the query string; login doesn't say why the user is there.**
- **[L] The format filter is single-select; the navbar theme toggle ignores the "System" option.**
- ✓ Checkout has no user fields; shelves are de-duplicated; YouTube import; one-click payout settle.

## 18. Postel's law
- **[H] ✔ Login is case-sensitive and the field has no `autoCapitalize="none"`.**
- **[H] ✔ A blank bulk price → ₹0 (free); a blank author → "Unknown".**
- **[M] Search has no typo tolerance** ("pyhton" → nothing) → pg_trgm or "Did you mean". *store/views.py:784*
- **[M] Price fields reject "₹199", "1,299" and "199/-"** → normalise on the client.
- **[L] Website fields reject "example.com" without https://; username and password rules are checked only on the server; empty states on Collections and Publishers have no way out.**
- ✓ Filter parsing tolerates junk; codes strip non-digits; chapter times accept "1:15"; youtu.be links work.

## 19. Occam's razor
- **[H] Too many motion systems at once**: CursorGlitter, ticker, RotatingWord, 2 auto-carousels, floating covers, blobs, pings.
- **[M] "Read, listen or watch" is said about 5 times on the home page.**
- **[M] Format information appears 3 times on the book page**, and the price twice.
- **[M] Approval queues appear in 4 admin places** → one Review inbox.
- **[M] The contact page can show "set NEXT_PUBLIC_SUPPORT_EMAIL" to customers.** *contact/page.tsx:43-45*
- **[L] Overlapping "Add books" entries; Review and Store shown as two badge columns instead of one status; dead `is_owned` ternary.** *CollectionClient.tsx:203*

## 20. Feedback loops
- **[H] ✔ Pagination doesn't scroll back to the results**, so "Next" looks like nothing happened.
- **[H] Admin: Make admin, Disable and Approve are single clicks** with no confirmation, toast or undo.
- **[H] Admin form errors appear at the top while the user is at the bottom; file-field errors have no inline slot; ✔ no unsaved-changes guard.**
- **[H] Fake demo players** (see Peak-end).
- **[M] Bottom-fixed layers overlap** (ServerWakeNotice, OfflineBanner, StickyJoinBar, Toaster, mini-player) → one notice stack.
- **[M] Progress autosave fails silently** (`.catch(() => {})`). *PdfReader.tsx:376*
- **[M] Deleting notes or wishlist items has no undo** → the Toaster needs `onClick` actions, not just `href`.
- **[M] Editing an approved publisher book silently pulls it from the store**; 4 different success-message patterns.
- **[M] On mobile, filter changes are hidden behind the open filter panel.**
- **[L] Shelf arrows have no end state; the quiz "Submit anyway?" doesn't list the unanswered questions; quiz answers are lost on refresh; email-preference toggle shows no confirmation.**
- ✓ Optimistic updates with rollback; retry buttons; `aria-live` counts; verify-email countdown; "don't pay again" copy.
