# ADR-0025 · Scheduled messages and reminders run on a database timer

**Status:** Accepted · **Date:** 2026-12-02 · **Answers:** `docs/decisions.md` §8 (FF-6) · **ACs:** AC-93, AC-94 · **Builds on:** ADR-0004 (authorization), ADR-0007 (message model), ADR-0013 and ADR-0016 (hosting), ADR-0019 (browser notifications)

## Context
Slice 19 adds two things that happen later, at a time the person picks (PRD §4.19):

- **Scheduled messages (AC-93):** post as the author within 1 minute of the chosen time, up to 120 days ahead.
- **Reminders (AC-94):** at the chosen time, add a "Reminder" item to Activity and show a browser notification.

Everything else in teamspace happens in a request. These need something that runs when nobody is asking. The hard requirements:

1. **The same checks as a normal post, at send time.** Membership, guest scope (AC-14, AC-37), deactivation (AC-71), the 4,000-character limit (AC-41), the parent of a thread reply (AC-20), the rate limit and idempotency (AC-31). Someone who left, was removed or was deactivated after scheduling must not post.
2. **Within 1 minute.**
3. **Safe under retries and overlap.** Two runs at once, or a run and "Send now", must never post twice.
4. **"Not sent" is recorded.** If the author can't post any more, the row says so and why; nothing is posted.
5. **Events stay ids only** (security rule 3).
6. **It works in every environment:** local Supabase, CI (`supabase start` in GitHub Actions) and the hosted staging project, with the app on Lightsail (ADR-0016), which scales to zero only in theory but restarts on every deploy.

## Options
1. **pg_cron in Postgres calling a `security definer` function every minute.** pg_cron ships with Supabase on every plan, locally and hosted, and is already preloaded in the local image (`shared_preload_libraries` includes `pg_cron`). The function runs inside the database, next to `post_message`, in one transaction per run. No new service, no secret, no HTTP hop. Cons: one more extension to enable; one-minute granularity (the AC asks for that); jobs log to `cron.job_run_details`, which needs trimming.
2. **A timer in the Next.js app** (`setInterval` in the server process). Simple, but the app runs as one or more Lightsail containers: each would run its own timer (overlap by design), a deploy pauses it, and nothing runs when the service has no container. It would also have to call the database with the service role on a loop.
3. **An external scheduler** (GitHub Actions `schedule`, Lightsail/AWS EventBridge calling a protected `/api/cron` route). GitHub's schedule is best-effort and often late by many minutes, which breaks "within 1 minute". EventBridge works but adds an AWS resource, a shared secret for the route, and a second place to debug; local and CI would need a different mechanism.
4. **Supabase Edge Functions on a schedule.** Another runtime and deploy pipeline the project doesn't use yet, and the schedule itself is pg_cron + pg_net underneath.
5. **Lazy evaluation** (the way join-request expiry works): send scheduled messages when someone next opens the channel. Fails "within 1 minute" and posts nothing in a quiet channel.

## Decision
Option 1.

- **The timer:** `public.run_timers(p_limit default 200)`, `security definer`, `search_path = ''`, `EXECUTE` for `service_role` only. A migration schedules it with `cron.schedule('teamspace-run-timers', '* * * * *', 'select public.run_timers()')`. A second daily job keeps a week of `cron.job_run_details`.
- **Posting goes through `post_message`.** For each due row the timer calls `public.post_message(author, channel, parent, body, client_msg_id)`, the same function the `/api/channels/:id/messages` route calls. Every check of a normal post therefore applies, evaluated at send time, with no second copy of the rules to drift. A deactivated person has no `channel_member` or `workspace_member` rows any more (Slice 14), so they get `channel_not_found` like any outsider.
- **Outcomes:** `ok` → the row becomes `sent` with the message id. `rate_limited` → stays `pending` and is tried on the next run (at most 10 of one person's messages post in the same 10 seconds; the rest a minute later). Any other code → `failed` with that code in `failure_code`; the Scheduled view shows "Not sent: you can't post there any more." for `channel_not_found` and `not_a_member`.
- **Exactly once:**
  - due rows are taken with `select … for update skip locked`, so overlapping runs (and "Send now", which locks the row) never take the same row;
  - the post's `client_msg_id` is fixed on the row when it is scheduled, and `post_message` returns the existing message for a repeated id (AC-31), so even a retry after a crash can't post twice;
  - each row is posted in its own subtransaction (`begin … exception`), so one bad row can't stop the others or leave a half-posted message.
- **Reminders:** in the same run, due reminders (also `skip locked`) fire only if the owner can still read a live message (`private.actor_can_read_channel`). A reminder that can't fire is deleted without notice (AC-94). A fired one sends `reminder.fired` `{ reminderId, messageId, channelId }` to `user:{id}`; the open tab reads the message under RLS before showing anything (ADR-0019 unchanged). Activity lists fired reminders from their own `reminder_feed` (`security invoker`), merged with `activity_feed` in the app by the shared `(time, id)` keyset, so `activity_feed` is not replaced (Slice 18 changes it in parallel).
- **Private until posted:** `scheduled_message` and `reminder` have RLS (`author_id = auth.uid()`; for reminders also `private.can_read_channel(channel_id)`), `SELECT`-only grants, and are written only through service-role functions called by `/api` routes (security rule 1).
- **Testable without waiting:** tests call `run_timers()` directly (pgTAP, integration, e2e through `psql`). Nothing in a test waits for the clock.
- **Where pg_cron can't be enabled** (for example a scratch database that isn't `cron.database_name`), the migration applies with a warning and the functions still work when called. The staging check is in `infra/README.md`.

## Consequences
- One extension (`pg_cron`) on every environment; the migration enables it and schedules the jobs. `supabase db push` needs nothing by hand, but the first staging deploy should confirm `cron.job` lists the two jobs (`infra/README.md`).
- The timer runs in CI during pgTAP, integration and e2e. Tests assert final state (a message posted once, a row marked), never the counts a particular run returned.
- `run_timers` holds each due channel's row lock (from `post_message`) until its run commits; with at most 200 rows per run this is milliseconds, and a normal post waits rather than fails.
- Posting rules live in one place. Any future change to `post_message` (a new check) applies to scheduled messages too; anything that should not apply to them must be decided there.
- Sent rows and fired reminders older than 30 days are deleted by the timer, so the tables stay small.
- Recurring reminders, scheduled files and "send at the recipient's time" stay out of scope (FF-7, Q-S19-4).
