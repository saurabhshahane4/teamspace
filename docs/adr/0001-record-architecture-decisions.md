# ADR-0001 · Record architecture decisions

**Status:** Accepted · **Date:** 2026-11-22

## Context
`docs/handoff.md` §8 lists 20 architecture questions, and the README requires the spec to stay the source of truth. Decisions made in chat or in code get lost (BRD P1, the very problem teamspace solves).

## Options
1. Decisions in a wiki — separate from the code, drifts.
2. Decisions inside the TRD — one large file, hard to supersede one decision.
3. **One short ADR per decision in `docs/adr/`** — reviewable in pull requests, easy to supersede.

## Decision
Use ADRs in `docs/adr/`, numbered `nnnn-kebab-title.md`, using the template in `docs/adr/README.md`. Each ADR names the handoff questions (`A-nn`) and ACs it affects. ADRs are immutable once accepted; changes are new ADRs that supersede old ones.

## Consequences
- The TRD links to ADRs instead of repeating them.
- `CLAUDE.md` tells Claude Code to read the relevant ADR before changing an area, and to propose a new ADR rather than silently diverge.
