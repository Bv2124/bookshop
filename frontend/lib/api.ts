import type {
  AdminPublisher,
  AdminPublisherRow,
  AdminStats,
  SystemStatus,
  AdminUser,
  Annotation,
  Author,
  Book,
  AuthConfig,
  BookSubmission,
  Bookmark,
  BulkResult,
  Category,
  Certificate,
  MyCertificate,
  Checkpoint,
  CheckpointResult,
  CheckoutSession,
  Collection,
  FunnelReport,
  EarningEntry,
  LibraryEntry,
  MomentMedium,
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
  PromoValidation,
  Quiz,
  QuizResult,
  RegisterResult,
  Review,
  ReviewStatus,
  SalesReport,
  Streak,
  User,
  VerifyResult,
  WishlistResult,
  YouTubeInfo,
} from "./types";
import { safeStorage } from "./storage";
import { takeActiveSeconds } from "./activeTime";
import { bypassHttpCache, cacheKey, clearAll, invalidate, shouldBypassHttpCache } from "./cache";
import { enqueueWrite } from "./outbox";
import { markServerAnswered, markServerSlow } from "./serverWake";
import type { SendResult } from "./outbox";
import type { OfflineManifest, OutboxItem, OutboxKind } from "./offlineLogic";

// All requests go to the same Next.js origin under /api and are proxied to
// Django by the rewrite in next.config.mjs — so no CORS handling is needed.
const API_BASE = "/api";

// Optional dedicated origin for the big media streams (a CDN, or the API host
// itself), so audio/video/PDF bytes skip the Next.js proxy. Unset = same origin.
// Must be a literal `process.env.NEXT_PUBLIC_*` reference so Next inlines it. When
// set, that origin must allow this site in CORS (offline downloads use fetch()).
const MEDIA_ORIGIN = (process.env.NEXT_PUBLIC_MEDIA_ORIGIN ?? "").replace(/\/+$/, "");

// Must match REST_FRAMEWORK["PAGE_SIZE"] in bookshop/settings.py.
export const PAGE_SIZE = 20;

const TOKEN_KEY = "bookshop_token";

/** Fired on window when the API answers 401 — AuthProvider listens and drops
 *  the signed-in user so the UI stops pretending the session is alive. */
export const AUTH_EXPIRED_EVENT = "vaasi:auth-expired";

// ---- Token storage (safeStorage: SSR- and blocked-storage-safe) -----------

/** Set when another tab changes who is signed in: this page's screen and pending
 *  saves belong to the old account, so it sends nothing more and reloads. */
let sessionReplaced = false;

export function watchForSessionChange(reload: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  const onStorage = (e: StorageEvent) => {
    if (e.key !== TOKEN_KEY || e.oldValue === e.newValue) return;
    sessionReplaced = true;
    reload();
  };
  window.addEventListener("storage", onStorage);
  return () => window.removeEventListener("storage", onStorage);
}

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

// Render's free tier answers 502/503/504 while a sleeping service cold-starts.
const RETRY_STATUSES = new Set([502, 503, 504]);
// A plain network error (no route, connection refused) gets two quick retries.
const RETRY_DELAYS_MS = [400, 1200];
const GET_TIMEOUT_MS = 15_000;
// A timeout or a 502/503/504 from the proxy is what a SLEEPING backend looks like:
// Render's free tier takes 30-60 s to start. Reads keep retrying with backoff for up
// to this long, so a cold start shows a "waking up" notice, not an error.
const WAKE_BUDGET_MS = 90_000;
const WAKE_DELAYS_MS = [1_000, 2_000, 4_000, 6_000];
// A read still unanswered after this long is reported as "server waking".
const SLOW_AFTER_MS = 5_000;
// Mutations get longer (a payment verify may hit a cold server) and are never
// retried. File uploads (FormData) have no timeout: their duration is the file's.
const MUTATION_TIMEOUT_MS = 30_000;
const TIMEOUT_ERROR = "The server is taking too long to respond. Please try again.";

const inflightGets = new Map<string, Promise<unknown>>();

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

function dropSession(): void {
  clearToken();
  clearAll();
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(AUTH_EXPIRED_EVENT));
  }
}

