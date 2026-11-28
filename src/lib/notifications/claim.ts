// AC-52 · one tab shows each notification (ADR-0019, Q-S11-17). Web Locks makes the claim atomic:
// the tab that gets `notify:<messageId>` shows it and holds the lock for ten seconds, so the others'
// `ifAvailable` requests find it taken. Without Web Locks, tabs announce a random id on a
// BroadcastChannel and the lowest wins after a short wait.

/** The tab with the lowest id among those that claimed shows it. */
export function lowestWins(own: string, others: readonly string[]): boolean {
  return others.every((other) => own < other);
}

const HOLD_MS = 10_000;
const WAIT_MS = 150;

interface Claim {
  message: string;
  tab: string;
}

/** Claims a message for this tab: true when this tab should show its notification. */
export async function claimNotification(messageId: string, tabId: string): Promise<boolean> {
  if (typeof navigator !== "undefined" && "locks" in navigator) {
    return new Promise<boolean>((resolve) => {
      navigator.locks
        .request(`notify:${messageId}`, { ifAvailable: true }, (lock) => {
          resolve(lock !== null);
          // Hold it a while so the other tabs' requests fail; release by resolving.
          return lock ? new Promise<void>((release) => setTimeout(release, HOLD_MS)) : undefined;
        })
        .catch(() => resolve(true));
    });
  }
  if (typeof BroadcastChannel === "undefined") return true;
  return new Promise<boolean>((resolve) => {
    const channel = new BroadcastChannel("teamspace:notify-claims");
    const others: string[] = [];
    channel.onmessage = (event: MessageEvent<Claim>) => {
      if (event.data.message === messageId && event.data.tab !== tabId) others.push(event.data.tab);
    };
    channel.postMessage({ message: messageId, tab: tabId } satisfies Claim);
    setTimeout(() => {
      channel.close();
      resolve(lowestWins(tabId, others));
    }, WAIT_MS);
  });
}
