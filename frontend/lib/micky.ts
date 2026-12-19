// Micky — the in-app assistant. A small, offline knowledge base + keyword matcher:
// no network calls, no API key, nothing leaves the browser. Every answer below is
// taken from how the site actually behaves (pages, policies, settings defaults), so
// when a feature changes, change its topic here too.

export type Audience = "admin" | "publisher" | "member";

export interface MickyLink {
  label: string;
  href: string;
}

interface Topic {
  id: string;
  /** Short label used for follow-up suggestion chips. */
  title: string;
  /** Lower-case words / phrases that should trigger this topic. */
  keywords: string[];
  answer: string;
  links?: MickyLink[];
  /** Topics for a specific dashboard get a boost when that audience is asking. */
  audience?: Audience;
}

export interface MickyReply {
  text: string;
  links: MickyLink[];
  /** Up to three follow-up questions the user can tap. */
  suggestions: string[];
}

export const MICKY_NAME = "Micky";

const TOPICS: Topic[] = [
  {
    id: "about",
    title: "What is Vaasi?",
    keywords: ["vaasi", "about", "what is this", "what is vaasi", "overview", "this site", "this website", "platform", "bookshop", "what can i do", "what do you do"],
    answer:
      "Vaasi is a digital bookstore where you read, listen and watch books online.\n" +
      "• Browse the Store and buy a single book or a whole collection, priced in Indian Rupees (₹).\n" +
      "• Once you own a book you can read the PDF, listen to the audiobook or watch the video edition in your browser.\n" +
      "• Your page, audio position and video position are saved, and you can bookmark, highlight, add notes and review.\n" +
      "• Approved publishers can sell their own books and earn from every sale.",
    links: [{ label: "Browse the Store", href: "/books" }],
  },
  {
    id: "signup",
    title: "How do I sign up?",
    keywords: ["sign up", "signup", "register", "registration", "create account", "create an account", "new account", "join", "new user"],
    answer:
      "Creating an account takes a minute:\n" +
      "• Choose a username, enter your email (twice) and a password.\n" +
      "• Passwords need at least 8 characters, can't be a common password, can't be only numbers and can't be too similar to your username.\n" +
      "• We email a 6-digit code to confirm the address. You must enter it before you can sign in.",
    links: [{ label: "Create an account", href: "/register" }],
  },
  {
    id: "verify",
    title: "My verification code didn't arrive",
    keywords: ["verification", "verify", "verify email", "code", "otp", "6-digit", "six digit", "didn't get", "not received", "resend", "expired code", "code expired", "wrong code"],
    answer:
      "About the 6-digit email code:\n" +
      "• It expires after 10 minutes and works once.\n" +
      "• You get 5 attempts per code, after which it is burned and you need a new one.\n" +
      "• \"Resend code\" becomes available 60 seconds after the last one was sent.\n" +
      "• Check your spam folder, and make sure the address you signed up with is spelled correctly. If it's wrong, sign up again with the same username.",
    links: [{ label: "Verify email", href: "/verify-email" }],
  },
  {
    id: "login",
    title: "I can't log in / account locked",
    keywords: ["login", "log in", "sign in", "signin", "locked", "lockout", "locked out", "too many attempts", "cannot login", "can't login", "wrong password"],
    answer:
      "Sign in with your username and password.\n" +
      "• After 10 wrong passwords an account is locked for 15 minutes by default (this protects against guessing).\n" +
      "• If you've forgotten your password, use \"Forgot password\" on the login page.\n" +
      "• New accounts must verify their email first.",
    links: [
      { label: "Log in", href: "/login" },
      { label: "Forgot password", href: "/forgot-password" },
    ],
  },
  {
    id: "password",
    title: "Reset or change my password",
    keywords: ["forgot", "forgot password", "reset password", "reset", "change password", "new password", "password"],
    answer:
      "• Forgot it? Open \"Forgot password\", enter your account email and use the emailed code to set a new one.\n" +
      "• Know it and want a new one? Go to Account → Change password.\n" +
      "• Changing your password signs you out everywhere else.",
    links: [
      { label: "Forgot password", href: "/forgot-password" },
      { label: "Account", href: "/account" },
    ],
  },
  {
    id: "buying",
    title: "How do I buy a book?",
    keywords: ["buy", "purchase", "checkout", "pay", "payment", "razorpay", "price", "prices", "inr", "rupee", "rupees", "cost", "free book", "upi", "card", "test mode"],
    answer:
      "Buying a book:\n" +
      "• Open the book and press Buy, then pay on the checkout page. Prices are in Indian Rupees (₹) and charged through Razorpay.\n" +
      "• The book appears in My Library as soon as Razorpay confirms the payment.\n" +
      "• Free (₹0) items are added to your library immediately, with no charge.\n" +
      "• On a test/developer server the checkout says \"TEST MODE\": no real money is taken.",
    links: [
      { label: "Store", href: "/books" },
      { label: "My Library", href: "/library" },
    ],
  },
  {
    id: "collections",
    title: "What are collections?",
    keywords: ["collection", "collections", "bundle", "bundles", "brochure", "featured", "shelf", "series"],
    answer:
      "A collection is a curated bundle of books.\n" +
      "• You can buy the whole collection at its bundle price instead of book by book.\n" +
      "• Some collections are \"open\": every book in them is free to read for signed-in members.\n" +
      "• Featured collections appear in the rotating brochure on the home page.",
    links: [{ label: "Collections", href: "/collections" }],
  },
  {
    id: "library",
    title: "Where are my books?",
    keywords: ["library", "my library", "my books", "owned", "continue reading", "progress", "resume", "where are my books", "bought"],
    answer:
      "Everything you own is in My Library: each book shows a progress bar and a \"Continue reading / listening / watching\" button that jumps back to where you stopped. Collections you bought have their own tab.",
    links: [{ label: "My Library", href: "/library" }],
  },
  {
    id: "reader",
    title: "How does the PDF reader work?",
    keywords: ["read", "reader", "reading", "pdf", "page", "zoom", "sepia", "dark mode reader", "reader theme", "single page", "fullscreen", "full screen"],
    answer:
      "The reader opens your PDF in the browser:\n" +
      "• Jump to any page, zoom in and out, and go fullscreen.\n" +
      "• Choose a Light, Sepia or Dark reading theme and a page layout.\n" +
      "• Your last page is remembered, so Continue reading brings you back to it.\n" +
      "• Paid files are streamed only to the people who own the book.",
    links: [{ label: "My Library", href: "/library" }],
  },
  {
    id: "notes",
    title: "Bookmarks, highlights & notes",
    keywords: ["bookmark", "bookmarks", "highlight", "highlights", "note", "notes", "annotate", "annotation", "mark", "underline"],
    answer:
      "In the reader:\n" +
      "• Bookmark: press the bookmark button to save the current page (press it again to remove it). Open \"Bookmarks\" to jump between them.\n" +
      "• Highlight: select some text, press Highlight, pick a colour (yellow, green, blue or pink) and add an optional note.\n" +
      "• Open \"Notes\" to see all your highlights and notes for the book in one place.",
  },
  {
    id: "audio",
    title: "Audiobooks",
    keywords: ["audio", "audiobook", "audiobooks", "listen", "listening", "speed", "playback", "podcast", "narration"],
    answer:
      "Books with an audiobook have a Listen button.\n" +
      "• Play/pause, skip back 15 seconds or forward 30 seconds, or drag the progress bar.\n" +
      "• Speeds from 0.75× to 2×.\n" +
      "• Your position is saved automatically, so Continue listening resumes where you left off.",
  },
  {
    id: "video",
    title: "Video editions",
    keywords: ["video", "videos", "watch", "watching", "youtube", "lesson", "lessons", "film"],
    answer:
      "Some books come with a video edition. Press Watch to play it in the browser; it supports seeking and remembers where you stopped. Videos are either uploaded files or linked from a video host.",
  },
  {
    id: "reviews",
    title: "Ratings & reviews",
    keywords: ["review", "reviews", "rating", "ratings", "rate", "stars", "star", "feedback", "top rated"],
    answer:
      "Every book page shows its average rating and reviews.\n" +
      "• Rate from 1 to 5 stars and optionally write a comment.\n" +
      "• One review per book per person; you can edit or delete your own.\n" +
      "• In the Store you can sort by \"Top rated\".",
    links: [{ label: "Store", href: "/books" }],
  },
  {
    id: "search",
    title: "Search & sort the Store",
    keywords: ["search", "find a book", "sort", "filter", "newest", "price low", "price high", "author search", "catalogue", "catalog", "browse"],
    answer:
      "The Store has a search box (title or author) and a sort menu: Title A→Z, Newest, Top rated, Price low→high and Price high→low.",
    links: [{ label: "Store", href: "/books" }],
  },
  {
    id: "quiz",
    title: "Study quizzes",
    keywords: ["quiz", "quizzes", "test yourself", "study", "exam", "score", "pass mark", "further learning"],
    answer:
      "Some books you own include a short study quiz. It shows an explanation for each answer, a pass mark, your attempts and your best score. Look for the \"Take the quiz\" card on the book page.",
  },
  {
    id: "orders",
    title: "My orders & receipts",
    keywords: ["order", "orders", "receipt", "invoice", "history", "payment history", "transactions", "order id", "failed payment", "payment failed"],
    answer:
      "The Orders page lists every payment with its status and order id. If a payment fails you aren't charged. If money left your account but the order didn't complete, it is normally reversed within 5–7 working days; if it isn't, contact support with the order id.",
    links: [{ label: "Orders", href: "/orders" }],
  },
  {
    id: "refunds",
    title: "Refund policy",
    keywords: ["refund", "refunds", "money back", "cancel", "cancellation", "return", "charged twice", "double charged", "wrong charge"],
    answer:
      "Digital items can't be returned, so purchases are generally final. We refund if:\n" +
      "• you were charged more than once for the same item,\n" +
      "• you were charged but the item never reached your library, or\n" +
      "• the file is broken or materially different from its description and we can't fix it.\n" +
      "Contact us within 7 days with your order id. Approved refunds go back to the original payment method via Razorpay (banks usually take 5–7 working days).",
    links: [
      { label: "Refund policy", href: "/refunds" },
      { label: "Contact", href: "/contact" },
    ],
  },
  {
    id: "contact",
    title: "Contact support",
    keywords: ["contact", "support", "help", "email us", "problem", "issue", "complaint", "reach", "talk to a human", "human", "customer care"],
    answer:
      "You can reach support from the Contact page — we usually reply within two working days. To get a quick answer include your username, the order id (from Orders), and what you expected versus what happened.",
    links: [{ label: "Contact", href: "/contact" }],
  },
  {
    id: "account",
    title: "My account",
    keywords: ["account", "profile", "my account", "email address", "change email", "username", "settings"],
    answer:
      "Your Account page is where you check or verify your email address and change your password. Staff and publishers also get their dashboard link in the top bar.",
    links: [{ label: "Account", href: "/account" }],
  },
  {
    id: "theme",
    title: "Dark mode",
    keywords: ["dark", "light", "theme", "dark mode", "night", "appearance", "colour scheme", "color scheme"],
    answer:
      "Use the three-way switch in the top bar: light, system (follows your device) or dark. The reader has its own Light / Sepia / Dark theme too.",
  },
  {
    id: "security",
    title: "Privacy & file security",
    keywords: ["privacy", "secure", "security", "safe", "protected", "download", "piracy", "data", "personal data", "private"],
    answer:
      "Paid PDFs, audio and video are never public: they're stored outside the public folder and streamed only to people who own the book (with seek support for audio and video). Passwords are hashed, email codes are never stored in plain text, and repeated wrong logins are rate-limited.",
    links: [{ label: "Privacy policy", href: "/privacy" }],
  },
  {
    id: "terms",
    title: "Terms of use",
    keywords: ["terms", "terms of use", "conditions", "legal", "licence", "license", "share my account", "copyright"],
    answer:
      "In short: you're buying a personal licence to read, listen or watch — not to copy or share the files. Keep your password private, and note that a title may be withdrawn from sale (if you already own it, it stays in your library).",
    links: [{ label: "Terms", href: "/terms" }],
  },
  {
    id: "news",
    title: "What's new on Vaasi?",
    keywords: ["new updates", "updates", "what's new", "whats new", "news", "ticker", "marquee", "latest", "new feature", "new features", "announcement"],
    answer:
      "The red \"New Updates\" bar under the top navigation scrolls the latest features slowly from right to left, nonstop. The home page has the full \"What's new\" cards: audiobooks, highlights & notes, reader themes, resume-where-you-left-off, and now me, Micky.",
    links: [{ label: "What's new", href: "/#whats-new" }],
  },
  {
    id: "publisher-apply",
    title: "How do I sell my books?",
    keywords: ["sell", "sell books", "sell on vaasi", "become a publisher", "publisher", "publishers", "seller", "apply", "application", "author", "my own books"],
    answer:
      "Anyone with an account can apply to sell:\n" +
      "• Use \"Sell on Vaasi\" and fill in the application. We review every application.\n" +
      "• Once approved you get the Publisher dashboard: My books, Add a book, Earnings, Reports and Profile.\n" +
      "• You must own or be licensed to sell everything you upload.",
    links: [
      { label: "Apply to sell", href: "/publisher/apply" },
      { label: "Publisher terms", href: "/terms#publisher-terms" },
    ],
    audience: "publisher",
  },
  {
    id: "publisher-books",
    title: "Adding & managing my books",
    keywords: ["add a book", "upload", "submit book", "my books", "book review", "approved", "rejected", "pending", "edit book", "unpublish", "delete book", "cover", "publish"],
    answer:
      "To list a book, use Add a book: enter title, author, price and description, then add a cover and any of PDF, audiobook or video.\n" +
      "• New books go to review before they appear in the Store.\n" +
      "• Changing the price or files of an approved book sends it back to review, and it stays hidden until approved again.\n" +
      "• A book readers already own can't be deleted — unpublish it instead; readers keep access.",
    links: [
      { label: "My books", href: "/publisher/books" },
      { label: "Add a book", href: "/publisher/books/new" },
    ],
    audience: "publisher",
  },
  {
    id: "publisher-earnings",
    title: "Earnings, commission & payouts",
    keywords: ["earnings", "earning", "commission", "payout", "payouts", "balance", "ledger", "paid out", "get paid", "be paid", "paid", "pay me", "withdraw", "transfer", "settlement", "upi", "bank", "money", "revenue share", "how much"],
    answer:
      "How publisher money works:\n" +
      "• Readers pay Vaasi. For each sale we keep a commission (20% by default, and your own rate is shown on your Profile) and credit the rest to your balance.\n" +
      "• Earnings lists every sale with gross, commission and your share. Refunds show as negative rows.\n" +
      "• We pay your balance out manually to the UPI ID or bank account on your Profile, and record each transfer with its reference under Payouts.",
    links: [
      { label: "Earnings", href: "/publisher/earnings" },
      { label: "Profile", href: "/publisher/profile" },
    ],
    audience: "publisher",
  },
  {
    id: "publisher-reports",
    title: "Sales reports & CSV export",
    keywords: ["report", "reports", "csv", "export", "monthly", "by month", "by book", "sales report", "download report", "analytics"],
    answer:
      "Publisher → Reports shows your sales by month and by book (gross, commission, your share, with refunds already netted out). Press \"Export CSV\" to download the sales report for a spreadsheet.",
    links: [{ label: "Reports", href: "/publisher/reports" }],
    audience: "publisher",
  },
  {
    id: "admin-dashboard",
    title: "What's on the admin dashboard?",
    keywords: ["admin", "admin dashboard", "dashboard", "console", "stats", "statistics", "overview of vaasi", "kpi", "numbers", "media coverage", "recent purchases"],
    answer:
      "The Admin Dashboard summarises the store:\n" +
      "• Cards for Books (live vs draft), Collections, Users, Purchases and verified Revenue (dev and free orders are excluded).\n" +
      "• Marketplace cards: publisher applications waiting, books in review and the publisher balance due.\n" +
      "• Media coverage (how many books have PDF, audio, video) and the latest purchases.\n" +
      "The sidebar links to Books, Add books, Collections, Users, Publishers, Book submissions and the Payout report.",
    links: [{ label: "Admin dashboard", href: "/admin" }],
    audience: "admin",
  },
  {
    id: "admin-setup",
    title: "System setup & email",
    keywords: ["system setup", "setup", "set up", "health check", "health", "smtp", "email not sending", "emails not sending", "not sending", "email not working", "emails not working", "mail not working", "smtp error", "test email", "configure email", "email setup", "email settings", "gmail", "app password", "configuration", "settings"],
    answer:
      "Admin → System setup is one page for running the site:\n" +
      "• Publisher applications and books waiting for review, with Approve / Reject right there.\n" +
      "• Add content shortcuts (Add books, New collection, Manage catalogue).\n" +
      "• Email: shows how mail is configured (never the password) and has a \"Send test email\" button that tells you exactly why a send failed.\n" +
      "• Health checks for email, payments, file storage, cache and the site address, each with the fix.\n" +
      "Settings themselves are changed in the server's environment (.env or your host's dashboard) and applied after a restart. For Gmail, use a 16-letter app password.",
    links: [{ label: "System setup", href: "/admin/setup" }],
    audience: "admin",
  },
  {
    id: "admin-add-books",
    title: "Adding books (single, multiple, YouTube)",
    keywords: ["add books", "add book admin", "single book", "multiple books", "bulk", "import", "youtube import", "from youtube", "new book", "upload book"],
    answer:
      "Admin → Add books has three tabs:\n" +
      "• Single book — title, author (new authors are created automatically), price, published date, page count, description and media files with optional audio/video length.\n" +
      "• Multiple — add several rows (title, author, price) in one go.\n" +
      "• From YouTube — paste a video or playlist link, preview what will be imported, then import it as books.",
    links: [{ label: "Add books", href: "/admin/books/new" }],
    audience: "admin",
  },
  {
    id: "admin-collections",
    title: "Managing collections & the brochure",
    keywords: ["new collection", "create collection", "edit collection", "feature a collection", "promo", "brochure image", "open collection", "bundle price"],
    answer:
      "Admin → Collections lets you create a collection, choose its books and order, set a bundle price (0 = not sold as a bundle), make it open (free for signed-in users), publish or hide it, and mark it Featured to show it in the home-page brochure with a promo image, video link or audio clip.",
    links: [{ label: "Collections admin", href: "/admin/collections" }],
    audience: "admin",
  },
  {
    id: "admin-users",
    title: "Managing users",
    keywords: ["users", "user list", "deactivate", "activate", "staff", "make admin", "superuser", "ban", "block user", "member"],
    answer:
      "Admin → Users lists every account. Staff can review accounts and activate or deactivate them; deactivating is preferred to deleting because users with order history can't be removed. Only superusers can grant admin rights.",
    links: [{ label: "Users", href: "/admin/users" }],
    audience: "admin",
  },
  {
    id: "admin-publishers",
    title: "Approving publishers & books",
    keywords: ["approve", "approve publisher", "reject", "suspend", "reinstate", "submissions", "book submissions", "review queue", "moderation", "commission override", "record payout", "payout report"],
    answer:
      "Marketplace admin tasks:\n" +
      "• Publishers: approve, reject or suspend applications (with a note the publisher can see), and set a custom commission rate (superusers only).\n" +
      "• Book submissions: approve or reject each book (with a reason) before it goes live.\n" +
      "• Payout report: see what each publisher is owed; after you've really sent the money, record the payout with the bank/UPI reference to settle their balance.",
    links: [
      { label: "Publishers", href: "/admin/publishers" },
      { label: "Book submissions", href: "/admin/submissions" },
      { label: "Payout report", href: "/admin/reports" },
    ],
    audience: "admin",
  },
  {
    id: "tech",
    title: "What is Vaasi built with?",
    keywords: ["tech", "stack", "technology", "built with", "django", "next", "nextjs", "react", "tailwind", "database", "sqlite", "postgres", "api", "backend", "frontend", "source"],
    answer:
      "Backend: Django 6 + Django REST Framework with token authentication, rate limiting, SQLite for local use or PostgreSQL in production, and server-verified Razorpay payments. Frontend: Next.js 16 (App Router), React 19 and Tailwind CSS 4, with react-pdf for the reader.",
  },
  {
    id: "micky",
    title: "Who are you?",
    keywords: ["micky", "who are you", "your name", "what are you", "bot", "chatbot", "assistant", "are you real", "are you ai"],
    answer:
      "I'm Micky, Vaasi's built-in assistant. I know how the store, the reader, payments, publishing and the admin tools work. I answer from the site's own rules, so I can't see your private account data, orders or payments — for those, check Orders or contact support.",
  },
];

