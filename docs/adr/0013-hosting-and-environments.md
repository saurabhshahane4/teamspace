# ADR-0013 · Hosting and environments

**Status:** Accepted (the app host, Vercel, superseded by ADR-0016: AWS Lightsail containers) · **Date:** 2026-11-22

## Context
One Next.js app plus Supabase (ADR-0002). Week 3 needs Slice 0 live on staging. Week 6 ships production with Docker and a rollback plan. Availability target: 99.5% monthly.

## Decision
- **Supabase:** a separate project for staging and for production, in the same region as the app. Production on a paid plan for daily backups, point-in-time recovery and leaked-password protection.
- **Next.js:** Vercel by default, with preview deployments for each pull request against staging Supabase. Real-time traffic goes from the browser straight to Supabase, so the app host needs no WebSocket support.
- **Docker (Week 6):** the app also builds as a Docker image (`output: "standalone"`, `infra/Dockerfile`), so it can run on any container host if Vercel isn't wanted. Supabase stays managed either way.
- **Environments:**
  | Env | App | Database | Deploys |
  |---|---|---|---|
  | local | `pnpm dev` | `supabase start` (Docker) + `seed.sql` | — |
  | CI | built and tested | `supabase start` in GitHub Actions | every pull request |
  | staging | Vercel staging | Supabase staging project | every merge to `main` |
  | production | Vercel production | Supabase production project | manual promotion |
- **Migrations:** `supabase db push` runs before the app deploys. Migrations must work with the previous app version (expand, then contract), so rolling back the app is always safe.
- **Rollback:** promote the previous Vercel deployment (or redeploy the previous image tag). The database is never rolled back; fixes go forward.
- **Secrets:** stored in Vercel and Supabase settings. `infra/README.md` lists variable names only (`NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `EMAIL_API_KEY`, …), and `.env.example` has placeholders. Only `NEXT_PUBLIC_*` values reach the browser.
- **Monitoring:** `/api/health` checks that the database is reachable. Errors go to an error tracker. The AC-16 delivery time is measured by a synthetic test that posts and times the event.

## Consequences
- Two managed platforms (Vercel, Supabase) and no servers to run.
- Vercel and Supabase are external services that will hold customer data; confirm their regions and data-processing terms with Security before production.
