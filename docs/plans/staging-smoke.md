# Staging smoke test plan

Plan written by Claude on the owner's behalf, 2026-11-28. Staging went live the same day (ADR-0016).

This plan closes the "deployed to staging and smoke-tested there" rows still open in `docs/plans/progress.md`: 0.5 (M1 manual check), 5.5, 6.5 and 7.5. It also gives a short check to run before each learner session.

**What a smoke test is here:** a short, shallow pass over every slice on the real deployment. It proves the image, the configuration and the hosted Supabase project work together. It doesn't replace CI. Every AC already has its tests there, run against the local stack.

## 1. When to run it

| When | What to run | Time |
|---|---|---|
| After every staging deploy (the "Deploy staging" workflow goes green) | Part A, then Part B | about 25 min |
| Before each learner session | Part D (pre-flight) | about 5 min |
| Once, then after changes to delivery or presence | Part C (measurements) | about 10 min |

**Pass or fail:** any failure in Part A, or in a Part B step marked **(blocker)**, means staging isn't fit for learners. Stop, use §6 to find the cause, and roll back if the last deploy caused it (`infra/README.md`, Release and rollback). Failures in other steps go into the results log (§7) as bugs, each with its AC id.

## 2. Before you start

1. **Supabase project awake:** in the Supabase dashboard, check that `teamspace-staging` isn't paused. A Free project pauses after a week with no activity.
2. **Demo users reset:** run `bash scripts/staging-users.sh` as in `infra/README.md`. This puts back the four users, their roles, the three channels and their members.
3. **Values in your shell:**
   ```bash
   export STAGING_URL="$(gh variable get STAGING_URL --env staging)"
   export SB_URL="$(gh variable get STAGING_SUPABASE_URL --env staging)"
   export ANON="$(gh variable get STAGING_SUPABASE_ANON_KEY --env staging)"   # public by design
   ```
4. **Two browser sessions with separate cookies:** a normal Chrome window (**Browser 1**) and a Chrome incognito window or another browser (**Browser 2**). Keep DevTools open in both.
5. **Fixed ids** (from `scripts/staging-users.sh`, the same on every reset):

   | What | Id |
   |---|---|
   | Workspace Acme | `b0000000-0000-4000-8000-000000000001` |
   | `#general` (public: Arjun, Priya, Vikram) | `c0000000-0000-4000-8000-000000000001` |
   | `#finance` (private: Vikram) | `c0000000-0000-4000-8000-000000000002` |
   | `#project-x` (private: Priya, Meera as a guest) | `c0000000-0000-4000-8000-000000000003` |

### Keep learners' channels clean

Staging is shared with learners, and nothing that's written there can be wiped (`audit_event` is append-only, and the reset script deletes nothing). So the smoke test writes only in its own private channel, **`#staging-smoke`**. Priya creates it on the first run, and later runs reuse it. Vikram joins it through a join request during the run and leaves at the end, so every run starts the same way. Learners don't see it, because it's private. Don't post in `#general`, `#finance` or `#project-x`.

## 3. Part A · Automated HTTP checks (about 2 minutes, no browser)

Run these from the repo root. Each line says what it should print.

