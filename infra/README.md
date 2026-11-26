# Infrastructure

How teamspace runs in each environment. Decisions: ADR-0013 (hosting), ADR-0002 (stack). Flows: `docs/hld.md` §5.

**No secret values in this repo.** This file lists variable *names*; values live in Vercel, Supabase and GitHub settings.

## Environments

| Env | App | Database / Auth / Realtime | Deploys |
|---|---|---|---|
| local | `pnpm dev` | `supabase start` (Docker) | — |
| CI | GitHub Actions | `supabase start` in the runner | every PR (`.github/workflows/ci.yml`) |
| staging | Vercel project `teamspace-staging` | Supabase project `teamspace-staging` | every green CI run on `main` (`.github/workflows/deploy-staging.yml`) |
| production | Vercel project `teamspace` | Supabase project `teamspace-prod` (paid plan, PITR) | manual promotion, Week 6 |

Supabase and Vercel regions must match. Record the chosen region here when the projects are created.

## Environment variables

| Name | Where set | Exposed to browser | Purpose |
|---|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Vercel, `.env.local` | yes | Supabase project URL |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Vercel, `.env.local` | yes | Public anon key (safe: RLS + no write grants) |
| `NEXT_PUBLIC_APP_URL` | Vercel, `.env.local` | yes | Base URL for invitation links and `Origin` checks |
| `SUPABASE_SERVICE_ROLE_KEY` | Vercel, `.env.local` | **no** | Server-only; used only by `src/lib/supabase/service.ts` |
| `EMAIL_PROVIDER` | Vercel, `.env.local` | no | `resend` or `postmark`; `smtp` locally and in CI (the Supabase mail catcher) |
| `EMAIL_API_KEY` | Vercel | no | Email provider key |
| `EMAIL_FROM` | Vercel | no | Sender address for invitations |
| `EMAIL_SMTP_URL` | `.env.local`, CI | no | With `EMAIL_PROVIDER=smtp`: `smtp://127.0.0.1:54325` (local mail catcher); not used on Vercel |

## GitHub secrets and variables (environment `staging`)

| Name | Kind | Purpose |
|---|---|---|
| `SUPABASE_ACCESS_TOKEN` | secret | Supabase CLI auth |
| `SUPABASE_STAGING_PROJECT_REF` | secret | Staging project id |
| `SUPABASE_STAGING_DB_PASSWORD` | secret | For `supabase db push` |
| `VERCEL_TOKEN` | secret | Vercel CLI auth |
| `VERCEL_ORG_ID` | secret | Vercel team |
| `VERCEL_STAGING_PROJECT_ID` | secret | Staging Vercel project |
| `STAGING_URL` | variable | Base URL for the smoke check |

## Supabase project settings (each hosted project)

- **Auth:** email provider on; minimum password length 10; leaked-password protection on (paid plans); email confirmation on; site URL and redirect URLs set to the app URL; custom SMTP with the email provider.
- **API:** Data API exposes `public` only (the `private` schema stays unexposed).
- **Realtime:** private channels only ("Allow public access" off).
- **Database:** `pg_cron` enabled (join-request and invitation expiry jobs).
- Note the plan's Realtime quotas (concurrent connections, messages per second, channels per client) here and in `docs/hld.md` §6.

## First-time setup

```bash
# Local
cp .env.example .env.local          # fill from `supabase status`
supabase start
supabase db reset
pnpm dev

# Staging (once)
supabase link --project-ref <staging-ref>
supabase db push
# then set the Vercel and GitHub variables above
```

## Release and rollback

1. Migrations (`supabase db push`) run before the app deploys. Every migration must work with the previous app version (expand, then contract).
2. Deploy the app.
3. Smoke check `/api/health`.

**Rollback:** promote the previous Vercel deployment. The database isn't rolled back; fix forward with a new migration.
