"use client";

import { useEffect, useState } from "react";
import { downloadCsv, getMySalesReport } from "@/lib/api";
import { friendlyError } from "@/lib/errors";
import type { SalesReport } from "@/lib/types";
import ReportTable from "@/components/publisher/ReportTable";
import { Alert, btnSecondary, card, muted, PageLoader, Spinner } from "@/components/ui";

export default function PublisherReportsPage() {
  const [report, setReport] = useState<SalesReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);

  useEffect(() => {
    getMySalesReport()
      .then(setReport)
      .catch((err) => setError(friendlyError(err, "Couldn't load your sales report.")));
  }, []);

  async function exportCsv() {
    setExporting(true);
    setError(null);
    try {
      await downloadCsv("/publisher/reports/sales/?export=csv", "vaasi-sales-report.csv");
    } catch (err) {
      setError(friendlyError(err, "Couldn't export the CSV. Please try again."));
    } finally {
      setExporting(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-zinc-900 dark:text-zinc-100">Sales reports</h1>
          <p className={`text-sm ${muted}`}>Refunds are already netted out of these figures.</p>
        </div>
        <button className={btnSecondary} onClick={exportCsv} disabled={exporting || !report}>
          {exporting ? <Spinner /> : "⬇ Export CSV"}
        </button>
      </div>

      {error && <Alert>{error}</Alert>}
      {!report && !error && <PageLoader />}

      {report && (
        <>
          <section className={`${card} overflow-x-auto`} aria-labelledby="monthly-heading">
            <h2 id="monthly-heading" className="px-5 pt-5 text-sm font-semibold text-zinc-900 dark:text-zinc-100">By month</h2>
            {report.monthly.length === 0 ? (
              <p className={`py-10 text-center text-sm ${muted}`}>No sales yet.</p>
            ) : (
              <div className="mt-3">
                <ReportTable
                  nameHeader="Month"
                  rows={report.monthly.map((m) => ({ key: m.month, name: m.month, ...m }))}
                />
              </div>
            )}
          </section>

          <section className={`${card} overflow-x-auto`} aria-labelledby="bybook-heading">
            <h2 id="bybook-heading" className="px-5 pt-5 text-sm font-semibold text-zinc-900 dark:text-zinc-100">By book</h2>
            {report.by_book.length === 0 ? (
              <p className={`py-10 text-center text-sm ${muted}`}>No sales yet.</p>
            ) : (
              <div className="mt-3">
                <ReportTable
                  nameHeader="Book"
                  rows={report.by_book.map((b) => ({ key: b.book_id, name: b.title, ...b }))}
                />
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}