/** One network round trip (fetch + body read) under a timeout. Throws ApiError(0). */
async function roundTrip(
  path: string,
  init: RequestInit | undefined,
  method: string,
  token: string | null
): Promise<{ res: Response; text: string }> {
  // For file uploads we send FormData and must let the browser set the
  // multipart Content-Type (with its boundary) — so we omit it here.
  const isForm = init?.body instanceof FormData;
  const timeoutMs = isForm ? 0 : method === "GET" ? GET_TIMEOUT_MS : MUTATION_TIMEOUT_MS;
  const ctrl = new AbortController();
  const timer = timeoutMs ? setTimeout(() => ctrl.abort(), timeoutMs) : undefined;
  try {
    const res = await fetch(`${API_BASE}${path}`, {
      ...init,
      signal: ctrl.signal,
      headers: {
        ...(isForm ? {} : { "Content-Type": "application/json" }),
        Accept: "application/json",
        ...(token ? { Authorization: `Token ${token}` } : {}),
        ...init?.headers,
      },
      // Reads use the browser's HTTP cache (the API sends max-age / ETag), except
      // right after a mutation, when a cached copy could predate our own change.
      cache: method !== "GET" ? "no-store" : shouldBypassHttpCache() ? "no-cache" : "default",
    });
    const text = res.status === 204 ? "" : await res.text();
    return { res, text };
  } catch {
    throw new ApiError(0, ctrl.signal.aborted ? TIMEOUT_ERROR : NETWORK_ERROR);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function transport<T>(path: string, init: RequestInit | undefined, method: string): Promise<T> {
  if (sessionReplaced) return new Promise<T>(() => {}); // the page is reloading
  const token = getToken();
  // Only idempotent reads are retried; a repeated POST could double-charge.
  const isGet = method === "GET";
  const started = Date.now();
  const slowTimer = isGet ? setTimeout(markServerSlow, SLOW_AFTER_MS) : undefined;
  let result: { res: Response; text: string } | undefined;
  let quickRetries = 0;
  let wakeRetries = 0;
  try {
    for (;;) {
      let failure: ApiError | null = null;
      try {
        result = await roundTrip(path, init, method, token);
      } catch (err) {
        failure = err as ApiError;
      }
      const asleep =
        (failure !== null && failure.message === TIMEOUT_ERROR) ||
        (result !== undefined && failure === null && RETRY_STATUSES.has(result.res.status));
      if (failure === null && !asleep) break; // a real answer
      // Retrying cannot help while the browser reports no connection at all.
      if (!isGet || isOffline()) {
        if (failure) throw failure;
        break;
      }
      if (asleep && Date.now() - started < WAKE_BUDGET_MS) {
        markServerSlow();
        await sleep(WAKE_DELAYS_MS[Math.min(wakeRetries++, WAKE_DELAYS_MS.length - 1)]);
        continue;
      }
      if (!asleep && quickRetries < RETRY_DELAYS_MS.length) {
        await sleep(RETRY_DELAYS_MS[quickRetries++]);
        continue;
      }
      if (failure) throw failure;
      break; // out of budget: surface the 5xx below
    }
  } finally {
    if (slowTimer) clearTimeout(slowTimer);
  }
  if (result && !RETRY_STATUSES.has(result.res.status)) markServerAnswered();
  const { res, text } = result!;

  if (res.status === 401) {
    // Token is missing/invalid — drop it and tell AuthProvider, so the navbar
    // doesn't keep saying "Hi, alice" while every request fails.
    dropSession();
  }

  if (res.status === 204) return undefined as T;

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

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const method = (init?.method ?? "GET").toUpperCase();
  if (method !== "GET") return transport<T>(path, init, method);
  // Identical GETs already in flight share one request.
  const key = cacheKey(path, getToken());
  const running = inflightGets.get(key);
  if (running) return running as Promise<T>;
  const p = transport<T>(path, init, method).finally(() => inflightGets.delete(key));
  inflightGets.set(key, p);
  return p;
}

/**
 * A mutation: always hits the network, then invalidates the in-app caches for the
 * resources it changed (stale data stays on screen until the refetch lands). A
 * failure that may have reached the server (network / 5xx) invalidates too.
 */
async function mutate<T>(path: string, init: RequestInit, affects: string[]): Promise<T> {
  const refresh = () => {
    bypassHttpCache();
    affects.forEach(invalidate);
  };
  try {
    const out = await request<T>(path, init);
    refresh();
    return out;
  } catch (err) {
    if (!(err instanceof ApiError) || err.status === 0 || err.status >= 500) refresh();
    throw err;
  }
}

/** True when the browser says there is no connection at all. */
export function isOffline(): boolean {
  return typeof navigator !== "undefined" && navigator.onLine === false;
}

interface QueueSpec {
  kind: OutboxKind;
  key: string;
  method: "PUT" | "POST" | "DELETE";
  body: Record<string, unknown> | object | null;
  /** Also queue when the request failed with a network error while the browser
   *  claims to be online (only for idempotent writes). */
  onNetworkError?: boolean;
}

/**
 * Like mutate(), but a write that cannot reach the server because the device is
 * offline is parked in the offline outbox (lib/outbox.ts) and answered with
 * `fallback()` so optimistic UI keeps its result. Online behaviour is unchanged:
 * errors still throw.
 */
async function mutateOrQueue<T>(
  path: string,
  init: RequestInit,
  affects: string[],
  queue: QueueSpec,
  fallback: () => T
): Promise<T> {
  const park = async (): Promise<{ value: T } | null> => {
    const ok = await enqueueWrite({
      kind: queue.kind,
      key: queue.key,
      method: queue.method,
      path,
      body: queue.body as Record<string, unknown> | null,
    });
    return ok ? { value: fallback() } : null;
  };
  if (isOffline()) {
    const parked = await park();
    if (parked) return parked.value;
  }
  try {
    return await mutate<T>(path, init, affects);
  } catch (err) {
    if (
      err instanceof ApiError &&
      err.status === 0 &&
      (isOffline() || (queue.onNetworkError && err.message !== TIMEOUT_ERROR))
    ) {
      const parked = await park();
      if (parked) return parked.value;
    }
    throw err;
  }
}

/** Send one queued write (used by lib/offline.ts flushOutbox). */
export async function replayWrite(item: OutboxItem): Promise<SendResult> {
  try {
    await transport(
      item.path,
      { method: item.method, body: item.body ? JSON.stringify(item.body) : undefined },
      item.method
    );
    if (item.kind === "progress") invalidate("/library/");
    else invalidate(item.path.startsWith("/bookmarks") ? "/bookmarks/" : "/annotations/");
    return "done";
  } catch (err) {
    if (err instanceof ApiError) {
      if (err.status === 401 || err.status === 0) return "stop";
      if (err.status >= 500) return "retry";
      return "drop"; // the server refused it for good (book gone, bad data, ...)
    }
    return "stop";
  }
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

/** Change account preferences (currently the email-updates opt-in). */
export function updateMe(data: {
  marketing_opt_in?: boolean;
  daily_goal_minutes?: number;
  /** "Name on certificate". */
  first_name?: string;
  last_name?: string;
}): Promise<User> {
  return request("/auth/me/", { method: "PATCH", body: JSON.stringify(data) });
}

/** Public sign-in options. `google_client_id` is null when Google sign-in is off;
 *  resolves null when the endpoint is missing or unreachable (hide the button). */
export async function getAuthConfig(): Promise<AuthConfig | null> {
  try {
    return await request<AuthConfig>("/auth/config/");
  } catch {
    return null;
  }
}

/** Sign in (or sign up) with a Google ID token. Same reply as /auth/login/. */
export function googleLogin(credential: string): Promise<{ token: string; user: User }> {
  return request("/auth/google/", { method: "POST", body: JSON.stringify({ credential }) });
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
  return mutate("/auth/email/verify/", { method: "POST", body: JSON.stringify({ code }) }, [
    "/books/",
    "/library/",
  ]);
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
}): Promise<{ detail: string; username?: string }> {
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

export interface ListBooksOpts {
  page?: number;
  search?: string;
  ordering?: BookOrdering | string;
  /** Only books with that medium (sent as "1"; false/undefined = no filter). */
  has_pdf?: boolean;
  has_audio?: boolean;
  has_video?: boolean;
  /** Ask for a smaller page than the server default (the home shelves use 10). */
  page_size?: number;
  /** Category slug. */
  category?: string;
  /** Books that include this medium; a comma-separated list ("audio,video") = any of them. */
  format?: "pdf" | "audio" | "video" | string;
  /** "free" = ₹0 only, "paid" = priced only. */
  price?: "free" | "paid" | string;
  min_price?: number | string;
  max_price?: number | string;
  /** Publisher slug. */
  publisher?: string;
  /** Staff only: "published" or "draft" (ignored for everyone else). */
  status?: "published" | "draft" | string;
}

export type LibraryOrdering = "added" | "recent" | "title";
export interface LibraryOpts {
  page?: number;
  page_size?: number;
  q?: string;
  kind?: "pdf" | "audio" | "video" | string;
  /** Reading state, filtered on the server. */
  status?: "in_progress" | "not_started" | "finished" | string;
  ordering?: LibraryOrdering | string;
}

/**
 * URL paths of the cacheable reads. useApiData() takes one of these as its key
 * (the token is added for you), and mutations invalidate by path prefix, so keep
 * the path and the request in one place.
 */
export const paths = {
  books(opts: ListBooksOpts = {}): string {
    const flag = (on?: boolean) => (on ? "1" : undefined);
    return `/books/${buildQuery({
      page: opts.page,
      search: opts.search,
      ordering: opts.ordering,
      has_pdf: flag(opts.has_pdf),
      has_audio: flag(opts.has_audio),
      has_video: flag(opts.has_video),
      page_size: opts.page_size,
      category: opts.category,
      format: opts.format,
      price: opts.price,
      min_price: opts.min_price,
      max_price: opts.max_price,
      publisher: opts.publisher,
      status: opts.status || undefined,
    })}`;
  },
  book: (id: number) => `/books/${id}/`,
  categories: () => "/categories/",
  wishlist: (opts: { page?: number } = {}) => `/wishlist/${buildQuery({ page: opts.page })}`,
  streak: () => "/me/streak/",
  certificate: (bookId: number) => `/books/${bookId}/certificate/`,
  funnel: (days = 30) => `/admin/analytics/funnel/${buildQuery({ days })}`,
  reviews: (bookId: number, opts: { page?: number; mine?: boolean } = {}) =>
    `/reviews/${buildQuery({ book: bookId, page: opts.page, mine: opts.mine ? "1" : undefined })}`,
  collections: (opts: { page?: number; search?: string } = {}) =>
    `/collections/${buildQuery({ page: opts.page, search: opts.search })}`,
  collection: (slug: string) => `/collections/${encodeURIComponent(slug)}/`,
  featuredCollections: () => "/collections/featured/",
  myCollections: () => "/collections/mine/",
  publishers: (opts: { page?: number; search?: string } = {}) =>
    `/publishers/${buildQuery({ page: opts.page, search: opts.search })}`,
  publisher: (slug: string) => `/publishers/${encodeURIComponent(slug)}/`,
  library: (opts: LibraryOpts = {}) =>
    `/library/${buildQuery({
      page: opts.page,
      page_size: opts.page_size,
      q: opts.q,
      kind: opts.kind,
      status: opts.status || undefined,
      ordering: opts.ordering,
    })}`,
  payments: (opts: { page?: number } = {}) => `/payments/${buildQuery({ page: opts.page })}`,
};

export function listBooks(opts: ListBooksOpts = {}): Promise<Paginated<Book>> {
  return request(paths.books(opts));
}

export function getBook(id: number): Promise<Book> {
  return request(paths.book(id));
}

export function listCategories(): Promise<Category[]> {
  return request(paths.categories());
}

// ---- Wishlist ---------------------------------------------------------------

/** Wishlist changes flip `in_wishlist` on book rows too. */
const WISHLIST = ["/wishlist/", "/books/"];

export function listWishlist(opts: { page?: number } = {}): Promise<Paginated<Book>> {
  return request(paths.wishlist(opts));
}

export function addToWishlist(bookId: number): Promise<WishlistResult> {
  return mutate("/wishlist/", { method: "POST", body: JSON.stringify({ book: bookId }) }, WISHLIST);
}

export function removeFromWishlist(bookId: number): Promise<void> {
  return mutate(`/wishlist/${bookId}/`, { method: "DELETE" }, WISHLIST);
}

// ---- Certificates, streak, analytics ----------------------------------------

/** Every certificate the signed-in reader holds, newest first. */
export function getMyCertificates(): Promise<MyCertificate[]> {
  return request("/me/certificates/");
}

/** The signed-in reader's certificate for a book (404 until the quiz is passed). */
export function getCertificate(bookId: number): Promise<Certificate> {
  return request(paths.certificate(bookId));
}

/** Public verification lookup; the holder is a first name + last initial. */
export function getPublicCertificate(code: string): Promise<Certificate> {
  return request(`/certificates/${encodeURIComponent(code)}/`);
}

export function getStreak(): Promise<Streak> {
  return request(paths.streak());
}

/** Staff-only product funnel for the admin console. */
export function getFunnel(days = 30): Promise<FunnelReport> {
  return request(paths.funnel(days));
}

/** End-of-chapter practice questions (owners only; no answers included). */
export function getCheckpoint(bookId: number, chapterId: number): Promise<Checkpoint> {
  return request(`/books/${bookId}/checkpoint/${buildQuery({ chapter: chapterId })}`);
}

/** Mark one practice answer. Not recorded as a quiz attempt. */
export function answerCheckpoint(
  bookId: number,
  question: number,
  choice: number
): Promise<CheckpointResult> {
  return request(`/books/${bookId}/checkpoint/`, {
    method: "POST",
    body: JSON.stringify({ question, choice }),
  });
}

/** The book's quiz (owners only). Correct answers are never included. */
export function getQuiz(bookId: number): Promise<Quiz> {
  return request(`/books/${bookId}/quiz/`);
}

/** Submit answers as { questionId: choiceId }; unanswered questions count as wrong. */
export function submitQuiz(
  bookId: number,
  answers: Record<string, number>
): Promise<QuizResult> {
  return request(`/books/${bookId}/quiz/submit/`, {
    method: "POST",
    body: JSON.stringify({ answers }),
  });
}

export function listAuthors(
  opts: { page?: number; search?: string; fields?: "name" } = {}
): Promise<Paginated<Author>> {
  return request(`/authors/${buildQuery({ page: opts.page, search: opts.search, fields: opts.fields, ordering: "name" })}`);
}

export function getAuthor(id: number): Promise<Author> {
  return request(`/authors/${id}/`);
}

// ---- Commerce / Payments (Razorpay) ---------------------------------------
//
/** Everything a purchase / refund changes: ownership flags live on books and collections. */
const OWNERSHIP = ["/library/", "/payments/", "/books/", "/collections/", "/wishlist/"];

// Buying anything is a two-step server flow:
//   1. startCheckout(...)  -> a gateway order + the config to open Razorpay.
//   2. verifyPayment(...)  -> server verifies the signature and grants access.
// See store/views.py "Payments" and frontend/app/checkout/page.tsx.

/** Begin checkout for a book or a whole collection. */
export function startCheckout(
  item:
    | { item_type: "book"; book_id: number }
    | { item_type: "collection"; collection_slug: string },
  promoCode?: string
): Promise<CheckoutSession> {
  return request<CheckoutSession>("/payments/checkout/", {
    method: "POST",
    body: JSON.stringify(promoCode ? { ...item, promo_code: promoCode } : item),
  }).then((session) => {
    // A free item is granted on the spot (status "paid"): ownership just changed.
    if (session.status === "paid") OWNERSHIP.forEach(invalidate);
    return session;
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
  return mutate("/payments/verify/", { method: "POST", body: JSON.stringify(data) }, OWNERSHIP);
}

/** Price a promo code against one item without creating an order. A refusal is an
 *  ApiError (400) whose `fieldErrors.code[0]` is the reason (see lib/promo.ts). */
export function validatePromo(data: {
  code: string;
  type: "book" | "collection";
  id: number | string;
}): Promise<PromoValidation> {
  return request("/promo/validate/", { method: "POST", body: JSON.stringify(data) });
}

/** Which checkout flow is live (real gateway, test mode, or off). */
export function getPaymentConfig(): Promise<PaymentConfig> {
  return request("/payments/config/");
}

/** The current user's order history (paginated, 20 a page). */
export function getPayments(opts: { page?: number } = {}): Promise<Paginated<Payment>> {
  return request(paths.payments(opts));
}

/** One of the signed-in user's own payments (the printable receipt). */
export function getPayment(id: number): Promise<Payment> {
  return request(`/payments/${id}/`);
}

/** The current user's owned books (paginated, 20 a page). */
export function getLibrary(opts: LibraryOpts = {}): Promise<Paginated<LibraryEntry>> {
  return request(paths.library(opts));
}

// ---- Collections ----------------------------------------------------------

export function listCollections(
  opts: { page?: number; search?: string } = {}
): Promise<Paginated<Collection>> {
  return request(paths.collections(opts));
}

export function getCollection(slug: string): Promise<Collection> {
  return request(paths.collection(slug));
}

export function getFeaturedCollections(): Promise<Collection[]> {
  return request(paths.featuredCollections());
}

/** Collections the current user has purchased. */
export function getMyCollections(): Promise<Collection[]> {
  return request(paths.myCollections());
}

// Buying a collection now goes through the payment flow — see startCheckout()
// with item_type "collection".

// Admin
export function createCollection(data: FormData): Promise<Collection> {
  return mutate("/collections/", { method: "POST", body: data }, ["/collections/"]);
}

export function updateCollection(
  slug: string,
  data: FormData | Record<string, unknown>
): Promise<Collection> {
  const body = data instanceof FormData ? data : JSON.stringify(data);
  return mutate(paths.collection(slug), { method: "PATCH", body }, ["/collections/"]);
}

export function deleteCollection(slug: string): Promise<void> {
  return mutate(paths.collection(slug), { method: "DELETE" }, ["/collections/"]);
}

// ---- Reading progress -----------------------------------------------------

type ProgressUpdate = Partial<
  Pick<Progress, "last_page" | "audio_position" | "video_position" | "percent">
>;

export function getProgress(bookId: number): Promise<Progress> {
  return request(`/books/${bookId}/progress/`);
}

/** Adds the time spent with the book since the last save (see activeTime.ts). */
function withActiveTime(bookId: number, data: ProgressUpdate): ProgressUpdate & { active_seconds?: number } {
  const seconds = takeActiveSeconds(bookId);
  return seconds > 0 ? { ...data, active_seconds: seconds } : data;
}

export function saveProgress(
  bookId: number,
  progress: ProgressUpdate
): Promise<Progress> {
  const data = withActiveTime(bookId, progress);
  // The library shows progress; mark it stale (refetched only if it's on screen).
  // Offline (or unreachable) the write is queued and replayed later; the caller
  // gets the values back as if saved, so the UI carries on.
  return mutateOrQueue(
    `/books/${bookId}/progress/`,
    { method: "PUT", body: JSON.stringify(data) },
    ["/library/"],
    { kind: "progress", key: `progress:${bookId}`, method: "PUT", body: data, onNetworkError: true },
    () => ({ last_page: 1, audio_position: 0, video_position: 0, percent: 0, ...data, updated_at: new Date().toISOString() })
  );
}

/**
 * Last-chance progress save for ``pagehide``/``visibilitychange``: a plain
 * keepalive fetch survives the page unloading, which request() can't promise.
 * Fire-and-forget — it never throws and the result is ignored.
 */
export function saveProgressKeepalive(bookId: number, progress: ProgressUpdate): void {
  try {
    const data = withActiveTime(bookId, progress);
    const token = getToken();
    if (sessionReplaced || !token || typeof fetch === "undefined") return;
    if (isOffline()) {
      // Nothing will leave the device: park it for the next start / reconnect.
      void enqueueWrite({
        kind: "progress",
        key: `progress:${bookId}`,
        method: "PUT",
        path: `/books/${bookId}/progress/`,
        body: data as Record<string, unknown>,
      });
      return;
    }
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
    invalidate("/library/");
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
  medium?: MomentMedium;
  position?: number | null;
}): Promise<Bookmark> {
  return mutateOrQueue(
    "/bookmarks/",
    { method: "POST", body: JSON.stringify(data) },
    ["/bookmarks/"],
    {
      kind: "bookmark-create",
      key: `bookmark:new:${data.book}:${data.medium ?? "pdf"}:${data.position ?? data.page}`,
      method: "POST",
      body: data,
    },
    () => ({
      id: -Date.now(),
      book: data.book,
      page: data.page,
      medium: data.medium ?? "pdf",
      position: data.position ?? null,
      label: data.label ?? "",
      created_at: new Date().toISOString(),
    })
  );
}

export function deleteBookmark(id: number): Promise<void> {
  return mutateOrQueue(
    `/bookmarks/${id}/`,
    { method: "DELETE" },
    ["/bookmarks/"],
    { kind: "bookmark-delete", key: `bookmark:${id}`, method: "DELETE", body: null },
    () => undefined
  );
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
  medium?: MomentMedium;
  position?: number | null;
}): Promise<Annotation> {
  return mutateOrQueue(
    "/annotations/",
    { method: "POST", body: JSON.stringify(data) },
    ["/annotations/"],
    { kind: "annotation-create", key: `annotation:new:${data.book}:${data.page}:${Date.now()}`, method: "POST", body: data },
    () => ({
      id: -Date.now(),
      book: data.book,
      page: data.page,
      medium: data.medium ?? "pdf",
      position: data.position ?? null,
      quoted_text: data.quoted_text ?? "",
      note: data.note ?? "",
      color: (data.color ?? "yellow") as Annotation["color"],
      created_at: new Date().toISOString(),
    })
  );
}

export function deleteAnnotation(id: number): Promise<void> {
  return mutateOrQueue(
    `/annotations/${id}/`,
    { method: "DELETE" },
    ["/annotations/"],
    { kind: "annotation-delete", key: `annotation:${id}`, method: "DELETE", body: null },
    () => undefined
  );
}

// ---- Reviews --------------------------------------------------------------

/** A review changes the book's average rating too. */
const REVIEW_EFFECTS = ["/reviews/", "/books/"];

/** A page of a book's reviews (10 a page, newest first). `mine` returns only the
 *  signed-in user's own review (0 or 1 result) — don't hunt for it in page 1. */
export function listReviews(
  bookId: number,
  opts: { page?: number; mine?: boolean } = {}
): Promise<Paginated<Review>> {
  return request(paths.reviews(bookId, opts));
}

export function createReview(data: {
  book: number;
  rating: number;
  comment?: string;
}): Promise<Review> {
  return mutate("/reviews/", { method: "POST", body: JSON.stringify(data) }, REVIEW_EFFECTS);
}

/** Edit your own review (staff may edit any). */
export function updateReview(
  id: number,
  data: { rating?: number; comment?: string }
): Promise<Review> {
  return mutate(`/reviews/${id}/`, { method: "PATCH", body: JSON.stringify(data) }, REVIEW_EFFECTS);
}

export function deleteReview(id: number): Promise<void> {
  return mutate(`/reviews/${id}/`, { method: "DELETE" }, REVIEW_EFFECTS);
}

// ---- Protected media URLs -------------------------------------------------

export type MediaKind = "pdf" | "audio" | "video";
/** What a media ticket can unlock: the three media, plus the video's subtitles
 *  (kept out of MediaKind so they never become an offline download kind). */
export type TicketKind = MediaKind | "captions";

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
  kind: TicketKind
): Promise<{ ticket: string; expires_in: number }> {
  return request(`/books/${bookId}/media-ticket/`, {
    method: "POST",
    body: JSON.stringify({ kind }),
  });
}

/** Build a streaming URL from an already-issued ticket. Absolute when
 *  NEXT_PUBLIC_MEDIA_ORIGIN is set (bypassing the Next proxy), else relative. */
export function mediaUrlWithTicket(
  bookId: number,
  kind: TicketKind,
  ticket: string,
  opts: { sameOrigin?: boolean } = {}
): string {
  const endpoint = kind === "pdf" ? "file" : kind; // "audio" | "video"
  const base = opts.sameOrigin ? "" : MEDIA_ORIGIN;
  return `${base}${API_BASE}/books/${bookId}/${endpoint}/?ticket=${encodeURIComponent(ticket)}`;
}

/** The public free sample (first few pages) of a book as a PDF. No login or ticket:
 *  the server only ever serves the opening pages (see store/samples.py). */
export function sampleUrl(bookId: number): string {
  return `${API_BASE}/books/${bookId}/sample/`;
}

/** A free ~30-second audio or video clip, for anyone (see store/previews.py).
 *  Only offered for media listed in the book's `preview_media`. */
export function previewUrl(bookId: number, kind: "audio" | "video"): string {
  return `${API_BASE}/books/${bookId}/preview/${kind}/`;
}

/** The dedicated media origin, or "" when media goes through this site. */
export function mediaOrigin(): string {
  return MEDIA_ORIGIN;
}

/**
 * Everything the user may read, with file versions and sizes, for offline copies.
 * Resolves null when the server doesn't offer the endpoint (404/501): the offline
 * feature is then simply unavailable.
 */
export async function getOfflineManifest(): Promise<OfflineManifest | null> {
  try {
    return await request<OfflineManifest>("/library/offline-manifest/");
  } catch (err) {
    if (err instanceof ApiError && (err.status === 404 || err.status === 501)) return null;
    throw err;
  }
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

/** Health check for the "System setup" page (email, payments, storage...). */
export function getSystemStatus(): Promise<SystemStatus> {
  return request("/admin/system-status/");
}

/** Sends a real test message. A failed send is an ordinary `{ ok: false, detail }` answer. */
export function sendTestEmail(to?: string): Promise<{ ok: boolean; to?: string; detail?: string }> {
  return request("/admin/system-status/test-email/", {
    method: "POST",
    body: JSON.stringify(to ? { to } : {}),
  });
}

// ---- Catalogue management -------------------------------------------------

/** Book changes show up in collections (previews, counts) and the admin totals. */
const CATALOGUE = ["/books/", "/collections/", "/admin/stats/"];

/** Create a book. Pass FormData when uploading cover/PDF/audio/video files. */
export function createBook(data: FormData): Promise<Book> {
  return mutate("/books/", { method: "POST", body: data }, CATALOGUE);
}

/** Update a book (partial). FormData for media, or a plain object for quick
 *  field edits like toggling publish. */
export function updateBook(
  id: number,
  data: FormData | Record<string, unknown>
): Promise<Book> {
  const body = data instanceof FormData ? data : JSON.stringify(data);
  return mutate(`/books/${id}/`, { method: "PATCH", body }, CATALOGUE);
}

export function deleteBook(id: number): Promise<void> {
  return mutate(`/books/${id}/`, { method: "DELETE" }, CATALOGUE);
}

/** Create many books from metadata rows (no file uploads). */
export function bulkCreateBooks(
  books: Record<string, unknown>[]
): Promise<BulkResult> {
  return mutate("/books/bulk/", { method: "POST", body: JSON.stringify({ books }) }, CATALOGUE);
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
  return mutate(
    "/admin/import-youtube/",
    { method: "POST", body: JSON.stringify({ urls, price, is_published }) },
    CATALOGUE
  );
}

// ---- User management ------------------------------------------------------

export function listAdminUsers(
  opts: { page?: number; search?: string; ordering?: string; is_staff?: boolean; is_active?: boolean } = {}
): Promise<Paginated<AdminUser>> {
  const flag = (v?: boolean) => (v === undefined ? undefined : String(v));
  return request(
    `/admin/users/${buildQuery({
      page: opts.page,
      search: opts.search,
      ordering: opts.ordering,
      is_staff: flag(opts.is_staff),
      is_active: flag(opts.is_active),
    })}`
  );
}

export function updateAdminUser(
  id: number,
  data: Partial<Pick<AdminUser, "is_staff" | "is_active" | "email">>
): Promise<AdminUser> {
  return mutate(`/admin/users/${id}/`, { method: "PATCH", body: JSON.stringify(data) }, ["/admin/users/"]);
}

export function deleteAdminUser(id: number): Promise<void> {
  return mutate(`/admin/users/${id}/`, { method: "DELETE" }, ["/admin/users/", "/admin/stats/"]);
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
    });
  } catch {
    throw new ApiError(0, NETWORK_ERROR);
  }
  if (res.status === 401) dropSession();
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
  return request(paths.publishers(opts));
}

export function getPublisher(slug: string): Promise<PublisherPublic> {
  return request(paths.publisher(slug));
}

// ---- Publisher self-service -----------------------------------------------

export interface PublisherApplication {
  display_name: string;
  bio: string;
  website: string;
  /** Optional: asked for after approval. Omit (don't send "") so a rejected
   *  applicant re-applying keeps the payout details already on file. */
  payout_method?: "upi" | "bank" | "";
  payout_details?: string;
  accept_terms: boolean;
}

export function applyAsPublisher(data: PublisherApplication): Promise<PublisherProfile> {
  return mutate("/publisher/apply/", { method: "POST", body: JSON.stringify(data) }, ["/publisher/"]);
}

export function getMyPublisher(): Promise<PublisherProfile> {
  return request("/publisher/me/");
}

/** Update the profile. Pass FormData when changing the logo. */
export function updateMyPublisher(
  data: FormData | Partial<Omit<PublisherApplication, "accept_terms">>
): Promise<PublisherProfile> {
  const body = data instanceof FormData ? data : JSON.stringify(data);
  return mutate("/publisher/me/", { method: "PATCH", body }, ["/publisher/me/", "/publishers/"]);
}

/** A publisher's book change also moves the public catalogue and their dashboard. */
const PUBLISHER_BOOKS = ["/publisher/", "/books/", "/publishers/"];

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
  return mutate("/publisher/books/", { method: "POST", body: data }, PUBLISHER_BOOKS);
}

