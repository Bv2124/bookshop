import { beforeEach, describe, expect, it, vi } from "vitest";
import type { OutboxItem } from "../offlineLogic";

// In-memory stand-in for the IndexedDB outbox store.
const db = vi.hoisted(() => ({ rows: [] as OutboxItem[], seq: 0 }));
vi.mock("../offlineStore", () => ({
  outboxAdd: async (item: Omit<OutboxItem, "seq">) => {
    db.rows.push({ ...item, seq: ++db.seq });
    return db.seq;
  },
  outboxList: async (userId: number) => db.rows.filter((r) => r.userId === userId),
  outboxDelete: async (seqs: number[]) => {
    db.rows = db.rows.filter((r) => !seqs.includes(r.seq));
  },
}));

import { enqueueWrite, flushQueue } from "../outbox";
import { setSessionUserId } from "../session";

const write = (key: string, body: Record<string, unknown>, kind: OutboxItem["kind"] = "progress") =>
  enqueueWrite({ kind, key, method: "PUT", path: `/x/${key}/`, body });

beforeEach(() => {
  db.rows = [];
  db.seq = 0;
  setSessionUserId(1);
});

describe("outbox", () => {
  it("refuses to queue with nobody signed in", async () => {
    setSessionUserId(null);
    expect(await write("a", {})).toBe(false);
  });

  it("replays in order, collapsing progress to the last write", async () => {
    await write("progress:1", { last_page: 1 });
    await write("bookmark:new", { page: 4 }, "bookmark-create");
    await write("progress:1", { last_page: 7 });
    const sent: string[] = [];
    const delivered = await flushQueue(async (i) => {
      sent.push(`${i.key}:${JSON.stringify(i.body)}`);
      return "done";
    });
    expect(delivered).toBe(2);
    expect(sent).toEqual(['bookmark:new:{"page":4}', 'progress:1:{"last_page":7}']);
    expect(db.rows).toHaveLength(0);
  });

  it("keeps writes after a 'stop' (offline again) and removes dropped ones", async () => {
    await write("a", { n: 1 }, "bookmark-create");
    await write("b", { n: 2 }, "bookmark-create");
    await write("c", { n: 3 }, "bookmark-create");
    const results = ["drop", "stop"] as const;
    let call = 0;
    const delivered = await flushQueue(async () => results[call++]);
    expect(delivered).toBe(0);
    expect(db.rows.map((r) => r.key)).toEqual(["b", "c"]); // a dropped, b interrupted, c untouched
  });

  it("only sends the signed-in user's writes", async () => {
    await write("mine", { n: 1 }, "bookmark-create");
    db.rows.push({ seq: 99, userId: 2, kind: "bookmark-create", key: "theirs", method: "POST", path: "/x/", body: {}, ts: 1 });
    const sent: string[] = [];
    await flushQueue(async (i) => {
      sent.push(i.key);
      return "done";
    });
    expect(sent).toEqual(["mine"]);
    expect(db.rows.map((r) => r.key)).toEqual(["theirs"]);
  });
});
