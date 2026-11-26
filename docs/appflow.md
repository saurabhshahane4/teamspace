# teamspace · App flow

**Version:** 1.1 · **Sources:** `docs/brd.md` v1.0, `docs/prd.md` v1.2, `docs/decisions.md` · **Owner:** Product
**Next:** `docs/screens.md` turns every step below into a screen and state.

---

## 1. How to read this file

- There is one journey per PRD user story, so J-01 implements US-01 and so on.
- Every step cites the acceptance criterion it satisfies (`AC-nn`), or is marked **NEW** when no criterion covers it.
- `AC-14 (n)` means condition n of AC-14.
- Screens are named by ID; `screens.md` defines them.
- Exceptions are the paths where something goes wrong or the user lacks permission. Each has an ID like `J-08 X2`.

---

## 2. Actors

| Actor | PRD role | What shapes their flows |
|---|---|---|
| Member (Priya) | member | Can create, browse and join channels; posts where she's a member |
| Admin (Arjun) | admin | Everything a member can do, plus invite people and join any private channel (logged) |
| Guest (Meera) | guest | Sees and posts only in invited channels; can't browse, create, invite or request to join; other channels' links show "not found" (PRD §2.2, AC-37) |

---

## 3. Entry points

| ID | Entry point | Lands on |
|---|---|---|
| E-01 | App URL, signed out | SCR-01 Sign-in |
| E-02 | App URL, signed in | SCR-02 Workspace home, last-opened channel |
| E-03 | Invitation email link | SCR-14 Accept invitation |
| E-04 | Shared channel link | SCR-04 Channel view, state depends on membership |
| E-05 | Unread channel in the sidebar | SCR-04 at the "new messages" divider |
| E-06 | Mention badge | SCR-04 or SCR-05 at the mentioned message |

---

## 4. Navigation map

```mermaid
flowchart LR
  E01([Signed out]) --> S01[SCR-01 Sign-in]
  E03([Invite email]) --> S14[SCR-14 Accept invitation]
  S14 --> S02
  S01 -->|has workspace| S02[SCR-02 Workspace home]
  S01 -->|no workspace| S03[SCR-03 Create workspace]
  S03 --> S02
  S02 --> S04[SCR-04 Channel view]
  S02 --> S07[SCR-07 Create channel]
  S02 --> S13[SCR-13 Browse channels]
  S02 --> S12[SCR-12 Invite people]
  S02 --> S10[SCR-10 Profile and presence]
  S07 --> S04
  S13 --> S04
  S04 --> S05[SCR-05 Thread panel]
  S04 --> S06[SCR-06 Members and settings]
  E04([Shared link]) --> S04
```

---

## 5. Story coverage

| Story | Journey | BRD |
|---|---|---|
| US-01 Sign in and land in my workspace | J-01 | BR-01 |
| US-02 Create a workspace | J-02 | BR-01 |
| US-03 Create a channel | J-03 | BR-02, BR-03 |
| US-04 Browse and join public channels | J-04 | BR-02, BR-04 |
| US-05 Add a colleague to a private channel | J-05 | BR-03 |
| US-06 Leave a channel | J-06 | BR-02, BR-03 |
| US-07 Can't post in a private channel I'm not in | J-07 | BR-03, BR-09 |
| US-08 Post a message | J-08 | BR-05 |
| US-09 Edit or delete my message | J-09 | BR-05 |
| US-10 Reply in a thread | J-10 | BR-06 |
| US-11 Mention a colleague | J-11 | BR-07 |
| US-12 See who's around | J-12 | BR-08 |
| US-13 Catch up on what I missed | J-13 | BR-08 |
| US-14 Invite people with the right role | J-14 | BR-01, BR-04 |
| US-15 Accept an invitation | J-15 | BR-01 |

---

## 6. Journeys

### J-01 · Sign in and land in my workspace

**Story:** US-01 · **Actors:** all · **Entry:** E-01

