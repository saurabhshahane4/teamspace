# teamspace

A team messaging and collaboration platform for companies of 20–500 people: topic-based channels, threads, mentions, presence and real-time delivery, with clear rules about who can see and post what.

This is the capstone repository for **AI-Native Product Engineering with Claude Code** (TMLC Academy). It grows one stage per week, from spec to deployed product.

## Status: Session 03 documents done, Slice 0 next

The specification and architecture are complete and accepted. There is no application code yet. Next step: Slice 0, the walking skeleton on staging (`docs/trd.md` §6).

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
| [`docs/adr/`](docs/adr/README.md) | Architecture decision records: Next.js + Supabase | `ADR-0001`–`ADR-0013` |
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
