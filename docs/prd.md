# teamspace · Product Requirements Document

**Version:** 1.9 · **Status:** MVP, Release 2 and invite links built; Slack-style polish, visual polish and mobile and responsive built; phone tabs and the sign-in redesign agreed · **Owner:** Product
**Derived from:** `docs/brd.md` v1.0 · **Decisions:** `docs/decisions.md`

| Version | Date | Change |
|---|---|---|
| 1.9 | 4 Dec 2026 | Invite links: a signed-out newcomer signs up on the link's page (name, email, password) and joins at once, instead of being sent an invitation email (AC-76 changed). Source: owner request 4 Dec 2026, ADR-0031 |
| 1.8 | 3 Dec 2026 | Added phone tabs and the sign-in redesign (§3.3e, §4.22): below 768 px a bottom tab bar (Home, DMs, Activity, You) replaces the menu button and drawer, with a Home tab, a DMs tab with last-message previews, the Activity tab, a You tab, Back on every other screen, and a redesigned sign-in screen. US-40, US-41, AC-110 to AC-116; §5 Direct message row. AC-103 narrows to the app bar on screens that aren't tabs (the drawer stays at tablet width, AC-104). Source: `docs/decisions.md` §11, ADR-0029 |
| 1.7 | 3 Dec 2026 | Added mobile and responsive (§3.3d, §4.21): a narrow app bar and sidebar drawer, the drawer at tablet width, a touch action sheet with long-press, a phone-friendly composer, sheets and pickers on narrow screens with no sideways scrolling, 44 px touch targets with tap feedback, and safe areas with a home-screen manifest. US-39, AC-103 to AC-109. Source: `docs/decisions.md` §10, ADR-0028 |
| 1.6 | 2 Dec 2026 | Added visual polish (§3.3c, §4.20): thread reply summaries, big emoji, jump-to-recent and new-messages bars, conversation intros, person hover cards, toasts, skeleton loaders and transitions, and syntax-highlighted code blocks. AC-95 to AC-102, §5 row. Source: `docs/decisions.md` §9 |
| 1.5 | 2 Dec 2026 | Added the familiar-feel work (§3.3b, §4.16–§4.19): grouped messages, date dividers, message action bar, conversation header and app rail; collapsible, starred and custom sidebar sections; Unreads and Threads views, following threads and marking unread; composer formatting toolbar, emoji picker, scheduled messages and reminders. AC-78 to AC-94, §2.2 rows, §5 rows; AC-51 thread replies now follow AC-90. Source: `docs/decisions.md` §8 |
| 1.4 | 2 Dec 2026 | Added channel invite links (§3.3a, §4.15): an admin creates a link to a channel; people already in the workspace join the channel with it, and newcomers get an email invitation through it. AC-73 to AC-77, §2.2 rows, §5 row. Source: `docs/decisions.md` §7, ADR-0022 |
| 1.3 | 28 Nov 2026 | Added Release 2 (§3.3, §4.8–§4.13): direct messages, reactions and formatting, search and quick switcher, activity and notifications, files, profiles, pins, saved items, drafts and shortcuts, and a settings area (§4.14). AC-42 to AC-72, NFR-Search. Billing and integrations stay out of scope (§3.4). Source: `docs/decisions.md` §6 |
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
| Create or revoke a channel invite link (after R2) | No | Yes (logged) | No |
| Join a channel with a valid invite link (after R2) | Yes (role unchanged) | Yes | Yes (role unchanged; only that channel) |
| Leave a channel | Yes | Yes | Yes |
| Edit or delete own messages | Yes | Yes | Yes |
| Reply in threads and mention people | Where they can post | Where they can post | Where they can post |
| React to messages, pin messages (Release 2) | Where they can post | Where they can post | Where they can post |
| Rename the workspace, change a person's role, deactivate a person (Release 2) | No | Yes (logged) | No |
| Edit a channel's topic (Release 2) | If a channel member | If a channel member | No |
| Start a direct message (Release 2) | With any member, admin, or a guest they share a channel with | Same as member | Only with people they share a channel with |
| Read a direct message (Release 2) | Only if a participant | Only if a participant (no admin override) | Only if a participant |
| Star conversations, arrange personal sidebar sections (§4.17) | Yes (private to them) | Yes (private to them) | Yes (private to them) |
| Follow or unfollow a thread, mark a message unread (§4.18) | Where they can read | Where they can read | Where they can read |
| Schedule a message (§4.19) | Where they can post; checked again when it sends | Same as member | Same as member |
| Set a reminder on a message (§4.19) | Where they can read (private to them) | Same as member | Same as member |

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

### 3.3 Release 2 · everyday experience (after the MVP)

Goal: make teamspace feel as good to use every day as the tools people already know, without loosening the access rules. Requirements are in §4.8 to §4.14.

