import type {
  AdminPublisher,
  AdminPublisherRow,
  AdminStats,
  AdminUser,
  Annotation,
  Author,
  Book,
  BookSubmission,
  Bookmark,
  BulkResult,
  CheckoutSession,
  Collection,
  EarningEntry,
  LibraryEntry,
  Paginated,
  Payment,
  PaymentConfig,
  Payout,
  Progress,
  PublisherBook,
  PublisherCard,
  PublisherProfile,
  PublisherPublic,
  PublisherReport,
  PublisherSummary,
  RegisterResult,
  Review,
  ReviewStatus,
  SalesReport,
  User,
  VerifyResult,
  YouTubeInfo,
} from "./types";
import { safeStorage } from "./storage";

// All requests go to the same Next.js origin under /api and are proxied to
// Django by the rewrite in next.config.mjs — so no CORS handling is needed.
const API_BASE = "/api";

// Must match REST_FRAMEWORK["PAGE_SIZE"] in bookshop/settings.py.
export const PAGE_SIZE = 20;

const TOKEN_KEY = "bookshop_token";

/** Fired on window when the API answers 401 — AuthProvider listens and drops
 *  the signed-in user so the UI stops pretending the session is alive. */
export const AUTH_EXPIRED_EVENT = "vaasi:auth-expired";

// ---- Token storage (safeStorage: SSR- and blocked-storage-safe) -----------

export function getToken(): string | null {
  return safeStorage.get(TOKEN_KEY);
}

export function setToken(token: string): void {
  safeStorage.set(TOKEN_KEY, token);
}

export function clearToken(): void {
  safeStorage.remove(TOKEN_KEY);
}

/** Field-aware error so forms can show per-field messages from DRF. */
export class ApiError extends Error {
  status: number;
  fieldErrors: Record<string, string[]>;

  constructor(
    status: number,
    message: string,
    fieldErrors: Record<string, string[]> = {}
  ) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.fieldErrors = fieldErrors;
  }
}

/** True for an ApiError with status 404 — lets pages say "Book not found."
 *  instead of DRF's "No Book matches the given query.". */
export function isNotFound(err: unknown): boolean {
  return err instanceof ApiError && err.status === 404;
}

// Customers see the first sentence; the port hint only helps a developer who
// forgot to start Django, so it stays out of production builds.
const NETWORK_ERROR =
  "Can't reach the server. Check your connection and try again." +
  (process.env.NODE_ENV === "development"
    ? " (Is the Django backend running on port 8000?)"
    : "");

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const token = getToken();
  // For file uploads we send FormData and must let the browser set the
  // multipart Content-Type (with its boundary) — so we omit it here.
  const isForm = init?.body instanceof FormData;
  let res: Response;
  try {
    res = await fetch(`${API_BASE}${path}`, {
      ...init,
      headers: {
        ...(isForm ? {} : { "Content-Type": "application/json" }),
        Accept: "application/json",
        ...(token ? { Authorization: `Token ${token}` } : {}),
        ...init?.headers,
      },
      cache: "no-store",
    });
  } catch {
    throw new ApiError(0, NETWORK_ERROR);
  }

  if (res.status === 401) {
    // Token is missing/invalid — drop it and tell AuthProvider, so the navbar
    // doesn't keep saying "Hi, alice" while every request fails.
    clearToken();
    if (typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent(AUTH_EXPIRED_EVENT));
    }
  }

  if (res.status === 204) return undefined as T;

  const text = await res.text();
  // Guard JSON.parse: a proxy/HTML 502 or Django debug page is not JSON, and a
  // raw SyntaxError here would escape the ApiError contract callers rely on.
  let body: any = null;
  if (text) {
    try {
      body = JSON.parse(text);
    } catch {
      if (!res.ok) {
        throw new ApiError(res.status, `Request failed (${res.status})`);
      }
      body = null;
    }
  }

  if (!res.ok) {
    const fieldErrors: Record<string, string[]> = {};
    let message = `Request failed (${res.status})`;
    if (body && typeof body === "object") {
      for (const [key, value] of Object.entries(body)) {
        fieldErrors[key] = Array.isArray(value) ? value.map(String) : [String(value)];
      }
      if (fieldErrors.detail) message = fieldErrors.detail[0];
      else if (fieldErrors.non_field_errors) message = fieldErrors.non_field_errors[0];
    }
    throw new ApiError(res.status, message, fieldErrors);
  }
  return body as T;
}

