"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { downloadCsv, getPublisherReport } from "@/lib/api";
import { friendlyError } from "@/lib/errors";
import { IconDownload } from "@/components/admin/icons";
import { formatPriceExact } from "@/lib/format";
import type { PublisherReport } from "@/lib/types";
import { PageHeader, StatCard } from "@/components/PageKit";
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
    <div className="space-y-4">
      <PageHeader
        className="!mb-2"
        title="Publisher payout report"
        subtitle="Sales, commission kept by Vaasi, and what each publisher is still owed."
        actions={
          <button className={btnSecondary} onClick={exportCsv} disabled={exporting || !report}>
            {exporting ? <Spinner /> : <><IconDownload /> Export CSV</>}
          </button>
        }
      />

      {error && <Alert>{error}</Alert>}
      {!report && !error && <PageLoader />}

      {report && report.rows.length > 0 && (
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          <StatCard
            index={0}
            label="Gross"
            value={Number(report.totals.gross) || 0}
            format={formatPriceExact}
            hint={`${report.totals.sales} sales`}
            accent="bg-indigo-500"
          />
          <StatCard
            index={1}
            label="Commission"
            value={Number(report.totals.commission) || 0}
            format={formatPriceExact}
            hint="Kept by Vaasi"
            accent="bg-violet-500"
          />
          <StatCard
            index={2}
            label="Paid out"
            value={Number(report.totals.paid_out) || 0}
            format={formatPriceExact}
            accent="bg-emerald-500"
          />
          <StatCard
            index={3}
            label="Balance due"
            value={Number(report.totals.balance) || 0}
            format={formatPriceExact}
            hint="Owed to publishers"
            accent="bg-teal-500"
          />
        </div>
      )}

      {report && (
        <div
          style={{ animationDelay: "240ms" }}
          className={`${card} anim-fade-up overflow-x-auto`}
        >
          {report.rows.length === 0 ? (
            <p className={`py-16 text-center text-sm ${muted}`}>No publisher sales yet.</p>
          ) : (
            <table className="w-full text-sm">
              <thead className="border-b border-zinc-100 text-left text-xs uppercase tracking-wide text-zinc-500 dark:border-zinc-800 dark:text-zinc-400">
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
                  <tr key={r.publisher_id} className="transition-colors hover:bg-zinc-50 dark:hover:bg-zinc-800/40">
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
              <tfoot className="border-t border-zinc-200 font-semibold text-zinc-900 dark:border-zinc-700 dark:text-zinc-100">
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
