# ADR-0006 · Authentication and sessions (Supabase Auth)

**Status:** Accepted · **Date:** 2026-11-22 · **Answers:** A15 · **ACs:** AC-01, AC-02, AC-03, AC-04

## Context
Email and password sign-in for the MVP, SSO later (BRD §8). A failed sign-in must not reveal whether the email exists (AC-02). The prototype uses a 10-character minimum. People join by invitation (BR-01), but a person with no workspace can create one (AC-04).

## Decision
- **Supabase Auth**, email and password, with `@supabase/ssr` so the session lives in cookies and server components can read it.
- **On the server**, identity always comes from `supabase.auth.getUser()` or `getClaims()` (verified), never from `getSession()` alone. Next.js middleware refreshes the session on each request.
- **Password policy** (Auth settings): minimum 10 characters. Turn on leaked-password protection (checks known breached passwords; needs a paid plan). No composition rules.
- **AC-02:** Supabase returns the same "Invalid login credentials" for an unknown email and a wrong password. The UI always shows "Email or password is incorrect" (SCR-01).
- **Rate limiting:** Supabase Auth's built-in limits on sign-in attempts, tuned in the dashboard. Add CAPTCHA (Turnstile or hCaptcha, supported by Supabase Auth) if abuse appears.
- **Tokens:** access-token lifetime 1 hour (default) with refresh. Sign-out uses `scope: "global"` from settings, to end every session.
- **Sign-up:** open sign-up is only for creating a new workspace (AC-04). Invited people create their account through the invitation (ADR-0009). Require email confirmation for open sign-up.
- **Password reset:** comes with Supabase Auth (the PRD doesn't specify it yet; add an AC).
- **Auth emails** (confirm, reset) go through custom SMTP using the same provider as invitations (ADR-0009), with our branding.
- **AC-03:** `profile.last_workspace_id` is updated when a workspace is opened. After sign-in, redirect there, or to create-workspace if the user has none.
- A `profile` table (1:1 with `auth.users`) holds display name, avatar colour and `last_workspace_id`.

## Consequences
- No password hashing, session table or sign-in rate limiter to write or maintain.
- SSO later is a Supabase Auth provider setting (SAML on paid plans), not a rebuild.