| # | Step | Screen | AC |
|---|---|---|---|
| 1 | Enters email and password, clicks "Sign in" | SCR-01 | AC-01 |
| 2 | Lands on the last workspace they used | SCR-02 | AC-03 |
| 3 | Sidebar lists every channel they belong to | SCR-02 | AC-12 |
| 4 | Main area shows their last-opened channel | SCR-04 | NEW |

| ID | At step | What happens | Screen · state | AC |
|---|---|---|---|---|
| X1 | 1 | Wrong email or password → "Email or password is incorrect" | SCR-01 · error | AC-02 |
| X2 | 1 | Network failure → "Couldn't sign in. Try again." | SCR-01 · network error | NEW |
| X3 | 2 | Belongs to no workspace → J-02 | SCR-03 | AC-04 |
| X4 | 3 | Belongs to no channels → empty sidebar with "Browse channels" | SCR-02 · empty | NEW |
| X5 | 3 | Guest → sidebar shows only invited channels; no Browse or "+" | SCR-02 · guest | AC-09 |
| X6 | 1 | Forgot password → enters email; "If that email has an account, we've sent a reset link" | SCR-01 · reset | AC-40 |

### J-02 · Create a workspace

**Story:** US-02 · **Actors:** a signed-in user with no workspace · **Entry:** J-01 X3

| # | Step | Screen | AC |
|---|---|---|---|
| 1 | Sees "You're not in a workspace yet" with "Create a workspace" | SCR-03 | AC-04 |
| 2 | Enters a workspace name, clicks "Create" | SCR-03 | AC-04 |
| 3 | Lands in the new workspace as its admin, with an empty sidebar | SCR-02 · empty | AC-39 |
| 4 | Prompted to invite people or create a first channel | SCR-02 · empty | NEW |

| ID | At step | What happens | Screen · state | AC |
|---|---|---|---|---|
| X1 | 2 | Name left empty → "Create" disabled | SCR-03 | NEW |
| X2 | 2 | Network failure → error with Retry | SCR-03 · error | NEW |

### J-03 · Create a channel

**Story:** US-03 · **Actors:** member, admin · **Entry:** "+" next to Channels in SCR-02

| # | Step | Screen | AC |
|---|---|---|---|
| 1 | Clicks "+" next to Channels | SCR-02 → SCR-07 | AC-05 |
| 2 | Enters a name and optional topic | SCR-07 | AC-05 |
| 3 | Chooses public or private | SCR-07 | AC-05 |
| 4 | Clicks "Create"; becomes a member; channel opens | SCR-04 · empty | AC-05, AC-11 |
| 5 | New channel appears in the sidebar (lock icon if private) | SCR-02 | AC-12 |

| ID | At step | What happens | Screen · state | AC |
|---|---|---|---|---|
| X1 | 2 | Name already used → inline "A channel with this name exists" | SCR-07 · error | AC-35 |
| X5 | 2 | Name breaks the rules → inline "Use lowercase letters, numbers, hyphens and underscores" | SCR-07 · error | AC-35 |
| X2 | 2 | Name empty → "Create" disabled | SCR-07 | NEW |
| X3 | 1 | Guest → "+" is not shown | SCR-02 · guest | PRD §2.2 |
| X4 | 4 | Network failure → error, modal stays open with values kept | SCR-07 · error | NEW |

### J-04 · Browse and join public channels

**Story:** US-04 · **Actors:** member, admin · **Entry:** "Browse channels" in SCR-02

| # | Step | Screen | AC |
|---|---|---|---|
| 1 | Opens "Browse channels" | SCR-13 | AC-06 |
| 2 | Sees public channels with name, topic and member count | SCR-13 | AC-06, AC-11 |
| 3 | Opens one to preview its messages | SCR-04 · preview (not joined) | AC-06 |
| 4 | Clicks "Join channel" | SCR-04 | AC-06 |
| 5 | Composer enables; channel appears in the sidebar | SCR-04, SCR-02 | AC-12 |

