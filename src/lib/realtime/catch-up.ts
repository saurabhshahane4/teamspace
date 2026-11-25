import type { SupabaseClient } from "@supabase/supabase-js";
import type { Message } from "@/lib/contracts/messages";
import { changesSince } from "@/lib/messages/read";
import type { Database } from "@/lib/supabase/database.types";

// NFR-Reconnect (ADR-0003, api.md §4, hld §4.5). Every mutation in a channel takes the next
// channel last_seq as its change_seq, and each one is broadcast, so events arrive with
// consecutive changeSeq values. A jump means events were missed; a resubscribe means they may
// have been. Either way the client reads the rows changed since the last one it saw, under RLS,
// and applies each by id: applying is idempotent, so overlap with live events is harmless.

interface CatchUpOptions {
  /** The highest changeSeq already reflected in the client's rows. */
  initial: number;
  /** Rows changed after `since`, in change_seq order. */
  read: (since: number) => Promise<Message[]>;
  apply: (message: Message) => void;
}

export function createCatchUp({ initial, read, apply }: CatchUpOptions) {
  let last = initial;
  let running: Promise<void> | null = null;
  let again = false;

  async function once() {
    const changes = (await read(last)).toSorted((a, b) => a.changeSeq - b.changeSeq);
    for (const message of changes) {
      apply(message);
      last = Math.max(last, message.changeSeq);
    }
  }

  /** Reads and applies everything since the last seen changeSeq; one read at a time. */
  function resync(): Promise<void> {
    if (running) {
      again = true;
      return running;
    }
    running = (async () => {
      try {
        do {
          again = false;
          await once();
        } while (again);
      } finally {
        running = null;
      }
    })();
    return running;
  }

  /**
   * A live event: handled directly when it's the next changeSeq (or one already seen), else a
   * catch-up read covers it and whatever was missed before it.
   */
  async function onEvent(changeSeq: number, handle: () => void | Promise<void>) {
    if (changeSeq > last + 1) return resync();
    last = Math.max(last, changeSeq);
    await handle();
  }

  return { resync, onEvent, last: () => last };
}

/** The catch-up read for one channel, as the caller (RLS). */
export function channelChanges(
  db: SupabaseClient<Database>,
  workspaceId: string,
  channelId: string,
  viewerId: string,
) {
  return (since: number) => changesSince(db, workspaceId, channelId, viewerId, since);
}
