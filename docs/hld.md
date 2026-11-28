# teamspace · High-level design

**Version:** 1.0 · **Date:** 22 November 2026 · **Owner:** Engineering
**Sources:** ADR-0002 to ADR-0016, `docs/data-model.md`, `docs/api.md`

This file shows how the parts fit together and how the hardest flows work. Decisions and their reasons are in the ADRs; this file doesn't repeat them.

---

## 1. System context

```mermaid
flowchart LR
  subgraph People
    M[Member / Admin / Guest<br/>browser, 360–1440 px]
  end
  subgraph AWS["AWS Lightsail container service"]
    W[Next.js app<br/>pages + /api route handlers]
  end
  subgraph Supabase["Supabase project (per environment)"]
    A[Auth]
    DB[(Postgres<br/>RLS + write functions<br/>+ audit_event)]
    RT[Realtime<br/>Broadcast + Presence]
  end
  E[Email provider<br/>invitations + auth emails]

  M -- HTTPS: pages, /api --> W
  M -- supabase-js reads under RLS --> DB
  M <-- WSS: private topics --> RT
  W -- session check --> A
  W -- rpc as service role --> DB
  W -- invitation emails --> E
  A -- confirm / reset emails via SMTP --> E
  DB -- realtime.send from triggers --> RT
  RT -- topic policies --> DB
```

## 2. Components and responsibilities

| Component | Responsible for | Not responsible for |
|---|---|---|
| **Browser (client components)** | Rendering; optimistic sends; Realtime subscriptions; catch-up; presence tracking; typing throttle | Any permission decision |
| **Next.js server components** | First render of each page with the user's session (reads under RLS) | Writes |
| **Next.js `/api` route handlers** | Session check, Zod validation, `authorize()`, audit of denials, calling write functions, mapping errors, sending invitation email | Holding state |
| **Supabase Auth** | Accounts, passwords, sessions, sign-in rate limits, reset emails | Workspace roles |
| **Postgres** | Data, RLS for reads, write functions (second permission check, sequence numbers, audit of changes), triggers that publish events | Rendering |
| **Supabase Realtime** | Delivering broadcasts to authorised topic subscribers; presence state | Message content (events carry ids only) |
| **Email provider** | Delivering invitation and auth emails | |

## 3. Trust boundaries

```mermaid
flowchart TB
  subgraph Untrusted
    B[Browser: holds user JWT + anon key]
  end
  subgraph Trusted server
    R[Route handlers: hold service-role key]
  end
  subgraph Database
    P[RLS policies + write functions]
  end
  B -- "reads (RLS filters)" --> P
  B -- "writes: /api only" --> R
  R -- "authorize() then rpc (re-checked)" --> P
  B -. "direct writes: no grants, rejected" .-> P
```

- The browser is untrusted. It can read only what RLS allows and can't write to the database at all.
- The service-role key exists only in server environment variables and in `src/lib/supabase/service.ts`. A Claude Code hook and a CI check stop it being imported from client code.
- Every write is checked twice: `authorize()` in TypeScript and again inside the SQL function.

---

## 4. Key flows

### 4.1 Post a message (AC-13, AC-16, AC-31)

```mermaid
sequenceDiagram
  participant P as Priya's browser
  participant API as /api route handler
  participant DB as Postgres
  participant RT as Realtime
  participant V as Vikram's browser

  P->>P: show message at once (optimistic), clientMsgId = uuid
  P->>API: POST /api/channels/:id/messages {body, clientMsgId}
  API->>API: getUser(), Zod, authorize(channel.post) ✔
  API->>DB: rpc post_message(actor, …)
  DB->>DB: re-check membership, rate limit,<br/>last_seq+1, insert, mentions
  DB-->>RT: trigger: realtime.send(message.created {id, seq, changeSeq})
  DB-->>API: {ok, message}
  API-->>P: 201 Message → replace optimistic row (match clientMsgId)
  RT-->>V: message.created
  V->>V: gap check on changeSeq
  V->>DB: select message by id (RLS)
  DB-->>V: row → append, update unread
```

Failure: if the request fails or times out, Priya's row shows "Not sent · Retry". Retry sends the same `clientMsgId`, so the database returns the existing row instead of inserting a duplicate (200).

**Latency budget for AC-16 (p95 < 1 s):** route handler and function ~150 ms, Realtime fan-out ~150 ms, fetch by id ~150 ms, render ~50 ms. That leaves ~500 ms of headroom.

### 4.2 A non-member tries to post (AC-14 conditions 1–3)

```mermaid
sequenceDiagram
  participant P as Priya (not in #finance)
  participant API as /api route handler
  participant DB as Postgres

  P->>API: GET /api/channels/finance
  API-->>P: 200 {name, visibility: private, membership: none}
  P->>P: composer disabled "You're not a member of #finance" (c1)
  Note over P: A direct API call bypasses the UI
  P->>API: POST /api/channels/finance/messages
  API->>API: authorize(channel.post) ✘ not_a_member
  API->>DB: insert audit_event (channel.post_denied, denied) (c3)
  API-->>P: 403 {error: {code: not_a_member}} (c2)
  Note over P,DB: Direct insert via the Supabase Data API: no grant → rejected, nothing written
```

### 4.3 Membership granted while viewing (AC-14 condition 5, AC-33)

