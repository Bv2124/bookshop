import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { serverGet } from "@/lib/server/api";
import { SITE_URL } from "@/lib/site";
import PrintButton from "@/components/PrintButton";
import CertificateShare from "@/components/CertificateShare";
import Container from "@/components/Container";
import { btnSecondary, card } from "@/components/ui";
import type { Certificate } from "@/lib/types";

type Props = { params: Promise<{ code: string }> };

// A certificate never changes once issued, so a few minutes of caching is plenty.
const fetchCertificate = (code: string) =>
  serverGet<Certificate>(`/certificates/${encodeURIComponent(code)}/`, 300);

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { code } = await params;
  const res = await fetchCertificate(code);
  if (!res.ok && res.status === 404) notFound();
  if (!res.ok) return { title: "Certificate of completion | Vaasi" };
  const c = res.data;
  const title = `Certificate of completion — ${c.book_title}`;
  const description = `${c.holder_name} completed the quiz for “${c.book_title}” on Vaasi.`;
  return {
    title,
    description,
    alternates: { canonical: `/certificates/${c.code}` },
    openGraph: { title, description, url: `/certificates/${c.code}`, type: "website", siteName: "Vaasi" },
    twitter: { card: "summary", title, description },
  };
}

const dateFmt = new Intl.DateTimeFormat("en-IN", { dateStyle: "long", timeZone: "Asia/Kolkata" });

export default async function CertificatePage({ params }: Props) {
  const { code } = await params;
  const res = await fetchCertificate(code);
  if (!res.ok && res.status === 404) notFound();
  if (!res.ok)
    return (
      <Container className="max-w-xl">
        <div className={`${card} anim-fade-up space-y-4 p-10 text-center`}>
          <p className="text-zinc-700 dark:text-zinc-300">
            We couldn&apos;t load this certificate right now. Please try again in a moment.
          </p>
          <Link href="/" className={btnSecondary}>
            Go home
          </Link>
        </div>
      </Container>
    );

  const c = res.data;
  const verifyUrl = `${SITE_URL.replace(/\/+$/, "")}${c.verify_url_path}`;

  return (
    <Container className="max-w-3xl space-y-5">
      {/* The certificate is always light-on-white so a printout looks the same in dark mode. */}
      <article
        aria-label="Certificate of completion"
        className="certificate anim-fade-up rounded-lg border-[6px] border-double border-amber-700/70 bg-white p-8 text-center text-zinc-900 shadow-md sm:p-12"
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/icon_transparent.webp" alt="Vaasi" width={435} height={200} className="mx-auto h-12 w-auto" />
        <p className="mt-2 font-serif text-lg font-bold tracking-tight">vaasi</p>

        <h1 className="mt-6 font-serif text-3xl font-bold tracking-wide text-amber-800 sm:text-4xl">
          Certificate of completion
        </h1>
        <p className="mt-6 text-sm uppercase tracking-widest text-zinc-600">This certifies that</p>
        <p className="mt-2 font-serif text-3xl font-semibold sm:text-4xl">{c.holder_name}</p>
        <p className="mt-6 text-sm uppercase tracking-widest text-zinc-600">has successfully completed the quiz for</p>
        <p className="mt-2 font-serif text-2xl font-semibold sm:text-3xl">{c.book_title}</p>
        {c.author && <p className="mt-1 text-zinc-600">by {c.author}</p>}

        <dl className="mx-auto mt-8 grid max-w-md grid-cols-3 gap-4 border-t border-zinc-200 pt-6 text-sm">
          <div>
            <dt className="text-xs uppercase tracking-wide text-zinc-600">Score</dt>
            <dd className="mt-1 text-lg font-semibold">{Math.round(c.score)}%</dd>
          </div>
          <div>
            <dt className="text-xs uppercase tracking-wide text-zinc-600">Issued</dt>
            <dd className="mt-1 text-lg font-semibold">
              <time dateTime={c.issued_at}>{dateFmt.format(new Date(c.issued_at))}</time>
            </dd>
          </div>
          <div>
            <dt className="text-xs uppercase tracking-wide text-zinc-600">Certificate no.</dt>
            <dd className="mt-1 break-all font-mono text-sm font-semibold">{c.code}</dd>
          </div>
        </dl>

        <p className="mt-8 text-xs text-zinc-600">
          Verify this certificate at <span className="break-all font-medium text-zinc-800">{verifyUrl}</span>
        </p>
      </article>

      <div className="no-print anim-fade-up" style={{ animationDelay: "120ms" }}>
        <CertificateShare url={verifyUrl} code={c.code} bookTitle={c.book_title} issuedAt={c.issued_at} />
      </div>

      <div className="no-print anim-fade-up flex flex-wrap justify-center gap-3" style={{ animationDelay: "150ms" }}>
        <PrintButton />
        <Link href="/books" className={btnSecondary}>
          Find your next book
        </Link>
      </div>
    </Container>
  );
}