| ID | At step | What happens | Screen · state | AC |
|---|---|---|---|---|
| X1 | 2 | Private channels are never listed for non-members | SCR-13 | AC-07 |
| X2 | 2 | No public channels → "No public channels yet" with "Create a channel" | SCR-13 · empty | NEW |
| X3 | 1 | Guest → "Browse channels" is not shown | SCR-02 · guest | AC-09 |
| X4 | 2 | Already a member → channel shows "Joined" | SCR-13 | NEW |

### J-05 · Add a colleague to a private channel

**Story:** US-05 · **Actors:** channel member, admin · **Entry:** member count in the channel header

| # | Step | Screen | AC |
|---|---|---|---|
| 1 | Clicks the member count in the channel header | SCR-04 → SCR-06 | AC-11 |
| 2 | Clicks "Add people" | SCR-06 | AC-08 |
| 3 | Types a name; picks a workspace member | SCR-06 | AC-08 |
| 4 | Clicks "Add"; the person appears in the member list | SCR-06 | AC-08 |
| 5 | For the added person: channel appears in their sidebar; composer enables if they had the channel open | SCR-02, SCR-04 | AC-12, AC-14 (5) |

| ID | At step | What happens | Screen · state | AC |
|---|---|---|---|---|
| X1 | 3 | Person is already a member → shown as "In channel", not selectable | SCR-06 | NEW |
| X2 | 3 | Adding a guest who wasn't invited to this channel → not offered | SCR-06 | AC-09 |
| X3 | 2 | Pending "Request to join" requests are listed here; any channel member can approve or decline | SCR-06 · requests | AC-33 |
| X4 | 2 | Guest viewing members → no "Add people" | SCR-06 · guest | PRD §2.2 |

### J-06 · Leave a channel

**Story:** US-06 · **Actors:** all · **Entry:** SCR-06

| # | Step | Screen | AC |
|---|---|---|---|
| 1 | Opens channel members and settings | SCR-06 | AC-10 |
| 2 | Clicks "Leave channel" | SCR-06 | AC-10 |
| 3 | Confirms in a dialog | SCR-06 · confirm | AC-10 |
| 4 | Channel disappears from the sidebar; next channel opens | SCR-02 | AC-12 |
| 5 | For others: their earlier messages still show their name and avatar | SCR-04 | AC-15 |

| ID | At step | What happens | Screen · state | AC |
|---|---|---|---|---|
| X1 | 3 | Private channel → dialog warns "You'll need to be added again to return" | SCR-06 · confirm | AC-10 |
| X2 | 4 | It was their last channel → empty sidebar with "Browse channels" | SCR-02 · empty | AC-10 |
| X3 | 4 | Later opens the private channel by link → J-07 | SCR-04 · non-member | AC-14 (1) |

### J-07 · Open a private channel I'm not in

**Story:** US-07 · **Actors:** member, guest, admin · **Entry:** E-04

| # | Step | Screen | AC |
|---|---|---|---|
| 1 | Opens a shared link to a private channel | SCR-04 · non-member | AC-07 |
| 2 | Sees the channel name and lock only, no messages | SCR-04 · non-member | AC-07 |
| 3 | Composer disabled: "You're not a member of #finance" | SCR-04 · non-member | AC-14 (1) |
| 4 | Clicks "Request to join" → button changes to "Request pending" | SCR-04 · request pending | AC-32 |
| 5 | A channel member approves, or adds them (J-05) | SCR-06 | AC-08, AC-33 |
| 6 | Without a reload, messages load and the composer enables | SCR-04 · default | AC-14 (5) |