export function updateMyBook(id: number, data: FormData): Promise<PublisherBook> {
  return mutate(`/publisher/books/${id}/`, { method: "PATCH", body: data }, PUBLISHER_BOOKS);
}

export function deleteMyBook(id: number): Promise<void> {
  return mutate(`/publisher/books/${id}/`, { method: "DELETE" }, PUBLISHER_BOOKS);
}

export function submitMyBook(id: number): Promise<PublisherBook> {
  return mutate(`/publisher/books/${id}/submit/`, { method: "POST", body: "{}" }, PUBLISHER_BOOKS);
}

export function setMyBookLive(id: number, live: boolean): Promise<PublisherBook> {
  return mutate(
    `/publisher/books/${id}/${live ? "publish" : "unpublish"}/`,
    { method: "POST", body: "{}" },
    PUBLISHER_BOOKS
  );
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

const ADMIN_PUBLISHERS = ["/admin/publishers/", "/publishers/"];

export function listAdminPublishers(
  opts: { page?: number; status?: string; search?: string; ordering?: string } = {}
): Promise<Paginated<AdminPublisherRow>> {
  return request(
    `/admin/publishers/${buildQuery({
      page: opts.page,
      status: opts.status || undefined,
      search: opts.search,
      ordering: opts.ordering,
    })}`
  );
}

export function getAdminPublisher(id: number): Promise<AdminPublisher> {
  return request(`/admin/publishers/${id}/`);
}

export function updateAdminPublisher(
  id: number,
  data: { admin_note?: string; commission_override?: string | null }
): Promise<AdminPublisher> {
  return mutate(`/admin/publishers/${id}/`, { method: "PATCH", body: JSON.stringify(data) }, ADMIN_PUBLISHERS);
}

export function publisherAction(
  id: number,
  action: "approve" | "reinstate" | "reject" | "suspend",
  reason?: string
): Promise<AdminPublisher> {
  return mutate(
    `/admin/publishers/${id}/${action}/`,
    { method: "POST", body: JSON.stringify(reason !== undefined ? { reason } : {}) },
    ADMIN_PUBLISHERS
  );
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
  return mutate(
    `/admin/publishers/${id}/payouts/`,
    { method: "POST", body: JSON.stringify(data) },
    ADMIN_PUBLISHERS
  );
}

export function listBookSubmissions(
  opts: { page?: number; status?: ReviewStatus; ordering?: string } = {}
): Promise<Paginated<BookSubmission>> {
  return request(
    `/admin/book-submissions/${buildQuery({ page: opts.page, status: opts.status, ordering: opts.ordering })}`
  );
}

const SUBMISSIONS = ["/admin/book-submissions/", "/books/", "/publisher/"];

export function approveSubmission(id: number): Promise<BookSubmission> {
  return mutate(`/admin/book-submissions/${id}/approve/`, { method: "POST", body: "{}" }, SUBMISSIONS);
}

export function rejectSubmission(id: number, note: string): Promise<BookSubmission> {
  return mutate(
    `/admin/book-submissions/${id}/reject/`,
    { method: "POST", body: JSON.stringify({ note }) },
    SUBMISSIONS
  );
}

export function getPublisherReport(): Promise<PublisherReport> {
  return request("/admin/reports/publishers/");
}
