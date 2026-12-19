// "What's new" items — shared by the home page cards and the navbar ticker so the
// two never drift apart.
export type NewsItem = {
  tag: string;
  title: string;
  text: string;
  gradient: string;
  icon: string;
};

export const NEWS: NewsItem[] = [
  {
    tag: "New",
    title: "Audiobooks have arrived",
    text: "Listen on the go — your position syncs automatically.",
    gradient: "from-indigo-500 to-purple-600",
    icon: "🎧",
  },
  {
    tag: "Feature",
    title: "Highlights & notes",
    text: "Mark up any page and find all your notes in one place.",
    gradient: "from-emerald-500 to-teal-600",
    icon: "🖍",
  },
  {
    tag: "Comfort",
    title: "Light, sepia & dark",
    text: "Read comfortably day or night with reader themes.",
    gradient: "from-amber-500 to-rose-600",
    icon: "🌙",
  },
  {
    tag: "Reader",
    title: "Pick up where you left off",
    text: "Every book remembers your last page and timestamp.",
    gradient: "from-sky-500 to-blue-600",
    icon: "🔖",
  },
  {
    tag: "New",
    title: "Meet Micky",
    text: "Ask our chat assistant anything about Vaasi, right from your dashboard.",
    gradient: "from-fuchsia-500 to-indigo-600",
    icon: "💬",
  },
];