| ID | At step | What happens | Screen · state | AC |
|---|---|---|---|---|
| X1 | 1 | Admin opens it → "Join channel" instead of "Request to join" | SCR-04 · admin not joined | AC-14 (6) |
| X2 | X1 | Admin clicks "Join channel" → joins and can post; the join is logged | SCR-04 · default | AC-14 (6) |
| X3 | 1 | Invited guest with post rights → normal channel, can post | SCR-04 · default | AC-14 (4) |
| X4 | 4 | Request already pending → button shows "Request pending", disabled | SCR-04 · request pending | AC-32 |
| X5 | 1 | Channel deleted or link invalid → "This channel doesn't exist or you can't see it" | SCR-04 · not found | AC-37 |
| X6 | any | Member removed from the channel while it's open → composer disables with reason; messages hide | SCR-04 · non-member | AC-14 (1) |
| X7 | 1 | Guest opens a channel they aren't invited to → same "not found" as X5; no name shown | SCR-04 · not found | AC-37 |
| X8 | 5 | Request declined → on the next visit: "Your request wasn't approved"; "Request to join" returns after 7 days | SCR-04 · request declined | AC-33 |
| X9 | 5 | No decision in 14 days → request expires; "Request to join" returns | SCR-04 · non-member | AC-34 |

> AC-14 conditions 2 (the API returns 403) and 3 (the blocked attempt is written to the audit log) have no screen. They are verified by tests in Session 05.

### J-08 · Post a message

**Story:** US-08 · **Actors:** member, admin, guest (where they can post) · **Entry:** E-02, E-05

| # | Step | Screen | AC |
|---|---|---|---|
| 1 | Opens a channel from the sidebar | SCR-02 → SCR-04 | AC-12 |
| 2 | Latest 50 messages load, oldest to newest, with author, avatar and time | SCR-04 | AC-17, AC-19 |
| 3 | Types a message | SCR-04 | NEW |
| 4 | Presses Enter or clicks Send | SCR-04 | AC-13 |
| 5 | Message appears for every channel member within 1 second | SCR-04 | AC-16 |
| 6 | Scrolls up → older messages load | SCR-04 · loading older | AC-19 |

| ID | At step | What happens | Screen · state | AC |
|---|---|---|---|---|
| X1 | 2 | No messages yet → "No messages yet. Start the conversation." | SCR-04 · empty | NEW |
| X2 | 2 | Messages fail to load → "Couldn't load messages" with Retry | SCR-04 · error | NEW |
| X3 | 3 | Message empty or only spaces → Send disabled | SCR-04 | NEW |
| X4 | 4 | Send fails → message marked "Not sent" with Retry; retrying never duplicates | SCR-04 · send failed | AC-31 |
| X5 | 4 | Message too long → counter from 3,500 characters; Send disabled above 4,000 | SCR-04 · near limit | AC-41 |
| X6 | 5 | Connection lost → "Reconnecting…" banner; queued messages send on reconnect; missed messages appear | SCR-02 · offline | NFR-Reconnect |

### J-09 · Edit or delete my message

**Story:** US-09 · **Actors:** message author · **Entry:** SCR-04

| # | Step | Screen | AC |
|---|---|---|---|
| 1 | Hovers their own message → "Edit" and "Delete" appear | SCR-04 | AC-18 |
| 2a | Edit: text becomes editable; saves with Enter | SCR-04 · editing | AC-18 |
| 3a | Message shows "(edited)" for everyone | SCR-04 | AC-18 |
| 2b | Delete: confirms in a dialog | SCR-04 · confirm | AC-18 |
| 3b | Message disappears for everyone | SCR-04 | AC-18 |

| ID | At step | What happens | Screen · state | AC |
|---|---|---|---|---|
| X1 | 1 | Hovering someone else's message → no Edit or Delete | SCR-04 | AC-18 |
| X2 | 2a | Esc → edit cancelled, original kept | SCR-04 | NEW |
| X3 | 3b | Deleted message had replies → "This message was deleted" placeholder keeps the thread | SCR-04, SCR-05 | AC-36 |

### J-10 · Reply in a thread

**Story:** US-10 · **Actors:** anyone who can post in the channel · **Entry:** SCR-04