function buildQuery(params: Record<string, string | number | undefined>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== "") search.set(key, String(value));
  }
  const qs = search.toString();
  return qs ? `?${qs}` : "";
}

// ---- Auth -----------------------------------------------------------------

export function register(data: {
  username: string;
  email: string;
  password: string;
}): Promise<RegisterResult> {
  return request("/auth/register/", { method: "POST", body: JSON.stringify(data) });
}

/** Finish signup with the emailed code; only now does the server issue a token. */
export function confirmSignup(
  username: string,
  code: string
): Promise<{ token: string; user: User }> {
  return request("/auth/email/confirm/", {
    method: "POST",
    body: JSON.stringify({ username, code }),
  });
}

/** Ask for a fresh signup code. The reply is deliberately generic. */
export function resendSignupCode(username: string): Promise<{ detail: string }> {
  return request("/auth/email/resend/", {
    method: "POST",
    body: JSON.stringify({ username }),
  });
}

export function login(data: {
  username: string;
  password: string;
}): Promise<{ token: string; user: User }> {
  return request("/auth/login/", { method: "POST", body: JSON.stringify(data) });
}

export function getMe(): Promise<User> {
  return request("/auth/me/");
}

export function logout(): Promise<void> {
  return request("/auth/logout/", { method: "POST" });
}

// ---- Email verification ---------------------------------------------------

/** Mail the signed-in user a fresh 6-digit verification code. */
export function sendEmailCode(): Promise<{ detail: string }> {
  return request("/auth/email/send-code/", { method: "POST", body: "{}" });
}

/** Confirm the signed-in user's address with the emailed code. */
export function verifyEmail(code: string): Promise<{ detail: string; user: User }> {
  return request("/auth/email/verify/", {
    method: "POST",
    body: JSON.stringify({ code }),
  });
}

// ---- Password reset / change ----------------------------------------------

/**
 * Start a password reset. Resolves the same way whether or not the address is
 * registered — the server deliberately doesn't confirm account existence, so
 * don't surface anything to the user beyond the returned message.
 */
export function requestPasswordReset(email: string): Promise<{ detail: string }> {
  return request("/auth/password/reset/", {
    method: "POST",
    body: JSON.stringify({ email }),
  });
}

/** Finish a reset with the emailed code and the new password. */
export function confirmPasswordReset(data: {
  email: string;
  code: string;
  new_password: string;
}): Promise<{ detail: string }> {
  return request("/auth/password/reset/confirm/", {
    method: "POST",
    body: JSON.stringify(data),
  });
}

/**
 * Change your own password while signed in. The server invalidates the current
 * token on success, so the caller must clear it and send the user to login.
 */
export function changePassword(data: {
  current_password: string;
  new_password: string;
}): Promise<{ detail: string }> {
  return request("/auth/password/change/", {
    method: "POST",
    body: JSON.stringify(data),
  });
}

// ---- Catalogue ------------------------------------------------------------

/** Sort keys /books/ understands (see BookViewSet.ordering_fields); a
 *  leading "-" means descending. */
export type BookOrdering =
  | "title"
  | "-title"
  | "price"
  | "-price"
  | "published"
  | "-published"
  | "created_at"
  | "-created_at"
  | "avg_rating"
  | "-avg_rating";

export function listBooks(
  opts: {
    page?: number;
    search?: string;
    ordering?: BookOrdering | string;
    /** Only books with that medium (sent as "1"; false/undefined = no filter). */
    has_pdf?: boolean;
    has_audio?: boolean;
    has_video?: boolean;
  } = {}
): Promise<Paginated<Book>> {
  const flag = (on?: boolean) => (on ? "1" : undefined);
  return request(
    `/books/${buildQuery({
      page: opts.page,
      search: opts.search,
      ordering: opts.ordering,
      has_pdf: flag(opts.has_pdf),
      has_audio: flag(opts.has_audio),
      has_video: flag(opts.has_video),
    })}`
  );
}

