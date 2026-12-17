import type { EarningEntry } from "@/lib/types";
import { formatPriceExact } from "@/lib/format";
import { Badge } from "@/components/ui";

/** Ledger rows: sales are positive, refund reversals negative. */
export default function EarningsTable({ rows }: { rows: EarningEntry[] }) {
  return (
    <table className="w-full text-sm">
      <thead className="border-b border-zinc-200 bg-zinc-50 text-left text-xs uppercase tracking-wide text-zinc-500 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-400">
        <tr>
          <th className="px-4 py-3 font-medium">Date</th>
          <th className="px-4 py-3 font-medium">Book</th>
          <th className="px-4 py-3 text-right font-medium">Gross</th>
          <th className="px-4 py-3 text-right font-medium">Commission</th>
          <th className="px-4 py-3 text-right font-medium">Your share</th>
          <th className="px-4 py-3 font-medium">Payout</th>
        </tr>
      </thead>
      <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
        {rows.map((r) => (
          <tr key={r.id}>
            <td className="whitespace-nowrap px-4 py-3 text-zinc-600 dark:text-zinc-400">
              {new Date(r.created_at).toLocaleDateString()}
            </td>
            <td className="px-4 py-3 text-zinc-900 dark:text-zinc-100">
              {r.book_title}{" "}
              {r.kind === "refund" && <Badge tone="red">Refund</Badge>}
            </td>
            <td className="px-4 py-3 text-right tabular-nums">{formatPriceExact(r.gross)}</td>
            <td className="px-4 py-3 text-right tabular-nums text-zinc-500 dark:text-zinc-400">
              {formatPriceExact(r.commission)} <span className="text-xs">({Number(r.commission_percent)}%)</span>
            </td>
            <td className="px-4 py-3 text-right font-medium tabular-nums text-zinc-900 dark:text-zinc-100">
              {formatPriceExact(r.net)}
            </td>
            <td className="px-4 py-3">
              {r.paid ? <Badge tone="green">Paid out</Badge> : <Badge tone="amber">Balance</Badge>}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
