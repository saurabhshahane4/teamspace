# teamspace · Roadmap

**Version:** 1.0 · **Date:** 22 November 2026 · **Owner:** Engineering
**Sources:** `docs/brd.md` v1.0, `docs/prd.md` v1.3, `docs/trd.md` §6 (slice details and exit criteria)

From the walking skeleton to a measured pilot. Sizes are rough estimates for one developer working with Claude Code. Revise them after Slice 2, once real pace is known.

---

## Milestones

| ID | Milestone | Done when |
|---|---|---|
| M1 | Walking skeleton | Sign in, post in `#general`, second browser sees it live, on staging, CI green. Reached 2026-12-01: first CI deploy to staging and the staging smoke pass (`docs/plans/staging-smoke.md` §7) |
| M2 | Private channel integrity | All six AC-14 conditions pass at every test layer (`docs/trd.md` §5.4) |
| M3 | Stable main | Slices 0–1 reviewed and merged; no open defects |
| M4 | Production pipeline | Docker image, production Supabase + AWS Lightsail (ADR-0016), rollback rehearsed |
| M5 | Internal use | Own team signs up by invitation and uses it daily |
| M6 | MVP feature-complete | Every AC from AC-01 to AC-41 has a passing test (`pnpm trace` green) · **Met 2026-11-28** (Slice 7 PR 5: `done-acs.json` lists all 41 ACs, `pnpm trace` green, CI green) |
| M7 | Production launch | Phase C checks passed |
| M8 | Pilot verdict | 90-day review against BO-1 to BO-4 (BRD §11) |
| M9 | Release 2 feature-complete | AC-42 to AC-72 and NFR-Search have passing tests (`pnpm trace` green). Status after Slice 14: `pnpm trace` is green for AC-42 to AC-72; the NFR-Search load run on staging (`pnpm search:load`) still needs a person |

Path: M1 → M2 → M3 → M4 → M5 → M6 → M7 → M8. From 22 November 2026, that's about 6 weeks of course, then about 10 weeks to launch, then a 90-day pilot.

---

## Phase A · Course weeks: prove the build, test and release process

The course doesn't produce a usable product. It produces a proven way to build and ship safely, which every later slice reuses.

| When | Stage | Work | Milestone |
|---|---|---|---|
| Week 3 | Architect | Specification and architecture documents (done). **Slice 0:** walking skeleton on staging | M1 |
| Week 4 | Build | **Slice 1:** AC-14 test-first: six conditions, RLS checked for every role, audit rows. Also AC-07, AC-12, AC-15 | M2 |
| Week 5 | Test & harden | Review, merge, defect loop on Slices 0–1; extend the RLS tests; first accessibility pass | M3 |
| Week 6 | Ship | Security review of what exists, Docker image, production environment, rollback drill | M4 |

---

## Phase B · Finish the MVP (Slices 2–7)

Ordered by dependency. ACs and exit criteria per slice are in `docs/trd.md` §6.

| Slice | Delivers | ACs | Size | Why this order |
|---|---|---|---|---|
| 2 · Messaging core | Pagination, edit and delete, retry without duplicates, reconnect and catch-up, length limit | AC-16–19, AC-31, AC-41, NFR-Reconnect | 1–1.5 wk | Everything else depends on reliable messaging |
| 3 · Channels | Create, browse and preview, join, leave, members panel, name rules, not found | AC-05, AC-06, AC-08, AC-10, AC-11, AC-35, AC-37 | 1 wk | Needed before real people are invited |
| 4 · Workspaces, invitations, guests | Create workspace, invite by email, accept, guest access, password reset | AC-02–04, AC-09, AC-28–30, AC-38–40 | 1.5 wk | Real users can join → **M5** |
| 5 · Threads and mentions | Thread panel, @mention menu, mention badges, deleted-parent placeholder | AC-20–23, AC-36 | 1 wk | Core collaboration; shaped by internal use |
| 6 · Presence, typing, unreads | Online/away, typing indicator, unread counts, "New messages" line, read state synced across tabs | AC-24–27 | 1 wk | Makes it feel live |
| 7 · Join requests | Request, approve or decline, 14-day expiry | AC-32–34 | 0.5–1 wk | Needs the SCR-06 Requests design first |

**Ends at M6.** About 7–8 weeks after Week 6.

---

## Phase C · Launch readiness (2–3 weeks)

| Work | Proves |
|---|---|
| Load test: 500 clients, 200 channels on staging | NFR-01 (p95 < 1 s), NFR-08, Supabase quotas |
| Full security review and threat model; RLS audit; check that secrets can't leak | BO-4, SEC-01 to SEC-09 |
| Full WCAG 2.1 AA audit (axe plus manual screen-reader testing) | NFR-06 |
| Monitoring, alerts, uptime checks, runbook, backup-restore drill | NFR-03 (99.5%) |
| Close open items (`docs/trd.md` §9): channel removal rights, retention of deleted text, data-processing terms | Compliance |

**Ends at M7:** production launch on a paid Supabase plan.

---

## Phase D · Pilot and measurement (90 days)

- Onboard three pilot companies (BRD §11). Measure BO-5 during onboarding: workspace created to 10 members active in under a day.
- Track the objectives weekly:

