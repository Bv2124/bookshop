// Shapes mirror the Django REST Framework serializers in store/serializers.py.

export interface Book {
  id: number;
  title: string;
  /** DecimalField is serialized as a string by DRF, e.g. "19.99". */
  price: string;
  /** ISO date, e.g. "2024-01-31". */
  published: string;
  in_stock: boolean;
  /** Write field: the author's id. */
  author: number;
  /** Read-only convenience field from the serializer. */
  author_name?: string;
  description: string;
  cover_image: string | null;
  /** ~400px-wide webp (≈5× smaller than cover_image): use for cards and lists. */
  cover_thumb?: string | null;
  has_pdf: boolean;
  has_audio: boolean;
  has_video: boolean;
  audio_duration: number | null;
  video_duration: number | null;
  page_count: number | null;
  is_published: boolean;
  average_rating: number | null;
  /** True when the current (authenticated) user owns the book. */
  is_owned: boolean;
  /** External video URL — only returned to owners on the detail endpoint. */
  video_url?: string;
  /** The marketplace publisher who sells this book (null = sold by Vaasi). */
  publisher_name?: string | null;
  publisher_slug?: string | null;
  /** Detail endpoint only: true when a quiz exists for this book. */
  has_quiz?: boolean;
  /** True when the first pages are free for anyone (GET /api/books/{id}/sample/). */
  has_sample?: boolean;
  /** How many opening pages the free sample contains (0 = no sample). */
  sample_pages?: number;
  /** The page the free sample starts on (1 = the beginning). */
  sample_start_page?: number;
  /** Media with a free ~30-second clip for anyone (GET /api/books/{id}/preview/{kind}/). */
  preview_media?: PreviewKind[];
  /** Store category (null = uncategorised). */
  category?: BookCategory | null;
  /** Number of reviews behind `average_rating`. */
  review_count?: number;
  /** Distinct readers who own the book (social proof; shown from 3 up). */
  readers_count?: number;
  /** True when the signed-in user has this book on their wishlist. */
  in_wishlist?: boolean;
  /** Detail endpoint only: published books related to this one. */
  related_books?: Book[];
  /** Detail endpoint only: external further-learning links. */
  links?: BookLink[];
  /** Detail endpoint only: chapters, located in each format. */
  chapters?: BookChapter[];
  /** Detail endpoint only: the video has WebVTT subtitles. */
  has_captions?: boolean;
}

export type PreviewKind = "audio" | "video";

/** Where a chapter starts in each format (null = not in that format). */
export interface BookChapter {
  id: number;
  title: string;
  position: number;
  page: number | null;
  audio_start: number | null;
  video_start: number | null;
}

export interface BookCategory {
  id: number;
  name: string;
  slug: string;
}

/** GET /categories/ — a category plus how many published books it holds. A
 *  sub-category names its parent's slug; a top-level one has ``parent: null`` and a
 *  count that includes its sub-categories' books. */
export interface Category extends BookCategory {
  /** Parent category slug, null for a top-level category. */
  parent?: string | null;
  book_count: number;
}

export type BookLinkKind = "article" | "video" | "course" | "book" | "tool";

export interface BookLink {
  id: number;
  title: string;
  url: string;
  kind: BookLinkKind;
  description: string;
}

export interface QuizChoice {
  id: number;
  text: string;
}

export interface QuizQuestion {
  id: number;
  text: string;
  position: number;
  choices: QuizChoice[];
}

export interface Quiz {
  id: number;
  title: string;
  description: string;
  pass_percent: number;
  question_count: number;
  attempts: number;
  best_percent: number | null;
  passed: boolean;
  questions: QuizQuestion[];
}

export interface QuizQuestionResult {
  question_id: number;
  chosen_choice_id: number | null;
  correct_choice_id: number;
  correct: boolean;
  explanation: string;
}

export interface QuizResult {
  attempt_id: number;
  score: number;
  total: number;
  percent: number;
  passed: boolean;
  pass_percent: number;
  best_percent: number;
  results: QuizQuestionResult[];
  /** Set once the quiz has been passed (null before). */
  certificate_code?: string | null;
}