| # | Step | Screen | AC |
|---|---|---|---|
| 1 | Hovers a message, clicks "Reply in thread" | SCR-04 → SCR-05 | AC-20 |
| 2 | Thread panel opens beside the channel, showing the parent | SCR-05 | AC-20 |
| 3 | Types and sends a reply | SCR-05 | AC-20 |
| 4 | Parent message shows the reply count | SCR-04 | AC-20 |
| 5 | Others open the thread from the reply count | SCR-04 → SCR-05 | AC-20 |

| ID | At step | What happens | Screen · state | AC |
|---|---|---|---|---|
| X1 | 2 | No replies yet → "No replies yet" | SCR-05 · empty | NEW |
| X2 | 2 | Replies fail to load → error with Retry | SCR-05 · error | NEW |
| X3 | any | Parent deleted → "The original message was deleted"; replies stay | SCR-05 · parent deleted | AC-36 |
| X4 | 3 | User can't post in the channel → thread composer disabled with the same reason as SCR-04 | SCR-05 · non-member | AC-14 (1), AC-21 |

### J-11 · Mention a colleague

**Story:** US-11 · **Actors:** anyone who can post · **Entry:** SCR-04 or SCR-05

| # | Step | Screen | AC |
|---|---|---|---|
| 1 | Types @ in the composer | SCR-04 / SCR-05 | AC-22 |
| 2 | Matching channel members appear; picks one | SCR-04 / SCR-05 | AC-22 |
| 3 | Sends the message | SCR-04 / SCR-05 | AC-22 |
| 4 | For the mentioned person: mention badge count rises in the sidebar | SCR-02 | AC-23 |
| 5 | They open it; the message is highlighted; the badge clears | SCR-04 / SCR-05 | AC-22, AC-23 |

| ID | At step | What happens | Screen · state | AC |
|---|---|---|---|---|
| X1 | 2 | No match → "No one by that name in this channel" | SCR-04 / SCR-05 | NEW |
| X2 | 2 | Person isn't in a private channel → not offered | SCR-04 / SCR-05 | AC-21 |

### J-12 · See who's around

**Story:** US-12 · **Actors:** all · **Entry:** any channel

| # | Step | Screen | AC |
|---|---|---|---|
| 1 | Sees online or away on avatars in messages and member lists | SCR-04, SCR-06 | AC-24 |
| 2 | Sees "Arjun is typing…" under the message list | SCR-04 | AC-25 |
| 3 | Sets their own status from the profile menu | SCR-10 | AC-24 |

| ID | At step | What happens | Screen · state | AC |
|---|---|---|---|---|
| X1 | 1 | Inactive for 10 minutes → shown as away | SCR-04, SCR-06 | AC-24 |
| X2 | 2 | Several people typing → "Several people are typing…" | SCR-04 | AC-25 |
| X3 | 1 | Connection lost → presence greyed; "Reconnecting…" banner | SCR-02 · offline | NFR-Reconnect |

### J-13 · Catch up on what I missed

**Story:** US-13 · **Actors:** all · **Entry:** E-05, E-06

| # | Step | Screen | AC |
|---|---|---|---|
| 1 | Sees bold channels with unread counts, and mention badges | SCR-02 | AC-26, AC-23 |
| 2 | Opens one; lands at the "new messages" divider | SCR-04 | AC-27 |
| 3 | Channel is marked read; bold and count clear in the sidebar | SCR-02 | AC-27 |

| ID | At step | What happens | Screen · state | AC |
|---|---|---|---|---|
| X1 | 2 | More than 50 unread → loads from the divider; older on scroll | SCR-04 | AC-19 |
| X2 | 1 | Nothing unread → sidebar shows no bold channels | SCR-02 | AC-26 |

### J-14 · Invite people with the right role

**Story:** US-14 · **Actors:** admin · **Entry:** "Invite people" in SCR-02

