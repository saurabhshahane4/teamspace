# teamspace · Product Requirements Document

**Version:** 1.2 · **Status:** MVP scope agreed · **Owner:** Product
**Derived from:** `docs/brd.md` v1.0 · **Decisions:** `docs/decisions.md`

| Version | Date | Change |
|---|---|---|
| 1.2 | 22 Nov 2026 | Closed Q1–Q5 (§8). Added AC-31 to AC-41 and NFR-Reconnect. Clarified AC-06 (preview) and guest access to channel links (§2.2). Source: `docs/decisions.md` |
| 1.1 | — | MVP scope agreed |

---

## 1. Overview

**Product:** teamspace, a team messaging and collaboration platform for companies of 20–500 people.

**One line:** One place where a team's conversations happen, organised by topic, kept for later, with clear rules about who can see and post what.

### 1.1 Problem

Team decisions get lost across email threads, personal chats and meetings. Nobody can find out later why something was decided, and new joiners can't catch up. Existing tools are either too loose (anyone can see anything) or too heavy (enterprise suites that take weeks to roll out). See BRD §2.

---

## 2. Users and roles

### 2.1 Personas

| Persona | Who they are | What they need |
|---|---|---|
| **Priya, workspace member** | Backend engineer on a 12-person team. Uses teamspace all day. | Find the right channel fast, follow discussions without reading everything, know what she's missed. |
| **Arjun, workspace admin** | Engineering manager. Sets up the workspace and channels. | Control who joins, keep private channels private, see what happened when something goes wrong. |
| **Meera, guest** | External contractor working with Priya's team for 3 months. | Access only the channels she's invited to, nothing else. |

### 2.2 Roles and permissions

Roles in the MVP: **member**, **admin** and **guest**. There are no custom roles.

| Action | Member | Admin | Guest |
|---|---|---|---|
| Invite people to the workspace | No | Yes | No |
| Create a channel | Yes | Yes | No |
| Browse and join public channels | Yes | Yes | No |
| See a private channel in the sidebar | If a member | If a member | If invited |
| Open a private channel by link | Name and "Request to join" only, unless a member | "Join channel" (logged); no content before joining | "Not found", unless invited (AC-37) |
| Approve or decline a join request | If a channel member | If a channel member | No |
| Read messages in a public channel | Yes | Yes | If invited |
| Post in a public channel | After joining | After joining | If invited |
| Read or post in a private channel | If a member | If a member (after joining, logged) | If invited |
| Add someone to a private channel | If a channel member | Yes | No |
| Leave a channel | Yes | Yes | Yes |
| Edit or delete own messages | Yes | Yes | Yes |
| Reply in threads and mention people | Where they can post | Where they can post | Where they can post |

---

## 3. Goals, success metrics and scope

### 3.1 Success metrics

| Goal | Metric | Target (90 days after launch) | BRD |
|---|---|---|---|
| Teams move their conversations here | Weekly active members ÷ invited members | ≥ 70% | BO-1 |
| Conversations stay organised by topic | Weekly active members active in 3 or more channels | ≥ 50% | BO-2 |
| Real-time feels instant | Message delivery time, p95 | < 1 second | BO-3 |
| Private stays private | Unauthorised posts or reads in private channels | 0 | BO-4 |

### 3.2 MVP (in scope)

- Sign-in and workspaces
- Invite people (members and guests)
- Public and private channels: create, browse, join, leave, members
- Real-time messaging in channels
- Threads and @mentions
- Presence (online / away) and typing indicator
- Read state and unread counts
- Audit log of permission-related events (written, not browsable in the MVP)

### 3.3 Stretch (design only if time allows; not built in the MVP)

- Direct messages
- Search
- Notification centre (beyond the in-app mention badge)
- File attachments
- Audit history screen for admins
- Custom roles

### 3.4 Out of scope

- Voice and video calls
- Integrations and bots
- Native mobile apps (the web app must work at narrow widths)

---

## 4. Requirements and acceptance criteria

Every user story (`US-nn`) and acceptance criterion (`AC-nn`) has an ID. Use these IDs in `appflow.md`, `screens.md`, test names, commits and pull requests.

### 4.1 Sign-in and workspaces · BR-01

**US-01** As a person invited to a workspace, I want to sign in and land in my workspace, so I can start working with my team.

**US-02** As a user with no workspace, I want to create one, so I can bring my team in.