/** GET /books/{id}/certificate/ and the public GET /certificates/{code}/. */
export interface Certificate {
  code: string;
  holder_name: string;
  book_title: string;
  author: string;
  score: number;
  issued_at: string;
  /** Site path of the public verification page, e.g. "/certificates/ABC123". */
  verify_url_path: string;
}

/** GET /me/certificates/: the reader's own certificates, newest first. */
export interface MyCertificate extends Certificate {
  book_id: number;
}

/** GET /me/streak/. */
export interface Streak {
  current_streak: number;
  longest_streak: number;
  active_days_last_30: number;
  today_active: boolean;
  /** Seconds spent with books today (for the daily goal). */
  today_seconds?: number;
  /** The reader's daily goal in minutes (0 = none). */
  daily_goal_minutes?: number;
  /** Seven flags, oldest first, the last one being today. */
  last_7: boolean[];
}

/** GET /auth/config/ — `google_client_id` is null when Google sign-in is off. */
export interface AuthConfig {
  google_client_id: string | null;
}

/** GET /admin/analytics/funnel/. */
export interface FunnelReport {
  days: number;
  since: string;
  events: { name: string; count: number; unique_users: number; unique_visitors: number }[];
  funnel: {
    name: string;
    visitors: number;
    rate_from_previous: number | null;
    rate_from_first: number | null;
  }[];
  preview?: {
    steps: { name: string; visitors: number; rate_from_first: number | null }[];
    buy_rate: Record<"peeked" | "not_peeked", { viewers: number; buyers: number; rate: number | null }>;
  };
  top_viewed_books: { book_id: number; title: string; views: number }[];
  client_errors: number;
  /** Started vs finished, per format (unique signed-in users). */
  completion?: { format: "read" | "listen" | "watch"; started: number; completed: number; rate: number | null }[];
}

/** GET /books/{id}/checkpoint/?chapter= - end-of-chapter practice questions. */
export interface Checkpoint {
  questions: { id: number; text: string; choices: { id: number; text: string }[] }[];
}

export interface CheckpointResult {
  question_id: number;
  correct: boolean;
  correct_choice_id: number;
  explanation: string;
}

/** GET /sitemap-data/ (server side only). */
export interface SitemapData {
  books: { id: number; updated_at: string }[];
  collections: { slug: string; updated_at: string }[];
  publishers: { slug: string }[];
}

/** POST /wishlist/ reply. */
export interface WishlistResult {
  book: number;
  in_wishlist: boolean;
  created_at: string;
}

export interface Author {
  id: number;
  name: string;
  bio: string;
  books?: Book[];
}

export interface Collection {
  id: number;
  title: string;
  slug: string;
  description: string;
  tagline: string;
  /** Bundle price (string, DRF decimal). "0.00" when not sold as a bundle. */
  price: string;
  /** Free to read for any signed-in user. */
  is_open: boolean;
  is_published: boolean;
  /** Surfaced in the home-screen brochure carousel. */
  is_featured: boolean;
  cover_image: string | null;
  promo_image: string | null;
  promo_video_url: string;
  promo_audio: string | null;
  book_count: number;
  /** Up to 5 cover URLs for the card collage. */
  preview_covers: string[];
  /** True when the user can read everything inside (free, bought bundle, staff). */
  is_owned: boolean;
  /** Per-user reading roll-up. Only present on the "my collections" endpoint. */
  my_progress?: {
    total: number;
    started: number;
    finished: number;
    percent: number;
  } | null;
  created_at: string;
  /** Only present on the detail endpoint — the ordered books. */
  books?: Book[];
  /** Detail endpoint only: what checkout will charge this user — the bundle price
   *  prorated by the books they don't own yet ("complete the collection"). Same
   *  format as `price`; equals it for anonymous users / owners of nothing. */
  price_for_you?: string;
  /** Detail endpoint only: books in the bundle this user can already read. */
  owned_count?: number;
}

