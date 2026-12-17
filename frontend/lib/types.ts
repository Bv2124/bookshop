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
}

export interface Progress {
  last_page: number;
  audio_position: number;
  video_position: number;
  percent: number;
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
}

export interface Bookmark {
  id: number;
  book: number;
  page: number;
  label: string;
  created_at: string;
}

export type AnnotationColor = "yellow" | "green" | "blue" | "pink";

export interface Annotation {
  id: number;
  book: number;
  page: number;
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
}

// ---- Payments (Razorpay) --------------------------------------------------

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

export interface AdminStats {
  books: number;
  published_books: number;
  draft_books: number;
  collections: number;
  users: number;
  staff: number;
  purchases: number;
  revenue: number;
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
  title: string;
  author: number;
  author_name: string;
  price: string;
  published: string;
  description: string;
  cover_image: string | null;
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
  has_pdf: boolean;
  has_audio: boolean;
  has_video: boolean;
  video_url: string;
  review_status: ReviewStatus;
  review_note: string;
  created_at: string;
  publisher: { id: number; display_name: string; slug: string };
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
