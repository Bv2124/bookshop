"use client";

import { useRouter } from "next/navigation";
import { useAuth } from "@/lib/auth";
import { priceLabel } from "@/lib/format";
import { btnCta } from "./ui";

/**
 * "Buy" call-to-action for a single book: the page's one conversion button
 * (btnCta, the brand violet). Clicking it sends the user to the dedicated
 * /checkout screen, which runs the real Razorpay payment flow (or grants a ₹0
 * book straight away). If the user isn't signed in we route through login first,
 * returning to checkout.
 */
export default function BuyButton({
  bookId,
  price,
  inStock = true,
  className,
  buttonClassName = "",
  showPrice = true,
  label,
}: Readonly<{
  bookId: number;
  price: string;
  /** Book.in_stock — the backend refuses checkout when it's false. */
  inStock?: boolean;
  className?: string;
  /** Extra classes on the button itself (e.g. `w-full`). */
  buttonClassName?: string;
  /** Put the price in the label. Off where the price is already printed next to it. */
  showPrice?: boolean;
  /** Replaces the whole label (e.g. a second Buy at the end of the page). */
  label?: string;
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
        <button type="button" className={`${btnCta} ${buttonClassName}`} disabled>
          Currently unavailable
        </button>
      </div>
    );
  }

  const free = Number(price) === 0;
  return (
    <div className={className}>
      <button type="button" onClick={buy} className={`${btnCta} ${buttonClassName}`}>
        {label ?? (free ? "Get for free" : showPrice ? `Buy · ${priceLabel(price)}` : "Buy now")}
      </button>
    </div>
  );
}