export function getBook(id: number): Promise<Book> {
  return request(`/books/${id}/`);
}

export function listAuthors(
  opts: { page?: number; search?: string } = {}
): Promise<Paginated<Author>> {
  return request(`/authors/${buildQuery({ page: opts.page, search: opts.search, ordering: "name" })}`);
}

export function getAuthor(id: number): Promise<Author> {
  return request(`/authors/${id}/`);
}

// ---- Commerce / Payments (Razorpay) ---------------------------------------
//
// Buying anything is a two-step server flow:
//   1. startCheckout(...)  -> a gateway order + the config to open Razorpay.
//   2. verifyPayment(...)  -> server verifies the signature and grants access.
// See store/views.py "Payments" and frontend/app/checkout/page.tsx.

/** Begin checkout for a book or a whole collection. */
export function startCheckout(
  item:
    | { item_type: "book"; book_id: number }
    | { item_type: "collection"; collection_slug: string }
): Promise<CheckoutSession> {
  return request("/payments/checkout/", {
    method: "POST",
    body: JSON.stringify(item),
  });
}

/** Confirm a payment. Pass the Razorpay callback fields for the live flow, or
 *  ``{ order_id, dev: true }`` for the developer (no-charge) flow. */
export function verifyPayment(
  data:
    | {
        razorpay_order_id: string;
        razorpay_payment_id: string;
        razorpay_signature: string;
      }
    | { order_id: string; dev: true }
): Promise<VerifyResult> {
  return request("/payments/verify/", {
    method: "POST",
    body: JSON.stringify(data),
  });
}

/** Which checkout flow is live (real gateway, test mode, or off). */
export function getPaymentConfig(): Promise<PaymentConfig> {
  return request("/payments/config/");
}

/** The current user's order history. */
export function getPayments(): Promise<Payment[]> {
  return request("/payments/");
}

export function getLibrary(): Promise<LibraryEntry[]> {
  return request("/library/");
}

// ---- Collections ----------------------------------------------------------

export function listCollections(
  opts: { page?: number; search?: string } = {}
): Promise<Paginated<Collection>> {
  return request(
    `/collections/${buildQuery({ page: opts.page, search: opts.search })}`
  );
}

export function getCollection(slug: string): Promise<Collection> {
  return request(`/collections/${slug}/`);
}

export function getFeaturedCollections(): Promise<Collection[]> {
  return request("/collections/featured/");
}

/** Collections the current user has purchased. */
export function getMyCollections(): Promise<Collection[]> {
  return request("/collections/mine/");
}

// Buying a collection now goes through the payment flow — see startCheckout()
// with item_type "collection".

// Admin
export function createCollection(data: FormData): Promise<Collection> {
  return request("/collections/", { method: "POST", body: data });
}

export function updateCollection(
  slug: string,
  data: FormData | Record<string, unknown>
): Promise<Collection> {
  const body = data instanceof FormData ? data : JSON.stringify(data);
  return request(`/collections/${slug}/`, { method: "PATCH", body });
}

export function deleteCollection(slug: string): Promise<void> {
  return request(`/collections/${slug}/`, { method: "DELETE" });
}

// ---- Reading progress -----------------------------------------------------

type ProgressUpdate = Partial<
  Pick<Progress, "last_page" | "audio_position" | "video_position" | "percent">
>;

export function getProgress(bookId: number): Promise<Progress> {
  return request(`/books/${bookId}/progress/`);
}

export function saveProgress(
  bookId: number,
  data: ProgressUpdate
): Promise<Progress> {
  return request(`/books/${bookId}/progress/`, {
    method: "PUT",
    body: JSON.stringify(data),
  });
}

/**
 * Last-chance progress save for ``pagehide``/``visibilitychange``: a plain
 * keepalive fetch survives the page unloading, which request() can't promise.
 * Fire-and-forget — it never throws and the result is ignored.
 */
