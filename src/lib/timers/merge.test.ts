import { describe, expect, it } from "vitest";
import { mergePages } from "./merge";

// AC-94 · reminder items interleave with the rest of Activity by time, page by page.

const item = (id: string, minute: number) => ({
  id,
  at: new Date(Date.UTC(2026, 11, 2, 10, minute)).toISOString(),
});

describe("AC-94 · mergePages", () => {
  it("AC-94 c3 · interleaves both lists newest first and keeps the page size", () => {
    const activity = [item("a3", 30), item("a2", 20), item("a1", 10)];
    const reminders = [item("r2", 25), item("r1", 5)];
    const page = mergePages(activity, reminders, 3);
    expect(page.items.map((x) => x.id)).toEqual(["a3", "r2", "a2"]);
    expect(page.next).toEqual({ at: item("a2", 20).at, id: "a2" });
  });
  it("AC-94 c3 · no next page when everything fits", () => {
    expect(mergePages([item("a1", 1)], [item("r1", 2)], 3).next).toBeNull();
  });
  it("AC-94 c3 · the same time orders by id, descending, as the SQL keyset", () => {
    const page = mergePages([item("aa", 1)], [item("bb", 1)], 2);
    expect(page.items.map((x) => x.id)).toEqual(["bb", "aa"]);
  });
});