- Direct messages, one-to-one and small groups (§4.8)
- Emoji reactions and message formatting (§4.9)
- Search and a quick switcher (§4.10)
- Activity view, browser notifications, mute and do-not-disturb (§4.11)
- Files and images (§4.12)
- Profiles and status, pinned and saved messages, drafts, keyboard shortcuts, editable channel topic (§4.13)
- Settings: profile, notifications, appearance, account, and workspace and member management for admins (§4.14)

Later (not in Release 2): audit history screen for admins, SSO, custom roles.

### 3.3a After Release 2

- Channel invite links (§4.15): an admin shares one link to bring people into a channel, instead of inviting each person by email or adding them one by one.

### 3.3b Familiar feel (after Release 2)

Goal: make teamspace look and behave like the chat tools people already use every day, first in how it looks, then in how it works. No change to who can see what. Requirements are in §4.16 to §4.19.

- Message layout and app frame: grouped messages, date dividers, a message action bar, a fuller conversation header, an app rail and top bar (§4.16)
- Sidebar sections: collapse, star, and personal sections (§4.17)
- Unreads and Threads views, following threads, marking a message unread (§4.18)
- Composer and timers: formatting toolbar, emoji picker, scheduled messages and reminders (§4.19)

### 3.3c Visual polish (after the familiar-feel work)

Goal: the small visual details that make a chat app feel finished: thread summaries, big emoji, jump-to-recent, conversation intros, hover cards, toasts, loading placeholders and transitions, and highlighted code. No change to who can see what. Requirements are in §4.20.

### 3.3d Mobile and responsive (after visual polish)

Goal: teamspace works like a proper phone and tablet app in the browser: move between conversations with one thumb, read without clutter, type without the page zooming or the composer hiding behind the keyboard, and add it to the home screen. No change to who can see what: no schema change and no new endpoint. Requirements are in §4.21; the frame is recorded in ADR-0028.

### 3.3e Phone tabs and sign-in (after mobile and responsive)

Goal: on a phone, teamspace moves like the chat apps people already use: four tabs at the bottom (Home, DMs, Activity, You), every other screen pushed on top with a Back button, and a sign-in screen that introduces the product. Tablet and desktop don't change. No change to who can see what: the DMs tab's last-message preview is read as the person under RLS, with no new endpoint and no migration. Requirements are in §4.22; the phone frame is recorded in ADR-0029, which supersedes the narrow-phone part of ADR-0028.

### 3.4 Out of scope

- Billing, plans and payments (teamspace is a teaching showcase; every workspace is free)
- Integrations, bots, webhooks and slash commands
- Voice and video calls
- Native mobile apps (the web app must work at narrow widths)
- Link previews (fetching URLs on the server adds SSRF risk for little teaching value), custom emoji, message forwarding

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

### 4.8 Direct messages · Release 2

**US-16** As a member, I want to message a colleague privately, so quick questions don't need a channel.

**US-17** As a member, I want a small group conversation, so a few people can coordinate without creating a channel.

| ID | Acceptance criterion | Story |
|---|---|---|
| AC-42 | A member can start a direct message with another person from their profile or the "New message" button; starting one with the same person again opens the existing conversation. | US-16 |
| AC-43 | A group direct message has 3 to 8 participants, chosen when it starts; anyone in it can add people up to 8. A participant can leave, and the conversation stays for the others. | US-17 |
| AC-44 | Members and admins can message any member or admin, and a guest they share a channel with. A guest can message only people they share a channel with. Anyone else gets the same "not found" as AC-37. | US-16, US-17 |
| AC-45 | Only participants can read or post in a direct message; admins have no override and there is no "Join". Direct messages appear in a sidebar section with the same unread and mention counts as channels (AC-26, AC-23), and support threads, mentions, reactions and files like a channel. | US-16, US-17 |

### 4.9 Reactions and formatting · Release 2

**US-18** As a member, I want to react to a message with an emoji, so I can acknowledge it without adding noise.

**US-19** As a member, I want to format my messages, so code, lists and emphasis are easy to read.

| ID | Acceptance criterion | Story |
|---|---|---|
| AC-46 | Anyone who can post where a message is can add or remove emoji reactions on it. Each emoji shows its count, is highlighted if you reacted, and lists who reacted on hover or focus. Reactions appear for others within 1 second (p95). | US-18 |
| AC-47 | Messages render a formatting subset: `*bold*`, `_italic_`, `~strike~`, `` `code` ``, fenced code blocks, `>` quotes, and `-` / `1.` lists; `http(s)` URLs become links that open in a new tab. Formatting is built from text elements, never parsed as HTML; any other markup shows as typed. | US-19 |

### 4.10 Search and quick switcher · Release 2

**US-20** As a member, I want to search past messages, so I can find why something was decided.

**US-21** As a member, I want to jump to any channel, conversation or person from the keyboard, so I move around quickly.

