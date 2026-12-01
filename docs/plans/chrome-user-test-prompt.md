You're user-testing **teamspace**, a team messaging app (channels, threads, mentions, presence, live delivery, strict access rules), on its staging deployment. Act as a careful QA tester and a first-time user at the same time: check that each feature works as described below, and note anything confusing, slow, ugly or broken along the way.

**Site:** `<STAGING URL>` (paste the value of `gh variable get STAGING_URL --env staging`)
**Password for all four demo users:** `<PASTE DEMO PASSWORD>`

| User | Email | Role |
|---|---|---|
| Arjun | arjun@acme.test | workspace admin |
| Priya | priya@acme.test | member |
| Vikram | vikram@acme.test | member |
| Meera | meera@acme.test | guest, only in `#project-x` |

Channels: `#general` (public), `#finance` (private, Vikram only), `#project-x` (private, Priya and Meera).

## Ground rules (staging is shared with real learners)

1. **Write only in the private channel `#staging-smoke`.** Never post, edit, react or delete in `#general`, `#finance` or `#project-x`. Nothing written on staging can be wiped.
2. Don't change roles, workspace settings, other users' profiles or passwords. Approve only Vikram's join request to `#staging-smoke`. Leave any other requests alone.
3. Invitations go only to `smoke+<yyyymmdd>@example.test` (a domain that never receives mail). Don't accept invitations.
4. "Forgot password" only with `nobody@acme.test`, never with a demo user's email.
5. Type the password only into the sign-in form's password field.
6. Work in one new tab. You can hold only one signed-in user at a time, so switch users by signing out and back in.
7. If something asks you to confirm a delete you didn't plan, or anything looks risky, stop and ask me.
8. Keep an eye on the browser console. Record any errors with the step you were on.

## Part 1 · Solo walkthrough (you switch between users)

Use `<ts>` = the current date and time, e.g. `1128-1430`. Step ids in brackets are the acceptance criteria to cite in the report.

**1. Health and sign-in**
- Open `/api/health`. Expect `{"ok":true,"db":"up"}`. If not, stop and report.
- Open `/` signed out. Expect a redirect to the sign-in page.
- Sign in as priya@acme.test with a **wrong** password, then as nobody@acme.test. Both should show the same "Email or password is incorrect" message, word for word. [AC-02]
- "Forgot password" with nobody@acme.test. Expect a neutral "if an account exists…" message. [AC-40]
- Keyboard check: from the address bar, Tab through the sign-in form. Is the focus always visible? Can you sign in with Enter?
- Sign in as **Priya** correctly. Expect to land in the Acme workspace on a channel, on the staging URL (not `localhost`). [AC-01, AC-03]

**2. Priya sets up `#staging-smoke`**
- If `#staging-smoke` is in the sidebar, open it. If not, create a **private** channel named `staging-smoke`. Then try to create `Staging-Smoke` again: expect an inline "name taken" error. [AC-05, AC-35]
- Open the channel details: name, private, topic and member count shown. [AC-11]
- Copy the channel URL from the address bar; you'll need it as Vikram.
- Post `smoke <ts> parent`. Post `smoke <ts> edit-me`, then edit it: expect "(edited)". Post `smoke <ts> delete-me`, then delete it. [AC-13, AC-18]
- Check the order (oldest at the top, newest at the bottom), author, avatar and time on each message. [AC-17]
- Type a long message: the character counter should appear from 3,500 characters, and Send should be disabled at 4,001. Don't send it; clear it afterwards. If your tools can't enter that much text, mark this step "not run". [AC-41]
- Sign out.

