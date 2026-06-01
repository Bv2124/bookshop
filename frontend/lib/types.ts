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
  /** Only present on the detail endpoint. */
  reviews?: Review[];
  /** External video URL — only returned to owners on the detail endpoint. */
  video_url?: string;
}

export interface Author {
  id: number;
  name: string;
  bio: string;
  books?: Book[];
}

export interface User {
  id: number;
  username: string;
  email: string;
  is_staff: boolean;
}

export interface Progress {
  last_page: number;
  audio_position: number;
  video_position: number;
  percent: number;
  updated_at: string;
}

export interface LibraryEntry {
  book: Book;
  progress: Progress | null;
  purchased_at: string;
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
