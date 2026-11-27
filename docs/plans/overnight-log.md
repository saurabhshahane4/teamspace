# Overnight build log (fallback)

Runs write here when `gh` can't reach GitHub, so the "Overnight build log" issue (#2) can't take a comment.

## 2026-11-26 01:31Z run

**Environment:** `gh auth status` reports the token in `GH_TOKEN` as invalid. Docker is missing, so there's no local Supabase. `git push` works. Node 22.23.5, pnpm 10.28.0.

**Guards:** no other run was active. Every remote branch apart from `main` and `dev` is already merged into `dev`. Deleting those branches was refused by the session's permission policy, so they're still there.

**What I did:** Slice 3 PR 5 (members and settings) on branch `slice-3/pr-5-members-settings`. It's pushed but has **no PR and isn't merged**: there's no `gh`, and its e2e tests need the database, which I couldn't run.
- `17cec3c` failing e2e `e2e/members.spec.ts` (AC-08 ×2, AC-10 ×2, AC-11 ×2, axe on SCR-06 at 360 and 1280 px); `fcc626c` fixes a strict-mode ambiguity in my own test
- `619363b` implementation: the SCR-06 modal opens from the header member count. It has a Members tab (avatar, name, Guest label, loading skeleton, error with Retry), "Add people" (searches members and admins only; existing members show "In channel"), and a Settings tab (topic save, read-only privacy, "Leave channel" with a confirm that carries the private warning). There's a new workspace home at `/w/[workspaceId]`: it opens the next channel, or the SCR-02 empty state after you leave your last one. `landingPath` now sends a workspace member with no channels there instead of `/`. `done-acs.json` gains AC-05, AC-06, AC-08, AC-10, AC-11, AC-35, AC-37.
- I also updated `progress.md`: 3.4 is done (#21) and 3.5 is in-review.

**Tests (local):** lint pass · typecheck pass · unit 136/136 pass · tokens:check pass · check:service-role pass · trace pass · build pass. **Not run:** pgTAP, integration and e2e. There's no Docker and no CI, because CI only runs on PRs. So the new e2e tests weren't seen failing, and weren't seen passing either. No AC moved from red to green as far as I could confirm.

**Needs the owner:**
1. Fix the GitHub token for the routine. Then open the PR `slice-3/pr-5-members-settings` → `dev` (label `overnight`), let CI run, and merge with a merge commit if it's green.
2. Delete the merged remote branches (slice-0 … slice-3/pr-4), if the routine is meant to do that.

**Open questions:** none new. Q-S3-1 to Q-S3-4 in `docs/plans/slice-3.md` still apply. Guests see the topic read-only in Settings, per Q-S3-2.

**Next run:** if `gh` works, open and merge the PR for this branch first. Then Slice 4 PR 1 (plan).