| ID | Acceptance criterion | Story |
|---|---|---|
| AC-01 | A user can sign in with email and password. | US-01 |
| AC-02 | A failed sign-in shows an error without revealing whether the email exists. | US-01 |
| AC-03 | After sign-in, the user lands on the last workspace they used. | US-01 |
| AC-04 | A user who belongs to no workspace is offered to create one. | US-02 |
| AC-39 | The person who creates a workspace becomes its first admin. | US-02 |
| AC-40 | A user can reset a forgotten password by email; the request shows the same message whether or not the email has an account. | US-01 |

### 4.2 Channels · BR-02, BR-03, BR-04

**US-03** As a member, I want to create a public or private channel for a topic, so the right conversation has a home.

**US-04** As a member, I want to browse and join public channels, so I can follow topics that matter to me.

**US-05** As a member, I want to add a colleague to a private channel I'm in, so they can take part.

**US-06** As a member, I want to leave a channel I no longer need, so my sidebar stays focused.

| ID | Acceptance criterion | Story |
|---|---|---|
| AC-05 | A member can create a public or private channel; the creator becomes a channel member. | US-03 |
| AC-06 | A member can browse, preview and join any public channel. Guests can't browse or preview. | US-04 |
| AC-07 | Private channels don't appear in browse for non-members. Opening a private channel's link as a non-member shows its name and a "Request to join" action, never its messages. | US-04 |
| AC-08 | A channel member can invite another workspace member to a private channel. | US-05 |
| AC-09 | A guest sees only channels they have been invited to. | US-04 |
| AC-10 | A member can leave a channel; leaving the last channel is allowed. | US-06 |
| AC-11 | A channel shows its name, privacy, topic and member count. | US-03 |
| AC-32 | A workspace member (not a guest) who opens a private channel's link can request to join; a person has at most one pending request per channel. | US-05 |
| AC-33 | Any channel member can approve or decline a join request; approval grants membership (AC-14 (5) applies). A declined requester sees "Your request wasn't approved" on their next visit and can ask again after 7 days. | US-05 |
| AC-34 | A pending join request expires after 14 days. | US-05 |
| AC-35 | Channel names are unique in a workspace regardless of case, 1–80 characters, using lowercase letters, numbers, hyphens and underscores; a taken or invalid name is rejected with the reason. | US-03 |
| AC-37 | A deleted channel, a wrong link, and a channel a guest isn't invited to all show the same "This channel doesn't exist or you can't see it." | US-04 |

### 4.3 Private channel integrity · BR-03, BR-09

**US-07** As a workspace member, I must not be able to post into a private channel I don't belong to, so private conversations stay private.

| ID | Acceptance criterion | Story |
|---|---|---|
| AC-12 | A member sees every channel they belong to. | US-07 |
| AC-13 | Posting records author id, channel and timestamp. | US-07 |
| **AC-14** | **A non-member cannot post to a private channel.** | US-07 |
| AC-15 | Leaving a channel keeps prior messages attributed. | US-07 |

**AC-14 testable conditions**

1. The composer is disabled, with the reason shown.
2. A direct API call returns 403.
3. The blocked attempt is written to the audit log.
4. An invited guest with post rights is unaffected.
5. Posting enables the moment membership is granted.
6. A workspace admin may join and post, and it is logged.

### 4.4 Messaging · BR-05

**US-08** As a member, I want to post a message in a channel, so my team sees the update.

**US-09** As a member, I want to fix or remove a message I posted, so mistakes don't stay in the record.

| ID | Acceptance criterion | Story |
|---|---|---|
| AC-16 | A posted message appears for every channel member within 1 second (p95). | US-08 |
| AC-17 | Messages are shown oldest to newest, with author, avatar and time. | US-08 |
| AC-18 | An author can edit or delete their own message; edits are marked "edited". | US-09 |
| AC-19 | Opening a channel loads the most recent 50 messages; older ones load on scroll. | US-08 |
| AC-31 | A message that fails to send stays in the channel marked "Not sent" with Retry; retrying never creates a duplicate. | US-08 |
| AC-41 | A message is at most 4,000 characters; the composer shows a counter from 3,500 and blocks sending above the limit. | US-08 |

### 4.5 Threads and mentions · BR-06, BR-07

**US-10** As a member, I want to reply in a thread, so side discussions don't flood the channel.

**US-11** As a member, I want to mention a colleague, so they see a message meant for them.

| ID | Acceptance criterion | Story |
|---|---|---|
| AC-20 | A member can reply to any message in a thread; the parent shows the reply count. | US-10 |
| AC-21 | Thread replies are visible only to people who can see the parent channel. | US-10 |
| AC-22 | Typing @ shows matching channel members; a mention highlights the message for that person. | US-11 |
| AC-23 | Mentions increase the mentioned person's badge count until they view the message. | US-11 |
| AC-36 | Deleting a message that has replies leaves a "This message was deleted." placeholder that keeps the thread and reply count. | US-09, US-10 |

