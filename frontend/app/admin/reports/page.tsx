"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { downloadCsv, getPublisherReport } from "@/lib/api";
import { friendlyError } from "@/lib/errors";
import { formatPriceExact } from "@/lib/format";
import type { PublisherReport } from "@/lib/types";
import { Alert, btnSecondary, card, muted, PageLoader, Spinner } from "@/components/ui";

const th = "px-4 py-3 font-medium";

export default function AdminReportsPage() {
  const [report, setReport] = useState<PublisherReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);

  useEffect(() => {
    getPublisherReport()
      .then(setReport)
      .catch((err) => setError(friendlyError(err, "Couldn't load the report.")));
  }, []);

  async function exportCsv() {
    setExporting(true);
    setError(null);
    try {
      await downloadCsv("/admin/reports/publishers/?export=csv", "vaasi-publisher-report.csv");
    } catch (err) {
      setError(friendlyError(err, "Couldn't export the CSV. Please try again."));
    } finally {
      setExporting(false);
    }
  }

  return (
    <div>
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-zinc-900 dark:text-zinc-100">Publisher payout report</h1>
          <p className={`text-sm ${muted}`}>Sales, commission kept by Vaasi, and what each publisher is still owed.</p>
        </div>
        <button className={btnSecondary} onClick={exportCsv} disabled={exporting || !report}>
          {exporting ? <Spinner /> : "⬇ Export CSV"}
        </button>
      </div>

      {error && <div className="mb-4"><Alert>{error}</Alert></div>}
      {!report && !error && <PageLoader />}

      {report && (
        <div className={`${card} overflow-x-auto`}>
          {report.rows.length === 0 ? (
            <p className={`py-16 text-center text-sm ${muted}`}>No publisher sales yet.</p>
          ) : (
            <table className="w-full text-sm">
              <thead className="border-b border-zinc-200 bg-zinc-50 text-left text-xs uppercase tracking-wide text-zinc-500 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-400">
                <tr>
                  <th className={th}>Publisher</th>
                  <th className={`${th} text-right`}>Sales</th>
                  <th className={`${th} text-right`}>Gross</th>
                  <th className={`${th} text-right`}>Commission</th>
                  <th className={`${th} text-right`}>Publisher share</th>
                  <th className={`${th} text-right`}>Paid out</th>
                  <th className={`${th} text-right`}>Balance due</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
                {report.rows.map((r) => (
                  <tr key={r.publisher_id}>
                    <td className="px-4 py-3">
                      <Link href={`/admin/publishers/${r.publisher_id}`} className="font-medium text-zinc-900 hover:underline dark:text-zinc-100">
                        {r.display_name}
                      </Link>
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums">{r.sales}</td>
                    <td className="px-4 py-3 text-right tabular-nums">{formatPriceExact(r.gross)}</td>
                    <td className="px-4 py-3 text-right tabular-nums">{formatPriceExact(r.commission)}</td>
                    <td className="px-4 py-3 text-right tabular-nums">{formatPriceExact(r.net)}</td>
                    <td className="px-4 py-3 text-right tabular-nums">{formatPriceExact(r.paid_out)}</td>
                    <td className="px-4 py-3 text-right font-medium tabular-nums text-zinc-900 dark:text-zinc-100">{formatPriceExact(r.balance)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot className="border-t-2 border-zinc-200 bg-zinc-50 font-semibold dark:border-zinc-700 dark:bg-zinc-950">
                <tr>
                  <td className="px-4 py-3">Total</td>
                  <td className="px-4 py-3 text-right tabular-nums">{report.totals.sales}</td>
                  <td className="px-4 py-3 text-right tabular-nums">{formatPriceExact(report.totals.gross)}</td>
                  <td className="px-4 py-3 text-right tabular-nums">{formatPriceExact(report.totals.commission)}</td>
                  <td className="px-4 py-3 text-right tabular-nums">{formatPriceExact(report.totals.net)}</td>
                  <td className="px-4 py-3 text-right tabular-nums">{formatPriceExact(report.totals.paid_out)}</td>
                  <td className="px-4 py-3 text-right tabular-nums">{formatPriceExact(report.totals.balance)}</td>
                </tr>
              </tfoot>
            </table>
          )}
        </div>
      )}
    </div>
  );
}
