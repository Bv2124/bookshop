"use client";

import { useEffect, useState } from "react";
import { downloadCsv, getMySalesReport } from "@/lib/api";
import { friendlyError } from "@/lib/errors";
import { IconDownload } from "@/components/admin/icons";
import type { SalesReport } from "@/lib/types";
import ReportTable from "@/components/publisher/ReportTable";
import { DashCard, PageHeader } from "@/components/PageKit";
import { Alert, btnSecondary, muted, PageLoader, Spinner } from "@/components/ui";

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
    <div className="space-y-4">
      <PageHeader
        className="!mb-2"
        title="Sales reports"
        subtitle="Refunds are already netted out of these figures."
        actions={
          <button className={btnSecondary} onClick={exportCsv} disabled={exporting || !report}>
            {exporting ? <Spinner /> : <><IconDownload /> Export CSV</>}
          </button>
        }
      />

      {error && <Alert>{error}</Alert>}
      {!report && !error && <PageLoader />}

      {report && (
        <>
          <DashCard title="By month" index={1} id="monthly">
            {report.monthly.length === 0 ? (
              <p className={`py-10 text-center text-sm ${muted}`}>No sales yet.</p>
            ) : (
              <div className="-mx-5 -mb-5 overflow-x-auto">
                <ReportTable
                  nameHeader="Month"
                  rows={report.monthly.map((m) => ({ key: m.month, name: m.month, ...m }))}
                />
              </div>
            )}
          </DashCard>

          <DashCard title="By book" index={2} id="bybook">
            {report.by_book.length === 0 ? (
              <p className={`py-10 text-center text-sm ${muted}`}>No sales yet.</p>
            ) : (
              <div className="-mx-5 -mb-5 overflow-x-auto">
                <ReportTable
                  nameHeader="Book"
                  rows={report.by_book.map((b) => ({ key: b.book_id, name: b.title, ...b }))}
                />
              </div>
            )}
          </DashCard>
        </>
      )}
    </div>
  );
}
