"use client";

import { createContext, useContext } from "react";

// AC-60, AC-61 · what a message row needs to show and change its pin and its save (docs/plans/
// slice-13.md Q-S13-12, Q-S13-20). The channel screen builds the value; rows, in the list and in
// the thread panel, read it. Outside a screen that provides it, rows show neither action.

export interface MarksValue {
  /** Ids of the conversation's pinned messages. */
  pinned: ReadonlySet<string>;
  /** Anyone who can post here (a member or participant) pins and unpins. */
  canPin: boolean;
  /** Ids of the messages the viewer has saved. */
  saved: ReadonlySet<string>;
  /** Pins or unpins (`kind: "pin"`), saves or unsaves (`kind: "saved"`); the screen shows failures. */
  change: (kind: "pin" | "saved", messageId: string, on: boolean) => void;
}

const MarksContext = createContext<MarksValue | null>(null);

export const MarksProvider = MarksContext.Provider;

/** null outside a MarksProvider (previews of nothing, tests rendering a row alone). */
export function useMarks() {
  return useContext(MarksContext);
}