```bash
# A1 (blocker) The app is up and reaches the database (docs/api.md §3.7)
curl -fsS "$STAGING_URL/api/health"                       # {"ok":true,"db":"up"}

# A2 (blocker) Signed-out visitors are sent to sign-in
curl -s -o /dev/null -w '%{http_code} %{redirect_url}\n' "$STAGING_URL/"   # 3xx …/sign-in
curl -s -o /dev/null -w '%{http_code}\n' "$STAGING_URL/sign-in"            # 200

# A3 (blocker) CSRF: a write without our Origin is refused before anything else (api.md §1)
curl -s -X POST "$STAGING_URL/api/channels/c0000000-0000-4000-8000-000000000001/messages" \
  -H 'content-type: application/json' -d '{}'             # 403 … "code":"forbidden_origin"

# A4 (blocker) The right Origin but no session gives 401 in the error envelope (api.md §2)
curl -s -i -X POST "$STAGING_URL/api/channels/c0000000-0000-4000-8000-000000000001/messages" \
  -H 'content-type: application/json' -H "Origin: $STAGING_URL" -d '{}'
# HTTP 401, an x-request-id header, body {"error":{"code":"unauthenticated",…,"requestId":…}}

# A5 (blocker) The anon key can't read through RLS or write at all (CLAUDE.md rules 1 and 2)
curl -s "$SB_URL/rest/v1/message?select=id&limit=1" -H "apikey: $ANON"   # an error with "code":"42501": anon has no SELECT grant at all
curl -s -X POST "$SB_URL/rest/v1/message" -H "apikey: $ANON" \
  -H 'content-type: application/json' -d '{}'             # an error with "code":"42501" (permission denied)

# A6 The private schema isn't exposed through the Data API (infra/README.md, Supabase settings)
curl -s "$SB_URL/rest/v1/anything" -H "apikey: $ANON" -H 'Accept-Profile: private'   # an error, code PGRST106

# A7 (blocker) No service-role key in the JavaScript the browser downloads (CLAUDE.md rule 4)
node -e '
const base = process.env.STAGING_URL;
(async () => {
  const html = await (await fetch(base + "/sign-in")).text();
  const urls = [...new Set(html.match(/\/_next\/static\/[^"]+?\.js/g) || [])];
  let bad = 0;
  for (const u of urls) {
    const js = await (await fetch(base + u)).text();
    if (/sb_secret_/.test(js)) { bad++; console.log("secret key prefix in", u); }
    for (const t of js.match(/eyJ[\w-]+\.eyJ[\w-]+\.[\w-]+/g) || []) {
      const role = JSON.parse(Buffer.from(t.split(".")[1], "base64url")).role;
      if (role !== "anon") { bad++; console.log("JWT with role", role, "in", u); }
    }
  }
  console.log(urls.length, "scripts checked:", bad ? "FAIL" : "pass");
})();'
```

## 4. Part B · Manual walkthrough (about 20 minutes)

Do the steps in order: later steps depend on earlier ones. Each step names the ACs it touches (`docs/prd.md`) and the slice that built them.

### B1 · Sign-in (Slice 0, Slice 4) (blocker)

| # | Do | Expect | AC |
|---|---|---|---|
| 1 | Browser 1: sign in as `priya@acme.test` with a **wrong** password | "Email or password is incorrect" | AC-02 |
| 2 | Sign in as `nobody@acme.test` | The same message, word for word | AC-02 |
| 3 | "Forgot password" with `nobody@acme.test` | The neutral "if an account exists…" message. Only use an unknown email: with no email provider set, a real reset email can't be delivered | AC-40 (screen only) |
| 4 | Sign in as Priya with the demo password | Lands in Acme on a channel, **on the staging URL** (not `localhost`) | AC-01, AC-03 |
| 5 | Browser 2: sign in as `vikram@acme.test` | Lands in Acme | AC-01 |

### B2 · Channels and join requests (Slices 1, 3 and 7)

| # | Do | Expect | AC |
|---|---|---|---|
| 1 | Priya: **first run:** create the private channel `staging-smoke`. **Later runs:** try to create `Staging-Smoke` | First run: the channel opens with Priya as its only member. Later runs: an inline "name taken" error | AC-05, AC-35 |
| 2 | Priya: open the channel's details | Name, private, topic and member count shown | AC-11 |
| 3 | Vikram: open Browse channels | `#general` is listed. `#staging-smoke`, `#finance` and `#project-x` aren't | AC-06, AC-07 |
| 4 | Vikram: paste Priya's `#staging-smoke` URL | The channel name and "Request to join". No messages visible. Composer disabled with a reason | AC-07, AC-14, AC-32 |
| 5 | Vikram: request to join | "Request pending". Priya sees the request arrive **without reloading** | AC-32, AC-33 |
| 6 | Priya: approve | Vikram's view turns into the channel and the composer enables **without a reload** | AC-33, AC-14 c5 |

### B3 · Live messaging (Slices 0 and 2) (blocker)

