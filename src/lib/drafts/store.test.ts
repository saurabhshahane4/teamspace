import { describe, expect, it, vi } from "vitest";
import { createDraftStore, draftKey, EMPTY_DRAFT } from "./store";

// AC-62 · drafts live in the browser's storage, keyed by user, workspace and conversation
// (docs/plans/slice-8.md Q-S8-12, Q-S8-13). Nothing is sent to the server.

/** A Storage with the parts the store uses, backed by a Map. */
function fakeStorage(options: { failWrites?: boolean } = {}) {
  const map = new Map<string, string>();
  return {
    map,
    get length() {
      return map.size;
    },
    key: (index: number) => [...map.keys()][index] ?? null,
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => {
      if (options.failWrites) throw new DOMException("full", "QuotaExceededError");
      map.set(key, value);
    },
    removeItem: (key: string) => void map.delete(key),
  };
}

const USER = "a0000000-0000-4000-8000-000000000002";
const OTHER = "a0000000-0000-4000-8000-000000000004";
const WS = "b0000000-0000-4000-8000-000000000001";
const CH = "c0000000-0000-4000-8000-000000000001";
const PARENT = "d0000000-0000-4000-8000-000000000009";

describe("AC-62 · draftKey", () => {
  it("AC-62 · keys a channel by user, workspace and channel, and a thread by its parent too", () => {
    expect(draftKey(USER, WS, CH)).toBe(`teamspace:draft:v1:${USER}:${WS}:${CH}`);
    expect(draftKey(USER, WS, CH, PARENT)).toBe(`teamspace:draft:v1:${USER}:${WS}:${CH}:${PARENT}`);
    expect(draftKey(USER, WS, CH)).not.toBe(draftKey(OTHER, WS, CH));
  });
});

