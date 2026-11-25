# Overnight build progress

One row per planned PR. Status: `todo`, `in-review`, `done`, `needs-human`, `blocked`.
Slices 1–7 get their remaining rows when the slice's plan PR (`docs/plans/slice-<n>.md`) lands.

| Slice | PR | Branch | Depends on | Status | Note |
|---|---|---|---|---|---|
| 0 | 1 · Scaffold and tooling | `slice-0/pr-1-scaffold` | — | done | #3. Also brought forward `scripts/check-rls.sql` (2.3) and `rls_enabled.test.sql` (2.4) so CI's `database` job could pass. |
| 0 | 2 · Database | `slice-0/pr-2-database` | 0.1 | done | #4. Migrations 0001–0006 (Slice 0 parts), seed, pgTAP, generated types |
| 0 | 3 · Auth | `slice-0/pr-3-auth` | 0.2 | done | #5. AC-01, AC-02 (API); `src/proxy.ts` is Next 16's name for `middleware.ts` |
| 0 | 4 · Messaging vertical | `slice-0/pr-4-messaging` | 0.3 | done | #6. AC-13, AC-31 guard, not_a_member audited. Two-browser live delivery is proven by the AC-16 e2e in PR 5 |
| 0 | 5 · E2E, health, staging | `slice-0/pr-5-e2e-health` | 0.4 | in-review | #7. 5.1–5.2 only; 5.3–5.6 need staging accounts and secrets → needs-human |
| 0 | 5 (staging part) · tasks 5.3–5.6, prerequisites P3–P7 | — | 0.5 | needs-human | Staging Supabase/Vercel projects, GitHub `staging` secrets, staging users, manual check |
| 1 | 1 · Slice 1 plan | `slice-1/pr-1-plan` | 0.5 | todo | Docs only |
| 2 | 1 · Slice 2 plan | `slice-2/pr-1-plan` | slice 1 | todo | Docs only |
| 3 | 1 · Slice 3 plan | `slice-3/pr-1-plan` | slice 2 | todo | Docs only |
| 4 | 1 · Slice 4 plan | `slice-4/pr-1-plan` | slice 3 | todo | Docs only |
| 5 | 1 · Slice 5 plan | `slice-5/pr-1-plan` | slice 4 | todo | Docs only |
| 6 | 1 · Slice 6 plan | `slice-6/pr-1-plan` | slice 5 | todo | Docs only |
| 7 | 1 · Slice 7 plan | `slice-7/pr-1-plan` | slice 6 | todo | Needs SCR-06 Requests design in `docs/screens.md` / `docs/handoff.md`, else blocked |