Both browsers stay in `#staging-smoke`.

| # | Do | Expect | AC |
|---|---|---|---|
| 1 | Priya: post `smoke <date> <time>` | Appears for Vikram **without a reload**, in about a second. Write down roughly how long it took | AC-13, AC-16 |
| 2 | Look at the order and metadata in both browsers | Oldest to newest, with author, avatar and time | AC-17 |
| 3 | Priya: edit the message | Vikram sees the new text and "(edited)" live | AC-18 |
| 4 | Vikram: type without sending | Priya sees the typing indicator. It goes when Vikram stops | AC-25 |
| 5 | Priya: run `printf 'a%.0s' {1..4001} \| pbcopy` in a terminal, then paste into the composer | The counter is shown (it starts at 3,500) and Send is disabled at 4,001 | AC-41 |
| 6 | Priya: post a short message, then delete it | It goes for Vikram live | AC-18 |

### B4 · Threads and mentions (Slice 5)

| # | Do | Expect | AC |
|---|---|---|---|
| 1 | Vikram: reply in a thread to Priya's first message | Priya sees the reply count on the parent change live | AC-20 |
| 2 | Vikram: open another channel (`#general`). Priya: post `@Vikram please check` in `#staging-smoke`, choosing Vikram from the @ list | The @ list shows the channel's members. Vikram's sidebar shows a mention badge | AC-22, AC-23 |
| 3 | Vikram: open `#staging-smoke` | The message is highlighted for Vikram, and the badge clears | AC-22, AC-23 |
| 4 | Priya: delete the parent that has Vikram's reply | "This message was deleted." stays, with the thread and its reply count | AC-36 |

### B5 · Unreads and presence (Slice 6)

| # | Do | Expect | AC |
|---|---|---|---|
| 1 | Vikram: open `#general`. Priya: post two messages in `#staging-smoke` | `#staging-smoke` turns bold in Vikram's sidebar, with count 2 | AC-26 |
| 2 | Vikram: open `#staging-smoke` | The "New messages" line sits above the two messages, and the count clears | AC-27 |
| 3 | Priya: look at Vikram's avatar | Online | AC-24 |
| 4 | Close Browser 2 completely | Within about a minute, Vikram shows as away to Priya. Write down how long it took | AC-24, PRD §6 |

### B6 · Access rules (Slices 0, 1 and 4) (blocker)

