# teamspace

A team messaging and collaboration platform for companies of 20–500 people: topic-based channels, threads, mentions, presence and real-time delivery, with clear rules about who can see and post what.

This is the capstone repository for **AI-Native Product Engineering with Claude Code** (TMLC Academy). It grows one stage per week, from spec to deployed product.

## Status: MVP feature-complete locally (M6), staging and production next

All 41 acceptance criteria (AC-01 to AC-41) have passing tests at the right layers (`pnpm trace` is green). Slices 0–7 are built: private channel integrity, messaging, channels, workspaces and invitations, threads and mentions, presence, typing and unreads, and join requests. Progress per pull request is in [`docs/plans/progress.md`](docs/plans/progress.md).

Not done yet: the staging and production environments (Phase A Week 6 and Phase C in [`docs/roadmap.md`](docs/roadmap.md)) and the manual keyboard and VoiceOver passes. The app now builds as a Docker image for AWS Lightsail ([ADR-0016](docs/adr/0016-app-on-aws-lightsail.md)). The one-time staging setup and the steps before each learner session are in [`infra/README.md`](infra/README.md).

## Run it locally

You need Node 22, pnpm, Docker (running), the [Supabase CLI](https://supabase.com/docs/guides/cli) and `psql` (for the e2e tests; on macOS `brew install libpq && brew link --force libpq`).

```bash
pnpm install
supabase start                     # local Postgres, Auth, Realtime and a mail catcher
supabase db reset                  # migrations + seed data

# .env.local from the local stack (its keys are fixed development keys, never real secrets)
bash scripts/local-supabase-env.sh --server > .env.local
echo "NEXT_PUBLIC_APP_URL=http://localhost:3000" >> .env.local

pnpm dev                           # http://localhost:3000
```

If you started Supabase before pulling a newer `supabase/config.jsonc`, run `supabase stop && supabase start` so the change applies (for example the mail catcher's SMTP port, 54325).

**Sign in** with any seed user. The password for all of them is `teamspace-local-only` (local only, set in `supabase/seed.sql`).

| User | Role | Channels |
|---|---|---|
| `arjun@acme.test` | admin | `#general` |
| `priya@acme.test` | member | `#general`, `#project-x` |
| `vikram@acme.test` | member | `#general`, `#finance` (private) |
| `meera@acme.test` | guest | `#project-x` only |

Emails the app sends (invitations, password resets) land in the mail catcher at http://127.0.0.1:54324.

### A five-minute tour

Open two browsers (or a normal and a private window) so you can watch things arrive live.

1. **Live messaging (AC-16):** Priya and Vikram both open `#general`. Messages appear in the other window without a reload; edit and delete update live too.
2. **Private channel integrity and join requests (AC-14, AC-32–34):** Priya opens `#finance` from its link (copy it from Vikram's address bar). She sees no messages and the composer is disabled with the reason. She clicks "Request to join"; Vikram sees the count on the header's member button, opens Members and approves, and Priya's channel loads and her composer turns on without a reload. (Arjun, as admin, sees "Join channel" instead.)
3. **Threads and mentions (AC-20–23):** reply in a thread, type `@` to mention someone, and watch their sidebar badge and highlighted row.
4. **Presence, typing and unreads (AC-24–27):** start typing to show "… is typing" to the other window; post in a channel the other user isn't viewing to see the bold count; set yourself away from the avatar in the header.
5. **Invitations and guests (AC-28–30, AC-09):** as Arjun, "Invite people" sends a guest invitation for `#general` to a new address. Open the email in the mail catcher, accept it, and the guest sees only that channel.
6. **Activity, mute, do not disturb and notifications (AC-51–54):** mention Priya from Vikram's window and watch "Activity" in her sidebar count up; open Activity, click the item and the message opens highlighted. "Mute" in a channel's header quiets its bold and count (a mention still counts). The profile dialog (your avatar) has **Do not disturb** (the other window shows a moon on your avatar) and a notifications switch: turn it on from the banner's "Turn on", put the tab in the background, and mention yourself from the other window. Notifications come only from open tabs ([ADR-0019](docs/adr/0019-browser-notifications-from-open-tabs.md)).

### Tests

```bash
pnpm lint && pnpm typecheck
pnpm test                          # unit
supabase test db                   # pgTAP: RLS, functions, triggers
pnpm test:integration              # API handlers against the local stack
pnpm build && CI=1 pnpm test:e2e --workers=2   # Playwright + axe on the production build (2 workers, as on CI)
pnpm trace                         # every AC has a test
```

Load the environment before integration and e2e runs: `set -a; eval "$(bash scripts/local-supabase-env.sh --server)"; set +a`.

Search speed (NFR-Search, Slice 10) has its own script, because it needs a million messages: `pnpm search:load seed` fills the **local** database with 500 people, 200 channels and 1,000,000 messages (a few minutes), `pnpm search:load measure` times the search as signed-in people over HTTP (p50, p95, max per query), `pnpm search:load clean` removes it. Run `supabase db reset` afterwards: the other suites expect the seed's data alone. See `docs/plans/slice-10.md` §3.5.

| Week | Stage | In this repo |
|---|---|---|
| 1 | Define | `docs/brd.md`, `docs/prd.md` |
| 2 | Design | `docs/appflow.md`, `docs/screens.md`, `docs/handoff.md` |
| **3** | **Architect** | `docs/decisions.md`, `docs/adr/`, `docs/data-model.md`, `docs/api.md`, `docs/hld.md`, `docs/trd.md`, `CLAUDE.md`, `.claude/`, `.github/workflows/`, `infra/`. **Next:** Slice 0 live on staging |
| 4 | Build | Slice 1 (AC-14), test-first |
| 5 | Test & harden | Review, merge, defect loop |
| 6 | Ship | Security, Docker, production, rollback |

## The specification

| File | What it holds | Key IDs |
|---|---|---|
| [`docs/brd.md`](docs/brd.md) | Business problem, objectives, stakeholders, scope, business rules | `BO-1`–`BO-5`, `BR-01`–`BR-10`, `RULE-1`–`RULE-7` |
| [`docs/prd.md`](docs/prd.md) v1.2 | Personas, roles and permissions, user stories, acceptance criteria, NFRs, resolved questions | `US-01`–`US-15`, `AC-01`–`AC-41`, `NFR-Reconnect`, `Q1`–`Q5` |
| [`docs/appflow.md`](docs/appflow.md) | Actors, entry points, one journey per story with exception branches | `J-01`–`J-15`, `E-01`–`E-06`, `F1`–`F5` |
| [`docs/screens.md`](docs/screens.md) | Screen inventory, every state per screen, shared components, AC coverage | `SCR-01`–`SCR-14` |
| [`docs/handoff.md`](docs/handoff.md) | Design system and tokens, components, screen-to-AC map, responsive rules, architecture questions | `A1`–`A20` |
| [`docs/decisions.md`](docs/decisions.md) | Every open question answered, with links to ADRs | `Q`, `F`, `A` ids |
| [`docs/adr/`](docs/adr/README.md) | Architecture decision records: Next.js + Supabase | `ADR-0001`–`ADR-0015` |
| [`docs/data-model.md`](docs/data-model.md) | Tables, RLS policies, write functions, Realtime topics, seed data | |
| [`docs/api.md`](docs/api.md) | `/api` endpoints, error codes, direct reads, Realtime events | |
| [`docs/hld.md`](docs/hld.md) | System context, trust boundaries, sequence diagrams for key flows | |
| [`docs/trd.md`](docs/trd.md) | NFR targets, security rules, test strategy, development plan (slices) | `NFR-01`–`NFR-10`, `SEC-01`–`SEC-09` |
| [`docs/roadmap.md`](docs/roadmap.md) | Phases and milestones from walking skeleton to pilot and later features | `M1`–`M8` |
| [`CLAUDE.md`](CLAUDE.md) | Instructions for Claude Code: security rules, layout, commands | |

**The running example is AC-14** (PRD §4.3): *a non-member cannot post to a private channel*, with six testable conditions. Every stage of the course traces it.

**Session 03 answered `docs/handoff.md` §8** (A1–A20) in `docs/decisions.md` and `docs/adr/`.

The prototype and design system linked in `handoff.md` are private Claude artifacts. They open only for people they've been shared with.

## Rules for this repo

- **The spec is the source of truth.** Code is written from `docs/`, not the other way round. A spec change is a deliberate edit with a reason, never a side effect.
- **Traceability by ID.** Use `AC-nn` in test names, commit messages and pull-request descriptions, e.g. `AC-14 c2 · returns 403 not_a_member for a direct API call`.
- **No secrets in Git.** `.env` files are ignored; list variable names, never values.

## Set up (pre-work for Session 03)

If you're using this folder as your starting point:

```bash
cd teamspace
git init
git add .
git commit -m "docs: add BRD, PRD, appflow, screens, handoff"
gh repo create teamspace --private --source . --push
```

Then check your tools:

```bash
claude --version
gh auth status
```

If you finished Weeks 1–2 with your own documents, you can replace any file in `docs/` with yours. Keep the file names, and keep the AC IDs consistent across files.
