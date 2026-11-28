# teamspace · Roadmap

**Version:** 1.0 · **Date:** 22 November 2026 · **Owner:** Engineering
**Sources:** `docs/brd.md` v1.0, `docs/prd.md` v1.2, `docs/trd.md` §6 (slice details and exit criteria)

From the walking skeleton to a measured pilot. Sizes are rough estimates for one developer working with Claude Code. Revise them after Slice 2, once real pace is known.

---

## Milestones

| ID | Milestone | Done when |
|---|---|---|
| M1 | Walking skeleton | Sign in, post in `#general`, second browser sees it live, on staging, CI green |
| M2 | Private channel integrity | All six AC-14 conditions pass at every test layer (`docs/trd.md` §5.4) |
| M3 | Stable main | Slices 0–1 reviewed and merged; no open defects |
| M4 | Production pipeline | Docker image, production Supabase + AWS Lightsail (ADR-0016), rollback rehearsed |
| M5 | Internal use | Own team signs up by invitation and uses it daily |
| M6 | MVP feature-complete | Every AC from AC-01 to AC-41 has a passing test (`pnpm trace` green) · **Met 2026-11-28** (Slice 7 PR 5: `done-acs.json` lists all 41 ACs, `pnpm trace` green, CI green) |
| M7 | Production launch | Phase C checks passed |
| M8 | Pilot verdict | 90-day review against BO-1 to BO-4 (BRD §11) |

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

## Phase E · Later phases (BRD §5.2)

Each one goes through: new PRD section and ACs → ADR if the architecture changes → slices. Suggested order by value:

| # | Feature | Notes |
|---|---|---|
| 1 | Search | Queries are already scoped by membership (A13); must respect AC-07 and AC-21 |
| 2 | Direct messages | Reuses the channel model and SCR-04 layout |
| 3 | Notification centre | Builds on mention events |
| 4 | File attachments | Supabase Storage with RLS policies |
| 5 | Admin audit history screen | The data is already being written (ADR-0005) |
| 6 | SSO | A Supabase Auth provider setting (ADR-0006) |
| 7 | Custom roles | The largest change to the permission model, so last |

---

## Keeping this current

- Update the milestone table when each one is reached, with the date.
- If a slice moves or splits, update this file and `docs/trd.md` §6 in the same pull request.
