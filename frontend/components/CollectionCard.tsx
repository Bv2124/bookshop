"use client";

import Link from "next/link";
import type { Collection } from "@/lib/types";
import { priceLabel } from "@/lib/format";
import ProgressBar from "./ProgressBar";
import { FORMAT_ICON, Icon } from "./FormatIcon";
import { muted } from "./ui";

/* eslint-disable @next/next/no-img-element */

function CoverStack({ collection }: { collection: Collection }) {
  const covers = collection.preview_covers.slice(0, 3);
  if (covers.length === 0) {
    return (
      <div className="flex aspect-[16/10] items-center justify-center bg-gradient-to-br from-zinc-100 to-zinc-200 text-zinc-400 dark:from-zinc-800 dark:to-zinc-900 dark:text-zinc-500" aria-hidden="true">
        <Icon d={FORMAT_ICON.read} className="h-10 w-10" />
      </div>
    );
  }
  return (
    <div className="flex aspect-[16/10] items-end justify-center gap-2 overflow-hidden bg-gradient-to-br from-zinc-50 to-zinc-200 px-4 pt-5 dark:from-zinc-800 dark:to-zinc-950">
      {covers.map((src, i) => (
        <img
          key={i}
          src={src}
          alt=""
          loading="lazy"
          decoding="async"
          width={150}
          height={200}
          // Keep each mini cover at its real 3:4 shape (height-driven) so nothing is
          // cropped: a fixed width with object-cover cut the printed titles off
          // ("lephant Dream").
          className="aspect-[3/4] h-[82%] w-auto max-w-[30%] rounded-t-md object-contain shadow-md ring-1 ring-black/5 dark:ring-white/10"
          style={{ transform: `translateY(${i === 1 ? "-8px" : "0"})` }}
        />
      ))}
    </div>
  );
}

/** Minimalist collection card for the /collections grid. */
const GREEN_BADGE =
  "bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300";

export default function CollectionCard({ collection }: { collection: Collection }) {
  const access = collection.is_open
    ? { label: "Free", cls: GREEN_BADGE }
    : collection.is_owned
      ? { label: "Owned", cls: "bg-violet-100 text-violet-700 dark:bg-violet-950/60 dark:text-violet-300" }
      : Number(collection.price) > 0
        ? {
            label: priceLabel(collection.price),
            cls: "bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900",
          }
        : { label: "Browse", cls: "bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-400" };

  return (
    <Link
      href={`/collections/${collection.slug}`}
      className="group block h-full overflow-hidden rounded-lg border border-zinc-200 bg-white shadow-sm transition duration-300 hover:-translate-y-0.5 hover:shadow-md dark:border-zinc-800 dark:bg-zinc-900"
    >
      <div className="relative">
        <CoverStack collection={collection} />
        <span className={`absolute right-3 top-3 rounded-full px-2.5 py-1 text-xs font-semibold ${access.cls}`}>
          {access.label}
        </span>
        {!collection.is_published && (
          <span className="absolute left-3 top-3 rounded-full bg-amber-100 px-2.5 py-1 text-xs font-semibold text-amber-700 dark:bg-amber-950/60 dark:text-amber-300">
            Draft
          </span>
        )}
      </div>
      <div className="p-4">
        <h3 className="font-semibold text-zinc-900 dark:text-zinc-100 group-hover:underline">{collection.title}</h3>
        <p className="mt-0.5 line-clamp-2 text-sm text-zinc-500 dark:text-zinc-400">
          {collection.tagline || collection.description || "A curated reading collection."}
        </p>
        <p className={`mt-2 text-xs font-medium ${muted}`}>
          {collection.book_count} book{collection.book_count === 1 ? "" : "s"}
        </p>

        {collection.my_progress && collection.my_progress.total > 0 && (
          <div className="mt-3">
            <ProgressBar percent={collection.my_progress.percent} />
            <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
              {collection.my_progress.started} of {collection.my_progress.total} started
              {collection.my_progress.finished > 0 &&
                ` · ${collection.my_progress.finished} finished`}
            </p>
          </div>
        )}
      </div>
    </Link>
  );
}
