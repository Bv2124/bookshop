"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ApiError, purchaseBook } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { btnPrimary, Spinner } from "./ui";

export default function BuyButton({
  bookId,
  price,
  onPurchased,
  className,
}: {
  bookId: number;
  price: string;
  onPurchased?: () => void;
  className?: string;
}) {
  const { user } = useAuth();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function buy() {
    // Not logged in → send to login, then back to this book.
    if (!user) {
      router.push(`/login?next=${encodeURIComponent(`/books/${bookId}`)}`);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await purchaseBook(bookId);
      onPurchased?.();
      router.refresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Purchase failed.");
      setBusy(false);
    }
  }

  return (
    <div className={className}>
      <button onClick={buy} className={btnPrimary} disabled={busy}>
        {busy ? <Spinner /> : `Buy · $${price}`}
      </button>
      {error && <p className="mt-1 text-sm text-red-600">{error}</p>}
    </div>
  );
}