export function saveProgressKeepalive(bookId: number, data: ProgressUpdate): void {
  try {
    const token = getToken();
    if (!token || typeof fetch === "undefined") return;
    void fetch(`${API_BASE}/books/${bookId}/progress/`, {
      method: "PUT",
      keepalive: true,
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        Authorization: `Token ${token}`,
      },
      body: JSON.stringify(data),
    }).catch(() => {
      // Unloading or offline — the periodic saves already cover most of it.
    });
  } catch {
    // Never let an unload handler throw.
  }
}

// ---- Bookmarks ------------------------------------------------------------

export function listBookmarks(bookId: number): Promise<Bookmark[]> {
  return request(`/bookmarks/${buildQuery({ book: bookId })}`);
}

export function createBookmark(data: {
  book: number;
  page: number;
  label?: string;
}): Promise<Bookmark> {
  return request("/bookmarks/", { method: "POST", body: JSON.stringify(data) });
}

export function deleteBookmark(id: number): Promise<void> {
  return request(`/bookmarks/${id}/`, { method: "DELETE" });
}

// ---- Annotations ----------------------------------------------------------

export function listAnnotations(bookId: number): Promise<Annotation[]> {
  return request(`/annotations/${buildQuery({ book: bookId })}`);
}

export function createAnnotation(data: {
  book: number;
  page: number;
  quoted_text?: string;
  note?: string;
  color?: string;
}): Promise<Annotation> {
  return request("/annotations/", { method: "POST", body: JSON.stringify(data) });
}

export function deleteAnnotation(id: number): Promise<void> {
  return request(`/annotations/${id}/`, { method: "DELETE" });
}

// ---- Reviews --------------------------------------------------------------

export function listReviews(bookId: number): Promise<Review[]> {
  return request(`/reviews/${buildQuery({ book: bookId })}`);
}

export function createReview(data: {
  book: number;
  rating: number;
  comment?: string;
}): Promise<Review> {
  return request("/reviews/", { method: "POST", body: JSON.stringify(data) });
}

/** Edit your own review (staff may edit any). */
export function updateReview(
  id: number,
  data: { rating?: number; comment?: string }
): Promise<Review> {
  return request(`/reviews/${id}/`, { method: "PATCH", body: JSON.stringify(data) });
}

export function deleteReview(id: number): Promise<void> {
  return request(`/reviews/${id}/`, { method: "DELETE" });
}

// ---- Protected media URLs -------------------------------------------------

export type MediaKind = "pdf" | "audio" | "video";

/**
 * Ask the server for a short-lived ticket authorising one medium of one book.
 *
 * This replaces putting the account token in the URL. <audio>/<video> and the
 * PDF worker still can't send an Authorization header, so the credential has to
 * ride in the query string — but a ticket is scoped to a single book+kind and
 * expires in minutes, so one leaking into a proxy log or browser history is a
 * non-event rather than a 30-day account compromise. See store/signing.py.
 */
export async function getMediaTicket(
  bookId: number,
  kind: MediaKind
): Promise<{ ticket: string; expires_in: number }> {
  return request(`/books/${bookId}/media-ticket/`, {
    method: "POST",
    body: JSON.stringify({ kind }),
  });
}

/** Build a streaming URL from an already-issued ticket. */
export function mediaUrlWithTicket(
  bookId: number,
  kind: MediaKind,
  ticket: string
): string {
  const endpoint = kind === "pdf" ? "file" : kind; // "audio" | "video"
  return `${API_BASE}/books/${bookId}/${endpoint}/?ticket=${encodeURIComponent(ticket)}`;
}

/** Fetch a ticket and return the ready-to-use streaming URL. */
export async function resolveMediaUrl(
  bookId: number,
  kind: MediaKind
): Promise<string> {
  const { ticket } = await getMediaTicket(bookId, kind);
  return mediaUrlWithTicket(bookId, kind, ticket);
}

// ===========================================================================
// Admin console (staff only — the backend enforces it)
// ===========================================================================

export function getAdminStats(): Promise<AdminStats> {
  return request("/admin/stats/");
}

// ---- Catalogue management -------------------------------------------------

/** Create a book. Pass FormData when uploading cover/PDF/audio/video files. */
export function createBook(data: FormData): Promise<Book> {
  return request("/books/", { method: "POST", body: data });
}

