"use client";

import { useRouter } from "next/navigation";
import { useAuth } from "@/lib/auth";
import { priceLabel } from "@/lib/format";
import { btnPrimary } from "./ui";

/**
 * "Buy" call-to-action for a single book. Clicking it sends the user to the
 * dedicated /checkout screen, which runs the real Razorpay payment flow (or
 * grants a ₹0 book straight away). If the user isn't signed in we route
 * through login first, returning to checkout.
 */
export default function BuyButton({
  bookId,
  price,
  inStock = true,
  className,
}: Readonly<{
  bookId: number;
  price: string;
  /** Book.in_stock — the backend refuses checkout when it's false. */
  inStock?: boolean;
  className?: string;
}>) {
  const { user } = useAuth();
  const router = useRouter();

  function buy() {
    const checkout = `/checkout?type=book&id=${bookId}`;
    router.push(user ? checkout : `/login?next=${encodeURIComponent(checkout)}`);
  }

  if (!inStock) {
    return (
      <div className={className}>
        <button type="button" className={btnPrimary} disabled>
          Currently unavailable
        </button>
      </div>
    );
  }

  return (
    <div className={className}>
      <button type="button" onClick={buy} className={btnPrimary}>
        {Number(price) === 0 ? "Get for free" : `Buy · ${priceLabel(price)}`}
      </button>
    </div>
  );
}
