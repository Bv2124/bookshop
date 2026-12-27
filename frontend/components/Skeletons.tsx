import { Skeleton, card } from "./ui";

/** Placeholder cards sized like BookCard (3:4 cover + title, author, rating, formats, price). */
export function BookGridSkeleton({ count = 8 }: { count?: number }) {
  return (
    <div
      className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4"
      role="status"
      aria-label="Loading books"
    >
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className={`${card} overflow-hidden`}>
          <Skeleton className="aspect-[3/4] w-full rounded-none" />
          <div className="space-y-2 p-3">
            <Skeleton className="h-4 w-4/5" />
            <Skeleton className="h-3 w-1/2" />
            <Skeleton className="h-3 w-2/3" />
            <Skeleton className="h-4 w-1/3" />
          </div>
        </div>
      ))}
    </div>
  );
}

/** Placeholder for a home-page shelf: heading + a row of ShelfCard-sized tiles. */
export function ShelfSkeleton({ count = 6 }: { count?: number }) {
  return (
    <div role="status" aria-label="Loading books">
      <Skeleton className="mb-1 h-6 w-40" />
      <Skeleton className="mb-3 h-4 w-56" />
      <div className="flex gap-4 overflow-hidden pb-2">
        {Array.from({ length: count }, (_, i) => (
          <div key={i} className={`${card} w-40 shrink-0 overflow-hidden sm:w-44`}>
            <Skeleton className="aspect-[3/4] w-full rounded-none" />
            <div className="space-y-2 p-3">
              <Skeleton className="h-4 w-4/5" />
              <Skeleton className="h-3 w-1/2" />
              <Skeleton className="h-3 w-2/3" />
              <Skeleton className="h-4 w-1/3" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

/** Placeholder rows for list pages (library entries, orders, publishers). */
export function RowsSkeleton({
  count = 4,
  rowClassName = "h-24",
}: {
  count?: number;
  rowClassName?: string;
}) {
  return (
    <div className="space-y-3" role="status" aria-label="Loading">
      {Array.from({ length: count }, (_, i) => (
        <Skeleton key={i} className={`w-full rounded-lg ${rowClassName}`} />
      ))}
    </div>
  );
}

/** Placeholder for the /collections card grid (16:10 art + title + 2 lines). */
export function CollectionGridSkeleton({ count = 6 }: { count?: number }) {
  return (
    <div
      className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3"
      role="status"
      aria-label="Loading collections"
    >
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className={`${card} overflow-hidden`}>
          <Skeleton className="aspect-[16/10] w-full rounded-none" />
          <div className="space-y-2 p-4">
            <Skeleton className="h-5 w-3/5" />
            <Skeleton className="h-3 w-full" />
            <Skeleton className="h-3 w-2/3" />
          </div>
        </div>
      ))}
    </div>
  );
}