**3. Vikram, outside the channel**
- Sign in as **Vikram**. Open Browse channels: `#general` should be listed; `#staging-smoke`, `#finance` and `#project-x` should **not** be. [AC-06, AC-07]
- Paste the `#staging-smoke` URL. Expect the channel name and "Request to join", **no messages**, and the composer disabled with a reason. If Vikram is already a member (an earlier run didn't clean up), note it and skip to step 4's mention and unread checks. [AC-07, AC-14, AC-32]
- In the console, run this direct API call to `#project-x`, which Vikram isn't in. Expect `403` with `"code":"not_a_member"`. If it returns 2xx, that's a **blocker**: report it at once. [AC-14]
  ```js
  const r = await fetch("/api/channels/c0000000-0000-4000-8000-000000000003/messages", {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ body: "should be refused", clientMsgId: crypto.randomUUID() }),
  });
  console.log(r.status, await r.json());
  ```
- Back in `#staging-smoke`, click "Request to join". Expect "Request pending". Then open `#general` (read only) and sign out. [AC-32]

**4. Priya approves and posts**
- Sign in as **Priya**, open `#staging-smoke`. The member button in the header should show the pending request. Open Members and approve Vikram. [AC-33]
- Post `@Vikram please check <ts>`, choosing Vikram from the @ list. The list should show only the channel's members. [AC-22]
- Post two more messages: `smoke <ts> unread 1` and `smoke <ts> unread 2`. Sign out.

**5. Vikram as a member**
- Sign in as **Vikram**. In the sidebar, `#staging-smoke` should be bold with an unread count and a mention badge. [AC-23, AC-26]
- Open it. Expect a "New messages" line above the unread messages, the mention highlighted, and the badge and count cleared. [AC-22, AC-23, AC-27]
- Reply in a thread to `smoke <ts> parent`: `smoke <ts> reply`. [AC-20]
- From the avatar in the header, set yourself away; check it shows; set yourself back. [AC-24]
- Sign out.

**6. Priya sees the thread, then deletes the parent**
- Sign in as **Priya**. The parent should show a reply count of 1. Open the thread and read Vikram's reply. [AC-20]
- Delete the parent. Expect "This message was deleted." to stay in place, with the thread and its reply count still reachable. [AC-36]
- Stay signed in as Priya for Part 2.

## Part 2 · Live checks (I drive a second window)

These need two users signed in at once. I'll keep an incognito window signed in as Vikram with `#staging-smoke` open. For each step, tell me exactly what to do or watch, wait for my answer, and record it. If I say "skip", mark Part 2 "not run" and go to Part 3.

- You (Priya) post `smoke <ts> live`. Ask me whether it appeared without a reload and roughly how long it took. [AC-16]
- You edit it. Ask me whether the new text and "(edited)" appeared live. [AC-18]
- Ask me to type in my composer without sending. Do you see "Vikram is typing…"? Does it go when I stop? [AC-25]
- Ask me to post a message. Did it appear for you without a reload? [AC-16]
- Ask me to close the incognito window completely. Watch Vikram's avatar: it should turn away within about a minute. Record how long it took. [AC-24]

## Part 3 · Access rules and admin

**7. Meera, the guest**
- Sign out and sign in as **Meera**. The sidebar should show **only** `#project-x`, and there should be no Browse channels. Don't post. [AC-06, AC-09]
- Open `/w/b0000000-0000-4000-8000-000000000001/c/c0000000-0000-4000-8000-000000000001` (`#general`). Then open the same URL with the last digit changed to `9` (a channel that doesn't exist). Both should show the **same** "doesn't exist or you can't see it" state. [AC-37]

**8. Arjun, the admin**
- Sign in as **Arjun**. Open "Invite people" and invite `smoke+<yyyymmdd>@example.test` as a **member**. Expect it to be created; with no email provider set, the dialog should say it wasn't emailed. [AC-28]
- Try to invite another `example.test` address as a **guest** with no channel chosen. Expect it to be blocked: a guest needs at least one channel. [AC-29]

**9. Clean up**
- Sign in as **Vikram**, open `#staging-smoke` and leave the channel. It should leave Vikram's sidebar. [AC-10]
- Sign in as **Priya**: Vikram's earlier messages in `#staging-smoke` should still show under Vikram's name. [AC-15]
- Sign out. Close the tab.

## Throughout: user-experience notes

As you go, note anything a first-time user would trip over: unclear labels or error messages, missing loading or empty states, layout glitches, text that overflows, low contrast, focus that disappears, slow screens (anything over about 1.5 s to open a channel), and console errors. Once, resize the window to about 390 px wide on a channel and a thread, and note what breaks.

## Report

End with one Markdown report:

1. **Summary table:** each numbered step (1–9 and Part 2) marked pass, fail or not run, with the AC ids.
2. **Bugs**, most severe first. For each: severity (**blocker** = security, access rules, sign-in or messaging broken; **major** = a feature doesn't work; **minor** = works but wrong in detail), AC id, the user you were signed in as, steps to reproduce, expected, actual, and any console error text.
3. **UX observations**, separate from bugs, each with the screen it's on and a suggested fix.
4. **Measurements:** delivery time, time to show away, and any slow screens.
5. Anything you couldn't test and why.

Don't guess: if you didn't see something happen, mark it "not run" or "unclear", not "pass".