/** Update a book (partial). FormData for media, or a plain object for quick
 *  field edits like toggling publish. */
export function updateBook(
  id: number,
  data: FormData | Record<string, unknown>
): Promise<Book> {
  const body = data instanceof FormData ? data : JSON.stringify(data);
  return request(`/books/${id}/`, { method: "PATCH", body });
}

export function deleteBook(id: number): Promise<void> {
  return request(`/books/${id}/`, { method: "DELETE" });
}

/** Create many books from metadata rows (no file uploads). */
export function bulkCreateBooks(
  books: Record<string, unknown>[]
): Promise<BulkResult> {
  return request("/books/bulk/", {
    method: "POST",
    body: JSON.stringify({ books }),
  });
}

// ---- YouTube import -------------------------------------------------------

export function getYouTubeInfo(url: string): Promise<YouTubeInfo> {
  return request(`/admin/youtube-info/${buildQuery({ url })}`);
}

export function importYouTube(
  urls: string[],
  price: string,
  is_published: boolean
): Promise<BulkResult> {
  return request("/admin/import-youtube/", {
    method: "POST",
    body: JSON.stringify({ urls, price, is_published }),
  });
}

// ---- User management ------------------------------------------------------

export function listAdminUsers(
  opts: { page?: number; search?: string; ordering?: string } = {}
): Promise<Paginated<AdminUser>> {
  return request(
    `/admin/users/${buildQuery({
      page: opts.page,
      search: opts.search,
      ordering: opts.ordering,
    })}`
  );
}

export function updateAdminUser(
  id: number,
  data: Partial<Pick<AdminUser, "is_staff" | "is_active" | "email">>
): Promise<AdminUser> {
  return request(`/admin/users/${id}/`, {
    method: "PATCH",
    body: JSON.stringify(data),
  });
}

export function deleteAdminUser(id: number): Promise<void> {
  return request(`/admin/users/${id}/`, { method: "DELETE" });
}

// ===========================================================================
// Publishers (marketplace sellers)
// ===========================================================================

/** Download an authenticated endpoint (e.g. a CSV report) as a file. The token
 *  travels in a header, so a plain <a href> can't be used. */
export async function downloadCsv(path: string, filename: string): Promise<void> {
  const token = getToken();
  let res: Response;
  try {
    res = await fetch(`${API_BASE}${path}`, {
      headers: { Accept: "text/csv", ...(token ? { Authorization: `Token ${token}` } : {}) },
      cache: "no-store",
    });
  } catch {
    throw new ApiError(0, NETWORK_ERROR);
  }
  if (res.status === 401) {
    clearToken();
    if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent(AUTH_EXPIRED_EVENT));
  }
  if (!res.ok) throw new ApiError(res.status, `Request failed (${res.status})`);
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// ---- Public ---------------------------------------------------------------

export function listPublishers(
  opts: { page?: number; search?: string } = {}
): Promise<Paginated<PublisherCard>> {
  return request(`/publishers/${buildQuery({ page: opts.page, search: opts.search })}`);
}

export function getPublisher(slug: string): Promise<PublisherPublic> {
  return request(`/publishers/${encodeURIComponent(slug)}/`);
}

// ---- Publisher self-service -----------------------------------------------

export interface PublisherApplication {
  display_name: string;
  bio: string;
  website: string;
  payout_method: "upi" | "bank" | "";
  payout_details: string;
  accept_terms: boolean;
}

export function applyAsPublisher(data: PublisherApplication): Promise<PublisherProfile> {
  return request("/publisher/apply/", { method: "POST", body: JSON.stringify(data) });
}

export function getMyPublisher(): Promise<PublisherProfile> {
  return request("/publisher/me/");
}

/** Update the profile. Pass FormData when changing the logo. */
export function updateMyPublisher(
  data: FormData | Partial<Omit<PublisherApplication, "accept_terms">>
): Promise<PublisherProfile> {
  const body = data instanceof FormData ? data : JSON.stringify(data);
  return request("/publisher/me/", { method: "PATCH", body });
}

