"use client";

import { useRouter } from "next/navigation";
import { useAuth } from "@/lib/auth";
import { formatPrice } from "@/lib/format";
import { btnPrimary } from "./ui";

/**
 * "Buy" call-to-action for a single book. Clicking it sends the user to the
 * dedicated /checkout screen, which runs the real Razorpay payment flow. If the
 * user isn't signed in we route through login first, returning to checkout.
 */
export default function BuyButton({
  bookId,
  price,
  className,
}: Readonly<{
  bookId: number;
  price: string;
  className?: string;
}>) {
  const { user } = useAuth();
  const router = useRouter();

  function buy() {
    const checkout = `/checkout?type=book&id=${bookId}`;
    router.push(user ? checkout : `/login?next=${encodeURIComponent(checkout)}`);
  }

  return (
    <div className={className}>
      <button onClick={buy} className={btnPrimary}>
        {`Buy · ${formatPrice(price)}`}
      </button>
    </div>
  );
}
