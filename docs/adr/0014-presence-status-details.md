# ADR-0014 · Presence status details

**Status:** Accepted · **Date:** 2026-11-26 · **Answers:** A3 (part), Q-S6-2, Q-S6-6 · **ACs:** AC-24 · **Supersedes:** the "none" rule in ADR-0008

## Context
ADR-0008 puts presence on Supabase Realtime Presence, computed on the client. Two details didn't hold up when Slice 6 was planned (`docs/plans/slice-6.md` §6):
- ADR-0008 says people who have never signed in show "none". Presence only knows who is connected now; it can't tell "never signed in" from "signed out", and nothing gives clients sign-in history.
- J-12 step 3 lets people set their own status in SCR-10 (AC-24), but ADR-0008 only describes away from inactivity. Nothing says how a chosen status interacts with the 10-minute timer, or whether it is stored.

The owner chose the recommended answers on 2026-11-26.

## Options
1. Store sign-in history and a chosen status on `profile`: exact "none", status survives reloads. Needs a column, a write path and an AC for the SCR-10 saving states, none of which exist.
2. Keep everything on the client: no entry means away; a chosen status lives in the tab. No schema change.

## Decision
Option 2.
- A person with no presence entry on `workspace:{id}` shows **away**. The Avatar `none` look is used only while the viewer's own connection is down ("Reconnecting…", presence greyed; J-12 X3).
- A status chosen in SCR-10 is tracked like the automatic one. A chosen **away** holds until the person chooses **online**; keyboard, pointer and focus input don't override it. Choosing **online** hands control back to the idle timer (away after 10 minutes without input). The choice lasts for that tab's session and isn't stored on the server.

Everything else in ADR-0008 stands.

## Consequences
- No schema change and no SCR-10 saving or error states (they stay marked NEW, without an AC).
- A reload, or a second tab, starts at online until the timer or the person says otherwise.
- Tests: unit tests for the idle timer cover a chosen away holding through input; e2e covers choosing away in SCR-10.
