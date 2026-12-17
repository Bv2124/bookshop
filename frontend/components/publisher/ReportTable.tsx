import { formatPriceExact } from "@/lib/format";

export const thCls = "px-4 py-3 font-medium";
export const theadCls =
  "border-b border-zinc-200 bg-zinc-50 text-left text-xs uppercase tracking-wide text-zinc-500 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-400";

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
      <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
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