export function listMyBooks(
  opts: { page?: number; search?: string; review_status?: ReviewStatus | "" } = {}
): Promise<Paginated<PublisherBook>> {
  return request(
    `/publisher/books/${buildQuery({
      page: opts.page,
      search: opts.search,
      review_status: opts.review_status || undefined,
    })}`
  );
}

export function getMyBook(id: number): Promise<PublisherBook> {
  return request(`/publisher/books/${id}/`);
}

export function createMyBook(data: FormData): Promise<PublisherBook> {
  return request("/publisher/books/", { method: "POST", body: data });
}

export function updateMyBook(id: number, data: FormData): Promise<PublisherBook> {
  return request(`/publisher/books/${id}/`, { method: "PATCH", body: data });
}

export function deleteMyBook(id: number): Promise<void> {
  return request(`/publisher/books/${id}/`, { method: "DELETE" });
}

export function submitMyBook(id: number): Promise<PublisherBook> {
  return request(`/publisher/books/${id}/submit/`, { method: "POST", body: "{}" });
}

export function setMyBookLive(id: number, live: boolean): Promise<PublisherBook> {
  return request(`/publisher/books/${id}/${live ? "publish" : "unpublish"}/`, {
    method: "POST",
    body: "{}",
  });
}

export function getPublisherSummary(): Promise<PublisherSummary> {
  return request("/publisher/summary/");
}

export function listMyEarnings(opts: { page?: number } = {}): Promise<Paginated<EarningEntry>> {
  return request(`/publisher/earnings/${buildQuery({ page: opts.page })}`);
}

export function listMyPayouts(): Promise<Payout[]> {
  return request("/publisher/payouts/");
}

export function getMySalesReport(): Promise<SalesReport> {
  return request("/publisher/reports/sales/");
}

// ---- Admin: publishers ----------------------------------------------------

export function listAdminPublishers(
  opts: { page?: number; status?: string; search?: string } = {}
): Promise<Paginated<AdminPublisherRow>> {
  return request(
    `/admin/publishers/${buildQuery({ page: opts.page, status: opts.status || undefined, search: opts.search })}`
  );
}

export function getAdminPublisher(id: number): Promise<AdminPublisher> {
  return request(`/admin/publishers/${id}/`);
}

export function updateAdminPublisher(
  id: number,
  data: { admin_note?: string; commission_override?: string | null }
): Promise<AdminPublisher> {
  return request(`/admin/publishers/${id}/`, { method: "PATCH", body: JSON.stringify(data) });
}

export function publisherAction(
  id: number,
  action: "approve" | "reinstate" | "reject" | "suspend",
  reason?: string
): Promise<AdminPublisher> {
  return request(`/admin/publishers/${id}/${action}/`, {
    method: "POST",
    body: JSON.stringify(reason !== undefined ? { reason } : {}),
  });
}

export function listPublisherEarnings(
  id: number,
  opts: { page?: number } = {}
): Promise<Paginated<EarningEntry>> {
  return request(`/admin/publishers/${id}/earnings/${buildQuery({ page: opts.page })}`);
}

export function listPublisherPayouts(id: number): Promise<Payout[]> {
  return request(`/admin/publishers/${id}/payouts/`);
}

export function recordPublisherPayout(
  id: number,
  data: { reference: string; note?: string }
): Promise<Payout> {
  return request(`/admin/publishers/${id}/payouts/`, {
    method: "POST",
    body: JSON.stringify(data),
  });
}

export function listBookSubmissions(
  opts: { page?: number; status?: ReviewStatus } = {}
): Promise<Paginated<BookSubmission>> {
  return request(`/admin/book-submissions/${buildQuery({ page: opts.page, status: opts.status })}`);
}

export function approveSubmission(id: number): Promise<BookSubmission> {
  return request(`/admin/book-submissions/${id}/approve/`, { method: "POST", body: "{}" });
}

export function rejectSubmission(id: number, note: string): Promise<BookSubmission> {
  return request(`/admin/book-submissions/${id}/reject/`, {
    method: "POST",
    body: JSON.stringify({ note }),
  });
}

export function getPublisherReport(): Promise<PublisherReport> {
  return request("/admin/reports/publishers/");
}