describe("AC-62 · the draft store", () => {
  it("AC-62 · a draft is kept with its picked mentions and read back", () => {
    const store = createDraftStore(fakeStorage());
    const key = draftKey(USER, WS, CH);
    expect(store.read(key)).toEqual(EMPTY_DRAFT);
    store.write(key, { text: "hello @Arjun", picks: [{ id: OTHER, name: "Arjun" }] });
    expect(store.read(key)).toEqual({
      text: "hello @Arjun",
      picks: [{ id: OTHER, name: "Arjun" }],
    });
  });

  it("AC-62 · it survives a reload: a new store on the same storage reads it", () => {
    const storage = fakeStorage();
    const key = draftKey(USER, WS, CH);
    createDraftStore(storage).write(key, { text: "unsent", picks: [] });
    expect(createDraftStore(storage).read(key).text).toBe("unsent");
  });

  it("AC-62 · empty or whitespace-only text clears the draft (Q-S8-13)", () => {
    const storage = fakeStorage();
    const store = createDraftStore(storage);
    const key = draftKey(USER, WS, CH);
    store.write(key, { text: "x", picks: [] });
    expect(storage.map.size).toBe(1);
    store.write(key, { text: "   \n", picks: [] });
    expect(storage.map.size).toBe(0);
    expect(store.read(key)).toEqual(EMPTY_DRAFT);
  });

  it("AC-62 · corrupt or foreign values read as no draft", () => {
    const storage = fakeStorage();
    const store = createDraftStore(storage);
    const key = draftKey(USER, WS, CH);
    for (const raw of [
      "not json",
      "null",
      "[]",
      '{"text":5}',
      '{"text":"x","picks":"no"}',
      '{"picks":[]}',
    ]) {
      storage.map.set(key, raw);
      expect(store.read(key), raw).toEqual(EMPTY_DRAFT);
    }
    storage.map.set(
      key,
      JSON.stringify({ text: "ok", picks: [{ id: 1 }, { id: OTHER, name: "A" }] }),
    );
    expect(store.read(key)).toEqual({ text: "ok", picks: [{ id: OTHER, name: "A" }] });
  });

  it("AC-62 · drafts of other conversations and other people are separate", () => {
    const store = createDraftStore(fakeStorage());
    store.write(draftKey(USER, WS, CH), { text: "channel", picks: [] });
    store.write(draftKey(USER, WS, CH, PARENT), { text: "thread", picks: [] });
    store.write(draftKey(OTHER, WS, CH), { text: "theirs", picks: [] });
    expect(store.read(draftKey(USER, WS, CH)).text).toBe("channel");
    expect(store.read(draftKey(USER, WS, CH, PARENT)).text).toBe("thread");
    expect(store.read(draftKey(OTHER, WS, CH)).text).toBe("theirs");
    expect(store.read(draftKey(USER, WS, "other-channel")).text).toBe("");
  });

  it("AC-62 · hasAny finds a draft in the channel or in one of its threads, for this user only", () => {
    const store = createDraftStore(fakeStorage());
    const prefix = draftKey(USER, WS, CH);
    expect(store.hasAny(prefix)).toBe(false);
    store.write(draftKey(USER, WS, CH, PARENT), { text: "thread", picks: [] });
    expect(store.hasAny(prefix)).toBe(true);
    expect(store.hasAny(draftKey(OTHER, WS, CH))).toBe(false);
    expect(store.hasAny(draftKey(USER, WS, "d0000000-0000-4000-8000-0000000000aa"))).toBe(false);
    store.write(draftKey(USER, WS, CH, PARENT), { text: "", picks: [] });
    expect(store.hasAny(prefix)).toBe(false);
  });

  it("AC-62 · hasAny doesn't confuse a channel with another whose id starts the same", () => {
    const store = createDraftStore(fakeStorage());
    store.write(draftKey(USER, WS, `${CH}0`), { text: "other", picks: [] });
    expect(store.hasAny(draftKey(USER, WS, CH))).toBe(false);
  });

  it("AC-62 · subscribers hear about writes, and stop when they unsubscribe", () => {
    const store = createDraftStore(fakeStorage());
    const listener = vi.fn();
    const stop = store.subscribe(listener);
    store.write(draftKey(USER, WS, CH), { text: "a", picks: [] });
    expect(listener).toHaveBeenCalledTimes(1);
    stop();
    store.write(draftKey(USER, WS, CH), { text: "ab", picks: [] });
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it("AC-62 · a write from another tab (the storage event) notifies subscribers", () => {
    const store = createDraftStore(fakeStorage());
    const listener = vi.fn();
    store.subscribe(listener);
    store.notify();
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it("AC-62 · without storage, or when it refuses writes, the draft lives in memory", () => {
    for (const storage of [null, fakeStorage({ failWrites: true })]) {
      const store = createDraftStore(storage);
      const key = draftKey(USER, WS, CH);
      store.write(key, { text: "kept for this page", picks: [] });
      expect(store.read(key).text).toBe("kept for this page");
      expect(store.hasAny(draftKey(USER, WS, CH))).toBe(true);
      store.write(key, { text: "", picks: [] });
      expect(store.read(key).text).toBe("");
    }
  });

  it("AC-62 · a read that throws (blocked storage) is no draft, not an error", () => {
    const store = createDraftStore({
      length: 0,
      key: () => null,
      getItem: () => {
        throw new DOMException("denied", "SecurityError");
      },
      setItem: () => {},
      removeItem: () => {},
    });
    expect(store.read(draftKey(USER, WS, CH))).toEqual(EMPTY_DRAFT);
    expect(store.hasAny(draftKey(USER, WS, CH))).toBe(false);
  });

  it("AC-62 · a snapshot of an unchanged draft is the same object, so React doesn't loop", () => {
    const store = createDraftStore(fakeStorage());
    const key = draftKey(USER, WS, CH);
    store.write(key, { text: "same", picks: [] });
    expect(store.read(key)).toBe(store.read(key));
  });
});