export interface User {
  id: number;
  username: string;
  email: string;
  is_staff: boolean;
  /** Superusers additionally manage accounts; staff can only view them. */
  is_superuser: boolean;
  /** Whether the CURRENT email address has been confirmed by code. */
  email_verified: boolean;
  /** Marketplace seller application state; null = never applied. */
  publisher_status?: PublisherStatus | null;
  /** Opted in to product/offer emails (PATCH /auth/me/). */
  marketing_opt_in?: boolean;
  /** Minutes a day the reader is aiming for (0 = no goal). */
  daily_goal_minutes?: number;
  /** "Name on certificate" (PATCH /auth/me/); "" when not set. */
  first_name?: string;
  last_name?: string;
}

export interface Progress {
  last_page: number;
  audio_position: number;
  video_position: number;
  percent: number;
  /** Format of the last save: "read" | "listen" | "watch" ("" before any). */
  last_medium?: "read" | "listen" | "watch" | "";
  updated_at: string;
}

/** How a library book was acquired; "purchase" wins over "collection" over
 *  "free" when a book qualifies several ways. */
export type LibrarySource = "purchase" | "collection" | "free";

export interface LibraryEntry {
  book: Book;
  progress: Progress | null;
  purchased_at: string;
  source: LibrarySource;
  /** When the reader last opened it (null = never opened). */
  last_opened_at?: string | null;
}

/** pdf = a page; audio / video = a moment (``position`` seconds). */
export type MomentMedium = "pdf" | "audio" | "video";

export interface Bookmark {
  id: number;
  book: number;
  page: number;
  medium?: MomentMedium;
  position?: number | null;
  label: string;
  created_at: string;
}

export type AnnotationColor = "yellow" | "green" | "blue" | "pink";

export interface Annotation {
  id: number;
  book: number;
  page: number;
  medium?: MomentMedium;
  position?: number | null;
  quoted_text: string;
  note: string;
  color: AnnotationColor;
  created_at: string;
}

export interface Review {
  id: number;
  book: number;
  username: string;
  rating: number;
  comment: string;
  created_at: string;
}

/** DRF PageNumberPagination envelope. */
export interface Paginated<T> {
  count: number;
  next: string | null;
  previous: string | null;
  results: T[];
  /** Book search only: a spelling suggestion when a search found nothing. */
  did_you_mean?: string | null;
}

// ---- Payments (Razorpay)--------------------------------------------------

/** A record of a payment attempt, mirroring store.serializers.PaymentSerializer. */
export interface Payment {
  id: number;
  kind: "book" | "collection";
  description: string;
  book: number | null;
  collection: number | null;
  /** Slug of the collection, so a pending order can link back to checkout. */
  collection_slug: string | null;
  /** Decimal string in the store currency, e.g. "199.00". */
  amount: string;
  currency: string;
  /** "free" = a ₹0 item granted without a charge. */
  gateway: "razorpay" | "dev" | "free";
  gateway_order_id: string;
  gateway_payment_id: string;
  status: "created" | "paid" | "failed" | "refunded";
  created_at: string;
  /** Promo code used on this order, "" when none. */
  promo_code?: string;
  /** Rupee amount taken off by the promo code, e.g. "40.00" ("0.00" when none). */
  discount_amount?: string;
}

/**
 * Everything the browser needs to complete a checkout, returned by
 * POST /payments/checkout/. ``provider`` decides the flow:
 *   - "razorpay": open Razorpay Checkout with key_id + order_id.
 *   - "dev":      developer flow (no real charge) — confirm via /payments/verify/.
 *   - "free":     a ₹0 item, already granted (status "paid") — skip verify and
 *                 show success straight away.
 */
export interface CheckoutSession {
  payment_id: number;
  provider: "razorpay" | "dev" | "free";
  /** Present for "free" sessions ("paid"): the item is already yours. */
  status?: Payment["status"];
  order_id: string;
  /** Amount in the smallest currency unit (paise) — what Razorpay expects. */
  amount: number;
  /** Human rupee string for our own UI, e.g. "199.00". */
  amount_display: string;
  currency: string;
  description: string;
  // Razorpay-only fields:
  key_id?: string;
  name?: string;
  prefill?: { name: string; email: string };
  /** Present only when a promo code was applied. */
  promo_code?: string;
  discount_display?: string;
  original_display?: string;
}