| # | Do | Expect | AC |
|---|---|---|---|
| 1 | Browser 2: sign in as `meera@acme.test` (the guest) | The sidebar shows **only** `#project-x`. No Browse channels | AC-09, AC-06 |
| 2 | Meera: open `/w/b0000000-0000-4000-8000-000000000001/c/c0000000-0000-4000-8000-000000000001` (`#general`) | The same "doesn't exist or you can't see it" state as a wrong link | AC-37 |
| 3 | Sign Meera out. Sign in as Vikram, and in DevTools → Console run the snippet below (a direct post to `#project-x`, which Vikram isn't in) | `403 not_a_member` in the error envelope | AC-14, M1 definition of done |
| 4 | Check that the denial was audited (the command below) | The newest row is `channel.post_denied`, `denied`, `not_a_member`, from Vikram | AC-14, ADR-0005 |

```js
// B6.3: run in Browser 2's console while signed in as Vikram
const r = await fetch("/api/channels/c0000000-0000-4000-8000-000000000003/messages", {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ body: "should be refused", clientMsgId: crypto.randomUUID() }),
});
console.log(r.status, await r.json());
```

```bash
# B6.4: reads staging through the CLI with the token from the Keychain (never `supabase login`)
SUPABASE_ACCESS_TOKEN="$(security find-generic-password -s teamspace-supabase-token -w)" \
  supabase db query --remote "select occurred_at, action, outcome, reason, actor_id
    from public.audit_event order by occurred_at desc limit 3"
```

### B7 · Reconnect and send reliability (Slice 2)

Vikram (Browser 2) and Priya (Browser 1) are both in `#staging-smoke`.

| # | Do | Expect | AC |
|---|---|---|---|
| 1 | Priya: DevTools → Network → **Offline** | "Reconnecting…" banner within about 3 s | NFR-Reconnect |
| 2 | Priya: send a message while offline | It stays in the list, not yet sent (queued, or "Not sent" with Retry) | AC-31 |
| 3 | Priya: back **Online** (press Retry if it's shown) | The banner goes. The message is sent **once**, and Vikram sees exactly one copy | AC-31, NFR-Reconnect |
| 4 | Vikram: meanwhile, post one message while Priya is offline | Priya sees it after reconnecting, without a reload (catch-up) | AC-16, NFR-Reconnect |

### B8 · Admin and invitations (Slice 4)

| # | Do | Expect | AC |
|---|---|---|---|
| 1 | Browser 1: sign out, sign in as `arjun@acme.test` (admin). Invite `smoke+<yyyymmdd>@example.test` as a **member** | The invitation is created. With no email provider set, the dialog says it wasn't emailed. With one set, use an inbox you own instead and check the email arrives | AC-28 |
| 2 | Invite another address as a **guest** with no channel chosen | Blocked: a guest needs at least one channel | AC-29 |

`example.test` is a reserved domain, so nothing is ever delivered there. The invitation expires by itself after 7 days (AC-30).

**Invite links (Slice 15).** Run these after B8 step 2, still as Arjun, in a private channel you created for the smoke run (B2), not a learner's channel.

| # | Do | Expect | AC |
|---|---|---|---|
| 3 | Open the channel's members dialog → Settings → Invite link. Leave Guest and 7 days, set "Limit uses" to 1, and click Create link. Copy it | The link shows once with "Copy this link now"; the list shows "Guest · 0 of 1 uses · Expires … · Created by Arjun" | AC-73, AC-74 |
| 4 | Browser 2: as Vikram, open the link | "Join #<channel>"; clicking it opens the channel with the composer enabled, and no join request was made | AC-75 |
| 5 | Browser 2: sign out and open the link again | "Invite link expired" (its one use is taken), with no channel or workspace name | AC-77 |
| 6 | Browser 1: create a second link, then revoke it from the list | The row disappears. Opening it in browser 2 shows "This invite link isn't valid" | AC-74, AC-77 |

### B9 · Clean up

| # | Do | Expect | AC |
|---|---|---|---|
| 1 | Vikram: leave `#staging-smoke` | It leaves Vikram's sidebar. Priya still sees Vikram's earlier messages under Vikram's name | AC-10, AC-15 |
| 2 | Sign out in both browsers | Back on sign-in | — |

## 5. Part C · Measurements (rough, by hand)

These are spot readings for the slice plans, not the NFR measurements. NFR-01 (p95 < 1 s) and NFR-02 (p95 < 1.5 s) need the synthetic runs in `docs/trd.md` §3 (follow-up F2 below).

| Reading | How | Target |
|---|---|---|
| Send to render on the other browser | B3.1: post 10 messages in a row and judge each by eye. Or compare the `POST …/messages` response time in Priya's Network tab with when the row appears for Vikram | about 1 s (AC-16) |
| Channel open | DevTools → Performance: click a channel in the sidebar, then measure until the first messages are rendered | under 1.5 s (NFR-02) |
| Presence going away | B5.4 | within a minute (PRD §6) |
| Cold start after idle | The first `/api/health` after the project has been idle for an hour | Note it. A slow first request is usually the Micro size or Supabase waking up |

## 6. If something fails

| Sign | Likely cause | Where to look |
|---|---|---|
| A1 gives 503 `"db":"down"` | The Supabase project is paused, or `SUPABASE_SERVICE_ROLE_KEY` on the deployment is wrong | Supabase dashboard; the Lightsail deployment's environment |
| Every write gives `forbidden_origin` in the browser | `NEXT_PUBLIC_APP_URL` differs from the URL in the address bar (a trailing slash, http vs https) | GitHub variable `STAGING_URL`; then redeploy, because the value is a build argument |
| Sign-in or email links go to `localhost` | Supabase Auth's site URL or redirect URLs aren't set to the staging URL | Supabase → Auth → URL configuration |
| Messages arrive only after a reload, and the composer never shows as live | Realtime isn't set to private channels only, or the topic policies (migration 0006) aren't applied | Supabase → Realtime settings; `supabase migration list --remote` |
| A7 finds a non-anon key | A server secret reached a build argument or a client import | Stop and rotate the key at once. Check `deploy-staging.yml` and `pnpm check:service-role` |
| A demo user can't sign in | The reset script hasn't run since the last deploy, or the password was mistyped | Run `scripts/staging-users.sh` again |
| A newly deployed version never takes traffic | It failed the `/api/health` check. The previous one is still serving | Lightsail console → the service → Logs |

The causes are fixed in configuration, or fixed forward with a new commit to `main`. The database is never rolled back (ADR-0016).

## 7. Results log

Copy this table for each run and add it below, newest first. Record the version deployed (the image label from the workflow log, and the commit).

| Date | Image / commit | Run by | A | B1 | B2 | B3 | B4 | B5 | B6 | B7 | B8 | Delivery (s) | Away (s) | Notes and bug links |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 2026-12-01 | `teamspace-staging.app.4`, `c7e0b11` (Release 2, #66) | Claude, automated: curl for Part A, Playwright with two browser contexts for Part B | pass | pass | pass | pass | pass | pass | pass | pass | B8.2 pass, B8.1 not run | 0.8 | 1 | A5: the read returns 42501, not `[]`; expected output corrected above. B8.1 not run: staging sends email through Resend, so an `example.test` invite would bounce; it needs an inbox you own. B7: Playwright's offline mode leaves the Realtime WebSocket open, so the run closed the socket as `e2e/reconnect.spec.ts` does; banner shown 13 ms after the socket closed. Away measured by closing the browser context, which closes the socket at once. Other timings: sign-in 2.4 s, join approval to enabled composer 0.8 s, typing indicator cleared 4.8 s after typing stopped. No bugs found. The Release 2 features themselves weren't in this pass, because Part B predates Release 2 |

After the first full pass: mark rows 0.5, 5.5, 6.5 and 7.5 in `docs/plans/progress.md` as done for the smoke part (the keyboard and VoiceOver passes stay open), and record the M1 date in `docs/roadmap.md` (slice-0 task 5.6).

## 8. Part D · Pre-flight before a learner session (about 5 minutes)

1. §2 steps 1–3 (project awake, `staging-users.sh`, shell values).
2. Part A (A1–A7).
3. B1.4–B1.5 and B3.1 in `#staging-smoke`, then B9.

If all pass, share the URL, the four emails and the password (`infra/README.md`, Before each learner session).

## 9. Why the existing Playwright suite isn't pointed at staging

`pnpm test:e2e` assumes the local stack. `playwright.config.ts` fixes `baseURL` to `localhost:3000` and starts a server. `e2e/support/auth.ts` uses the published local password. `e2e/support/users.ts` creates users with `psql` against the local database, and `e2e/support/mail.ts` reads the local mail catcher. Many tests also create workspaces, channels and users, which would pile up on the shared staging project. That's why this plan is manual for now. `docs/plans/regression-testing.md` (PR 6, tier T2) plans staging-safe Playwright tests that write only in `#staging-smoke`; once they exist, Part B shrinks to what they can't cover.

## 10. Follow-ups (not started)

| Id | What | Why |
|---|---|---|
| F1 | `scripts/staging-smoke.sh` running Part A, called by `deploy-staging.yml` after the health check | A bad deploy fails in CI instead of in front of learners |
| F2 | The staging Playwright tests in `docs/plans/regression-testing.md` PR 6 (T2), plus the nightly NFR-01 and NFR-02 synthetic runs there (T3) | Automates B2–B7 and gives the measurements `docs/trd.md` §3 asks for (slice-2 row 2.6) |
| F3 | Record the region (`infra/README.md` still says "not chosen yet") and the Free plan's Realtime quotas | slice-0 task 5.6 |