```mermaid
sequenceDiagram
  participant P as Priya (viewing #finance, non-member)
  participant V as Vikram (channel member)
  participant API as /api
  participant DB as Postgres
  participant RT as Realtime

  P->>API: POST /api/channels/finance/join-requests
  API->>DB: rpc request_join → join_request (pending)
  DB-->>RT: join_request.created → channel:finance
  RT-->>V: Requests (1)
  V->>API: POST /api/join-requests/:id/approve
  API->>DB: rpc decide_join_request → insert channel_member, audit
  DB-->>RT: membership.changed {added} → user:priya
  RT-->>P: membership.changed
  P->>RT: join private topic channel:finance (policy now passes)
  P->>DB: select latest 50 messages (RLS now passes)
  P->>P: messages appear, composer enabled. No reload.
```

Removal works in reverse (J-07 X6): `membership.changed {removed}` → the client leaves the topic, hides messages and disables the composer. If a modified client ignores the event, any events it still receives contain only ids, and RLS blocks every fetch.

### 4.4 Admin joins a private channel (AC-14 condition 6)

`GET /api/channels/:id` returns `canJoin: true` and no content. The admin clicks "Join channel" → `POST /join` → `join_channel()` inserts the membership and `channel.admin_joined` in **one transaction** → `membership.changed` → content loads as in 4.3.

### 4.5 Reconnect and catch-up (NFR-Reconnect, A1)

```mermaid
sequenceDiagram
  participant C as Client
  participant RT as Realtime
  participant DB as Postgres

  C--xRT: socket drops
  C->>C: within 3 s: "Reconnecting…" banner; sends queue as "pending"
  C->>RT: supabase-js reconnects (backoff)
  RT-->>C: topics SUBSCRIBED again
  loop each subscribed channel
    C->>DB: select where change_seq > lastSeen order by change_seq
    DB-->>C: created / edited / deleted rows
    C->>C: apply by id (idempotent), update lastSeen
  end
  C->>C: refresh sidebar_state(); hide banner; flush queued sends (same clientMsgIds)
```

### 4.6 Opening a channel with unreads (AC-27)

The server component reads `last_read_seq`. If unreads exist it loads 25 messages before and 25 after it, and the client draws "New messages" above the first `seq > last_read_seq`, keeping that position for the visit. Once the newest message is in view, the client calls `POST /read {seq}`. A trigger sends `read_state.updated` to `user:{id}` and every tab clears the count.

### 4.7 A mention reaches an open tab as a browser notification (AC-51 to AC-54, ADR-0019)

```mermaid
sequenceDiagram
  participant A as Author's browser
  participant API as /api
  participant DB as Postgres
  participant RT as Realtime user:{id}
  participant T1 as Recipient tab 1
  participant T2 as Recipient tab 2
  A->>API: POST /messages (text with <@id>)
  API->>DB: post_message (rows, mention)
  DB-->>RT: mention.created {messageId, channelId} (ids only)
  RT-->>T1: event
  RT-->>T2: event
  T1->>T1: decide: opted in, unfocused, no DND, not own, not muted unless mention
  T2->>T2: the same decision
  T1->>DB: select message, author, channel (as the person, RLS)
  T1->>T1: Web Locks notify:<messageId>, ifAvailable: wins
  T2->>T2: lock taken: stays quiet
  T1->>T1: new Notification(title, plain body, tag = messageId)
```

The same events (and `activity.created`, `activity.read`, `read_state.updated`) make every tab re-read `activity_unread_count` under RLS, so the sidebar's Activity count and the open Activity list follow. Only one subscription to `user:{id}` exists per browser tab (the workspace layout owns it). A person removed from a private channel gets an id they can't read: the read returns no row and nothing is shown.

---

## 5. Deployment view

| Environment | App | Supabase | Email |
|---|---|---|---|
| local | `pnpm dev` | `supabase start` (Docker) | Supabase local mail catcher |
| CI | built in GitHub Actions | `supabase start` in the runner | mail catcher |
| staging | Lightsail container service `teamspace-staging` | Supabase staging project, same region | provider sandbox, or none (demo users, ADR-0016) |
| production | Lightsail container service `teamspace-prod` | Supabase production project, same region | provider |

Release order: migrations (`supabase db push`) → app deploy. Rollback: redeploy the previous image; migrations are backward compatible (ADR-0013, ADR-0016).

## 6. Scale and limits

| Concern | MVP size | Approach |
|---|---|---|
| Members per workspace | 500 | Presence on one workspace topic, changes only |
| Channels per workspace | 200 | Client joins up to 80 channel topics; the rest refresh via `sidebar_state()` every 60 s (ADR-0003) |
| Message fan-out | ≤ 500 recipients | Thin events + one indexed fetch each |
| Hot channel counter | one row per channel | Row lock per message; fine at human typing rates |
| Message history | kept indefinitely | Keyset pagination on `(channel_id, seq)` |

Check before launch: Supabase plan quotas for concurrent Realtime connections, messages per second and topics per connection.

## 7. Failure modes

| Failure | User sees | System does |
|---|---|---|
| Realtime down | "Reconnecting…"; sends still work over HTTPS | Catch-up on recovery |
| `/api` error or timeout | "Not sent · Retry" | Idempotent retry |
| Database down | Load errors with Retry; `/api/health` → 503 | The app stays up; alerts fire |
| Email provider down | Invitation shows "pending"; admin can resend | Logged error; retried on resend |
| Permission changes mid-action | 403 → non-member state with reason | Denial audited |
| Supabase Auth down | Sign-in fails with network error | Existing sessions keep working until token expiry |