const GREETING = /\b(hi|hello|hey|hii|good (morning|afternoon|evening)|namaste|vanakkam)\b/;
const THANKS = /\b(thanks|thank you|thx|ty|great|awesome|nice)\b/;
const BYE = /\b(bye|goodbye|see you|cya)\b/;

/** Lower-case, drop punctuation (keep apostrophes/hyphens/₹), collapse spaces. */
export function normalize(text: string): string {
  return text
    .toLowerCase()
    .replace(/[’`]/g, "'")
    .replace(/[^a-z0-9'₹\- ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function containsPhrase(haystack: string, phrase: string): boolean {
  // Whole-word match, so "pay" doesn't fire on "payout" and "read" on "already".
  return ` ${haystack} `.includes(` ${phrase} `);
}

/** Words → also try a simple singular/plural so "books"/"book" both hit. */
function variants(word: string): string[] {
  const out = [word];
  if (word.endsWith("s") && word.length > 3) out.push(word.slice(0, -1));
  else if (word.length > 2) out.push(`${word}s`);
  return out;
}

function scoreTopic(q: string, topic: Topic, audience: Audience): number {
  let score = 0;
  for (const kw of topic.keywords) {
    const hit = kw.includes(" ")
      ? containsPhrase(q, kw)
      : variants(kw).some((v) => containsPhrase(q, v));
    if (hit) score += kw.includes(" ") ? 3 + kw.split(" ").length : 2;
  }
  if (score > 0 && topic.audience === audience) score += 1.5;
  return score;
}

export const STARTERS: Record<Audience, string[]> = {
  admin: [
    "What's on the admin dashboard?",
    "How do I add books?",
    "How do I approve a publisher?",
    "How do I set up email?",
    "How do payouts work?",
  ],
  publisher: [
    "How do I add a book?",
    "How are my earnings calculated?",
    "How do I export a sales report?",
    "How do payouts work?",
  ],
  member: [
    "What is Vaasi?",
    "How do I buy a book?",
    "How do I sell my books?",
    "What is your refund policy?",
  ],
};

export function greeting(audience: Audience, name?: string | null): string {
  const who = name ? ` ${name}` : "";
  const role =
    audience === "admin"
      ? "I can walk you through the admin console, publishers, payouts and everything readers see."
      : audience === "publisher"
        ? "I can help with adding books, commission, earnings, payouts and reports."
        : "I can tell you how the store, the reader, payments and publishing work.";
  return `Hi${who}! I'm ${MICKY_NAME}, Vaasi's assistant. ${role} What would you like to know?`;
}

const FALLBACK =
  "I'm not sure about that one yet. I can help with buying and payments, the reader, audiobooks and video, publishing and earnings, the admin tools, accounts and refunds. Try one of these:";

export function askMicky(question: string, audience: Audience = "member"): MickyReply {
  const q = normalize(question);
  const starters = STARTERS[audience];

  if (!q) return { text: "Type a question and I'll do my best to help.", links: [], suggestions: starters.slice(0, 3) };

  const scored = TOPICS.map((t) => ({ t, s: scoreTopic(q, t, audience) }))
    .filter((x) => x.s > 0)
    .sort((a, b) => b.s - a.s);

  if (scored.length === 0) {
    if (BYE.test(q)) return { text: "Goodbye! Come back any time you have a question about Vaasi.", links: [], suggestions: [] };
    if (THANKS.test(q) && !GREETING.test(q)) return { text: "You're welcome! Anything else you'd like to know?", links: [], suggestions: starters.slice(0, 3) };
    if (GREETING.test(q)) return { text: greeting(audience), links: [], suggestions: starters.slice(0, 3) };
    return { text: FALLBACK, links: [], suggestions: starters.slice(0, 3) };
  }

  const best = scored[0].t;
  const related = scored.slice(1, 4).map((x) => x.t.title);
  const suggestions = related.length > 0 ? related.slice(0, 3) : starters.filter((s) => s !== question).slice(0, 3);
  return { text: best.answer, links: best.links ?? [], suggestions };
}

/** Exposed for tests: the raw topic list (id + audience only). */
export const TOPIC_IDS = TOPICS.map((t) => ({ id: t.id, audience: t.audience }));
