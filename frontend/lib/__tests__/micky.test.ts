import { describe, expect, it } from "vitest";
import { STARTERS, askMicky, greeting, normalize } from "../micky";

// Pull a distinctive phrase out of an answer so we can assert *which* topic replied.
const reply = (q: string, a: Parameters<typeof askMicky>[1] = "member") => askMicky(q, a);

describe("normalize", () => {
  it("lower-cases, strips punctuation and keeps apostrophes", () => {
    expect(normalize("  What's  NEW?! ")).toBe("what's new");
    expect(normalize("Can’t log in")).toBe("can't log in");
  });
});

describe("askMicky routing", () => {
  it.each([
    ["How do I sign up?", /6-digit code to confirm/],
    ["my verification code did not arrive", /expires after 10 minutes/],
    ["I forgot my password", /Forgot password/],
    ["how can I pay for a book with razorpay", /Razorpay/],
    ["what are collections", /curated bundle/],
    ["how do i bookmark a page", /bookmark button/],
    ["speed of the audiobook", /0\.75× to 2×/],
    ["i was charged twice, i want a refund", /within 7 days/],
    ["how do I contact support", /two working days/],
    ["what is the new updates bar", /scrolls the latest features slowly/],
    ["who are you micky", /built-in assistant/],
  ])("answers %s", (q, expected) => {
    expect(reply(q).text).toMatch(expected);
  });

  it("does not fire 'pay' on 'payout' (whole-word matching)", () => {
    expect(reply("payout", "publisher").text).toMatch(/manually/);
  });

  it("understands 'when do I get paid' for publishers", () => {
    expect(reply("when do I get paid?", "publisher").text).toMatch(/manually/);
  });

  it("explains System setup and email to admins", () => {
    expect(reply("how do I set up email?", "admin").text).toMatch(/System setup/);
    expect(reply("emails are not sending", "admin").links[0].href).toBe("/admin/setup");
  });

  it("matches plural and singular keywords", () => {
    expect(reply("any review?").text).toMatch(/1 to 5 stars/);
    expect(reply("any reviews?").text).toMatch(/1 to 5 stars/);
  });

  it("boosts the asker's own dashboard topics", () => {
    expect(reply("how do I add books?", "admin").text).toMatch(/three tabs/);
    expect(reply("how do I add a book?", "publisher").text).toMatch(/go to review/);
  });

  it("returns links for topics that have pages", () => {
    const r = reply("how do I buy a book");
    expect(r.links.map((l) => l.href)).toContain("/library");
  });
});

describe("small talk and fallback", () => {
  it("greets", () => {
    expect(reply("hello").text).toMatch(/I'm Micky/);
  });
  it("thanks", () => {
    expect(reply("thanks!").text).toMatch(/welcome/i);
  });
  it("says goodbye", () => {
    expect(reply("bye").text).toMatch(/Goodbye/);
  });
  it("falls back with starter suggestions on nonsense", () => {
    const r = reply("zxqv blorp");
    expect(r.text).toMatch(/not sure/);
    expect(r.suggestions.length).toBeGreaterThan(0);
  });
  it("handles empty input", () => {
    expect(reply("   ").text).toMatch(/Type a question/);
  });
  it("greeting includes the name when given", () => {
    expect(greeting("admin", "Vignesh")).toMatch(/^Hi Vignesh!/);
  });
});

describe("suggestions", () => {
  it("every starter chip gets a real answer (never the fallback)", () => {
    for (const audience of ["admin", "publisher", "member"] as const) {
      for (const chip of STARTERS[audience]) {
        expect(reply(chip, audience).text, `${audience}: ${chip}`).not.toMatch(/not sure about that/);
      }
    }
  });

  it("every follow-up chip resolves back to a real answer", () => {
    const seeds = ["what is vaasi", "how to buy", "refund", "sell books", "admin dashboard", "audiobook", "password"];
    for (const seed of seeds) {
      for (const audience of ["admin", "publisher", "member"] as const) {
        for (const chip of reply(seed, audience).suggestions) {
          expect(reply(chip, audience).text, `${seed} → ${chip}`).not.toMatch(/not sure about that/);
        }
      }
    }
  });
});
