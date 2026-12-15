# Codebase audit — November 2026

Full read-through of the Django API (`store/`, `bookshop/`), the Next.js app
(`frontend/`), CI, deploy config and docs. Every backend finding below was
reproduced with a test; frontend findings were confirmed by reading the code
and come with manual verification steps (there is no JS test runner yet, see
OPS-3).

**Companion test file:** `store/tests_audit.py` — 42 tests. 35 pin the correct
behaviour for an open item and are wrapped in `known_bug("<ID>")`, which maps to
`unittest.expectedFailure`, so the suite stays green until you fix them. 7 are
plain regression guards for behaviour that is already correct.

```powershell
# whole suite (existing 50 + audit 42): OK, with 35 "expected failures"
.\venv\Scripts\python.exe manage.py test store

# see the audit items fail for real while you work on them
$env:AUDIT_STRICT = "1"; .\venv\Scripts\python.exe manage.py test store.tests_audit
```

Workflow per item: fix it → the test flips to "unexpected success" (which fails
the run) → delete its `@known_bug(...)` line → it becomes a normal regression test.

Six of the backend items were already found by the July proof-of-bug round
(commit `2088861`) and are still open; they are marked **(re-confirmed)**.

## Status update — 15 December 2026

A screen-by-screen review (signup, login, checkout, orders, account) found and fixed the
items below; they are covered by `store/tests_flows.py`. Some older items in this file
were also already fixed in code (e.g. SEC-1 review deletion, ROB-3 checkout ids) — treat
the per-item text below as the original finding, not current status.

- **Signup now requires an emailed code**; `register` issues no token, login refuses
  unverified accounts (`403 email_not_verified`), checkout does too. Staff and address-less
  accounts are exempt. Abandoned (unconfirmed, < 48h, empty) signups can be reclaimed, which
  fixes mistyped addresses and address squatting.
- **Checkout fails closed.** No keys + `DEBUG` off = "payments unavailable", never a free
  grant. `render.yaml` now sets `PAYMENTS_DEV_CHECKOUT=False` and lists the Razorpay vars.
  `GET /api/payments/config/` drives a TEST MODE banner on the checkout screen.
- **Signed-in secret checks are throttled** (`AuthRateThrottle` no longer skips logged-in
  users; new `auth_sensitive` bucket) and a wrong *current password* counts toward a lockout.
- Logging in no longer signs out the other devices. Order confirmation emails are sent.
  Full refunds withdraw access (`REFUND_REVOKES_ACCESS`). Stale `created` payments close
  after 24h. SMTP sends run off the request thread.
- New screens: verify email, forgot/reset password, account (change password).

Still open (needs a decision or carries deploy risk): DB-level unique email/username
constraint, tax/GST lines, credit for books already owned when buying a bundle, letting
staff test checkout, localStorage token storage, lockout-DoS by username.

## Summary

| Area | High | Medium | Low | Total |
|---|---|---|---|---|
| Backend — security (SEC) | 2 | 4 | 1 | 7 |
| Backend — robustness / 500s (ROB) | 0 | 6 | 2 | 8 |
| Backend — data integrity (DATA) | 3 | 2 | 2 | 7 |
| Backend — user-facing behaviour (UX, PAY) | 1 | 5 | 2 | 8 |
| Backend — performance (PERF) | 0 | 2 | 1 | 3 |
| Ops / repo hygiene (OPS, ARCH) | 1 | 2 | 3 | 6 |
| Frontend (FE) | 5 | 11 | 14 | 30 |

Fix-order suggestion is at the end.

---

## 1. Backend

### SEC — access control

