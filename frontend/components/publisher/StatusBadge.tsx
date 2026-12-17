import type { PublisherStatus, ReviewStatus } from "@/lib/types";
import { Badge } from "@/components/ui";

const PUBLISHER_LABEL: Record<PublisherStatus, string> = {
  pending: "Pending review",
  approved: "Approved",
  rejected: "Rejected",
  suspended: "Suspended",
};

const PUBLISHER_TONE: Record<PublisherStatus, "green" | "red" | "zinc" | "amber"> = {
  pending: "amber",
  approved: "green",
  rejected: "red",
  suspended: "red",
};

export function PublisherStatusBadge({ status }: { status: PublisherStatus }) {
  return <Badge tone={PUBLISHER_TONE[status]}>{PUBLISHER_LABEL[status]}</Badge>;
}

const REVIEW_LABEL: Record<ReviewStatus, string> = {
  draft: "Draft",
  pending: "In review",
  approved: "Approved",
  rejected: "Changes requested",
};

const REVIEW_TONE: Record<ReviewStatus, "green" | "red" | "zinc" | "amber"> = {
  draft: "zinc",
  pending: "amber",
  approved: "green",
  rejected: "red",
};

export function ReviewStatusBadge({ status }: { status: ReviewStatus }) {
  return <Badge tone={REVIEW_TONE[status]}>{REVIEW_LABEL[status]}</Badge>;
}