| # | Step | Screen | AC |
|---|---|---|---|
| 1 | Opens "Invite people" | SCR-12 | AC-28 |
| 2 | Enters one or more email addresses | SCR-12 | AC-28 |
| 3 | Chooses member or guest | SCR-12 | AC-28 |
| 4 | Guest: picks at least one channel | SCR-12 · guest | AC-29 |
| 5 | Clicks "Send invites" → confirmation; pending invites listed with expiry date | SCR-12 · sent | AC-28, AC-30 |

| ID | At step | What happens | Screen · state | AC |
|---|---|---|---|---|
| X1 | 4 | Guest with no channel picked → "Send invites" disabled with hint | SCR-12 · error | AC-29 |
| X2 | 2 | Email already in the workspace → inline "Already a member" | SCR-12 · error | NEW |
| X3 | 2 | Invalid email → inline validation | SCR-12 · error | NEW |
| X4 | 5 | Invite expired → "Resend" on the pending list | SCR-12 | AC-30 |
| X5 | 1 | Member or guest → "Invite people" not shown | SCR-02 | PRD §2.2 |

### J-15 · Accept an invitation

**Story:** US-15 · **Actors:** invited person · **Entry:** E-03

| # | Step | Screen | AC |
|---|---|---|---|
| 1 | Opens the invitation link from email | SCR-14 | AC-28 |
| 2 | Sees the workspace name and their role | SCR-14 | AC-28 |
| 3 | Sets their name and password | SCR-14 | AC-28 |
| 4 | Lands in the workspace; guests see only invited channels | SCR-02 | AC-09 |

| ID | At step | What happens | Screen · state | AC |
|---|---|---|---|---|
| X1 | 1 | Invitation expired → "This invitation has expired. Ask an admin to resend it." | SCR-14 · expired | AC-30 |
| X2 | 1 | Already has an account → sign in to accept; no second account | SCR-14 → SCR-01 | AC-38 |
| X3 | 1 | Link invalid or already used → error with link to sign in | SCR-14 · error | NEW |

---

## 7. NEW steps found

Steps and exceptions that had no AC in PRD v1.1. All were decided on 22 November 2026 (`docs/decisions.md` §2).

| Ref | Description | Resolution |
|---|---|---|
| J-08 X4 | Send failure and retry | AC-31 |
| J-08 X5 | Maximum message length | AC-41 |
| J-08 X6, J-12 X3 | Connection lost and reconnecting | NFR-Reconnect (PRD §6) |
| J-07 step 4, X4, X8, X9; J-05 X3 | Request to join and approval | AC-32, AC-33, AC-34 |
| J-03 X1, X5 | Duplicate or invalid channel name | AC-35 |
| J-09 X3, J-10 X3 | Deleted parent message in a thread | AC-36 |
| J-07 X5, X7 | Channel not found, and guests opening other channels | AC-37 |
| J-15 X2 | Invitee who already has an account | AC-38 |
| J-02 step 3 | Workspace creator becomes admin | AC-39 |
| J-01 X6 | Password reset | AC-40 |
| J-14 X2, X3 | Invite validation | Design detail |
| J-01 X4, J-02 step 3, J-04 X2, J-08 X1, J-10 X1 | Empty states | Design detail |

Remaining NEW tags in §6 are design details (loading, empty and network-error states) and need no AC.

---

## 8. Resolved questions

| # | Question | Answer |
|---|---|---|
| F1 | Who approves "Request to join"? (PRD Q5) | Any channel member (AC-33) |
| F2 | Does an admin see private channel messages before joining? (PRD Q2) | No; "Join channel" first, and the join is logged (AC-14 (6)) |
| F3 | Does a deleted message with replies leave a placeholder? | Yes (AC-36) |
| F4 | What's the maximum message length? (PRD Q4) | 4,000 characters (AC-41) |
| F5 | Is the requester told when a join request is declined? | Yes, on their next visit; they can ask again after 7 days (AC-33) |
