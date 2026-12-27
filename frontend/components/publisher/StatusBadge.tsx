import type { PublisherStatus, ReviewStatus } from "@/lib/types";
import { Badge } from "@/components/ui";

// ONE status → label/tone map for the admin console and the publisher studio, so a
// colour always means the same thing (Law of similarity):
//   green = live / OK · amber = pending, needs attention · red = blocked or refused only
//   zinc = neutral (Draft, Hidden) · outline = roles and labels.

type Tone = "green" | "red" | "zinc" | "amber" | "blue" | "violet" | "outline";

const PUBLISHER: Record<PublisherStatus, { label: string; tone: Tone }> = {
  pending: { label: "Pending review", tone: "amber" },
  approved: { label: "Approved", tone: "green" },
  rejected: { label: "Rejected", tone: "red" },
  suspended: { label: "Suspended", tone: "red" },
};

export function PublisherStatusBadge({ status }: { status: PublisherStatus }) {
  const s = PUBLISHER[status];
  return <Badge tone={s.tone}>{s.label}</Badge>;
}

export const REVIEW: Record<ReviewStatus, { label: string; tone: Tone }> = {
  draft: { label: "Draft", tone: "zinc" },
  pending: { label: "In review", tone: "amber" },
  approved: { label: "Approved", tone: "green" },
  rejected: { label: "Changes requested", tone: "red" },
};

export function ReviewStatusBadge({ status }: { status: ReviewStatus }) {
  const s = REVIEW[status];
  return <Badge tone={s.tone}>{s.label}</Badge>;
}

/** Admin catalogue: a book is either live in the store or a draft (never red). */
export function BookStatusBadge({ published }: { published: boolean }) {
  return published ? <Badge tone="green">Live</Badge> : <Badge tone="zinc">Draft</Badge>;
}

/** A publisher's book as ONE status (review state + store visibility), instead of
 *  separate Review and Store columns (Occam). */
export function publisherBookStatus(b: { review_status: ReviewStatus; is_published: boolean }): {
  label: string;
  tone: Tone;
} {
  if (b.review_status === "approved") {
    return b.is_published ? { label: "Live", tone: "green" } : { label: "Approved · hidden", tone: "zinc" };
  }
  return REVIEW[b.review_status];
}

export function PublisherBookStatusBadge({
  book,
}: {
  book: { review_status: ReviewStatus; is_published: boolean };
}) {
  const s = publisherBookStatus(book);
  return <Badge tone={s.tone}>{s.label}</Badge>;
}

/** Roles are labels, not states: outline badges. */
export function RoleBadge({ superuser, staff }: { superuser: boolean; staff: boolean }) {
  if (superuser) return <Badge tone="outline">Superuser</Badge>;
  if (staff) return <Badge tone="outline">Admin</Badge>;
  return <Badge tone="zinc">Member</Badge>;
}

export function AccountStatusBadge({ active }: { active: boolean }) {
  return active ? <Badge tone="green">Active</Badge> : <Badge tone="red">Disabled</Badge>;
}
