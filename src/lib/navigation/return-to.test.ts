import { describe, expect, it } from "vitest";
import { closeTarget, conversationHref, homeChannelHref, NO_VISITS, visit } from "./return-to";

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
