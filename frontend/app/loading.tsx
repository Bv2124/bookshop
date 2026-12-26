import Container from "@/components/Container";
import { RowsSkeleton } from "@/components/Skeletons";
import { Skeleton } from "@/components/ui";

// Shown by Next while a route segment is loading (navigations between pages).
// Pages draw their own skeletons once they mount, so this one is just light
// placeholder blocks, not the animated loader.
export default function Loading() {
  return (
    <Container className="space-y-5">
      <Skeleton className="h-8 w-48" />
      <RowsSkeleton count={3} rowClassName="h-28" />
    </Container>
  );
}
