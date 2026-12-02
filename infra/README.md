# Infrastructure

How teamspace runs in each environment. Decisions: ADR-0016 (app on AWS Lightsail), ADR-0013 (environments, Supabase, migrations), ADR-0002 (stack). Flows: `docs/hld.md` §5.

**No secret values in this repo.** This file lists variable *names*; values live in Supabase, AWS Lightsail and GitHub settings.

## Environments

| Env | App | Database / Auth / Realtime | Deploys |
|---|---|---|---|
| local | `pnpm dev` | `supabase start` (Docker) | — |
| CI | GitHub Actions | `supabase start` in the runner | every PR (`.github/workflows/ci.yml`) |
| staging (learners use this) | Lightsail container service `teamspace-staging`, Micro, 1 node (about $10/month) | Supabase project `teamspace-staging` (Free plan is enough) | every green CI run on `main`, or by hand (`.github/workflows/deploy-staging.yml`) |
| production | Lightsail container service `teamspace-prod`, sized from the load test | Supabase project `teamspace-prod` (paid plan, PITR) | manual promotion, Week 6 |

Lightsail and Supabase regions must match. **Region: `ap-south-1` (Mumbai)** for both, set up 2026-11-28.

| Staging | Value |
|---|---|
| App URL | The GitHub variable `STAGING_URL` (environment `staging`): `gh variable get STAGING_URL --env staging` |
| Supabase project | `teamspace-staging`, Free plan, in its own Supabase account. Its ref is the secret `SUPABASE_STAGING_PROJECT_REF` |
| Lightsail service | `teamspace-staging`, Micro (0.25 vCPU, 1 GB), 1 node, $10/month |
| Deploy role | IAM role `teamspace-staging-deploy` (GitHub OIDC, `repo:saurabhshahane4@56186192/teamspace@1472156946:environment:staging` only: this repository uses GitHub's immutable subject format, which carries the owner and repository ids) |
| Email | Resend, from the address in the variable `EMAIL_FROM` (its domain is verified in Resend). The app sends invitations (`EMAIL_PROVIDER=resend`). Supabase Auth sends password resets through Resend's SMTP (`smtp.resend.com:465`, user `resend`) |
| Cost guard | AWS budget `teamspace-lightsail-monthly`: Lightsail costs only, $15/month, email at 80% actual and 100% forecast |

## The image

`infra/Dockerfile` builds the app with `output: "standalone"` (`next.config.ts`) into one Node container on port 3000. Build and run it locally against the local stack:

```bash
docker build -f infra/Dockerfile \
  --build-arg NEXT_PUBLIC_SUPABASE_URL=http://host.docker.internal:54321 \
  --build-arg NEXT_PUBLIC_SUPABASE_ANON_KEY=<anon key from scripts/local-supabase-env.sh> \
  --build-arg NEXT_PUBLIC_APP_URL=http://localhost:3100 \
  -t teamspace:local .
docker run --rm -p 3100:3000 --env-file <(bash scripts/local-supabase-env.sh --server | sed 's/127.0.0.1/host.docker.internal/') \
  -e NEXT_PUBLIC_APP_URL=http://localhost:3100 teamspace:local
curl localhost:3100/api/health      # {"ok":true,"db":"up"}
```

`host.docker.internal` lets the server inside the container reach the local stack. The browser can't resolve that name, so live updates don't work in this local container check. Use `pnpm dev` to try the app locally.

## Environment variables

`NEXT_PUBLIC_*` values are inlined by `next build`, so they're **build arguments** of the image and are also set on the container. Server-only values are set **only on the Lightsail deployment**, never in the image (ADR-0016).

| Name | Where set | Exposed to browser | Purpose |
|---|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | image build arg + Lightsail, `.env.local` | yes | Supabase project URL |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | image build arg + Lightsail, `.env.local` | yes | Public anon key (safe: RLS + no write grants) |
| `NEXT_PUBLIC_APP_URL` | image build arg + Lightsail, `.env.local` | yes | Base URL for invitation links and `Origin` checks |
| `SUPABASE_SERVICE_ROLE_KEY` | Lightsail, `.env.local` | **no** | Server-only; used only by `src/lib/supabase/service.ts` |
| `EMAIL_PROVIDER` | Lightsail, `.env.local` | no | `resend` or `postmark`; `smtp` locally and in CI (the Supabase mail catcher). Empty: invitations are saved, not emailed |
| `EMAIL_API_KEY` | Lightsail | no | Email provider key |
| `EMAIL_FROM` | Lightsail | no | Sender address for invitations |
| `EMAIL_SMTP_URL` | `.env.local`, CI | no | With `EMAIL_PROVIDER=smtp`: `smtp://127.0.0.1:54325` (local mail catcher); not used on Lightsail |
| `STAGING_DEMO_PASSWORD` | your shell, from your password manager | no | Only for `scripts/staging-users.sh`; never stored anywhere else |

## GitHub settings (environment `staging`)

`deploy-staging.yml` checks these first and names any that are missing.

| Name | Kind | Purpose |
|---|---|---|
| `SUPABASE_ACCESS_TOKEN` | secret | Supabase CLI auth |
| `SUPABASE_STAGING_PROJECT_REF` | secret | Staging project id |
| `SUPABASE_STAGING_DB_PASSWORD` | secret | For `supabase db push` |
| `SUPABASE_STAGING_SERVICE_ROLE_KEY` | secret | Set on the Lightsail deployment as `SUPABASE_SERVICE_ROLE_KEY` |
| `EMAIL_API_KEY` | secret (optional) | Set on the Lightsail deployment |
| `AWS_REGION` | variable | e.g. `ap-south-1`; the same region as the Supabase project |
| `AWS_DEPLOY_ROLE_ARN` | variable | IAM role GitHub assumes through OIDC (below) |
| `LIGHTSAIL_SERVICE` | variable | `teamspace-staging` |
| `STAGING_URL` | variable | The service's public URL, no trailing slash; also `NEXT_PUBLIC_APP_URL` |
| `STAGING_SUPABASE_URL` | variable | Staging `NEXT_PUBLIC_SUPABASE_URL` |
| `STAGING_SUPABASE_ANON_KEY` | variable | Staging `NEXT_PUBLIC_SUPABASE_ANON_KEY` (public by design) |
| `EMAIL_PROVIDER`, `EMAIL_FROM` | variables (optional) | Leave empty to skip email |

## Supabase project settings (each hosted project)

- **Auth:** email provider on; **new sign-ups off** (accounts come only from invitations, through `auth.admin.createUser`, and from `scripts/staging-users.sh`); minimum password length 10; leaked-password protection on (paid plans); site URL and redirect URLs set to the app URL. Email confirmation on, with custom SMTP from the email provider. Without an email provider (the free learner setup), learners use the demo users from `scripts/staging-users.sh`, which are created already confirmed.
- **API:** Data API exposes `public` only (the `private` schema stays unexposed).
- **Realtime:** private channels only ("Allow public access" off).
- **Storage:** nothing to set by hand. The `slice12_files` migration creates the private bucket `attachments` (25 MiB per file) and gives no policy to `anon` or `authenticated`, so only the app's server (service role) reaches it (ADR-0020). The project-wide upload limit must be at least 25 MiB (the Free plan allows 50 MB; local `supabase/config.jsonc` is 50 MiB). No new environment variable. Nothing sweeps abandoned uploads on a timer: the app does it when someone uploads or deletes a message; run `select public.sweep_attachments()` from a scheduled job if you want it to happen on an idle system.
- **Database:** no extension to enable by hand. Join-request and invitation expiry is checked when they're read or used, not by a scheduled job. From Slice 19 one migration uses `pg_cron` (ADR-0025): see "Scheduled messages and reminders" below.
- **Scheduled messages and reminders (Slice 19, ADR-0025):** the `slice19_timers` migration runs `create extension if not exists pg_cron` and schedules two jobs: `teamspace-run-timers` (every minute, `select public.run_timers()`) and `teamspace-cron-history` (daily, keeps a week of `cron.job_run_details`). pg_cron is available on every Supabase plan and the migration role may create it, so `supabase db push` needs nothing by hand. If pg_cron can't be enabled, the migration still applies with a warning and nothing sends on its own. **Check after the first deploy** (read-only): `supabase db query --remote --read-only "select jobname, schedule, active from cron.job"` must list both jobs as active; if it doesn't, enable pg_cron under Database → Extensions in the dashboard and run `select cron.schedule('teamspace-run-timers', '* * * * *', 'select public.run_timers()');` in the SQL editor. No new environment variable or secret.
- Realtime quotas on staging (Free plan, read from the Management API on 2026-11-28): 200 concurrent users, 100 events per second, 100 channels per client, 100 joins per second, 20 presence events per second, 256 KB payloads. The client joins at most 80 channel topics plus its user, workspace and typing topics (ADR-0003), under the 100-channel limit. 200 concurrent users covers a class; the 500-client load test (NFR-01) needs a paid plan. A Free project pauses after a week with no activity; restore it from the dashboard before a session.

## First-time setup

```bash
# Local
cp .env.example .env.local          # fill from `supabase status`
supabase start
supabase db reset
pnpm dev
```

### Staging on AWS (once, by the owner)

1. **Supabase:** create the `teamspace-staging` project in your chosen region, apply the settings above, then from this repo:
   ```bash
   supabase link --project-ref <staging-ref>
   supabase db push --remote        # CLI 3.x: without --remote it targets the local database
   ```
   To keep the CLI signed in to another Supabase account, skip `supabase login` and give the new account's access token per command: `SUPABASE_ACCESS_TOKEN=... supabase ...`.
2. **Lightsail:** in the same region, create a container service named `teamspace-staging`, power **Micro**, scale **1**, with no deployment yet. Copy its public URL (`https://teamspace-staging.<id>.<region>.cs.amazonlightsail.com`) into `STAGING_URL` and into Supabase Auth's site URL and redirect URLs.
3. **AWS sign-in for GitHub (OIDC):** in IAM, add the identity provider `token.actions.githubusercontent.com` (audience `sts.amazonaws.com`). Create a role whose trust policy allows only this repository's `staging` environment (`repo:<owner>/<repo>:environment:staging`, or `repo:<owner>@<owner id>/<repo>@<repo id>:environment:staging` when the repository uses GitHub's immutable subject format; `gh api repos/<owner>/<repo>/actions/oidc/customization/sub` shows which, as `sub_claim_prefix`), with an inline policy allowing only `lightsail:GetContainerServices`, `GetContainerServiceDeployments`, `GetContainerImages`, `GetContainerLog`, `CreateContainerServiceRegistryLogin`, `RegisterContainerImage` and `CreateContainerServiceDeployment` (resource `*`, because Lightsail can't scope the registry login to one service). It can deploy but can't create, resize or delete services. The trust policy keeps it to this repository's `staging` environment. If the account already has the `token.actions.githubusercontent.com` provider, reuse it. Put its ARN in `AWS_DEPLOY_ROLE_ARN`.
4. **GitHub:** create the environment `staging` and add every secret and variable in the table above.
5. **Deploy:** run "Deploy staging" from the Actions tab (or merge to `main`). It applies migrations, builds and pushes the image, deploys it, waits for the health check and smoke-checks `/api/health`.
6. **Demo users:**
   ```bash
   read -rs STAGING_DEMO_PASSWORD && export STAGING_DEMO_PASSWORD   # from your password manager
   bash scripts/staging-users.sh      # asks to confirm the hosted write; SUPABASE_YES=1 skips the prompt
   ```
7. **Cost guard:** in AWS Billing → Budgets, add a monthly cost budget of $15 with an email alert.

### Before each learner session

1. In the Supabase dashboard, check the project isn't paused.
2. Run `bash scripts/staging-users.sh` again. It resets the four passwords, roles, the three channels and their original members, and adds the welcome messages if `#general` is empty. It deletes nothing that learners added.
3. Share the URL, the four emails (`arjun@`, `priya@`, `meera@` and `vikram@acme.test`) and the password. The tour in the root `README.md` works the same way on staging.
4. To give learners their own accounts, there's no self sign-up (BR-01: people join only by invitation). Sign in as Arjun, choose "Invite people", and enter each learner's real email as a member (or as a guest with channels). Each learner gets the email, sets a name and password, and lands in the workspace. Don't use "Forgot password" for the `@acme.test` users: those addresses can't receive mail, and bounces hurt the sending domain's reputation. Reset them with `scripts/staging-users.sh` instead.

## Release and rollback

1. Migrations (`supabase db push`) run before the app deploys. Every migration must work with the previous app version (expand, then contract).
2. Deploy the image. Lightsail switches traffic only after the new deployment passes the `/api/health` check. If it fails, the previous deployment keeps serving and the workflow fails.
3. Smoke check `/api/health`.

**Rollback:** in the Lightsail console, open the service → Deployments, and modify the active deployment to use the previous image (`:teamspace-staging.app.<n-1>`). The service keeps earlier images. The database isn't rolled back; fix forward with a new migration.
