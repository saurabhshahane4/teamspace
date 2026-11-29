import { describe, expect, it } from "vitest";
import { systemLine } from "./system";

// AC-64 · how a system line reads (docs/plans/slice-13.md Q-S13-14).
describe("systemLine", () => {
  it("AC-64 c1 · reads as a sentence about who changed what, and the topic is plain text", () => {
    expect(systemLine("Priya", { event: "topic_changed", topic: "Budgets" })).toBe(
      "Priya set the topic to “Budgets”",
    );
    expect(systemLine("Priya", { event: "topic_changed", topic: "" })).toBe(
      "Priya cleared the topic",
    );
    expect(systemLine("Priya", { event: "topic_changed", topic: null })).toBe(
      "Priya cleared the topic",
    );
    // Markup stays markup: the string is rendered as a text node, never as HTML.
    expect(
      systemLine("Priya", { event: "topic_changed", topic: "<img src=x onerror=alert(1)>" }),
    ).toBe("Priya set the topic to “<img src=x onerror=alert(1)>”");
  });
});
