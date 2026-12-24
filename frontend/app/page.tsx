import HomeClient from "@/components/home/HomeClient";
import { paths } from "@/lib/api";
import { SHELF_QUERIES } from "@/lib/homeShelves";
import type { HomeShelves, ShelfName } from "@/lib/homeShelves";
import { serverGet } from "@/lib/server/api";
import type { Book, Paginated } from "@/lib/types";

/** The public shelves are fetched here (cached for 60 s) so the covers are in the
 *  first HTML. A shelf that fails here is simply loaded in the browser. */
export default async function Home() {
  const names = Object.keys(SHELF_QUERIES) as ShelfName[];
  const results = await Promise.all(
    names.map((name) => serverGet<Paginated<Book>>(paths.books(SHELF_QUERIES[name]), 60))
  );
  const initial: HomeShelves = {};
  results.forEach((result, i) => {
    if (result.ok) initial[names[i]] = result.data;
  });
  return <HomeClient initial={initial} />;
}
