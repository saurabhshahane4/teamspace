# ADR-0002 · Stack and repository layout: Next.js + Supabase

**Status:** Accepted · **Date:** 2026-11-22 · **Answers:** A19 (part)

## Context
- Web app only; desktop first, usable from 360 px (PRD §6).
- Real-time delivery < 1 s p95 (BO-3, AC-16).
- Up to 500 members and 200 channels per workspace (BRD §8): modest scale.
- Permission checks must be enforced on the server (BRD §8).
- The team wants the simplest architecture that meets these: as few services to run as possible.

## Options
1. Next.js + own Postgres + own WebSocket service + Redis + own auth — full control, four things to run and secure.
2. **Next.js + Supabase** (Postgres, Auth, Realtime, row-level security in one managed service) — one app to deploy, one backend platform.
3. Next.js + Firebase — document database is weak at the membership joins the permission model depends on.

## Decision
| Layer | Choice |
|---|---|
| Language | TypeScript (strict) |
| Web app | Next.js (App Router), React, deployed as one app |
| Database | Supabase Postgres, with row-level security (RLS) on every table |
| Auth | Supabase Auth, email and password (ADR-0006) |
| Real-time | Supabase Realtime: Broadcast and Presence on private topics (ADR-0003, ADR-0008) |
| DB access | `@supabase/supabase-js` + `@supabase/ssr`; types generated with `supabase gen types typescript`. No ORM. |
| Migrations | Plain SQL in `supabase/migrations/`, applied with the Supabase CLI |
| Validation | Zod schemas for every API request and response |
| Tests | Vitest (unit + integration against local Supabase), pgTAP via `supabase test db` (RLS and SQL functions), Playwright + axe (end-to-end) |
| Package manager | pnpm (single app, no monorepo) |

```
src/
  app/                 pages (server components) and /api route handlers (all writes)
  components/          UI components, props from the design system's index.d.ts
  lib/supabase/        server, browser and service-role clients
  lib/authz/           authorize() and the permission matrix (ADR-0004)
  lib/audit/           writeAudit() (ADR-0005)
  lib/contracts/       Zod schemas, error codes, realtime event types
  lib/realtime/        subscription provider, catch-up logic
  styles/              generated tokens.css and theme.css
design/tokens.json     design tokens, source of truth (ADR-0011)
supabase/
  migrations/          SQL: tables, RLS policies, functions, triggers
  tests/               pgTAP tests (RLS, AC-14, AC-21)
  seed.sql             test workspaces and users
  config.toml
e2e/                   Playwright tests
```

**Rules that keep it simple and safe:**
- **Reads** may use the user's Supabase session (server components or the browser), always under RLS.
- **Writes** go only through Next.js `/api` route handlers. The `authenticated` role has no INSERT, UPDATE or DELETE grants on app tables, so the Supabase Data API can't be used to write directly. This gives one place for permission checks, audit and error codes (AC-14 (2), (3)).
- The service-role key is used only on the server, only in `lib/supabase/service.ts`, and never reaches the browser.

## Consequences
- One deployable app plus a managed Supabase project per environment.
- Permission rules live in two layers that must agree: `authorize()` for writes and RLS for reads. pgTAP and integration tests check both against the PRD §2.2 matrix.
- Local development runs `supabase start` (Docker), which provides Postgres, Auth, Realtime and a local mail catcher.
- We depend on Supabase's limits and pricing; the data is plain Postgres, so we can move off it later.
