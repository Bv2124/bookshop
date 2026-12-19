// Offline write queue. When a progress / bookmark / note write fails because the
// device is offline, lib/api.ts parks it here (IndexedDB); flushOutbox replays the
// queue in order once the connection is back. It sends nothing itself: the caller
// supplies `send`, so this module never depends on lib/api.ts.

import { compactOutbox } from "./offlineLogic";
import type { OutboxItem } from "./offlineLogic";
import { outboxAdd, outboxDelete, outboxList } from "./offlineStore";
import { getSessionUserId } from "./session";

export type SendResult = "done" | "drop" | "retry" | "stop";

/** Queue a write for the signed-in user. False when there is nobody (or no storage) to queue for. */
export async function enqueueWrite(
  item: Omit<OutboxItem, "seq" | "userId" | "ts"> & { ts?: number }
): Promise<boolean> {
  const userId = getSessionUserId();
  if (userId === null) return false;
  const seq = await outboxAdd({ ...item, userId, ts: item.ts ?? Date.now() });
  return seq > 0;
}

let flushing: Promise<number> | null = null;

/**
 * Replay the current user's queued writes, oldest first.
 *  "done"  sent: remove it.
 *  "drop"  the server will never accept it (4xx): remove it.
 *  "retry" a transient failure: keep it and carry on with the others.
 *  "stop"  offline again / signed out: keep it and everything after it.
 * Resolves with how many writes were delivered. Overlapping calls share one run.
 */
export function flushQueue(send: (item: OutboxItem) => Promise<SendResult>): Promise<number> {
  if (flushing) return flushing;
  flushing = (async () => {
    const userId = getSessionUserId();
    if (userId === null) return 0;
    const all = await outboxList(userId);
    if (all.length === 0) return 0;
    const todo = compactOutbox(all);
    const keep = new Set(todo.map((i) => i.seq));
    await outboxDelete(all.filter((i) => !keep.has(i.seq)).map((i) => i.seq));
    let delivered = 0;
    for (const item of todo) {
      // The user may have switched mid-flush: never send someone else's writes.
      if (getSessionUserId() !== userId) break;
      const result = await send(item).catch((): SendResult => "stop");
      if (result === "done") {
        delivered += 1;
        await outboxDelete([item.seq]);
      } else if (result === "drop") await outboxDelete([item.seq]);
      else if (result === "stop") break;
    }
    return delivered;
  })().finally(() => {
    flushing = null;
  });
  return flushing;
}