/** Why POST /promo/validate/ refused a code (and the `promo_<reason>` checkout codes). */
export type PromoReason =
  | "invalid"
  | "not_started"
  | "expired"
  | "used_up"
  | "not_applicable"
  | "already_used"
  | "min_amount";

/** POST /promo/validate/ — 200 body. All amounts are decimal-rupee strings. */
export interface PromoValidation {
  valid: true;
  code: string;
  description: string;
  discount: string;
  original: string;
  final: string;
  currency: string;
}

/** GET /payments/config/ — which checkout flow the server will run. */
export interface PaymentConfig {
  /** "live" = real Razorpay; "dev" = test mode, no money taken; "unavailable" = payments off. */
  mode: "live" | "dev" | "unavailable";
  currency: string;
}

/** Response of POST /auth/register/ — no token until the email is confirmed. */
export interface RegisterResult {
  verification_required: true;
  username: string;
  email: string;
}

/** Response of POST /payments/verify/. */
export interface VerifyResult {
  detail: string;
  payment: Payment;
}

// ---- Admin console --------------------------------------------------------

export interface AdminUser {
  id: number;
  username: string;
  email: string;
  is_staff: boolean;
  is_active: boolean;
  is_superuser: boolean;
  date_joined: string;
  last_login: string | null;
  purchase_count: number;
  /** Whether the CURRENT email address has been confirmed by code. */
  email_verified: boolean;
}

export type SystemCheckStatus = "ok" | "warn" | "error";

export interface SystemCheck {
  id: string;
  label: string;
  status: SystemCheckStatus;
  detail: string;
  /** What to change (an environment variable, usually). Empty when nothing is wrong. */
  fix: string;
}

/** Admin "System setup" health check. Secrets are never included, only whether they're set. */
export interface SystemStatus {
  checks: SystemCheck[];
  email: {
    mode: "smtp" | "brevo" | "console";
    host: string;
    port: number | null;
    use_tls: boolean;
    use_ssl: boolean;
    user: string;
    has_password: boolean;
    from_address: string;
    async_send: boolean;
  };
  site_url: string;
  debug: boolean;
  can_email_anyone: boolean;
  own_email: string;
}

export interface AdminStats {
  books: number;
  published_books: number;
  draft_books: number;
  collections: number;
  users: number;
  staff: number;
  purchases: number;
  revenue: number;
  /** Verified revenue in the last 7 days and the 7 days before (string decimals). */
  revenue_7d?: string | number;
  revenue_prev_7d?: string | number;
  with_pdf: number;
  with_audio: number;
  with_video: number;
  /** Publisher marketplace queues (staff dashboard). */
  pending_publishers?: number;
  pending_books?: number;
  publisher_balance_due?: string;
  recent_purchases: {
    username: string;
    book_title: string;
    price_paid: string;
    purchased_at: string;
  }[];
}

export interface YouTubeInfo {
  video_id: string;
  title: string;
  author_name: string;
  thumbnail_url: string;
  embed_url: string;
  watch_url: string;
}

/** Result of a bulk/import operation: some rows may succeed, some fail. */
export interface BulkResult {
  created: Book[];
  errors: { index?: number; url?: string; error?: string; errors?: unknown }[];
}

// ---- Publishers (marketplace sellers) --------------------------------------

export type PublisherStatus = "pending" | "approved" | "rejected" | "suspended";
export type ReviewStatus = "draft" | "pending" | "approved" | "rejected";
export type PayoutMethod = "upi" | "bank" | "";

/** Public listing row (GET /publishers/). */
export interface PublisherCard {
  id: number;
  display_name: string;
  slug: string;
  bio: string;
  logo: string | null;
  book_count: number;
}

/** Public profile (GET /publishers/{slug}/). */
export interface PublisherPublic extends PublisherCard {
  website: string;
  books: Book[];
}