| ID | Acceptance criterion | Story |
|---|---|---|
| AC-48 | Search finds messages and thread replies by words in their text, newest first, and supports `in:#channel` and `from:@person` filters. Results include only messages the searcher can read now; private channels they aren't in and direct messages they aren't part of never match (AC-07, AC-21, AC-45). | US-20 |
| AC-49 | Selecting a result opens the channel or thread at that message, scrolled into view and highlighted. | US-20 |
| AC-50 | Ctrl/⌘+K opens a quick switcher that matches channels the user can see, their direct messages, and people; Enter opens the selection. It is fully usable by keyboard and screen reader. | US-21 |

### 4.11 Activity and notifications · Release 2

**US-22** As a member, I want one place that lists what needs my attention, so I don't have to check every channel.

**US-23** As a member, I want to be alerted when someone needs me, and to stay quiet when I'm focusing.

| ID | Acceptance criterion | Story |
|---|---|---|
| AC-51 | An Activity view lists mentions of me, new direct messages, and replies in threads I follow (AC-90; before §4.18, threads I started or replied in), newest first, with unread ones marked; opening an item marks it read and takes me to the message. | US-22 |
| AC-52 | After the user opts in, the browser shows a notification for a mention or direct message while the teamspace tab isn't focused; clicking it opens the message. Notification text is fetched under the user's own access, never carried in the Realtime event. | US-23 |
| AC-53 | A member can mute a channel: it no longer shows bold for unreads or sends notifications, but mentions still count and notify. | US-23 |
| AC-54 | A member can turn on do-not-disturb for 30 minutes, 1 hour, until tomorrow, or until turned off; while it's on, no browser notifications are shown and others see a do-not-disturb mark on their avatar. | US-23 |

### 4.12 Files and images · Release 2

**US-24** As a member, I want to share files and screenshots in a conversation, so the team sees what I'm talking about.

| ID | Acceptance criterion | Story |
|---|---|---|
| AC-55 | Anyone who can post can attach up to 10 files to a message, by picker, drag and drop, or paste; each file is at most 25 MB, with progress shown while uploading and a clear error for a file that's too large. | US-24 |
| AC-56 | Images (PNG, JPEG, GIF, WebP) show as inline previews that open full size; other files show as a card with name, size and a download action. | US-24 |
| AC-57 | A file can be opened only by people who can read its message; links expire after a few minutes, so a copied link doesn't outlive the reader's access. Deleting the message deletes its files. | US-24 |

### 4.13 Profiles, pins, saved items, drafts and shortcuts · Release 2

**US-25** As a member, I want to tell people what I'm doing and when I work, so they know when to expect a reply.

**US-26** As a member, I want to keep important messages easy to find, for the team and for myself.

**US-27** As a member, I want the app to remember what I was typing and to be quick from the keyboard, so I never lose work or reach for the mouse.

| ID | Acceptance criterion | Story |
|---|---|---|
| AC-58 | A member can set a status (an emoji and up to 100 characters) that clears at a time they choose; it shows next to their name in messages, the member list and their profile. | US-25 |
| AC-59 | A profile shows display name, title and time zone; others see that person's current local time on their profile. | US-25 |
| AC-60 | Anyone who can post in a channel or direct message can pin a message there or unpin it; the conversation header shows a pinned count that opens the list. | US-26 |
| AC-61 | A member can save any message they can read; their Saved list is private to them and drops messages they can no longer read. | US-26 |
| AC-62 | Unsent text in a channel, direct message or thread composer is kept when switching conversations or reloading, until it is sent or cleared; the sidebar marks conversations with a draft. | US-27 |
| AC-63 | Keyboard shortcuts: Ctrl/⌘+K quick switcher; ↑ in an empty composer edits your last message; Esc marks the current conversation read; Alt+↑/↓ moves between sidebar items; `?` lists every shortcut. | US-27 |
| AC-64 | Any channel member (not a guest) can edit the channel topic, up to 250 characters; the change appears for everyone in the channel and is posted as a system line. | US-26 |

### 4.14 Settings · Release 2

**US-28** As a member, I want one place to manage my profile, notifications, appearance and account, so the app works the way I like.

**US-29** As an admin, I want to manage the workspace and its people, so roles stay correct when people join, change jobs or leave.

