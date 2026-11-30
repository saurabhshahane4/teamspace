import { describe, expect, it } from "vitest";
import { conversationLabel, dmTitle } from "./label";

// Slice 9 · how a conversation is named (docs/screens.md SCR-09, Q-S9-2).
describe("conversationLabel", () => {
  it("AC-12 · a channel keeps its #", () => {
    expect(conversationLabel("channel", "general")).toBe("#general");
  });

  it("AC-42 · a direct message is the people's names, never a #", () => {
    expect(conversationLabel("dm", "Vikram")).toBe("Vikram");
    expect(conversationLabel("group_dm", "Arjun, Vikram")).toBe("Arjun, Vikram");
  });
});

describe("dmTitle", () => {
  const person = (displayName: string) => ({ id: displayName, displayName });

  it("AC-42 · names the other person", () => {
    expect(dmTitle([person("Vikram")])).toBe("Vikram");
  });

  it("AC-43 · lists a group's others in the order given, joined with commas", () => {
    expect(dmTitle([person("Arjun"), person("Vikram"), person("Meera")])).toBe(
      "Arjun, Vikram, Meera",
    );
  });

  it("AC-43 · a conversation everyone else has left still has a title", () => {
    expect(dmTitle([])).toBe("Just you");
  });
});