/** The signed-in user's own publisher profile. */
export interface PublisherProfile {
  id: number;
  display_name: string;
  slug: string;
  bio: string;
  website: string;
  logo: string | null;
  status: PublisherStatus;
  status_note: string;
  /** Effective commission taken by the platform, e.g. "20.00". */
  commission_percent: string;
  payout_method: PayoutMethod;
  payout_details: string;
  created_at: string;
  approved_at: string | null;
}

/** A book as the publisher who owns it sees it. */
export interface PublisherBook {
  id: number;
  sample_pages?: number;
  sample_start_page?: number;
  title: string;
  author: number;
  author_name: string;
  price: string;
  published: string;
  description: string;
  cover_image: string | null;
  cover_thumb?: string | null;
  has_pdf: boolean;
  has_audio: boolean;
  has_video: boolean;
  video_url: string;
  page_count: number | null;
  audio_duration: number | null;
  video_duration: number | null;
  in_stock: boolean;
  is_published: boolean;
  review_status: ReviewStatus;
  review_note: string;
  sales_count: number;
  created_at: string;
}

/** One ledger line: a sale (positive) or a refund reversal (negative). */
export interface EarningEntry {
  id: number;
  kind: "sale" | "refund";
  book_title: string;
  gross: string;
  commission_percent: string;
  commission: string;
  net: string;
  paid: boolean;
  payout_id: number | null;
  created_at: string;
}

export interface Payout {
  id: number;
  amount: string;
  reference: string;
  note: string;
  created_at: string;
  entry_count: number;
}

export interface PublisherSummary {
  commission_percent: string;
  balance: string;
  lifetime_net: string;
  paid_out: string;
  sales_count: number;
  books: Record<ReviewStatus, number>;
  recent: EarningEntry[];
}

export interface SalesReport {
  monthly: { month: string; sales: number; gross: string; commission: string; net: string }[];
  by_book: {
    book_id: number;
    title: string;
    sales: number;
    gross: string;
    commission: string;
    net: string;
  }[];
}

/** Admin: one row of the publishers table. */
export interface AdminPublisherRow {
  id: number;
  user: { id: number; username: string; email: string; email_verified: boolean };
  display_name: string;
  slug: string;
  status: PublisherStatus;
  commission_percent: string;
  book_count: number;
  pending_books: number;
  balance: string;
  lifetime_net: string;
  created_at: string;
}

export interface AdminPublisher extends AdminPublisherRow {
  bio: string;
  website: string;
  logo: string | null;
  status_note: string;
  admin_note: string;
  payout_method: PayoutMethod;
  payout_details: string;
  paid_out: string;
  /** Per-publisher override of the default commission (null = use default). */
  commission_override: string | null;
  default_commission_percent: string;
  approved_at: string | null;
}

/** Admin: a book waiting for (or past) review. */
export interface BookSubmission {
  id: number;
  title: string;
  author_name: string;
  price: string;
  description: string;
  cover_image: string | null;
  cover_thumb?: string | null;
  has_pdf: boolean;
  has_audio: boolean;
  has_video: boolean;
  video_url: string;
  review_status: ReviewStatus;
  review_note: string;
  created_at: string;
  publisher: { id: number; display_name: string; slug: string };
  /** null = never approved (a new submission); else what differs from the
   *  version an admin last approved (empty list = nothing review-relevant). */
  changes_since_approval: SubmissionChange[] | null;
}

/** One review-relevant field that changed since the last approval. Files (PDF,
 *  audio, video, cover, video link) report `before: null` and an `after` of
 *  "replaced" / "added" / "removed". */
export interface SubmissionChange {
  field: string;
  label: string;
  before: string | null;
  after: string;
}

export interface PublisherReportRow {
  publisher_id: number;
  display_name: string;
  sales: number;
  gross: string;
  commission: string;
  net: string;
  paid_out: string;
  balance: string;
}

export interface PublisherReport {
  rows: PublisherReportRow[];
  totals: Omit<PublisherReportRow, "publisher_id" | "display_name">;
}