| ID | Acceptance criterion | Story |
|---|---|---|
| AC-65 | Settings opens from the profile menu or with Ctrl/⌘+, and has sections Profile, Notifications, Appearance and Account; admins also see Workspace and Members. Each section has its own URL. At narrow widths the section list and the open section show one at a time. | US-28, US-29 |
| AC-66 | Profile: a member can change their display name (1–80 characters), title, time zone (detected from the browser by default) and avatar (PNG, JPEG or WebP up to 5 MB, cropped to a square); without an avatar, initials show. | US-28 |
| AC-67 | Notifications: a member can turn browser notifications on or off; choose whether to be notified for direct messages, mentions and thread replies; see and unmute their muted channels (AC-53); and set a do-not-disturb schedule by days and hours in their time zone (AC-54). | US-28 |
| AC-68 | Appearance: a member can choose Light, Dark or Match system (the default) and Comfortable or Compact message spacing. The choice applies at once without a reload, follows them to other devices, and shows on first paint with no flash of the wrong theme. | US-28 |
| AC-69 | Account: shows the sign-in email (read-only); a member can change their password after entering the current one, and sign out of all other sessions. | US-28 |
| AC-70 | Workspace (admins): an admin can rename the workspace (1–80 characters); the new name appears for everyone. | US-29 |
| AC-71 | Members (admins): lists everyone with role, status and last active, searchable by name or email. An admin can change a person between member and admin, and deactivate or reactivate them. The last admin can't be demoted or deactivated. A deactivated person is signed out within a minute, can't sign in to that workspace, keeps their past messages attributed and labelled "deactivated" (as AC-15), and drops out of mentions and the quick switcher. Every change is written to the audit log. | US-29 |
| AC-72 | Every settings change saves on its own with a saving indicator; if a save fails, an inline error shows and the previous value comes back. | US-28, US-29 |

### 4.15 Invite links · after Release 2

**US-30** As an admin, I want to share one link that brings people into a channel, so I don't have to add or invite each person separately.

**US-31** As someone given an invite link, I want to open it and end up in the channel, so I can start taking part.

| ID | Acceptance criterion | Story |
|---|---|---|
| AC-73 | An admin can create an invite link to a public or private channel (never a direct message). They choose the role for people new to the workspace (guest, the default, or member), an expiry of 1, 7 (the default) or 30 days, and optionally a maximum number of uses from 1 to 500. The full link is shown once, to copy. | US-30 |
| AC-74 | An admin sees a channel's active links, with role, creator, expiry and uses so far (never the link itself), and can revoke any of them. A revoked link stops working at once, along with any invitation emails sent through it that haven't been accepted. Every create, revoke and use is written to the audit log. | US-30 |
| AC-75 | Anyone already in the workspace who opens a valid link joins the channel, private ones included, without a join request, and lands in it; their workspace role doesn't change. Someone already in the channel just lands in it, and it doesn't count as a use. | US-31 |
| AC-76 | A signed-in person who isn't in the workspace joins it with the link's role and the channel at once. Someone signed out who is new to teamspace signs up on the link's page with their name, email and a password, and is signed in and taken straight to the channel with the link's role; no email is sent and no inbox step is needed. This counts one use. If the email already has an account, the page says "An account with this email already exists. Sign in to join." Someone with an account signs in from the same page and then joins (AC-75). Changed in v1.9 (ADR-0031): it used to send an invitation email first. | US-31 |
| AC-77 | An expired or used-up link shows "This invite link has expired. Ask an admin for a new one." A revoked, wrong or malformed link shows "This invite link isn't valid." Neither shows the channel or workspace name. A deactivated person can't use a link (AC-71), and the 500-member limit still applies. | US-31 |

### 4.16 Message layout and app frame · after Release 2

**US-32** As a member, I want conversations to look compact and familiar, so I can scan them quickly and act on a message without hunting for controls.

| ID | Acceptance criterion | Story |
|---|---|---|
| AC-78 | Messages from the same author sent within 5 minutes of the previous one, on the same day and with nothing else between them, show as a group: avatar, name and time only on the first; each later message shows its time in the left gutter on hover or focus. A system line (AC-64), a date divider (AC-79), the "new messages" divider (AC-27) or a failed message starts a new group. Grouping follows the Comfortable or Compact spacing choice (AC-68). | US-32 |
| AC-79 | A date divider shows before the first message of each day in the reader's time zone (AC-59): "Today", "Yesterday", the weekday for the last 7 days ("Monday"), and otherwise "Monday, 30 November", with the year when it isn't the current one. While scrolling, the divider for the day at the top of the list stays pinned to the top. | US-32 |
| AC-80 | Hovering over or focusing a message shows an action bar at its top right with React, Reply in thread, Save and More. More holds Pin or Unpin, Copy link, and Edit and Delete for the author. Only actions the person may take are shown. The bar is reachable by keyboard, and at narrow widths it opens from a "More actions" button on the message. Copy link copies a link that opens the conversation at that message, highlighted (as AC-49), and only for people who can read it. | US-32 |
| AC-81 | A conversation header shows, in one row: the name (a lock for a private channel) as a button that opens the channel's details (SCR-06), the topic (shortened, in full on hover or focus), up to 3 member avatars with the member count, and the pinned count (AC-60). A direct message shows its participants' avatars and names instead of a name and topic. | US-32 |
| AC-82 | The signed-in frame has a narrow rail on the far left with the workspace's initial, and Home, Activity and Saved buttons showing their unread marks; and a top bar with a search field that opens search (SCR-08) and shows the Ctrl/⌘+K hint, and the person's avatar with presence that opens the profile menu. At narrow widths the rail's buttons move into the sidebar. | US-32 |

### 4.17 Sidebar sections · after Release 2