| Objective | Target |
|---|---|
| BO-1 Weekly active ÷ invited members | ≥ 70% |
| BO-2 Weekly actives in 3+ channels | ≥ 50% |
| BO-3 Message delivery p95 | < 1 s |
| BO-4 Unauthorised private-channel posts or reads | 0 |

- Fix defects and adjust onboarding from what the pilots show.

**Ends at M8:** the MVP succeeds if BO-1 to BO-4 are met in at least three companies and there are no private-channel incidents.

---

## Phase E · Release 2: everyday experience (PRD §3.3, §4.8–§4.14)

Makes teamspace pleasant to use every day. Decided 28 November 2026 (`docs/decisions.md` §6). It can run alongside the pilot (Phase D). Each slice starts by filling in its screens, data model, API and, where needed, an ADR. Slice details and exit criteria are in `docs/trd.md` §6.

| Slice | Feature | ACs | Size | Notes |
|---|---|---|---|---|
| 8 | Polish: reactions, formatting, drafts, shortcuts | AC-46, AC-47, AC-62, AC-63 | 1 wk | Mostly client-side; one `reactions` table |
| 9 | Direct messages, one-to-one and group | AC-42 to AC-45 | 1.5 wk | Reuses the channel model and SCR-04 layout; no admin override |
| 10 | Search and quick switcher | AC-48 to AC-50, NFR-Search | 1.5 wk | Scoped by RLS, so AC-07, AC-21 and AC-45 hold automatically |
| 11 | Activity view and notifications | AC-51 to AC-54 | 1 wk | Builds on mention events; ids only over Realtime |
| 12 | Files and images | AC-55 to AC-57 | 1.5 wk | Supabase Storage with policies that mirror message access |
| 13 | Profiles, status, pins, saved items, topics | AC-58 to AC-61, AC-64 | 1 wk | Extends SCR-10 |
| 14 | Settings: profile, notifications, appearance, account; workspace and members for admins | AC-65 to AC-72 | 1.5 wk | Gathers the preferences from Slices 11 and 13 in one place; adds member roles and deactivation (audited) |

**Ends at M9.**

---

## Phase F · After Release 2 (PRD §3.3a)

Features added on request, each as a slice with its spec first. Decided 2 December 2026 (`docs/decisions.md` §7).

| Slice | Feature | ACs | Size | Notes |
|---|---|---|---|---|
| 15 | Channel invite links | AC-73 to AC-77 | 1 wk | Admin-made links to one channel; newcomers get an email invitation through the link (ADR-0022). Plan: `docs/plans/slice-15.md` |
| 16 | Familiar feel: message layout and app frame | AC-78 to AC-82 | 1 wk | No schema change. Plan: `docs/plans/slice-16.md`. ADR number if needed: 0023 |
| 17 | Sidebar sections | AC-83 to AC-85 | 1 wk | Personal sidebar data. Plan: `docs/plans/slice-17.md`. ADR 0024 if needed. Migration timestamps `20261203100000`–`20261203199999` |
| 18 | Unreads and Threads | AC-86 to AC-90 | 1 wk | Thread follows, mark unread. Plan: `docs/plans/slice-18.md`. ADR 0026 if needed. Migration timestamps `20261203200000`–`20261203299999` |
| 19 | Composer and timers | AC-91 to AC-94 | 1–2 wk | Scheduled messages and reminders on a database timer (ADR-0025). Plan: `docs/plans/slice-19.md`. Migration timestamps `20261203300000`–`20261203399999` |
| 20 | Visual polish | AC-95 to AC-102 | 1–1.5 wk | Reply summaries, big emoji, jump-to-recent, intros, hover cards, toasts, skeletons and transitions, highlighted code (ADR-0027). Built after Slices 16 to 19 merge (`docs/decisions.md` §9). Plan: `docs/plans/slice-20.md`. Migration timestamps, if any, `20261204100000`–`20261204199999` |
| 21 | Mobile and responsive | AC-103 to AC-109 | 1–1.5 wk | Narrow app bar and drawer, tablet drawer, touch action sheet, phone composer, sheets, 44 px targets, safe areas and manifest (ADR-0028). Built after Slice 20 (`docs/decisions.md` §10). Plan: `docs/plans/slice-21.md`. No migrations |
| 22 | Phone tabs and sign-in | AC-110 to AC-116 | 1 wk | Bottom tab bar (Home, DMs, Activity, You) below 768 px with Back on pushed screens, a Home tab, a DMs tab with last-message previews read under RLS, the You tab, and the sign-in redesign (ADR-0029, supersedes ADR-0028's narrow-phone part). Built after Slice 21 (`docs/decisions.md` §11). Plan: `docs/plans/slice-22.md`. No migrations |

Slices 16 to 19 were specified together (`docs/decisions.md` §8) and are built in parallel on branches stacked on that spec, then merged in order 16 → 19. Each slice owns its ACs, screens, ADR number and migration range above, so they don't collide.

**Also after Release 2:** admin audit history screen (data already written, ADR-0005), SSO (ADR-0006), custom roles (largest change to the permission model, so last).

**Out of scope:** billing and payments, integrations and bots, voice and video, native mobile apps (PRD §3.4).

---

## Keeping this current

- Update the milestone table when each one is reached, with the date.
- If a slice moves or splits, update this file and `docs/trd.md` §6 in the same pull request.