### 4.6 Presence and unreads · BR-08

**US-12** As a member, I want to know who's around, so I know whether to expect a quick reply.

**US-13** As a member, I want to see what I've missed, so I can catch up without reading everything.

| ID | Acceptance criterion | Story |
|---|---|---|
| AC-24 | Each member shows online or away; away after 10 minutes of inactivity. | US-12 |
| AC-25 | A typing indicator shows while another member is typing in the same channel. | US-12 |
| AC-26 | Channels with unread messages are bold in the sidebar, with an unread count. | US-13 |
| AC-27 | Opening a channel marks its messages as read and shows a "new messages" divider. | US-13 |

### 4.7 Invitations · BR-01, BR-04

**US-14** As an admin, I want to invite people with the right role, so access starts correct.

**US-15** As an invited person, I want to accept my invitation, so I can join the workspace.

| ID | Acceptance criterion | Story |
|---|---|---|
| AC-28 | An admin can invite by email as member or guest. | US-14, US-15 |
| AC-29 | A guest invitation must name at least one channel. | US-14 |
| AC-30 | An invitation expires after 7 days and can be resent. | US-14, US-15 |
| AC-38 | An invitee whose email already has an account accepts by signing in; no second account is created. | US-15 |

> **Note on numbering:** §4.3 and its IDs match what was published on the course page (AC-12 to AC-15). The other sections are numbered around it. AC-31 to AC-41 were added in v1.2 and are numbered in the order they were added, not by section.

---

## 5. Information shown to users

These are the objects people see and act on, and what each one shows. They tell the designer what a screen has to display; they are not a database schema.

| Object | What users see | Notes |
|---|---|---|
| Workspace | Name, member's role | A user may belong to several workspaces |
| Person | Display name, avatar, role (admin / guest label), presence (online / away) | Guests are visibly labelled |
| Channel | Name, public or private, topic, member count, unread count, mention count | Private channels show a lock |
| Message | Author, avatar, time, text, "edited" label, reply count | Author shown even if they've left the channel (AC-15); at most 4,000 characters (AC-41); a deleted message with replies shows a placeholder (AC-36) |
| Thread | Parent message, replies, reply count | Opens beside the channel |
| Invitation | Email, role, channels (for guests), status: pending, accepted or expired; expiry date | Admin view |
| Join request | Requester, channel, status: pending, approved, declined or expired | Any channel member approves (AC-33); expires after 14 days (AC-34) |
| Audit event | Not shown in the MVP | Written for later investigation (BR-09) |

---

## 6. Non-functional requirements

| Area | Requirement | BRD |
|---|---|---|
| Performance | Message delivery < 1 s p95; channel opens in < 1.5 s | BO-3 |
| Availability | 99.5% monthly during the MVP | |
| Security | Every permission check enforced on the server, not only in the UI | BR-03, BR-04 |
| Accessibility | WCAG 2.1 AA: contrast, keyboard navigation, screen-reader labels | BR-10 |
| Responsiveness | Usable from 360 px to 1440 px wide | BR-10 |
| Auditability | Permission-related events written to an append-only audit log | BR-09 |
| NFR-Reconnect | Within 3 s of losing the connection the app shows "Reconnecting…". After reconnecting, the client shows every message created, edited or deleted while it was away, with no gaps and no duplicates | BO-3 |
| Presence | Online and away changes reach other members within a few seconds; a dropped connection shows as away within a minute (Q3) | BR-08 |

---

## 7. Assumptions and constraints

- Teams have up to 500 members and up to 200 channels.
- Users sign in with email and password; SSO comes later.
- The web app is the only client in the MVP.
- Message history is kept indefinitely in the MVP.

---

## 8. Resolved questions

All closed on 22 November 2026. Reasons are in `docs/decisions.md` §1.

| # | Question | Answer |
|---|---|---|
| Q1 | Can a guest create channels? | No. Guests can't create, browse or request to join channels. |
| Q2 | Should admins see private channel content before joining? | No. Admins see the name and "Join channel"; joining is logged and only then do messages load. |
| Q3 | How long should presence take to update across clients? | A few seconds for online and away; up to a minute for a dropped connection (§6). |
| Q4 | What's the maximum message length? | 4,000 characters (AC-41). |
| Q5 | Who approves a "Request to join" for a private channel? | Any channel member (AC-33). |