**US-33** As a member of many channels, I want to arrange my sidebar, so the conversations I care about are easy to find.

| ID | Acceptance criterion | Story |
|---|---|---|
| AC-83 | Each sidebar section (Starred, Channels, Direct messages and personal sections) can be collapsed and expanded. A collapsed section still shows the open conversation and any with unread mentions. The state is kept per person and follows them to other devices. | US-33 |
| AC-84 | A person can star or unstar a channel or direct message from its header or its sidebar menu; starred ones move to a Starred section at the top of the sidebar. Stars are private to the person. A conversation they can no longer read drops out of every section. | US-33 |
| AC-85 | A person can create up to 20 personal sections (names 1–40 characters, unique for that person regardless of case), rename and delete them, and move a channel or direct message into one with "Move to…" in its sidebar menu. Deleting a section moves its conversations back to Channels or Direct messages. Sections are private to the person. | US-33 |

### 4.18 Unreads and Threads · after Release 2

**US-34** As a busy member, I want to catch up on everything I haven't read in one place, so I don't have to open each channel.

**US-35** As a member, I want to keep up with the threads I'm part of, so replies to me don't get lost.

| ID | Acceptance criterion | Story |
|---|---|---|
| AC-86 | An Unreads view lists each conversation with unread messages, most recently active first, with its unread messages (up to 50, with a link to open the rest in the conversation). Muted channels (AC-53) are left out unless they have an unread mention. Each conversation has "Mark as read", and the view has "Mark all as read"; both update the sidebar (AC-26) on all the person's tabs. | US-34 |
| AC-87 | A Threads view lists the threads the person follows (AC-90), most recent reply first, each with its parent, its latest 3 replies and an unread mark, and a reply box to answer inline. Opening or replying to a thread marks it read. Only threads the person can read now appear (AC-21). | US-35 |
| AC-88 | "Mark unread" on a message in a conversation moves the person's read position to just before that message, so the conversation shows bold with the count from there (AC-26) and the "new messages" divider above it (AC-27), on all their tabs. | US-34 |
| AC-89 | The sidebar has Unreads and Threads entries next to Activity, each with an unread mark; the rail (AC-82) has the same entries. | US-34, US-35 |
| AC-90 | A person follows a thread when they start it, reply in it or are mentioned in it, and can follow or unfollow any thread they can read from the message's More menu or the thread panel. Unfollowing stops thread-reply Activity items (AC-51) and notifications (AC-52) for it; mentions still arrive. | US-35 |

### 4.19 Composer and timers · after Release 2

**US-36** As a member, I want to format and decorate a message without remembering markup, so writing feels quick.

**US-37** As a member, I want to send a message later or be reminded about one, so I can work across time zones and not forget things.

| ID | Acceptance criterion | Story |
|---|---|---|
| AC-91 | The composer (channel, direct message and thread) has a formatting toolbar: bold, italic, strikethrough, code, bulleted list, numbered list, quote and code block. Each wraps or prefixes the selected text with the AC-47 markup, with Ctrl/⌘+B, Ctrl/⌘+I and Ctrl/⌘+Shift+X for the first three. Buttons are labelled for screen readers and reachable by keyboard, and the shortcuts appear in the `?` list (AC-63). | US-36 |
| AC-92 | The composer has an emoji picker, and typing `:` followed by at least 2 letters suggests standard emoji by shortcode (`:tada:`); Enter or Tab inserts the emoji character, Esc closes the list. Only standard Unicode emoji are offered (no custom emoji, §3.4). The suggestion list is usable by keyboard and screen reader. | US-36 |
| AC-93 | From the send button's menu, a person can schedule a message for 30 minutes from now, tomorrow at 9:00, next Monday at 9:00 (in their time zone), or a date and time they choose up to 120 days ahead. A Scheduled view lists their scheduled messages, where they can edit, send now, reschedule or delete each. A scheduled message posts as them within 1 minute of its time. If by then they can't post there (they left, lost access or were deactivated), it isn't posted and the Scheduled view shows "Not sent: you can't post there any more." Scheduled messages are private to their author until they post. | US-37 |
| AC-94 | From a message's More menu, a person can be reminded about it in 20 minutes, 1 hour, 3 hours, tomorrow at 9:00, next week, or at a time they choose. At that time a "Reminder" item appears in Activity (AC-51) and a browser notification shows if they've turned notifications on (AC-52, not during do-not-disturb, AC-54); opening it goes to the message. Reminders are private, listed in the Scheduled view where they can be cancelled, and a reminder about a message the person can no longer read is dropped without notice. | US-37 |

### 4.20 Visual polish · after Release 2

**US-38** As a member, I want conversations to look and feel finished, so I can read them at a glance and know what just happened.

