import { PageLoader } from "@/components/ui";

// Shown by Next while a route segment is loading (navigations between pages).
export default function Loading() {
  return <PageLoader className="min-h-[50vh]" />;
}
