import { describe, expect, it } from "vitest";
import {
  afterLeaving,
  closeTarget,
  conversationHref,
  homeChannelHref,
  NO_VISITS,
  visit,
} from "./return-to";

// AC-28 (SCR-12) · closing a page-style dialog goes back to the conversation in one navigation,
// never through /w/:id, whose redirect() blanks the page until the channel arrives.

const ws = "w1";
const home = "/w/w1/c/general-id";

describe("AC-28 · where closing a page-style dialog goes", () => {
  it("AC-28 c1 · goes back when the person arrived from another page of the app", () => {
    const state = visit(visit(NO_VISITS, "/w/w1/c/c2"), "/w/w1/invite");
    expect(closeTarget(state, ws, home)).toEqual({ kind: "back" });
  });

  it("AC-28 c2 · opened by its address, goes straight to #general", () => {
    const state = visit(NO_VISITS, "/w/w1/invite");
    expect(closeTarget(state, ws, home)).toEqual({ kind: "push", href: home });
  });

  it("AC-28 c2 · the same page twice is not an arrival from elsewhere", () => {
    const state = visit(visit(NO_VISITS, "/w/w1/invite"), "/w/w1/invite");
    expect(closeTarget(state, ws, home)).toEqual({ kind: "push", href: home });
  });

  it("AC-28 c3 · the last conversation in this workspace wins over #general", () => {
    let state = visit(NO_VISITS, "/w/w1/c/c2");
    state = visit(state, "/w/w9/c/other");
    state = visit(state, "/w/w1/settings/profile");
    state = visit(state, "/w/w1/settings/account");
    expect(conversationHref(state, ws, home)).toBe("/w/w1/c/c2");
    expect(conversationHref(NO_VISITS, ws, home)).toBe(home);
  });

  it("AC-28 c2 · #general, else the first channel by name, else the workspace page", () => {
    const channels = [
      { id: "z", name: "zeta" },
      { id: "g", name: "general" },
      { id: "a", name: "alpha" },
    ];
    expect(homeChannelHref(ws, channels)).toBe("/w/w1/c/g");
    expect(
      homeChannelHref(
        ws,
        channels.filter((c) => c.id !== "g"),
      ),
    ).toBe("/w/w1/c/a");
    // Not in any channel: /w/:id is the empty state then, not a redirect.
    expect(homeChannelHref(ws, [])).toBe("/w/w1");
  });
});

describe("AC-10 · where leaving a conversation goes", () => {
  const channels = [
    { id: "g", name: "general" },
    { id: "a", name: "alpha" },
  ];

  it("AC-10 c1 · straight to #general, else the first channel by name, minus the one just left", () => {
    expect(afterLeaving(NO_VISITS, ws, channels, "a").href).toBe("/w/w1/c/g");
    expect(afterLeaving(NO_VISITS, ws, channels, "g").href).toBe("/w/w1/c/a");
    // A direct message isn't in the channel list: #general.
    expect(afterLeaving(NO_VISITS, ws, channels, "dm1").href).toBe("/w/w1/c/g");
  });

  it("AC-10 c2 · after the last channel, the workspace page's empty state", () => {
    expect(afterLeaving(NO_VISITS, ws, [{ id: "g", name: "general" }], "g").href).toBe("/w/w1");
  });

  it("AC-10 c1 · the conversation left is no longer the last conversation", () => {
    const state = visit(visit(NO_VISITS, "/w/w1/c/a"), "/w/w1/activity");
    const after = afterLeaving(state, ws, channels, "a");
    expect(conversationHref(after.visits, ws, "/w/w1/c/g")).toBe("/w/w1/c/g");
    // Leaving another one keeps it.
    const other = afterLeaving(state, ws, channels, "g");
    expect(conversationHref(other.visits, ws, "/w/w1/c/g")).toBe("/w/w1/c/a");
  });
});
