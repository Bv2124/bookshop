// Free "taster" quiz for the home page's Study corner.
//
// This is NOT the graded per-book quiz (app/books/[id]/quiz): those are served by
// the API to owners only and are scored server-side so the answers never reach
// the browser. These are short general-knowledge questions that ship with the
// page, so they can be checked instantly and shown to signed-out visitors. The
// result screen points readers at the real books (and their graded quizzes).

export type TasterQuestion = {
  text: string;
  choices: string[];
  /** Index into `choices`. */
  answer: number;
  explanation: string;
};

export type TasterTopic = {
  key: string;
  icon: string;
  label: string;
  blurb: string;
  /** Store search that surfaces the matching books (the store filters on ?q=). */
  search: string;
  questions: TasterQuestion[];
};

export const TASTER_TOPICS: TasterTopic[] = [
  {
    key: "study",
    icon: "🧠",
    label: "Study skills",
    blurb: "How memory really works",
    search: "study",
    questions: [
      {
        text: "Which approach gives the best long-term memory?",
        choices: [
          "Re-reading everything the night before",
          "Short sessions spread over several days",
          "Highlighting every line",
          "Studying with music on",
        ],
        answer: 1,
        explanation: "Spacing sessions out (spaced repetition) beats cramming for lasting recall.",
      },
      {
        text: "Why does testing yourself help you learn?",
        choices: [
          "It forces your brain to recall, which strengthens the memory",
          "It makes the material look familiar",
          "It replaces the need to read",
          "It only measures what you already know",
        ],
        answer: 0,
        explanation: "Retrieval practice is one of the most reliable study techniques: recalling is learning.",
      },
      {
        text: "In the Pomodoro technique, one focus block lasts about…",
        choices: ["5 minutes", "25 minutes", "90 minutes", "3 hours"],
        answer: 1,
        explanation: "25 minutes of focus, then a short break. Four rounds earn a longer one.",
      },
    ],
  },
  {
    key: "habits",
    icon: "🌱",
    label: "Habits",
    blurb: "Small steps that stick",
    search: "habits",
    questions: [
      {
        text: "The classic habit loop is cue, routine and…?",
        choices: ["Reminder", "Reward", "Reset", "Rule"],
        answer: 1,
        explanation: "A cue triggers the routine, and the reward tells your brain it is worth repeating.",
      },
      {
        text: "What is “habit stacking”?",
        choices: [
          "Doing many new habits at once",
          "Tracking habits on a big wall chart",
          "Attaching a new habit right after one you already have",
          "Rewarding yourself with a treat",
        ],
        answer: 2,
        explanation: "“After I pour my coffee, I will read one page.” The old habit becomes the cue.",
      },
      {
        text: "What is the best way to start a new habit?",
        choices: [
          "Begin with an ambitious goal",
          "Wait until you feel motivated",
          "Change everything at once",
          "Make it so small it is almost effortless",
        ],
        answer: 3,
        explanation: "Tiny starts are easy to repeat, and repetition is what builds the habit.",
      },
    ],
  },
  {
    key: "money",
    icon: "💰",
    label: "Money basics",
    blurb: "Saving, budgets, interest",
    search: "money",
    questions: [
      {
        text: "Compound interest means you earn interest on…",
        choices: [
          "Only your original deposit",
          "Your deposit and on the interest already earned",
          "Only the bank's profit",
          "Nothing, it is a fee",
        ],
        answer: 1,
        explanation: "Interest on interest is why starting early matters so much.",
      },
      {
        text: "In the 50/30/20 budgeting rule, the 20 is for…",
        choices: ["Wants", "Rent", "Savings and debt repayment", "Taxes"],
        answer: 2,
        explanation: "50% needs, 30% wants, 20% savings and paying down debt.",
      },
      {
        text: "An emergency fund should typically cover…",
        choices: [
          "One week of spending",
          "3 to 6 months of essential expenses",
          "A holiday",
          "Exactly one year of income",
        ],
        answer: 1,
        explanation: "Three to six months of essentials is the common rule of thumb.",
      },
    ],
  },
  {
    key: "internet",
    icon: "🌐",
    label: "How the web works",
    blurb: "DNS, HTTPS, packets",
    search: "internet",
    questions: [
      {
        text: "What does DNS do?",
        choices: [
          "Encrypts your messages",
          "Speeds up your wifi",
          "Translates names like example.com into IP addresses",
          "Blocks advertisements",
        ],
        answer: 2,
        explanation: "DNS is the internet's phone book: names in, numbers out.",
      },
      {
        text: "What does the “S” in HTTPS add?",
        choices: [
          "Speed",
          "Encryption between your browser and the site",
          "Search",
          "Storage",
        ],
        answer: 1,
        explanation: "HTTPS encrypts traffic so others on the network cannot read or alter it.",
      },
      {
        text: "Data sent across the internet is split into small chunks called…",
        choices: ["Packets", "Pixels", "Cookies", "Frames"],
        answer: 0,
        explanation: "Packets travel separately, possibly by different routes, and are reassembled on arrival.",
      },
    ],
  },
];

/** Message for the result screen. */
export function scoreMessage(score: number, total: number): string {
  if (total <= 0) return "";
  if (score === total) return "Perfect score — you clearly know your stuff!";
  if (score / total >= 0.5) return "Nice work — a little more reading and you will ace it.";
  return "Good start — the books below will get you there.";
}
