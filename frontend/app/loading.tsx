import Container from "@/components/Container";
import { RowsSkeleton } from "@/components/Skeletons";
import { Skeleton } from "@/components/ui";

// Shown by Next while a route segment is loading (navigations between pages).
// Pages draw their own skeletons once they mount, so this one is just light
// placeholder blocks, not the animated loader. Rounded like the cards they stand
// in for, and faded in so a quick navigation doesn't flash grey blocks.
export default function Loading() {
  return (
    <Container className="anim-fade-up space-y-5">
      <Skeleton className="h-8 w-48 rounded-lg" />
      <RowsSkeleton count={3} rowClassName="h-28 rounded-2xl!" />
    </Container>
  );
}