| ID | Acceptance criterion | Story |
|---|---|---|
| AC-95 | A message with replies shows, under it, the avatars of up to 3 of the most recent different repliers, the reply count ("1 reply", "3 replies") and "Last reply" with a relative time ("just now", "5 minutes ago", "2 hours ago", "yesterday", then a date). The whole row opens the thread, updates live, and also shows under the "This message was deleted." placeholder (AC-36). | US-38 |
| AC-96 | A message whose text is only 1 to 3 standard emoji (spaces allowed, nothing else) shows them at a larger size. Screen readers read it as usual. | US-38 |
| AC-97 | When the reader has scrolled up more than one screen from the newest message, a "Jump to recent" button shows at the bottom of the list, reading "↓ N new messages" when messages arrived meanwhile; it scrolls to the newest. When a conversation opens with unread messages above the visible area, a bar at the top reads "N new messages since 10:42" with "Jump" and "Mark as read". Both are reachable by keyboard and announced politely to screen readers. | US-38 |
| AC-98 | When the start of a conversation's history is loaded, it shows "This is the very beginning of #name" (a lock for a private channel), the topic, and "Created by [person] on [date]", with "Add people" and "Edit topic" for people allowed to do them (§2.2, AC-08, AC-64). A direct message shows its participants' avatars and "This is the very beginning of your conversation with [names]". | US-38 |
| AC-99 | Hovering over (after a short delay) or focusing a person's name or avatar in messages, the member list and the conversation header shows a card with avatar, name, title, status, presence, local time (AC-59) and a guest or deactivated label, plus "Message" (only where AC-44 allows a direct message) and "View profile" (SCR-17). It closes with Esc or when the pointer leaves; on touch, tapping opens the existing profile card. It shows nothing the profile card doesn't. | US-38 |
| AC-100 | Actions that finish without a visible change show a short notice (toast): link copied, code copied, message scheduled (with its time), reminder set, saved or removed from Saved, pinned or unpinned, starred or unstarred, marked unread. A toast is announced politely to screen readers, disappears after 5 seconds (paused while hovered or focused), at most 3 show at once, and reversible ones offer Undo. If the action fails, an error toast says so; settings keep their inline errors (AC-72). | US-38 |
| AC-101 | While a conversation, thread, Activity, Unreads, Threads, Saved, Search or Scheduled view loads, a placeholder shaped like its content (skeleton) shows instead of a spinner. The thread panel, dialogs, menus and toasts open and close with a short transition (at most 200 ms, from the motion tokens). With the system's reduced-motion setting on, there are no transitions. | US-38 |
| AC-102 | A fenced code block with a language name (```ts) is highlighted for JavaScript, TypeScript, JSX/TSX, JSON, Python, SQL, shell, HTML, CSS, Go, Java, Ruby, YAML, Markdown and diff; any other or no language shows as plain monospace text. Each code block shows its language and a Copy button. Highlighting is built from text elements from a tokenizer, never from HTML (security rule 7), loads only when a code block is shown, and uses semantic colour tokens that meet WCAG AA contrast in light and dark themes. | US-38 |

### 4.21 Mobile and responsive · after Release 2

**US-39** As a member on a phone or tablet, I want teamspace to fit my screen and my thumbs, so I can read and reply on the move as easily as at my desk.

| ID | Acceptance criterion | Story |
|---|---|---|
| AC-103 | *(Narrowed in v1.8: below 768 px the tab bar replaces the menu button and the drawer, and the app bar shows only on screens that aren't tabs, with Back in place of the menu button; see AC-110 and AC-112. The drawer and its mark stay at tablet width, AC-104.)* Below 768 px wide, a 48 px app bar at the top shows a menu button, the current page's title (the conversation's name, shortened with an ellipsis; or Activity, Saved and so on), a Search button and the person's avatar with presence, which opens the profile menu. The menu button shows a dot when conversations other than the open one have unread messages, and a count when any of those are mentions. It opens a drawer from the left (85 % of the width, at most 320 px, over a scrim) holding the workspace name, the rail entries (Home, Unreads, Threads, Activity, Saved, with their marks) and the full channel list (sections, starred, direct messages). The drawer closes when the person picks a destination, taps the scrim, presses Esc or swipes it to the left. It is a modal dialog that keeps focus inside and returns focus to the menu button; with reduced motion it appears without sliding. The narrow rail row and the "Channels" disclosure are gone. | US-39 |
| AC-104 | From 768 to 1023 px wide, the app rail and top bar stay, and the channel sidebar is the same drawer as AC-103, opened from a menu button at the left of the top bar. From 1024 px the sidebar is fixed in place as before. The window keeps its margins and corners, and the thread panel stays an overlay. | US-39 |
| AC-105 | Below 768 px, messages show no permanent action bar. Each message has one small "More actions" button (44 px hit area) that a person can see and reach by keyboard (AC-80). Pressing and holding a message for 500 ms opens the same thing, with a short vibration where the browser supports it; moving more than 10 px cancels the press, and a press on a link or inside a code block leaves text selection to the browser. Both open a bottom sheet with a row of 6 quick reactions, then the emoji picker, and every action from the message's More menu the person may use (AC-80): Reply in thread, Save, Copy link, Pin, Mark unread, Remind me, Follow thread, Edit, Delete. The sheet is a modal dialog that works with a screen reader. | US-39 |
| AC-106 | On a touch screen the composer's text is 16 px, so the browser doesn't zoom when it gets focus; message text stays at 15/22. The composer stays just above the on-screen keyboard. On a touch screen Enter adds a new line and the Send button sends; with a physical keyboard and pointer Enter sends as before (AC-63). Below 768 px the formatting toolbar (AC-91) folds behind an "Aa" button, while attach, emoji and Send stay visible, each with a 44 px hit area. | US-39 |
| AC-107 | Below 768 px every dialog opens as a full-screen sheet or a bottom sheet (including the section, attachments, shortcuts and remind dialogs), and the emoji, reaction, mention and channel pickers open as bottom sheets. At 360 px no screen scrolls sideways, for every role. | US-39 |
| AC-108 | Below 768 px every control a person taps (buttons, links, drawer rows, menu and sheet items, the composer's buttons) is at least 44 × 44 px, as its visible size or its hit area; from 768 px the desktop density stays (handoff §5). A tap shows immediate feedback, there is no double-tap zoom delay, and anything that shows on hover has a tap equivalent (the profile card opens on tap, AC-99). | US-39 |
| AC-109 | The app bar, composer, sheets, drawer and toasts stay clear of the notch and the home indicator. The browser's colour follows the light or dark theme. teamspace has a web app manifest (name, icons, standalone display, start URL `/`) and a home-screen icon, so added to a home screen it opens without browser chrome. There is no offline mode and no service worker (`docs/decisions.md` MR-6). | US-39 |

### 4.22 Phone tabs and sign-in · after Release 2

**US-40** As a member on a phone, I want my conversations, direct messages, activity and my own settings one tap away at the bottom of the screen, so I can move around with one thumb the way I do in other chat apps.

**US-41** As a person arriving at teamspace, I want a sign-in screen that tells me what this is and works well on my phone, so I know I'm in the right place and can get in quickly.

| ID | Acceptance criterion | Story |
|---|---|---|
| AC-110 | Below 768 px wide, a tab bar at the bottom of the screen, clear of the home indicator, has four tabs: Home, DMs, Activity and You, each an icon with a label and at least 44 px tall. The current tab is marked as the current page and highlighted (a `sidebar-active-bg` pill behind its icon, its label in `accent`). DMs shows the number of unread direct messages (unread messages in conversations that aren't muted, plus unseen mentions in muted ones) and Activity the number of unread Activity items (AC-51), both live, each with hidden text that says what it counts. Below 768 px the tab bar replaces the app bar's menu button and the sidebar drawer; from 768 px nothing changes (the tablet keeps the drawer, AC-104, and desktop the fixed sidebar). | US-40 |
| AC-111 | The Home tab (`/w/:id/home`) shows a header on the `sidebar` colour with the workspace's initial and name, the person's avatar with presence (it opens the profile menu, SCR-10) and a search field that opens search (SCR-08); then three catch-up tiles, Unreads, Threads and Saved, with the same marks as the rail (AC-89); then the person's sidebar: Starred, their own sections, Channels (with Create a channel for members and admins) and Direct messages, with the same unread, mention, muted and draft marks, live, and Browse channels for members and admins and Invite people for admins. A "New message" button opens the new-message dialog (AC-42). Opening Home never goes through a server redirect. A guest sees only what their sidebar shows (AC-09). | US-40 |
| AC-112 | Below 768 px every screen that isn't one of the four tabs (a conversation, a thread, Unreads, Threads, Saved, Scheduled, Search, Browse channels, Invite people, Settings) hides the tab bar and shows the app bar with a Back button (44 px, named after where it goes, e.g. "Back to Home") in place of the menu button, then the page's title, Search and the avatar. Back returns to the tab the person came from, or Home when they opened the screen directly. The four tabs show the tab bar and no app bar, since each has its own header. While the on-screen keyboard is open (a text field has focus on a touch screen), the tab bar hides. | US-40 |
| AC-113 | The DMs tab (`/w/:id/dms`) lists the person's direct messages and group conversations, newest activity first. Each row shows the other person's avatar with presence (a group shows two avatars and its size), the participants' names (a guest with the Guest label), the time of the last message (the time today; "Yesterday"; the weekday within a week; else the date), a one-line preview of the last message ("You: " before the person's own; mentions as @Name; plain text, never HTML; "Attachment" for a message with files only) and the unread count and mention badge with a bold name while unread, live. A "Find a DM" field filters the list by name ("No conversations match" when none do) and a "New message" button opens the new-message dialog (AC-42). With no conversations it says "No direct messages yet" and offers New message. The preview is read as the person under row-level security; live updates carry ids only and the list re-reads. | US-40 |
| AC-114 | Below 768 px the Activity tab is the Activity view (SCR-11, AC-51) under a large page title, with each item's avatar, what happened and where, the excerpt, the time and the unread dot, and the browser-notifications switch. No new kinds of activity and no new filters. | US-40 |
| AC-115 | The You tab (`/w/:id/you`) shows the person's avatar with presence, their name, Active or Away and their status (AC-58); then Update your status (AC-58), online or away (AC-24), do not disturb (AC-54) and browser notifications (AC-52); then rows for Saved items (SCR-16), Scheduled messages (SCR-21), Preferences (Settings, SCR-15) and Invite people (admins only, SCR-12); then Sign out. Every row is at least 44 px tall. Features that don't exist aren't shown. | US-40 |
| AC-116 | The sign-in screen (SCR-01), its Reset password state and the set-new-password page share one frame. From 768 px wide it is split: a brand panel on `chrome` with the logo mark and wordmark, a decorative picture of the app built from markup and tokens (hidden from assistive technology), the line "Where your team talks it through." and a subline; the form on the right. Below 768 px the brand band sits on top and the form in a sheet with rounded top corners below it. The form keeps its fields and behaviour (AC-01, AC-02, AC-40, `?next=` from AC-38) and adds a show or hide password button (44 px, its state announced) and the invite-only note. Each state has one level-1 heading ("Sign in", "Reset password", "Set a new password"). Colours come from tokens in both themes, there is no motion beyond the existing reduced-motion rules, inputs are 44 px or taller, nothing scrolls sideways at 360 px, and axe finds no serious problems at 360, 768 and 1280 px in either theme. | US-41 |

> **Note on numbering:** §4.3 and its IDs match what was published on the course page (AC-12 to AC-15). The other sections are numbered around it. AC-31 to AC-41 were added in v1.2 and are numbered in the order they were added, not by section. AC-42 to AC-72 (v1.3) are Release 2 and follow section order. AC-73 to AC-77 (v1.4) are invite links. AC-78 to AC-94 (v1.5) are the familiar-feel work and follow section order. AC-95 to AC-102 (v1.6) are visual polish. AC-103 to AC-109 (v1.7) are mobile and responsive. AC-110 to AC-116 (v1.8) are phone tabs and the sign-in redesign.

---

## 5. Information shown to users

These are the objects people see and act on, and what each one shows. They tell the designer what a screen has to display; they are not a database schema.

| Object | What users see | Notes |
|---|---|---|
| Workspace | Name, member's role | A user may belong to several workspaces |
| Person | Display name, avatar, role (admin / guest label), presence (online / away); from Release 2 also title, time zone, status and a "deactivated" label | Guests are visibly labelled |
| Channel | Name, public or private, topic, member count, unread count, mention count | Private channels show a lock |
| Message | Author, avatar, time, text, "edited" label, reply count | Author shown even if they've left the channel (AC-15); at most 4,000 characters (AC-41); a deleted message with replies shows a placeholder (AC-36) |
| Thread | Parent message, replies, reply count | Opens beside the channel |
| Invitation | Email, role, channels (for guests), status: pending, accepted or expired; expiry date | Admin view |
| Invite link | Channel, role for newcomers, creator, expiry, uses so far and limit; the link itself only once, when created | Admin view (AC-73, AC-74) |
| Join request | Requester, channel, status: pending, approved, declined or expired | Any channel member approves (AC-33); expires after 14 days (AC-34) |
| Audit event | Not shown in the MVP | Written for later investigation (BR-09) |
| Direct message (R2) | Participants' names and avatars, unread and mention counts; on the DMs tab also the last message's time and a one-line preview | 2 to 8 participants; no admin access (AC-45); the preview is read under RLS like the conversation (AC-113) |
| Reaction (R2) | Emoji, count, whether you reacted, who reacted | AC-46 |
| File (R2) | Image preview, or name, size and download | Up to 25 MB, 10 per message (AC-55) |
| Status (R2) | Emoji, text, clears-at time, do-not-disturb mark | AC-54, AC-58 |
| Preferences (R2) | Theme, message spacing, notification choices, do-not-disturb schedule | Per person, kept across devices (AC-67, AC-68) |
| Activity item (R2) | What happened (mention, DM, thread reply; from §4.19 a reminder), where, when, read or unread | AC-51, AC-94 |
| Sidebar section | Name, collapsed or expanded, the conversations in it; Starred and personal sections are private to the person | AC-83 to AC-85 |
| Followed thread | Parent message, latest replies, unread mark, following or not | AC-87, AC-90 |
| Scheduled message | Conversation, text, when it will post; "Not sent" if it couldn't | Private to the author until it posts (AC-93) |
| Reminder | The message, when it will remind | Private to the person (AC-94) |
| Toast | A short notice of what just happened, with Undo when it can be reversed | Never holds message text beyond what the person just saw (AC-100) |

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
| NFR-Search | Search returns results in < 1 s p95 for a workspace at the §7 limits with 1 million messages (Release 2) | |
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
