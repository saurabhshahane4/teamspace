# ADR-0016 · Host the app on AWS Lightsail containers

**Status:** Accepted · **Date:** 2026-11-28 · **Supersedes:** the app-host parts of ADR-0013 (Vercel)

Decided by Claude on the owner's behalf, 2026-11-28. The owner asked to deploy on AWS so learners can use a running teamspace, at the lowest cost.

## Context
ADR-0013 put the Next.js app on Vercel and Supabase in a managed project per environment. It also planned a Docker image for Week 6 "so it can run on any container host if Vercel isn't wanted". The owner now wants the app on AWS. The staging environment is the copy learners use, so it has to cost little and stay up between sessions.

What the app needs from its host (ADR-0013 still holds): one Node server, HTTPS and a health check. Real-time traffic goes from the browser straight to Supabase, so the host needs no WebSocket support. Supabase stays managed: moving Auth, row-level security and Realtime to AWS services would rewrite the security model (ADR-0003, ADR-0004, ADR-0006).

## Options
1. **Lightsail container service:** a flat monthly price (Micro: 0.25 vCPU, 1 GB, about $10/month) with HTTPS, a public URL, a health check and earlier deployments kept for rollback. No load balancer, VPC or IAM roles for the service to set up. Cons: fixed sizes, no per-PR previews, scaling means a bigger size or more nodes.
2. **Amplify Hosting:** connects to GitHub like Vercel. Cons: support for new Next.js versions usually lags, and this repo is on Next.js 16.4.
3. **App Runner:** a container with HTTPS and autoscaling. Cons: usage-based bill, and it needs ECR plus IAM roles.
4. **EC2 + Docker:** the cheapest. Cons: we'd own TLS, restarts and OS patching.
5. **ECS Fargate + Application Load Balancer:** the standard production setup. Cons: the load balancer alone costs about $16/month, more than this needs.

## Decision
- **App:** the Docker image from `infra/Dockerfile` (`output: "standalone"`) runs on a **Lightsail container service**, one per environment: `teamspace-staging` (Micro, 1 node) and later `teamspace-prod` (sized at Phase C from the load test, NFR-01). Both are in the same AWS region as their Supabase project, near the learners.
- **Supabase:** unchanged from ADR-0013. One managed project per environment. Staging can use the Free plan. Production stays on a paid plan.
- **Build and deploy:** `.github/workflows/deploy-staging.yml` runs after every green CI on `main`. It applies migrations (`supabase db push`), builds the image, pushes it to the service with `aws lightsail push-container-image`, deploys it, then smoke-checks `/api/health`. GitHub signs in to AWS through OIDC, using a role that can only manage Lightsail. The repo holds no long-lived AWS keys.
- **Configuration:** `NEXT_PUBLIC_*` values are inlined by `next build`, so they're Docker build arguments. Server-only values (`SUPABASE_SERVICE_ROLE_KEY`, `EMAIL_*`) are set on the Lightsail deployment at deploy time and never go into an image. `infra/README.md` lists every name.
- **Health and rollback:** the Lightsail public endpoint checks `/api/health`. A deployment that fails the check doesn't take traffic, and the previous one keeps serving. To roll back, redeploy the previous image (the service keeps earlier images). As before, the database isn't rolled back; fixes go forward.
- **Demo users on staging:** `scripts/staging-users.sh` creates or restores Arjun, Priya, Meera and Vikram with a password from the owner's password manager (task 5.3 in `docs/plans/slice-0.md`). `seed.sql` still never runs on a hosted project (`docs/data-model.md` §9).
- **Cost guard:** an AWS Budgets alert at $15/month on the account.

## Consequences
- The cost is flat and predictable: about $10/month for staging plus Supabase Free. AWS's new-account credits cover the first months.
- No per-PR preview deployments (Vercel had them). Pull requests are checked by CI and locally, and `main` deploys to staging.
- The Docker image (roadmap M4) exists now and is exercised on every staging deploy, so the production pipeline is the same image deployed to a second service.
- NFR-02 can't use Vercel Speed Insights. It's measured with Playwright trace timing on staging (`docs/trd.md` §3).
- Lightsail shows deployment environment values in the AWS console to anyone with access to the account. Keep that access to the owner, and rotate the service-role key if it's ever shared.
- AWS becomes a third external service, after Supabase and the email provider. Check its region and data-processing terms with Security before production, as ADR-0013 says for the others.
