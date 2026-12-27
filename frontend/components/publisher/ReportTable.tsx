import { formatPriceExact } from "@/lib/format";

export const thCls = "px-4 py-3 font-medium";
/** Header row for tables that sit flush inside a card: no tinted band, just a hairline,
 *  so the table reads as part of the card rather than a separate block. */
export const theadCls =
  "border-y border-zinc-100 text-left text-xs uppercase tracking-wide text-zinc-500 dark:border-zinc-800 dark:text-zinc-400";
/** Body rows: hairline dividers and a soft hover so the eye can follow a row. */
export const tbodyCls =
  "divide-y divide-zinc-100 dark:divide-zinc-800 [&>tr]:transition-colors [&>tr:hover]:bg-zinc-50/70 dark:[&>tr:hover]:bg-zinc-800/40";

interface Row {
  key: string | number;
  name: string;
  sales: number;
  gross: string;
  commission: string;
  net: string;
}

/** Shared sales table: one row per month or per book. */
export default function ReportTable({ nameHeader, rows }: { nameHeader: string; rows: Row[] }) {
  return (
    <table className="w-full text-sm">
      <thead className={theadCls}>
        <tr>
          <th className={thCls}>{nameHeader}</th>
          <th className={`${thCls} text-right`}>Sales</th>
          <th className={`${thCls} text-right`}>Gross</th>
          <th className={`${thCls} text-right`}>Commission</th>
          <th className={`${thCls} text-right`}>Your share</th>
        </tr>
      </thead>
      <tbody className={tbodyCls}>
        {rows.map((r) => (
          <tr key={r.key}>
            <td className="px-4 py-3 text-zinc-900 dark:text-zinc-100">{r.name}</td>
            <td className="px-4 py-3 text-right tabular-nums">{r.sales}</td>
            <td className="px-4 py-3 text-right tabular-nums">{formatPriceExact(r.gross)}</td>
            <td className="px-4 py-3 text-right tabular-nums text-zinc-500 dark:text-zinc-400">{formatPriceExact(r.commission)}</td>
            <td className="px-4 py-3 text-right font-medium tabular-nums text-zinc-900 dark:text-zinc-100">{formatPriceExact(r.net)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
