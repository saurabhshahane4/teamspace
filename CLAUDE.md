# teamspace

Team messaging for companies of 20–500 people: channels (public and private), threads, mentions, presence, real-time delivery, strict access rules. Next.js + Supabase.

## Source of truth

The spec in `docs/` comes first; code follows it. Read the relevant file before changing an area:

| Need | Read |
|---|---|
| What to build, ACs | `docs/prd.md` (v1.2) |
| Why a technical choice was made | `docs/adr/` (index: `docs/adr/README.md`) |
| Tables, RLS, SQL functions, Realtime topics | `docs/data-model.md` |
| Endpoints, error codes, events | `docs/api.md` |
| Flows and diagrams | `docs/hld.md` |
| Test strategy, slices, definition of done | `docs/trd.md` |
| Milestones and phase order | `docs/roadmap.md` |
| Screens and states | `docs/screens.md`, `docs/handoff.md` |

If code and spec disagree, stop and say so. Don't silently change either. A spec change is a deliberate edit with a reason; a changed technical decision is a new ADR that supersedes the old one.

## Security rules (never break these)

1. **Writes go only through `/api` route handlers.** Handler order: `requireUser()` → Zod parse → `authorize()` → on deny `writeAudit()` + `apiError()` → `rpc(<write function>)`. Never insert, update or delete from the browser or a server component.
2. **RLS on every table.** A new table ships in the same migration as its RLS policies, its grants (SELECT only for `authenticated`) and its pgTAP tests.
3. **Realtime events carry ids only, never message content.** Clients refetch under RLS.
4. **The service-role key is used only in `src/lib/supabase/service.ts`**, which imports `server-only`. Never import it from a `"use client"` file or anything under `src/components/`.
5. On the server, identity comes from `supabase.auth.getUser()` or `getClaims()`, never `getSession()` alone.
6. Error responses use the envelope and codes in `docs/api.md` §2 (`src/lib/contracts/errors.ts`). Add a code there and in the doc together.
7. Never render message bodies as HTML. No `dangerouslySetInnerHTML`.
8. Never read, print or commit `.env*` files or secrets. List new variable names in `infra/README.md` and `.env.example`.

## Layout

```
src/app/            pages (server components) and app/api/** route handlers
src/components/     UI; props follow the design system's index.d.ts
src/lib/supabase/   server.ts, browser.ts, service.ts (service role, server-only), database.types.ts (generated)
src/lib/authz/      authorize() + permission matrix (PRD §2.2)
src/lib/audit/      writeAudit()
src/lib/contracts/  Zod schemas, error codes, realtime event types
src/lib/realtime/   subscription provider, catch-up
src/styles/         tokens.css, theme.css (generated: don't edit)
design/tokens.json  design tokens (source of truth)
supabase/           migrations/, tests/ (pgTAP), seed.sql, config.toml
e2e/                Playwright tests
```

## Commands

```bash
pnpm install
supabase start                 # local Postgres, Auth, Realtime, mail catcher (needs Docker)
supabase db reset              # re-apply migrations + seed locally
pnpm dev                       # http://localhost:3000
pnpm db:types                  # regenerate src/lib/supabase/database.types.ts
pnpm tokens                    # regenerate tokens.css and theme.css from design/tokens.json

pnpm lint && pnpm typecheck
pnpm test                      # Vitest unit
pnpm test:integration          # Vitest against local Supabase
supabase test db               # pgTAP (RLS, functions, triggers)
pnpm test:e2e                  # Playwright + axe
pnpm db:check-rls              # fails if any public table lacks RLS
```

Seed users (local only): Arjun (admin), Priya (member), Meera (guest in `#project-x`), Vikram (member). See `docs/data-model.md` §9.

## Working rules

- **Test first for ACs.** Write the failing test, then the code. Name tests `AC-nn cN · behaviour`, e.g. `AC-14 c2 · returns 403 not_a_member for a direct API call`.
- **Migrations are append-only.** Never edit a migration that's been committed; add a new one with `supabase migration new <name>`. Keep them backward compatible with the previous release (expand, then contract).
- After changing the schema, run `pnpm db:types` and commit the generated file.
- Use semantic design tokens (`var(--accent)`, `bg-accent`), never hex values. Icons from `lucide-react`.
- Client components only where needed (real-time, interaction); see ADR-0011.
- Commit messages and PR titles carry AC ids: `AC-14 c5 · enable composer when membership is granted`.
- Keep the slice scope from `docs/trd.md` §6. Behaviour without an AC needs one in the PRD first.
- Before saying a task is done, run lint, typecheck and the tests for the area you touched, and report the results.