#### SEC-1 · High · Any user can delete anyone's review
- **Where:** [store/views.py:473-498](store/views.py#L473-L498) — `ReviewViewSet` has `perform_update` guarding ownership but no `perform_destroy`, and its queryset is not scoped to the user.
- **What happens:** `DELETE /api/reviews/{id}/` by any logged-in user removes the review (204). Classic IDOR.
- **Fix:**
  ```python
  def perform_destroy(self, instance):
      if instance.user != self.request.user and not self.request.user.is_staff:
          raise PermissionDenied("You can only delete your own review.")
      instance.delete()
  ```
  (Keep staff allowed so moderation works; `test_staff_can_delete_any_review` guards that.)
- **Test:** `ReviewPermissionTests.test_user_cannot_delete_another_users_review`

#### SEC-2 · Medium · Draft (unpublished) books leak through `/api/authors/`
- **Where:** [store/serializers.py:309-314](store/serializers.py#L309-L314) — `AuthorSerializer.books = BookListSerializer(many=True)` serialises `author.books.all()` unfiltered.
- **What happens:** Anonymous `GET /api/authors/` returns title, price and description of every draft. The catalogue endpoint hides them; this one doesn't.
- **Fix:** Make `books` a `SerializerMethodField` that filters `is_published=True` unless `request.user.is_staff`, and (PERF-2) prefetch with a `Prefetch("books", queryset=...)` in `AuthorViewSet.get_queryset`. The frontend only uses the author list for a name datalist, so the list endpoint could drop nested books entirely and expose `book_count` instead.
- **Tests:** `DraftLeakTests.test_authors_list_hides_drafts_from_the_public`, `…_author_detail_hides_drafts_from_non_staff`

#### SEC-3 · Medium · Drafts can be bought
- **Where:** [store/views.py:611-618](store/views.py#L611-L618) — `CheckoutView` looks items up on the unfiltered manager.
- **What happens:** A user who knows the id of an unpublished book (or slug of an unpublished collection) can check out and pay for it.
- **Fix:** Put the rule where the other business rules live, in `commerce.start_*_checkout`:
  ```python
  if not book.is_published:
      raise CheckoutError("This book isn't available.", "unavailable_item")
  ```
  and the same for `collection.is_published`.
- **Tests:** `CheckoutGuardTests.test_checkout_rejects_a_draft_book`, `…_draft_collection`

#### SEC-4 · High · Login brute-force throttle is bypassable
- **Where:** [bookshop/settings.py:105-114](bookshop/settings.py#L105-L114), [store/views.py:176-180](store/views.py#L176-L180).
- **What happens:** DRF's `NUM_PROXIES` is unset, so `AnonRateThrottle.get_ident()` uses the raw `X-Forwarded-For` header when present. The Render API URL is public; a client that changes that header on every request gets a fresh 30/min bucket each time, so the "brute-force defence" on `/auth/login/` and `/auth/register/` does nothing against a real attacker.
- **Fix (two parts):**
  1. Add a throttle keyed on the *target account*, which can't be dodged by changing IP:
     ```python
     class LoginUsernameThrottle(SimpleRateThrottle):
         scope = "auth_user"            # e.g. "10/min" in DEFAULT_THROTTLE_RATES
         def get_cache_key(self, request, view):
             name = (request.data.get("username") or "").strip().lower()
             return self.cache_format % {"scope": self.scope, "ident": name} if name else None
     ```
     and use `throttle_classes = [AuthRateThrottle, LoginUsernameThrottle]` on `LoginView`.
  2. Set `NUM_PROXIES` explicitly from the environment (`DJANGO_NUM_PROXIES`, default `0`). Note the trade-off for the Vercel → Render topology: the user's IP is two hops back, but trusting two hops lets direct callers spoof one. Treat the IP throttle as best-effort and rely on (1) for login.
- **Test:** `ThrottleBypassTests.test_login_throttle_cannot_be_bypassed_with_a_spoofed_x_forwarded_for`

#### SEC-5 · Medium · A staff user can strip a superuser of admin rights
- **Where:** [store/views.py:838-848](store/views.py#L838-L848) — the lock-out guard only protects the requester's own account.
- **What happens:** `PATCH /api/admin/users/{superuser}/ {"is_staff": false}` succeeds for any staff member. The frontend disables the button for superusers, the API doesn't. `AdminUserSerializer` also lets staff rename any user (`username` is writable).
- **Fix:** In `perform_update`/`destroy`: `if target.is_superuser and not request.user.is_superuser: raise PermissionDenied(...)`. Make `username` read-only in `AdminUserSerializer`.
- **Test:** `AdminUserGuardTests.test_staff_cannot_strip_a_superuser_of_admin_rights`

#### SEC-6 · Low · A bookmark/annotation can be re-pointed at a book the user doesn't own
- **Where:** [store/views.py:454-460](store/views.py#L454-L460) — ownership is checked in `perform_create` only.
- **Fix:** Either make `book` read-only after creation (drop it in `update()`), or repeat the `user_owns_book` check in `perform_update`.
- **Test:** `BookmarkScopeTests.test_a_bookmark_cannot_be_moved_to_an_unowned_book`

#### SEC-7 · Medium · "Password too similar to username" is never enforced
- **Where:** [store/serializers.py:67](store/serializers.py#L67) — `validators=[validate_password]` runs without a user, so `UserAttributeSimilarityValidator` (configured in settings) is silently skipped. `alice` can register with `alice2024`.
- **Fix:**
  ```python
  def validate(self, attrs):
      probe = User(username=attrs.get("username", ""), email=attrs.get("email", ""))
      try:
          validate_password(attrs["password"], user=probe)
      except DjangoValidationError as e:
          raise serializers.ValidationError({"password": e.messages})
      return attrs
  ```
  and remove the field-level validator.
- **Test:** `RegistrationTests.test_a_password_similar_to_the_username_is_rejected`

### ROB — requests that currently crash with a 500

#### ROB-1 · Medium · Posting a second review on the same book → 500 **(re-confirmed)**
- **Where:** [store/serializers.py:293-304](store/serializers.py#L293-L304), [store/views.py:486-492](store/views.py#L486-L492). `Review` has `unique_together = (user, book)` but `user` isn't a serializer field, so DRF can't generate the `UniqueTogetherValidator`; the second save raises `IntegrityError`.
- **Fix:** Add `user = serializers.HiddenField(default=serializers.CurrentUserDefault())` to `ReviewSerializer` (and `"user"` to `fields`). DRF then produces the validator automatically and returns 400. Override the message to "You've already reviewed this book — edit your existing review instead."
- **Test:** `RobustnessTests.test_a_duplicate_review_is_a_400_not_a_500`

#### ROB-2 · Medium · `?book=abc` on reviews/bookmarks/annotations → 500 **(re-confirmed)**
- **Where:** [store/views.py:449-451](store/views.py#L449-L451), [store/views.py:481-483](store/views.py#L481-L483).
- **Fix:** A small helper used by both viewsets:
  ```python
  def int_param(request, name):
      raw = request.query_params.get(name)
      if raw in (None, ""):
          return None
      try:
          return int(raw)
      except ValueError:
          raise ValidationError({name: "Must be an integer."})
  ```
- **Test:** `RobustnessTests.test_a_non_numeric_book_filter_is_a_400_not_a_500`

#### ROB-3 · Medium · Checkout with a non-numeric `book_id` → 500
- **Where:** [store/views.py:612](store/views.py#L612) — `get_object_or_404(Book, pk="abc")` raises `ValueError`, which `get_object_or_404` does not catch.
- **Fix:** Validate the body with a serializer (`item_type = ChoiceField`, `book_id = IntegerField(required=False)`, `collection_slug = SlugField(required=False)`) before any lookup.
- **Test:** `CheckoutGuardTests.test_checkout_with_a_non_numeric_book_id_is_a_400`

#### ROB-4 · Medium · Duplicate `book_ids` on a collection edit → 500 **and the collection is emptied** **(re-confirmed)**
- **Where:** [store/serializers.py:472-497](store/serializers.py#L472-L497) — `_set_books` deletes every `CollectionItem`, then `bulk_create` fails on the `(collection, book)` unique constraint. Nothing is in a transaction, so the delete sticks.
- **Fix:** De-duplicate preserving order (`list(dict.fromkeys(book_ids))`), reject unknown ids with a 400 instead of silently dropping them (`validate_book_ids`), and wrap `create`/`update` in `transaction.atomic()`.
- **Test:** `CollectionEditingTests.test_duplicate_book_ids_do_not_500_or_wipe_the_collection`

#### ROB-5 · Low · A collection slug can shadow router actions
- **Where:** [store/models.py:231-239](store/models.py#L231-L239), [store/serializers.py:461](store/serializers.py#L461) — `slug` is writable; `/api/collections/featured/` and `/mine/` are actions, so a collection with that slug is unreachable.
- **Fix:** `validate_slug` rejecting `{"featured", "mine"}` (derive the set from the viewset's extra actions).
- **Test:** `CollectionEditingTests.test_reserved_slugs_are_rejected`

#### ROB-6 · Medium · Two authors with the same name → creating a book by name → 500 **(re-confirmed)**
- **Where:** [store/serializers.py:193-195](store/serializers.py#L193-L195) — `Author.objects.get_or_create(name=name)` raises `MultipleObjectsReturned`; `Author.name` isn't unique.
- **Fix:** `Author.objects.filter(name__iexact=name).order_by("id").first() or Author.objects.create(name=name)`; longer term a `UniqueConstraint(Lower("name"))` with a one-off de-dupe migration. The case-insensitive match also stops "J.K. Rowling" / "j.k. rowling" duplicates.
- **Test:** `RobustnessTests.test_creating_a_book_with_an_ambiguous_author_name_does_not_500`

#### ROB-7 · Medium · YouTube import with a non-numeric price → 500 (plus two smaller issues)
- **Where:** [store/views.py:949-950](store/views.py#L949-L950), [store/views.py:967-973](store/views.py#L967-L973) — `Book(price=request.data["price"])` is saved unvalidated. Also `bool(request.data.get("is_published", True))` turns the string `"false"` into `True`, and 50 sequential oEmbed calls × 8 s timeout can exceed gunicorn's 120 s `--timeout`.
- **Fix:** Validate the request with a serializer (`price = DecimalField(max_digits=10, decimal_places=2, min_value=0)`, `is_published = BooleanField()`, `urls = ListField(max_length=MAX_YOUTUBE_IMPORT_URLS)`). Cap a single request at ~10 URLs or fetch metadata with a small thread pool.
- **Test:** `RobustnessTests.test_youtube_import_with_a_non_numeric_price_is_a_400`

#### ROB-8 · Low · Suffix byte ranges are mis-parsed
- **Where:** [store/views.py:137-146](store/views.py#L137-L146) — `Range: bytes=-500` (the last 500 bytes) is served as bytes 0–500.
- **Fix:**
  ```python
  if not start_s and end_s:                      # suffix range
      length = min(int(end_s), size)
      start, end = size - length, size - 1
  ```
- **Test:** `RangeRequestTests.test_a_suffix_byte_range_returns_the_tail_of_the_file`

### DATA — validation and destructive operations

#### DATA-1 · Medium · Reading progress accepts any value **(re-confirmed)**
- **Where:** [store/serializers.py:256-266](store/serializers.py#L256-L266) — `percent: 150`, `percent: -1`, `last_page: 0`, `audio_position: -5` are all stored. Collection roll-ups (`finished`, `started`) and the library bars read them.
- **Fix:** Declare the fields with bounds: `percent = FloatField(min_value=0, max_value=100)`, `last_page = IntegerField(min_value=1)`, `audio_position`/`video_position = FloatField(min_value=0)`. Optionally clamp `last_page` to `book.page_count` when known.
- **Test:** `ValidationTests.test_progress_rejects_out_of_range_values`

#### DATA-2 · Low · Review rating bounds exist only in the serializer
- **Where:** [store/models.py:294](store/models.py#L294). Django admin or a shell can store `rating=9`, which then skews `average_rating`.
- **Fix:** `validators=[MinValueValidator(1), MaxValueValidator(5)]` plus a `CheckConstraint` (one migration).
- **Test:** `ValidationTests.test_review_rating_bounds_are_enforced_on_the_model`

#### DATA-3 · Medium · Negative prices are accepted
- **Where:** [store/models.py:30-32](store/models.py#L30-L32), [store/models.py:201-203](store/models.py#L201-L203), `BookWriteSerializer`. A typo like `-199` saves, shows as "₹-199" in the store, and checkout then says "isn't for sale".
- **Fix:** `MinValueValidator(0)` on both money fields (migration) and `min_value=0` on the write serializers.
- **Test:** `ValidationTests.test_a_negative_book_price_is_rejected`

#### DATA-4 · High · Deleting a book silently deletes every purchase of it
- **Where:** [store/models.py:89-91](store/models.py#L89-L91) — `Purchase.book` is `CASCADE`; the admin console's Delete goes straight to `ModelViewSet.destroy`. The confirm dialog says "can't be undone" but not that N readers lose a book they paid for. `Payment.book` becomes NULL so receipts read "Purchase".
- **Fix:** `on_delete=PROTECT` on `Purchase.book` and `CollectionPurchase.collection`; catch `ProtectedError` in `destroy` and return 409 with "12 readers own this book — unpublish it instead." Same for collections.
- **Test:** `DestructiveDeleteTests.test_deleting_a_purchased_book_is_refused`

#### DATA-5 · High · Deleting an author deletes their whole catalogue and all purchases of it **(re-confirmed)**
- **Where:** [store/models.py:35-39](store/models.py#L35-L39) — `Book.author` is `CASCADE`, and `AuthorViewSet` is a full `ModelViewSet` open to staff. One `DELETE /api/authors/{id}/` wipes books, purchases, progress, reviews.
- **Fix:** `on_delete=PROTECT` (or re-point to an "Unknown" author); return 409 from the viewset when books exist.
- **Test:** `DestructiveDeleteTests.test_deleting_an_author_with_purchased_books_is_refused`

#### DATA-6 · High · Deleting a user destroys the payment audit trail
- **Where:** [store/models.py:341-345](store/models.py#L341-L345), [store/views.py:850-862](store/views.py#L850-L862) — `Payment.user` is `CASCADE`; the admin console deletes users outright. Real-money records (order ids, amounts, signatures) vanish, which is a problem for reconciliation, refunds and disputes.
- **Fix:** `Payment.user` → `PROTECT` and have the console refuse deletion when the user has payments ("deactivate instead"), or `SET_NULL` with a snapshot of the username on the row. Prefer deactivation as the default admin action.
- **Test:** `DestructiveDeleteTests.test_deleting_a_user_keeps_the_payment_audit_trail`

#### DATA-7 · (disproven) Admin media counts
I suspected `exclude(pdf_file="")` would mis-count NULL rows. It doesn't: Django stores `""` for an unset `FileField`. `AdminStatsTests.test_media_counts_only_count_books_with_that_medium` is kept as a regression guard.

#### DATA-8 · Low · `in_stock` is editable but enforced nowhere
- **Where:** [store/models.py:34](store/models.py#L34), `BookForm` "In stock" checkbox. An "out of stock" book still shows a Buy button and can be bought.
- **Fix:** Either enforce it (reject in `start_book_checkout`, hide Buy in the UI) or delete the field — it has no meaning for a digital store. The test assumes "enforce"; delete the test if you remove the field.
- **Test:** `CheckoutGuardTests.test_an_out_of_stock_book_cannot_be_bought`

### UX / PAY — behaviour users hit directly

#### UX-1 · High · Free (₹0) books can never be read, and YouTube imports default to ₹0
- **Where:** [store/commerce.py:96-98](store/commerce.py#L96-L98), [frontend/app/checkout/page.tsx:133-138](frontend/app/checkout/page.tsx#L133-L138), [frontend/app/admin/books/new/page.tsx:169](frontend/app/admin/books/new/page.tsx#L169).
- **What happens:** The store shows "₹0" and a "Buy · ₹0" button; checkout answers "This book isn't for sale." There is no other way to obtain the book unless it is placed in an open collection. The admin "From YouTube" tab defaults every imported video to ₹0, so imported videos are unwatchable by design.
- **Fix:** Treat ₹0 as "free": in `start_book_checkout` (and the collection variant) when `price == 0`, create a `Payment` with a new `Gateway.FREE`, status `PAID`, call `_grant()` and return it; `CheckoutView` returns `provider: "free"`; the frontend's `pay()` handles `"free"` like the dev flow and the button reads "Get for free". Make the YouTube price field required (no default) and warn when it is 0.
- **Test:** `CheckoutGuardTests.test_a_free_book_can_be_acquired_without_a_gateway`

#### UX-2 · Medium · Unpublishing a book or collection locks out the people who bought it
- **Where:** [store/views.py:259-264](store/views.py#L259-L264), [store/views.py:515-522](store/views.py#L515-L522). The library and `/collections/mine/` still list the item, but its detail page and the progress endpoint return 404 (streaming, which uses the unfiltered manager, still works — three endpoints disagree).
- **Fix:** For non-staff, filter `Q(is_published=True) | Q(purchases__user=user) | Q(collection_items__collection__purchases__user=user)` with `.distinct()`, or override `get_object` to allow `user_can_read(user, obj)`. Same for `CollectionViewSet` with `Q(purchases__user=user)`.
- **Tests:** `OwnedContentVisibilityTests.test_an_owner_keeps_access_to_a_book_that_is_later_unpublished`, `…_collection_…`

#### UX-3 · Medium · Free books say "In your library" but aren't in the library
- **Where:** [store/views.py:396-434](store/views.py#L396-L434) vs [store/access.py:28-31](store/access.py#L28-L31). `is_owned` is true for books in open collections (so the detail page shows the "In your library" badge and the Read button), but `/api/library/` only lists purchases. A reader who starts a free book has no way back to it, and "Continue reading" on the home page never shows it.
- **Fix (pinned by the test):** include books from published open collections in `LibraryView` (acquired_at = collection `created_at`, labelled "Free" in the UI). Alternative: keep the library as purchases only and change the badge/label to "Free to read" — then delete the test.
- **Test:** `OwnedContentVisibilityTests.test_books_in_open_collections_appear_in_the_library`

#### UX-4 · Medium · Daily users still get logged out on day 30
- **Where:** [store/views.py:209-213](store/views.py#L209-L213) — login re-uses the existing token without touching `created`; expiry is measured from first issue. Someone who logs in every day is kicked out exactly 30 days after their first login, mid-session.
- **Fix:** Rotate on every explicit login (`token.delete(); Token.objects.create(user=user)`) or re-stamp `created`. With one token per user there is no multi-device cost that isn't already there.
- **Test:** `TokenLifetimeTests.test_login_refreshes_the_token_expiry_window`

#### UX-5 · Medium · Admins cannot remove the last book from a collection
- **Where:** [store/serializers.py:438-440](store/serializers.py#L438-L440), [frontend/components/admin/CollectionForm.tsx:173](frontend/components/admin/CollectionForm.tsx#L173). The form always posts multipart; with zero books selected no `book_ids` key is sent, so `update()` treats it as "unchanged". Sending `book_ids=` instead fails with "A valid integer is required."
- **Fix:** Backend: a `ListField` subclass whose `to_internal_value` maps `[""]` to `[]`. Frontend: `if (selected.length === 0) form.append("book_ids", "")`. (JSON `book_ids: []` already works; a regression test covers it.)
- **Test:** `CollectionEditingTests.test_a_multipart_patch_can_clear_the_books`

#### UX-6 · Low · Duplicate e-mail addresses are allowed at registration
- **Where:** [store/serializers.py:64-87](store/serializers.py#L64-L87). Harmless today, but the roadmap's password reset and e-mail verification both assume e-mail identifies one account, and the data will already be dirty by then.
- **Fix:** `validate_email` with `User.objects.filter(email__iexact=value).exists()`; normalise to lowercase; consider making e-mail required.
- **Test:** `RegistrationTests.test_a_duplicate_email_is_rejected`

#### PAY-1 · Medium · Failed payments stay "created" forever
- **Where:** [store/views.py:755-781](store/views.py#L755-L781) — only `payment.captured` / `order.paid` are handled. Declined cards and abandoned checkouts never reach `FAILED`, and `error_message` is never populated from the gateway.
- **Fix:** Handle `payment.failed` → `commerce.mark_failed(payment, entity.get("error_description") or "Payment failed")`, and `refund.processed` → `REFUNDED` (status already modelled).
- **Test:** `WebhookFailureTests.test_a_payment_failed_event_marks_the_payment_failed`

#### PAY-2 · Low · Every click on "Pay" creates a new gateway order and `Payment` row
- **Where:** [store/commerce.py:60-88](store/commerce.py#L60-L88). Reloading checkout or retrying leaves abandoned `created` rows and orphan Razorpay orders.
- **Fix:** Re-use the user's most recent `created` payment for the same item if it is younger than, say, 15 minutes and the amount still matches.
- **Test:** not written (design choice); add one once the policy is decided.

### PERF — query counts

#### PERF-1 · Medium · `/api/library/` is N+1
- **Where:** [store/views.py:431-433](store/views.py#L431-L433), [store/serializers.py:269-274](store/serializers.py#L269-L274). The nested `BookListSerializer` gets no `ratings_by_book` / `owned_book_ids` context, so each owned book costs an aggregate query plus up to three ownership queries. Measured: 8 queries for 2 books, 20 for 8.
- **Fix:** Compute the two maps once in `LibraryView` (the same way `BookViewSet.list` does) and pass them in `context`; nested serializers inherit the root context. `owned_book_ids` is simply `set(acquired)`.
- **Test:** `QueryCountTests.test_the_library_query_count_is_constant`

#### PERF-2 · Medium · `/api/authors/` is N+1 (and grows with every book)
- **Where:** [store/serializers.py:310](store/serializers.py#L310). Measured: 8 → 14 queries for 2 → 8 books under one author. Fixed together with SEC-2.
- **Test:** `QueryCountTests.test_the_authors_list_query_count_is_constant`

#### PERF-3 · Low · Book detail embeds reviews the frontend never uses
- **Where:** [store/serializers.py:232-233](store/serializers.py#L232-L233) — `get_reviews` serialises `obj.reviews.all()` without `select_related("user")` (one query per review); the detail page fetches `/api/reviews/?book=` separately.
- **Fix:** Drop `reviews` from `BookDetailSerializer`, or keep it and `select_related("user")` and have the page use it.

### OPS / ARCH

#### OPS-1 · High · Migrations contain the original developer's absolute path
- **Where:** [store/models.py:9](store/models.py#L9), [store/migrations/0002…py:58](store/migrations/0002_book_audio_duration_book_audio_file_book_cover_image_and_more.py#L58), [store/migrations/0003…py:23](store/migrations/0003_book_video_duration_book_video_file_and_more.py#L23) — `storage=FileSystemStorage(location=PureWindowsPath('D:/Sources/bookshop/protected_media'))`.
- **What happens:** On any other machine (this one, CI, Render) `makemigrations --check` reports model changes; the next person who runs `makemigrations` commits a migration with *their* path, and so on. It also makes it impossible to add the standard `makemigrations --check` CI gate.
- **Fix:** A storage class with no constructor arguments, serialised by reference:
  ```python
  @deconstructible
  class ProtectedStorage(FileSystemStorage):
      def __init__(self):
          super().__init__()
      @cached_property
      def base_location(self):
          return Path(settings.PROTECTED_MEDIA_ROOT)
      @cached_property
      def location(self):
          return os.path.abspath(self.base_location)
      def _clear_cached_properties(self, setting, **kwargs):
          if setting == "PROTECTED_MEDIA_ROOT":
              self.__dict__.pop("base_location", None)
              self.__dict__.pop("location", None)
          super()._clear_cached_properties(setting, **kwargs)

  protected_storage = ProtectedStorage()
  ```
  Then one final migration (`AlterField … storage=store.models.ProtectedStorage()`), which is machine-independent. As a bonus `override_settings(PROTECTED_MEDIA_ROOT=…)` starts working in tests (OPS-2).
- **Test:** `MigrationDriftTests.test_models_and_migrations_agree`

#### OPS-2 · Medium · The test suite writes into the real `media/` and `protected_media/`
- **Where:** [store/tests.py:67](store/tests.py#L67), [store/tests.py:631-635](store/tests.py#L631-L635). Every run leaves 50 `t_*.pdf` files in `protected_media/pdfs/` and a `cover_1.webp` in `media/covers/` (counted after the baseline run). On a developer machine this can clobber a real book #1's cover.
- **Fix:** Give `BaseAPITest` a temp `MEDIA_ROOT` / `PROTECTED_MEDIA_ROOT` (see `AuditBase` in `tests_audit.py` for the interim approach; trivial once OPS-1 lands).

#### OPS-3 · Medium · CI gaps
- **Where:** [.github/workflows/ci.yml:33-44](.github/workflows/ci.yml#L33-L44), [.github/workflows/ci.yml:93-95](.github/workflows/ci.yml#L93-L95).
- **What's missing:** `python manage.py makemigrations --check` (would have caught OPS-1); frontend lint is `continue-on-error`, so it never blocks; there are no frontend tests at all (no runner installed), so none of the FE items below can be guarded automatically.
- **Fix:** Add the migrations check; make lint blocking once it is clean; add `vitest` for `lib/` helpers and Playwright for the flows listed under "How to verify" in section 2.

#### OPS-4 · Low · Postman collection is stale
Only Authors/Books CRUD; no auth, payments, collections, library or admin endpoints.

#### OPS-5 · Low · Stale copy
- [README.md:484](README.md#L484) "admin-managed via Django admin" and [README.md:496](README.md#L496) "38 API tests" (there are 50, soon 92).
- [frontend/app/page.tsx:183](frontend/app/page.tsx#L183) empty-state tells staff to "Add your first book from the Django admin" — the in-app console at `/admin/books/new` is the intended path.

#### ARCH-1 · Note · All protected media streams through the Vercel rewrite
[DEPLOY.md:143](DEPLOY.md#L143) already flags this. Every PDF/audio/video byte (up to 500 MB per upload) is proxied through Vercel, and admin uploads go the same way. Before real content: serve media from the API host directly (CORS + `NEXT_PUBLIC_API_URL` for media URLs only) or move to object storage with signed URLs (roadmap item 1). Also note `fetch()` in `lib/api.ts` has no timeout.

---

## 2. Frontend

No JS test runner exists (OPS-3). Each item lists manual steps; they translate
one-to-one into Playwright specs once a runner is added.

### High

#### FE-1 · No navigation on phones
- **Where:** [frontend/components/Navbar.tsx:48-54](frontend/components/Navbar.tsx#L48-L54) — the primary links are `hidden sm:flex` and there is no menu button.
- **What happens:** Below 640 px the header shows logo, theme control and Log in/Log out. Store, Collections and My Library are unreachable except by typing URLs. For a PWA that advertises "on every device" this is the biggest usability gap.
- **Fix:** Add a `sm:hidden` menu button (`aria-expanded`, `aria-controls`) that toggles a vertical link list under the header, closing on route change; or a bottom tab bar for Store / Collections / Library.
- **Verify:** 375 px viewport → all three destinations reachable in one tap.

#### FE-2 · Audio/video position is never saved while playing
- **Where:** [frontend/components/AudioPlayer.tsx:49-57](frontend/components/AudioPlayer.tsx#L49-L57), [frontend/components/VideoPlayer.tsx:38-46](frontend/components/VideoPlayer.tsx#L38-L46).
- **What happens:** The "debounced" save re-arms a 1.5 s timer on every `timeupdate` event, which fires every 15–250 ms, so the timer never fires during playback. Progress is written only after a pause; closing the tab mid-chapter loses the position entirely. The home page promises "resumes to the second".
- **Fix:** Throttle instead of debounce (save at most every ~10 s while playing), save on `pause`/`ended`, and on `pagehide`/`visibilitychange` send a final `fetch(..., { keepalive: true })`.
  ```ts
  const lastSaved = useRef(0);
  function onTimeUpdate(t: number) {
    setCurrent(t);
    if (t - lastSaved.current >= 10) { lastSaved.current = t; void saveProgress(bookId, {...}); }
  }
  ```
- **Verify:** Play 30 s, close the tab, reopen → resumes near 30 s.

#### FE-3 · Resume position is lost when metadata loads before the progress request
- **Where:** [frontend/components/AudioPlayer.tsx:59-68](frontend/components/AudioPlayer.tsx#L59-L68), [frontend/components/VideoPlayer.tsx:48-57](frontend/components/VideoPlayer.tsx#L48-L57).
- **What happens:** `onLoadedMetadata` fires once; `resumeAt` is filled asynchronously by `getProgress`. With a cached file or a fast local server, metadata wins the race and the player starts at 0.
- **Fix:** Apply the resume seek in an effect that depends on both `ready` (progress loaded) and `duration` (metadata loaded).
- **Verify:** Listen for a minute, reload the page twice → both reloads resume.

#### FE-4 · ₹0 items dead-end at checkout; YouTube imports are ₹0 by default
Frontend side of UX-1: [frontend/components/BuyButton.tsx:32-34](frontend/components/BuyButton.tsx#L32-L34) shows "Buy · ₹0", [frontend/app/checkout/page.tsx:133-138](frontend/app/checkout/page.tsx#L133-L138) has no `"free"` branch, [frontend/app/admin/books/new/page.tsx:169](frontend/app/admin/books/new/page.tsx#L169) defaults the price to `"0"`.
- **Fix:** Handle `session.provider === "free"` like the dev flow; label the button "Get for free" when `Number(price) === 0`; make the YouTube price field empty-by-default and required.
- **Verify:** Import one YouTube link with the default price → a reader must be able to watch it.

#### FE-5 · Admin book form locks up after a successful save
- **Where:** [frontend/components/admin/BookForm.tsx:90-124](frontend/components/admin/BookForm.tsx#L90-L124) — `setBusy(false)` only runs in the `catch`; [frontend/app/admin/books/new/page.tsx:37-45](frontend/app/admin/books/new/page.tsx#L37-L45) — the remount key toggles `"before"`→`"after"` once.
- **What happens:** On the edit page, after one successful save the button stays as a disabled spinner until reload. On "Add books → Single", the form resets after the first book but not the second, so the title/author of book #2 remain pre-filled for book #3 (duplicate risk) and the button is stuck.
- **Fix:** `finally { setBusy(false) }`; use an incrementing counter as the key.
- **Verify:** Edit a book, save twice. Create three books in a row.

### Medium

#### FE-6 · Open redirect through `?next=`
- **Where:** [frontend/app/login/page.tsx:15](frontend/app/login/page.tsx#L15), [frontend/app/login/page.tsx:28](frontend/app/login/page.tsx#L28) — `router.push(next)` with an unvalidated query value. `/login?next=https://evil.example` lands the user off-site after a successful login (phishing primitive).
- **Fix:**
  ```ts
  export function safeNext(raw: string | null, fallback = "/library") {
    if (!raw || !raw.startsWith("/") || raw.startsWith("//") || raw.startsWith("/\\")) return fallback;
    return raw;
  }
  ```
  Use it in login, and also honour `?next=` on the register page (today registration always goes to `/library`, dropping a pending checkout).
- **Verify:** `/login?next=https://example.org` → after login you stay on the site.

#### FE-7 · Session handling: logged out by a network blip, or stuck "logged in" after expiry
- **Where:** [frontend/lib/auth.tsx:33-37](frontend/lib/auth.tsx#L33-L37) clears the token on *any* `/me` failure (including `status 0` network errors); [frontend/lib/api.ts:86-89](frontend/lib/api.ts#L86-L89) clears the token on 401 but the `AuthProvider` state still shows "Hi, alice" and every page errors until reload.
- **Fix:** Only clear on `err.status === 401`. On 401, dispatch `window.dispatchEvent(new Event("vaasi:auth-expired"))`; `AuthProvider` listens, sets `user = null`, and routes to `/login?next=…` with a "Your session expired" notice.
- **Verify:** Expire the token server-side (`DJANGO_TOKEN_TTL_DAYS=0` is *disable*, so instead delete it in admin) and click around → a single clean redirect to login.

#### FE-8 · Blank page when `localStorage` is unavailable
- **Where:** [frontend/lib/theme.tsx:44-47](frontend/lib/theme.tsx#L44-L47), [frontend/lib/api.ts:32-43](frontend/lib/api.ts#L32-L43). The no-flash script is wrapped in try/catch; the providers aren't. Safari private mode, storage-blocking extensions and some corporate browsers throw on access and take down the whole tree.
- **Fix:** A `safeStorage` wrapper (`get`/`set`/`remove` in try/catch) used by both.
- **Verify:** Chrome DevTools → Application → block storage (or `Object.defineProperty(window,'localStorage',{get(){throw 1}})` before load) → the site must still render.

#### FE-9 · Developer wording shown to customers
- **Where:** [frontend/lib/api.ts:79-84](frontend/lib/api.ts#L79-L84) — "Could not reach the server. Is the Django backend running on port 8000?" is what a customer on a flaky connection sees in production.
- **Fix:** "Can't reach the server. Check your connection and try again." Keep the port hint behind `process.env.NODE_ENV === "development"`.

#### FE-10 · Broken placeholder image in the admin console
- **Where:** [frontend/app/admin/books/page.tsx:124](frontend/app/admin/books/page.tsx#L124), [frontend/components/admin/CollectionForm.tsx:345](frontend/components/admin/CollectionForm.tsx#L345), [frontend/components/admin/CollectionForm.tsx:374](frontend/components/admin/CollectionForm.tsx#L374) reference `/file.svg`, which was removed from `frontend/public/` during the rebrand. Every book without a cover (including YouTube imports whose thumbnail download failed) shows a broken-image icon.
- **Fix:** Render `<BookCover src={null} …>` (it already has a fallback) or add a placeholder asset.

#### FE-11 · Can't remove every book from a collection
Frontend half of UX-5, [frontend/components/admin/CollectionForm.tsx:173](frontend/components/admin/CollectionForm.tsx#L173). Append `book_ids=""` when the list is empty.

#### FE-12 · Admin books table is clipped on narrow screens
- **Where:** [frontend/app/admin/books/page.tsx:99](frontend/app/admin/books/page.tsx#L99) uses `overflow-hidden`; the collections and users tables use `overflow-x-auto`. The Actions column (Edit/Publish/Delete) is unreachable on a phone.
- **Fix:** `overflow-x-auto`.

#### FE-13 · Reader keyboard shortcuts hijack typing
- **Where:** [frontend/components/PdfReader.tsx:112-120](frontend/components/PdfReader.tsx#L112-L120) — a window-level `keydown` listener turns pages on ←/→ even when the focus is in the notes textarea or the page-number box. Also [frontend/components/PdfReader.tsx:211](frontend/components/PdfReader.tsx#L211): the page input commits on every keystroke, so clearing it jumps to page 1 and you can't type a two-digit page after deleting.
- **Fix:** Ignore events whose `target` is an input/textarea/contenteditable; keep a local string state for the page box and commit on Enter/blur. Add `aria-label`s to the −/+/🔖/⛶ buttons.
- **Verify:** Open Notes, type "a←b" in the note → the page must not change.

#### FE-14 · Continuous mode renders every page at once
- **Where:** [frontend/components/PdfReader.tsx:282-295](frontend/components/PdfReader.tsx#L282-L295). A 400-page PDF mounts 400 canvases (plus text layers) — hundreds of MB and a frozen tab on phones.
- **Fix:** Windowed rendering: a fixed-height placeholder per page, render only pages within ±2 of the visible one (the `IntersectionObserver` is already there).
- **Verify:** Open a 300+ page PDF in Continuous on a mid-range phone.

#### FE-15 · Library labels mislead for audio/video
- **Where:** [frontend/app/library/page.tsx:60-62](frontend/app/library/page.tsx#L60-L62) shows "Last on page 1" for every book with any progress row (the default `last_page` is 1, so an audiobook you listened to says "Last on page 1"); [frontend/app/library/page.tsx:67](frontend/app/library/page.tsx#L67) says "Continue reading" when the progress came from audio.
- **Fix:** Show the page line only when `book.has_pdf && last_page > 1`; derive the button label from the medium that has progress.

#### FE-16 · Login/register form friction
- [frontend/app/login/page.tsx:56-76](frontend/app/login/page.tsx#L56-L76): inputs aren't `required`, so an empty submit shows "Request failed (400)" (the field errors are never surfaced). Add `required` and map `err.fieldErrors`.
- No "Forgot password?" exists anywhere (backend has no reset flow — roadmap item 4). Until it does, say so on the login page rather than leaving users to guess.
- Register: no password rules shown until the server rejects, no confirm field, `?next=` ignored (see FE-6).

### Low

#### FE-17 · "Contact support" with no support to contact
[frontend/app/checkout/page.tsx:163](frontend/app/checkout/page.tsx#L163) says "If you were charged, contact support", but there is no contact link, Terms, Privacy or Refund policy page (Razorpay's merchant onboarding asks for all three). Add footer links and three static pages.

#### FE-18 · Home shelves are computed from the 20 newest books only
[frontend/app/page.tsx:52-56](frontend/app/page.tsx#L52-L56) — "Top rated", "Audiobooks", "Video" and "Read online" are filters over the first page of `?ordering=-created_at`. Use dedicated queries (and add `has_audio`/`has_pdf` filters and a rating annotation ordering to the API).

#### FE-19 · Stale empty-state copy
[frontend/app/page.tsx:183](frontend/app/page.tsx#L183) — link staff to `/admin/books/new` instead of "the Django admin".

#### FE-20 · Brochure promo audio button is unreliable
[frontend/components/CollectionBrochure.tsx:120-127](frontend/components/CollectionBrochure.tsx#L120-L127), [frontend/components/CollectionBrochure.tsx:169-171](frontend/components/CollectionBrochure.tsx#L169-L171) — toggling `autoPlay`/`muted` props does not start a stopped element, and unmuted autoplay on slide change is blocked by browsers. Drive it with a ref (`play()` on click, `pause()` on mute). Also pause auto-rotation under `prefers-reduced-motion` and give keyboard users a pause control.

#### FE-21 · Dark-mode gaps
Footer is hard-coded dark ([frontend/components/Footer.tsx:9](frontend/components/Footer.tsx#L9)); active states use `bg-zinc-900 text-white` with no `dark:` variant in PdfReader (Bookmarks/Notes buttons), AudioPlayer speed chips, AdminSidebar, the admin media-coverage bars; CollectionCard badges and CoverStack have light-only colours; `text-zinc-400` body copy on white is 2.6:1 (fails AA). Add `dark:` variants and move helper text to `text-zinc-500`.

#### FE-22 · Accessibility
Icon-only buttons with `title` but no `aria-label` (reader −/+/🔖/⛶, player ⏪/⏩), emoji used as icons everywhere (announced as "bookmark tabs"), `BookCover` fallback is a `<div>` without an image role, carousel auto-rotates with no pause control.

#### FE-23 · Reviews
[frontend/components/ReviewSection.tsx:67-72](frontend/components/ReviewSection.tsx#L67-L72) — single-line `<input>` for "share a few thoughts" (use a textarea); no edit/delete of your own review although the API supports it; `load()` has no `.catch` (unhandled rejection in the console).

#### FE-24 · Bulk-add tab
Rows aren't cleared after a successful create (a second click creates duplicates); row errors are rendered as raw JSON (`{"price":["A valid number is required."]}`); the YouTube "Import" button is enabled with an empty textarea.

#### FE-25 · Lost state and raw API messages
Page/search/sort live only in component state, so Back loses them; the book page shows DRF's "No Book matches the given query." for a 404 (map 404 → "Book not found").

#### FE-26 · Dead code and misplaced fields
`toPaise` in [frontend/lib/format.ts:52-54](frontend/lib/format.ts#L52-L54) is unused and float-rounds differently from the backend (`0.285` → 28 vs 29); `btnDanger`, `getPayments` (there is no order-history page, so customers can never see a receipt), `savedInitialPage` are unused. In `BookForm` the "Audio length (seconds)" input only appears when a *video URL* is typed ([frontend/components/admin/BookForm.tsx:211-217](frontend/components/admin/BookForm.tsx#L211-L217)); `audio_duration`, `video_duration` and `in_stock` are stored but never displayed. Either wire them up or remove them.

#### FE-27 · No branded error pages
No `app/error.tsx` / `app/not-found.tsx`; unexpected errors and bad URLs show Next's default pages.

#### FE-28 · Hard-coded old domain
[frontend/app/layout.tsx:8](frontend/app/layout.tsx#L8) `metadataBase` points at `bookshop-nu-three.vercel.app`; OG/Twitter images resolve there after a domain move. Read it from `NEXT_PUBLIC_SITE_URL`.

#### FE-29 · Inconsistent buy entry points
[frontend/app/collections/[slug]/page.tsx:34-42](frontend/app/collections/[slug]/page.tsx#L34-L42) sends logged-out buyers to login and then back to the collection page, while `BuyButton` goes straight to checkout. Use `?next=/checkout?type=collection&slug=…` for both.

#### FE-30 · Progress isn't tracked for YouTube-hosted videos
The `/watch` page embeds an iframe, so `video_position`/`percent` never update for imported videos ("Continue watching" never shows them). Needs the YouTube IFrame API, or accept and document the limitation.

---

## 3. Suggested order

1. **Money and data safety:** DATA-4, DATA-5, DATA-6 (PROTECT + refuse), UX-1/FE-4 (free items), PAY-1.
2. **Security:** SEC-1, SEC-4, SEC-3, SEC-5, SEC-7, FE-6.
3. **Daily-use breakage:** FE-1, FE-2, FE-3, FE-5, UX-2, UX-4, UX-5/FE-11, FE-7.
4. **Crashes to 4xx:** ROB-1, ROB-2, ROB-3, ROB-4, ROB-6, ROB-7, DATA-1, DATA-3.
5. **Hygiene:** OPS-1 (then add `makemigrations --check` to CI), OPS-2, OPS-3, PERF-1, PERF-2.
6. Everything marked Low.
