// Four reassurances a first-time visitor wants answered before they sign up. Every
// line restates something the product already does (₹0 books are granted at
// checkout, purchases are permanent, Razorpay handles payment).
const ITEMS = [
  { icon: "🎁", title: "Free books to start", text: "No payment needed" },
  { icon: "♾️", title: "Buy once, keep forever", text: "Saved to your library" },
  { icon: "📱", title: "Any device", text: "Read, listen & watch" },
  { icon: "🔒", title: "Secure checkout", text: "Powered by Razorpay" },
];

export default function TrustStrip({ hasFree = true }: { hasFree?: boolean }) {
  const items = hasFree ? ITEMS : ITEMS.slice(1);
  return (
    <ul className="grid grid-cols-2 gap-x-4 gap-y-3 rounded-2xl border border-zinc-200 bg-white/80 px-5 py-4 shadow-sm backdrop-blur sm:grid-cols-[repeat(auto-fit,minmax(11rem,1fr))] dark:border-white/10 dark:bg-white/5">
      {items.map((i) => (
        <li key={i.title} className="flex items-center gap-3">
          <span aria-hidden className="text-2xl">
            {i.icon}
          </span>
          <span className="min-w-0">
            <span className="block text-sm font-semibold text-zinc-900 dark:text-white">{i.title}</span>
            <span className="block text-xs text-zinc-600 dark:text-zinc-400">{i.text}</span>
          </span>
        </li>
      ))}
    </ul>
  );
}
