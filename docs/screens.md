# teamspace · Screens

**Version:** 1.1 · **Sources:** `docs/brd.md` v1.0, `docs/prd.md` v1.2, `docs/appflow.md` v1.1, `docs/decisions.md` · **Owner:** Design
**Next:** the design system is scoped by §5 Shared components; the screens are designed from §3.

---

## 1. How to read this file

- Each screen lists its **states**: default, loading, empty, error, and every permission or role variant.
- **Role variants** come from PRD §2.2 (roles and permissions). If a role sees something different, that's a state.
- ACs are cited by ID; `AC-14 (n)` is condition n of AC-14.
- **MVP** screens are designed and built. **Stretch** screens are outlined only.

---

## 2. Screen inventory

| ID | Screen | Type | Scope | Stories | Journeys |
|---|---|---|---|---|---|
| SCR-01 | Sign-in | Page | MVP | US-01 | J-01, J-15 |
| SCR-02 | Workspace home + sidebar | App frame | MVP | US-01, US-04, US-12, US-13 | J-01 to J-06, J-08, J-11 to J-13 |
| SCR-03 | Create workspace | Page | MVP | US-02 | J-02 |
| SCR-04 | Channel view | Main area | MVP | US-04, US-07 to US-13 | J-04 to J-13 |
| SCR-05 | Thread panel | Side panel | MVP | US-10, US-11 | J-09 to J-11 |
| SCR-06 | Channel members + settings | Modal | MVP | US-05, US-06, US-12 | J-05, J-06, J-07, J-12 |
| SCR-07 | Create channel | Modal | MVP | US-03 | J-03 |
| SCR-08 | Search | Page | Release 2 (Slice 10) | US-20, US-21 | — |
| SCR-09 | Direct messages | Main area + modal | Release 2 (Slice 9) | US-16, US-17 | — |
| SCR-10 | Profile + presence | Modal | MVP | US-12 | J-12 |
| SCR-11 | Activity and notifications | Page | Release 2 (Slice 11) | US-22, US-23 | — |
| SCR-12 | Invite people | Modal | MVP | US-14 | J-14 |
| SCR-13 | Browse channels | Main area | MVP | US-04 | J-04 |
| SCR-14 | Accept invitation | Page | MVP | US-15 | J-15 |
| SCR-15 | Settings (Profile, Notifications, Appearance, Account; Workspace, Members for admins) | Page | Release 2 (Slice 14) | US-28, US-29 | — |
| SCR-16 | Saved items | Page | Release 2 (Slice 13) | US-26 | — |
| SCR-17 | Profile card | Dialog (shared) | Release 2 (Slice 13) | US-25 | — |
| SCR-18 | Join by invite link | Page | Slice 15 | US-31 | — |
| SCR-19 | Unreads | Main area | Slice 18 | US-34 | — |
| SCR-20 | Threads | Main area | Slice 18 | US-35 | — |
| SCR-21 | Scheduled (messages and reminders) | Main area | Slice 19 | US-37 | — |
| SCR-22 | Narrow app bar + sidebar drawer (phone: app bar with Back and the tab bar, Slice 22) | App frame (below `desktop`) | Slice 21, Slice 22 | US-39, US-40 | — |
| SCR-23 | Home tab | Phone tab (page) | Slice 22 | US-40 | — |
| SCR-24 | DMs tab | Phone tab (page) | Slice 22 | US-40 | — |
| SCR-25 | You tab | Phone tab (page) | Slice 22 | US-40 | — |

Slices 16 and 17 change existing screens: SCR-02 (rail, top bar, sidebar sections), SCR-04 and SCR-05 (grouping, date dividers, action bar, header) and SCR-09 (header).

**Layout:** SCR-02 is the frame for every signed-in screen. Its sidebar is always present, while SCR-04, SCR-09 and SCR-13 replace the main area. SCR-05 opens beside SCR-04. Modals open over the frame.

---

## 3. MVP screens

### SCR-01 · Sign-in

- **Purpose:** Get a returning user into their workspace, and tell a newcomer what teamspace is.
- **Entry points:** E-01 (signed out); from SCR-14 when the invitee already has an account
- **Key elements (revised in Slice 22, AC-116):**
  - **Brand panel** (`chrome`, a faint dot pattern in `sidebar-focus`): the logo mark (lucide `MessageSquareText` on a `sidebar-focus` tile, `aria-hidden`) and the wordmark "teamspace"; a decorative picture of the app (a sidebar card with channels and a badge, a message card with reactions, a thread chip), built from markup and tokens and hidden from assistive technology; the line "Where your team talks it through." and, from `tablet`, the subline "Channels, threads and direct messages in one place, with clear rules on who can see what."
  - **Form** (`surface`): `h1` "Sign in" with "Use the email your invitation was sent to." · Email · Password with a **show or hide password** button (lucide `Eye` / `EyeOff`, 44 px, hidden text "Show password", `aria-pressed` for its state) · "Sign in" (primary, full width) · "Forgot password?" below it · a divider and the invite-only note "New to teamspace? Workspaces are invite-only. Ask an admin to send you an invitation."

| State | When | What the user sees | AC |
|---|---|---|---|
| Default | Page opens | Empty form; "Sign in" disabled until both fields are filled | AC-01 |
| Submitting | After clicking "Sign in" | Button shows a spinner; fields read-only | AC-01 |
| Error: credentials | Wrong email or password | "Email or password is incorrect", never which one | AC-02 |
| Error: network | Request fails | "Couldn't sign in. Check your connection and try again." | NEW |
| Password shown | "Show password" | The password in plain text; the button is pressed (its icon is `EyeOff`) | AC-116 |
| Reset password | Clicked "Forgot password?" | Same frame; `h1` "Reset password", Email field; after sending: "If that email has an account, we've sent a reset link."; "Back to sign in" | AC-40, AC-116 |
| Set a new password | The emailed link (`/reset-password`) | Same frame; `h1` "Set a new password" and the existing form | AC-40, AC-116 |

- **ACs covered:** AC-01, AC-02, AC-03 (redirect target), AC-40, AC-116
- **Components:** input, button, inline-error
- **Responsive:** from `tablet`, two columns (brand panel 7 parts, form 6 parts; the form at most 380 px, centred); below `tablet`, the brand band on top (logo, a smaller picture, the line) and the form in a `surface` sheet with `radius-xl` top corners filling the rest, padded by the bottom safe area. Inputs are 44 px (48 px below `tablet`). No motion beyond the existing reduced-motion rules. Dark theme from tokens.

### SCR-02 · Workspace home + sidebar

- **Purpose:** The app frame: switch channels, see unreads and mentions, reach every other screen.
- **Entry points:** E-02; after sign-in, workspace creation or accepting an invitation
- **Key elements:**
  - **Header:** workspace name · user avatar with presence (opens SCR-10). From Slice 16 the avatar is in the top bar from `tablet` up; page headers keep it only below `tablet`
  - **Top bar** (Slice 16, AC-82; `tablet` and up, on the `chrome` backdrop): the workspace name on the left (`data-workspace-name`) · a search field in the middle (a link styled as a field, lucide `Search`, "Search [workspace]", a `kbd` hint "Ctrl K" or "⌘K" on Apple devices) that opens SCR-08 · the avatar with presence on the right, opening SCR-10
  - **App rail** (Slice 16, AC-82; `tablet` and up, left of the window): a `navigation` landmark "Workspace" with the workspace's initial in a tile (`role="img"`, "Workspace: [name]") and one link per rail entry, icon above label: **Home** (lucide `Home`; current on the workspace page and any conversation), **Activity** (lucide `Bell`), **Unreads** (lucide `Inbox`) and **Threads** (lucide `MessagesSquare`) with the same counts as their sidebar entries (Slice 18, AC-89), **Saved** (lucide `Bookmark`). Entries come from one list (`RAIL_ENTRIES`)
  - **Sidebar:** "Channels" heading with "+" (SCR-07) · channel list items (name, lock if private, bold + unread count, mention badge) · "Browse channels" (SCR-13) · "Invite people" (SCR-12, admin only) · **"Search"** (Slice 10, SCR-08): a link with a search icon above the "Channels" heading, "Search" · **"Direct messages"** (Slice 9, SCR-09): a heading with a "New message" icon button, then one row per conversation, newest activity first: person or people icon, the other participants' names, bold with the same unread count and mention badge as a channel row (AC-23, AC-26), the draft pencil (AC-62); "No direct messages yet" when empty. Shown to guests too
  - **Sections** (Slice 17, AC-83 to AC-85, ADR-0024): below Activity, Saved and Search, in this order: **Starred** (only while something is starred), the person's own sections (oldest first), **Channels**, then **Direct messages** (its own navigation landmark, as before). Each heading is a button with a chevron (`aria-expanded`) that collapses or expands its section. A conversation is in exactly one section: Starred when starred, else the personal section it was moved to, else Channels or Direct messages. A section mixing channels and conversations lists the channels first (by name), then the conversations (newest activity first). Personal section headings have an "Options for section <name>" button (Rename section, Delete section). "New section" (folder-plus icon) sits after the Channels list, above "Browse channels"
  - **Row menu:** every channel and conversation row has a "More options for <name>" button (shown on hover or focus, always reachable by keyboard) opening a menu: **Star** or **Unstar**, then a "Move to…" group with each personal section the row isn't in, "Channels" or "Direct messages" when it is in a personal section, and "New section…" (creates the section and moves the row into it). ↑ ↓ Home End move, Escape closes and returns focus to the button
  - **Header star (SCR-04 and SCR-09):** a "Star" / "Unstar" toggle (`aria-pressed`, star icon filled when on) on the header's right side before Pins (Slice 16's extension point E-3), for members and participants; it moves the row to or from Starred at once (AC-84)
  - **Main area:** the current channel (SCR-04) or Browse (SCR-13)

| State | When | What the user sees | AC |
|---|---|---|---|
| Default | Signed in with channels | Sidebar with channels; last-opened channel in the main area | AC-03, AC-12 |
| Loading | Sidebar data loading | Skeleton channel list | NEW |
| Empty | No channels (new workspace, or left them all) | "You're not in any channels yet" with "Browse channels" and "Create a channel"; admins also see "Invite people" | AC-10, NEW |
| Unread | New messages since last visit | Channel names bold, unread count; mention badge where mentioned | AC-23, AC-26 |
| Offline | Connection lost | "Reconnecting…" banner across the top within 3 s; presence greyed; missed messages appear after reconnecting | NFR-Reconnect |
| Draft | Unsent text in a channel's composer or one of its threads | A small pencil after the channel name (hidden text "(draft)"), also while typing; gone when the text is sent or cleared (Slice 8, Q-S8-14) | AC-62 |
| Activity | Always | An "Activity" link (bell icon) above "Search", with a badge of the unread activity items ("99+" above 99) and the hidden text " unread"; live (Slice 11, Q-S11-6) | AC-51 |
| Unreads and Threads | Always | "Unreads" (inbox icon) and "Threads" (two bubbles) right under Activity, each with a badge when it has something: the conversations in SCR-19, the followed threads with unread replies in SCR-20 ("99+" above 99, hidden text " unread"); the name is `body-strong` while the badge shows; live (Slice 18) | AC-89 |
| Muted channel or conversation | The person muted it (AC-53) | The name in normal weight, no unread count, a bell-off icon and the hidden text "(muted)"; a mention badge still shows (Slice 11, Q-S11-11) | AC-53 |
| Keyboard | Alt+↓ / Alt+↑ | Focus moves to the next or previous sidebar item (channels, Browse, Invite), wrapping at the ends; Enter opens it (Q-S8-10) | AC-63 |
| Rail: current | Always (Slice 16) | The entry for the current page has `aria-current="page"` and the `sidebar-active-bg` tile | AC-82 |
| Rail: Home unread | A conversation has unread messages and isn't muted, or there's an unseen mention (Q-S16-5) | A `danger` dot on the Home icon, the label in semibold, hidden text " (unread messages)"; live on conversation pages, first value from the server on every load | AC-82, AC-26, AC-53 |
| Rail: Activity unread | Unread activity items | A `badge-bg` count on the Activity icon ("99+" above 99), hidden text " unread"; live on every page | AC-82, AC-51 |
| Rail: Saved | Always | No mark: saved items are never unread (Q-S16-6) | AC-82 |
| Top bar search | The field is clicked or activated | SCR-08 opens; Ctrl/⌘+K still opens the quick switcher (AC-63, Q-S16-4) | AC-82 |
| Narrow frame | Below `tablet` (Slice 16; replaced in Slice 21) | No top bar or rail; the SCR-22 app bar and drawer stand in. (Slice 16's row of rail links above a "Channels" menu, Q-S16-9, is removed by AC-103) | AC-82, AC-103 |
| Starred | The person starred at least one conversation | A "Starred" section at the top of the sections, above their own sections and Channels; starred rows are no longer in Channels, Direct messages or a personal section | AC-84 |
| Collapsed section | The person collapsed a section (any of them) | Chevron right, `aria-expanded="false"`; the section shows only the open conversation and any with unread mentions (with their badges), plus hidden text "n more in <section>, collapsed". The same on a reload, in another tab (live, `sidebar.changed`) and on another device | AC-83 |
| Personal section | The person made one ("New section", or "Move to… › New section…") | Its heading among the sections; empty until something is moved in. Rename and Delete under "Options for section <name>"; Delete asks "Delete <name>?" ("Its conversations go back to Channels and Direct messages. Nobody else is affected.") | AC-85 |
| Section name refused | A name already used (any case), empty, over 40 characters, or a 21st section | Inline under the name in the dialog: "You already have a section with that name.", "Enter a name.", "Use at most 40 characters.", "You can have up to 20 sections." | AC-85 |
| Lost access | The person was removed from a starred or moved conversation, or deactivated | The row disappears from every section on the next read (RLS); it comes back where it was if access returns | AC-84 |
| Sidebar write failed | A star, move or collapse didn't save | The sidebar goes back to the stored state and shows "Couldn't change the sidebar. Try again." (`role="alert"`) | AC-83 to AC-85 |
| Loading a view (Slice 20) | A conversation, Activity, Unreads, Threads, Saved, Search or Scheduled is on its way after a click on a link to it (`NavigationSkeleton` in the layout) | The window shows a placeholder shaped like the page: the sidebar's column of row bars (from `tablet`), then a header bar and either message rows (avatar square, name bar, line bar) and a composer bar, or list cards. `role="status"`, `aria-busy`, hidden text "Loading conversation" / "Loading activity" …; the bars pulse only without reduced motion. No spinner | AC-101 |
| Toasts (Slice 20) | An action finished without a visible change of its own (VP-4): Copy link, code Copy, schedule, reminder, save, pin, star, mark unread; or it failed | A region "Notifications" (bottom left from `tablet`, under the top of the window below it) of up to 3 toasts, oldest on top; a 4th pushes the oldest out. A toast is `ink` with `surface` text (an error is `danger` / `on-danger` with an alert icon), its words, **Undo** when the action can be reversed, and "Dismiss" (X). Each is said once through a polite `role="status"`. It goes after 5 s; while the pointer is over the toasts or focus is in them the time stands still. Settings keep their inline errors (AC-72) | AC-100 |
| Motion (Slice 20) | Thread panel, dialogs, menus, the hover card and toasts open or close | A short fade or slide from the motion tokens (`duration-fast` 120 ms for menus and the hover card, `duration-base` 180 ms for the rest; never over 200 ms). With the system's reduced-motion setting: none | AC-101 |

**Role variants**

| Role | Differences |
|---|---|
| Member | "+" and "Browse channels" shown; no "Invite people" |
| Admin | Also shows "Invite people" |
| Guest | Only invited channels; no "+", "Browse channels" or "Invite people"; "Guest" label by their name. Stars, personal sections and collapsing work as for everyone (Slice 17, PRD §2.2) |

- **ACs covered:** AC-03, AC-09, AC-10, AC-12, AC-23, AC-26, AC-27, AC-62, AC-63, AC-82, AC-83, AC-84, AC-85, AC-100, AC-101
- **Components:** sidebar, channel-list-item, unread-badge, avatar, button, banner, empty-state, app-rail, top-bar, toast, skeleton
- **Responsive:** `desktop` and up → top bar, app rail and the window with the fixed sidebar; `tablet` (768–1023 px) → top bar with a menu button at its left, app rail and the window; the sidebar is the drawer of SCR-22 (AC-104); narrow → the app bar and drawer of SCR-22, main area full width, no rail row and no "Channels" disclosure (AC-103, Slice 21).

### SCR-03 · Create workspace

- **Purpose:** First-run path for a user who belongs to no workspace.
- **Entry points:** J-01 X3
- **Key elements:** "You're not in a workspace yet" · workspace name · "Create" button

| State | When | What the user sees | AC |
|---|---|---|---|
| Default | Page opens | Name field; "Create" disabled until a name is entered | AC-04 |
| Submitting | After "Create" | Button spinner | AC-04 |
| Error | Request fails | Inline error with "Try again"; name kept | NEW |

- **ACs covered:** AC-04
- **Components:** input, button, inline-error
- **Responsive:** single column at all widths.

### SCR-04 · Channel view

- **Purpose:** Read and post messages in one channel.
- **Entry points:** sidebar · E-04 shared link · E-05 unread · E-06 mention · SCR-13 · SCR-07
- **Key elements:**
  - **Channel header** (one row, Slice 16, AC-81): the `#`/lock icon · the name in the `h1` as a button with a chevron that opens SCR-06 (members can't open it for a private channel they aren't in, where the name is plain text) · the topic, one line and shortened, a button named "Topic: …" that lays the full topic over the header on hover or focus and opens SCR-06 (`tablet` and up) · a members button with up to 3 overlapping member avatars (the first to join; from `tablet` up) and "n members" (opens SCR-06) · on the right: Pins n (AC-60), Mute (AC-53), and the avatar below `tablet`
  - **Message list:** author, avatar with presence, time, text, "(edited)", reply count · "new messages" divider · date dividers (AC-79) · grouped messages (AC-78) · the action bar (AC-80)
  - **Composer:** text area · @mention autocomplete · "Attach files" button (paperclip) · files waiting to be sent, as a list above the text area (Slice 12) · Send
  - **Channel header:** name · lock if private · topic · member count (opens SCR-06)
  - **Message list:** author, avatar with presence, time, text, "(edited)", reply count · "new messages" divider · hover actions: Reply in thread, Edit, Delete (own messages only)
  - **Composer:** text area · @mention autocomplete · "Attach files" button (paperclip) · files waiting to be sent, as a list above the text area (Slice 12) · Send · Slice 19: a formatting toolbar and an emoji button above the text area, `:shortcode` suggestions, and a "Schedule message" menu joined to Send
  - **Typing indicator:** under the message list

| State | When | What the user sees | AC |
|---|---|---|---|
| Default | Member opens a channel with messages | Latest 50 messages, oldest to newest; composer enabled | AC-12, AC-17, AC-19 |
| Loading | Messages being fetched | Skeleton message rows (avatar square, name bar, line bars) and a composer bar, in the frame's sidebar column; `role="status"` "Loading conversation"; no spinner (Slice 20, `NavigationSkeleton`) | AC-19, AC-101 |
| Loading older | Scrolled to the top | Spinner at the top of the list | AC-19 |
| Empty | No messages yet | "No messages yet. Start the conversation." Composer enabled | NEW |
| Error | Messages fail to load | "Couldn't load messages" with Retry | NEW |
| Unread | Opened with unread messages | List opens at the "new messages" divider | AC-27 |
| Mention target | Opened from a mention | Mentioned message highlighted | AC-22 |
| Editing | Author edits a message | Message turns into an inline editor; Enter saves, Esc cancels | AC-18 |
| Delete confirm | Author deletes a message | Confirm dialog | AC-18 |
| Send failed | A message fails to send | Message marked "Not sent" with Retry | AC-31 |
| Near length limit | Over 3,500 characters typed | Counter "n / 4,000"; Send disabled above 4,000 | AC-41 |
| Typing | Others typing | "Arjun is typing…" or "Several people are typing…" | AC-25 |
| Public, not joined | Member previews a public channel from Browse | Messages visible; composer replaced by "Join channel" | AC-06 |
| **Non-member, private** | Opened by link without membership | Name and lock only, **no messages**; composer disabled: "You're not a member of #[channel]"; "Request to join" | AC-07, AC-14 (1) |
| **Request pending** | After "Request to join" | As above; button reads "Request pending" (disabled) | AC-32 |
| **Request declined** | Next visit after a decline | As non-member, with "Your request wasn't approved"; "Request to join" returns after 7 days | AC-33 |
| With reactions | A message has reactions | Chips under the text, oldest reaction first: emoji and count; yours is highlighted (accent border and tint, `aria-pressed`); a chip is a toggle. Hover or keyboard focus on a chip shows who reacted (up to 10 names, then "and n more") in a tooltip; the chip's accessible name carries the same ("👍 2: Priya, you") | AC-46 |
| Reacting | Member hovers or focuses a message | "Add reaction" in the hover actions opens a 12-emoji picker (a small popover: arrows or Tab, Enter picks, Esc closes). A non-member (preview) sees chips but no picker and chips don't toggle | AC-46 |
| Formatted | A message uses the formatting subset | Bold, italic, strike, inline code (`code` type, `ink-muted` tint), fenced code blocks (scroll sideways, never wrap), quotes (left rule), bulleted and numbered lists, links in `link` colour that open in a new tab; anything else shows as typed | AC-47 |
| Draft restored | Opened with unsent text kept | The composer holds the text (and the mentions picked); Send is enabled | AC-62 |
| Shortcuts | `?` outside a text field | A dialog lists every shortcut (Modal default); Esc closes it | AC-63 |
| Quick switcher | Ctrl/⌘+K | A dialog (Modal default, native `dialog`) titled "Quick switcher" with one combobox field "Go to a channel, conversation or person" and a listbox below it, grouped **Channels** (the ones the person is in, then public ones they could join, marked "Not joined"), **Direct messages**, **People** (people they may message, AC-44; only once something is typed) and **Search** ("Search messages for “…”", last, once something is typed). Opened empty it lists the person's own channels and conversations. Typing filters: a name that starts with the text first, then a word that starts with it, then contains it; at most 6 channels, 3 conversations and 3 people (8 channels and 4 conversations with nothing typed). ↑/↓ move (wrapping; Home and End stay with the text field), Enter opens the highlighted entry, Esc closes and returns focus. A person opens their one-to-one (or starts it, as "Message" does); "Search" opens SCR-08. Screen readers: WAI-ARIA combobox with listbox (`aria-activedescendant`, `aria-selected`, groups labelled), and a polite status "n results" or "No matches". Below `tablet` it's a full-width sheet | AC-50, AC-63 |
| Quick switcher: nothing found | Text matches no channel, conversation or person | "No matches" in the status line; the "Search messages for “…”" option stays | AC-50 |
| Quick switcher: can't message | A person is picked and `POST /dms` answers 404 | Inline "You can't message that person." under the field; the switcher stays open | AC-44 |
| Mute | A member of the channel (any role) or participant of the conversation | A "Mute" button with a bell icon in the header, before the profile avatar; `aria-pressed`; when muted it reads "Unmute" with a bell-off icon. Not shown to someone who isn't a member. A failed change shows the inline error "Couldn't change mute. Try again." (Slice 11, Q-S11-11, Q-S11-12) | AC-53 |
| Pinned | A message is pinned (Slice 13, AC-60) | A small pin icon (lucide `Pin`) with the hidden text "Pinned" before the time on the row | AC-60 |
| Pin and save actions | Hover or focus on a message | From Slice 16 Save is on the action bar and Pin in its More actions menu (AC-80); before that, two more hover actions: "Pin message" / "Unpin message" (`aria-pressed`, members and participants only, top-level messages only) and "Save message" / "Remove from saved" (`aria-pressed`, anyone who can read it, replies too; lucide `Bookmark`). From Slice 20 each change is a toast with **Undo** ("Message pinned", "Message unpinned", "Saved", "Removed from saved"), and failures are error toasts (before: an inline `role="alert"` in the header): "Couldn't change the pin. Try again.", "This conversation has 100 pinned messages. Unpin one first." (409), "Couldn't change saved. Try again.", "You can save up to 500 messages. Remove one first." (409). The header star works the same way ("Starred" / "Unstarred" with Undo; "Couldn't change the star. Try again.") and "Mark unread" says "Marked unread" | AC-60, AC-61, AC-84, AC-88, AC-100 |
| Pins | The header's "Pins n" button (lucide `Pin`; "Pins" is visible from `tablet`, the count in a `badge-bg` badge; its accessible name comes from its content: "Pins", or "Pins 3 pinned messages") | A modal `dialog` "Pinned messages" (full-screen sheet below `tablet`): newest pin first; each entry shows the author's name, the time, the text as plain text (at most four lines; "Sent a file" for a files-only message) and a "Go to message" link (`?at=`) that closes the dialog; members also get "Unpin" (secondary, small). Empty: "Nothing is pinned yet. Use the pin on a message." Updates live (`pin.changed`); a deleted message leaves the list. Shown to anyone who can read the conversation (previewers see it, without "Unpin"); with no pins only members see the button | AC-60 |
| System line | The topic was set, changed or cleared (Slice 13, AC-64) | A centred, muted row of text between messages (`small`, `ink-muted`, no avatar, no hover actions, no thread): "Priya set the topic to “Budgets and invoices”" or "Priya cleared the topic", with the time. It has no actions; the name in it opens the profile card. Screen readers get it as a list item with the same sentence. It isn't counted as unread, can't be edited, deleted, reacted to, pinned or saved, and the header's topic changes at the same moment for everyone in the channel | AC-64 |
| Status and profile card | A name or avatar on a row | The author's name is a button that opens the profile card (SCR-17); the status emoji sits after the name (accessible name "Status: text") | AC-58, AC-59 |
| Attaching | "Attach files" is pressed, files are dropped on the composer, or files are pasted into the text area (AC-55) | The picker opens (`multiple`); while dragging, the composer shows a dashed `accent` outline and "Drop files to attach". Each file joins a list above the text area (`ul`, "Files to send"): an image shows a 40 px thumbnail from the local file, others a file icon; the name (truncated, full name in `title`), the size ("2.4 MB"), a progress bar (`role="progressbar"`, name "Uploading name", 0 to 100) while uploading, and a "Remove name" icon button. Up to three upload at once. Send is disabled with the reason "Waiting for uploads…" (`aria-live="polite"`) until none is uploading; it is enabled with text, with at least one ready file, or both | AC-55 |
| Attachment refused | A file is over 25 MB, more than 10 are chosen, or the server refuses a file | An inline error under the list (`role="alert"`, `text-danger`): "report.pdf is larger than 25 MB.", "You can attach up to 10 files." (the first ones that fit are kept), "Couldn't upload name" with Retry and Remove, "name isn't a valid image." for a type mismatch. A too-large file is never uploaded | AC-55 |
| With files | A message has attachments | Under the text (or alone, for a files-only message): images as previews in a row (each a button "Open name", the image fitted in at most 320 by 240 px, `alt` = the name); other files as cards (`ul` "Files"): file icon, name, size, and a "Download name" link. A deleted message shows none | AC-56 |
| Image viewer | A preview is activated | A modal `dialog` titled with the file name: the image fitted to the window, "Download" and "Close" buttons; Esc or "Close" closes it and focus returns to the preview. If the image can't load: "Can't load this file." | AC-56 |
| File unavailable | A link was cut off (the person lost access, or the message was deleted) | A preview that fails to load becomes a card reading "Can't load this file."; the viewer shows the same line. A download link followed after access is cut off answers 404 (the browser shows the error; no special state) | AC-57 |
| Search target | A result link opens the channel page with `?at=<messageId>` (a reply also `&thread=<parentId>&reply=<replyId>`) | The page opens on the 50 top-level messages around that message instead of the latest, scrolled so the message is mid-screen and highlighted (`mention-me-bg` plus a 2 px focus-colour outline, kept for the visit, `data-search-target`); older messages load on scrolling up and newer ones on scrolling down, as always (AC-19, AC-27). For a reply the thread panel opens and the reply is highlighted. If the message is gone the page opens at the latest messages | AC-49 |
| Formatting toolbar (Slice 19) | Always, above the text area (channel, conversation and thread composers) | A `toolbar` "Formatting" of small icon buttons (lucide `Bold`, `Italic`, `Strikethrough`, `Code`, `List`, `ListOrdered`, `TextQuote`, `SquareCode`), each with its name ("Bold", …, "Code block") as the accessible name and a tooltip with its shortcut. One Tab stop: ←/→, Home and End move inside it (roving `tabindex`). A button wraps the selection in `*` `_` `~` `` ` `` or prefixes each selected line with `- `, `1. ` (counting), `> `, or puts it between ``` fences; pressing it again on the same selection takes the markup off. Clicking keeps the text area's selection. Ctrl/⌘+B, Ctrl/⌘+I and Ctrl/⌘+Shift+X in the text area do the first three; they're listed under `?` | AC-91, AC-47, AC-63 |
| Emoji suggestions (Slice 19) | `:` plus at least two letters at the start of a word (`:ta`) | A list above the composer like the MentionMenu: up to 8 rows "🎉 :tada:" (the emoji is hidden from screen readers; its name is read), the text area keeps focus (`aria-activedescendant`), ↑/↓ move, Enter or Tab inserts the character in place of `:ta`, Esc closes. A polite status says "8 emoji suggestions". Nothing shows for "10:30" or a link | AC-92 |
| Emoji picker (Slice 19) | "Insert emoji" (lucide `Smile`) after the toolbar | A popover `dialog` "Emoji" with a "Search emoji" combobox (focused) and a grid listbox of up to 64 emoji (8 columns): ←/→ one, ↑/↓ a row, Enter inserts at the text area's selection and closes, Esc closes and returns focus to the button. Each option's name is "party popper, :tada:". Empty search shows the first 64 (smileys); no match: "No emoji found". The list is a separate download, loaded the first time it's needed ("Loading emoji"; "Couldn't load emoji. Try again.") | AC-92 |
| Schedule menu (Slice 19) | The chevron button joined to Send ("Schedule message"; disabled with the reason as its description when there's no text, the text is too long, or files are attached: "Files can't be scheduled. Send them now, or remove them to schedule the text.") | A menu button (Enter, Space or ↓ opens it on the first item; ↑/↓, Home, End; Esc closes) headed "Schedule message · Asia/Kolkata": "In 30 minutes", "Tomorrow at 9:00", "Next Monday at 9:00", each with its time ("Thu 3 Dec, 9:00 AM"), and "Custom time…", which shows Date and Time fields (in the person's zone, defaulting to the next hour), Back and **Schedule**. Picking one stores it, clears the composer (and its draft) and shows "Scheduled for Thu 3 Dec, 9:00 AM. See scheduled messages" (a link to SCR-21) as a status line. Refused: the menu stays open with the reason ("You can't post here.", "You can have up to 100 scheduled messages. Send or delete one first.", "Choose a time in the future, within 120 days.") | AC-93, AC-59 |
| Remind me (Slice 19) | A message the person can read (any role, a previewer of a public channel too) | "Remind me about this" (lucide `AlarmClock`) in the message's More menu (AC-80), after Follow thread. It opens a modal `dialog` "Remind me about this message" with "Times are in [zone]": "In 20 minutes", "In 1 hour", "In 3 hours", "Tomorrow at 9:00", "Next week" (each with its time) and "Custom time…" (Date and Time fields, Back and **Set reminder**), and Cancel. Esc or Cancel closes it and focus goes back to More. Done: the dialog closes and a toast says "Reminder set for Thu 3 Dec, 9:00 AM" with **Undo** (Slice 20, AC-100; before: a hidden status "I'll remind you …"). Scheduling a message also shows "Message scheduled for …" with **Undo**, which deletes it and puts the text back in the composer Refused: "You can't set a reminder on this message.", "You can have up to 100 reminders. Cancel one first." | AC-94, AC-80 |
| Request failed | "Request to join" refused or offline | Button stays; inline error under the reason: "Too many requests. Try again shortly." (429) or "Couldn't send your request. Try again." | NEW |
| Grouped messages | Same author, within 5 minutes of the previous message, same day, nothing between (Slice 16) | Only the first shows avatar, name, status and time; each later one keeps the avatar's width as a gutter where its time (`caption`, `ink-muted`) shows on hover or focus; screen readers hear "Name, " before its text. A system line, a date divider, the "New messages" line, a failed message or a deleted placeholder starts a new group. Spacing: Comfortable `space-300` between groups and `space-050` inside one; Compact `space-100` and none (CSS, so the first paint is right) | AC-78, AC-68 |
| Date divider | Before the first message of each day in the reader's zone (the profile's, else the browser's) | A thin `ink-muted` rule with the day in a pill: "Today", "Yesterday", the weekday for 2 to 6 days ago, otherwise "Monday, 30 November", with the year when it isn't this year. The divider of the day at the top of the list stays pinned to the top while scrolling (`position: sticky`); "Today" becomes "Yesterday" at midnight without a reload. Message times use the same zone | AC-79, AC-59 |
| Action bar | Hover or keyboard focus on a message (`tablet` and up) | A small bordered bar (`surface`, `shadow-hover`) at the message's top right, group "Message actions": **Add reaction** (as before), **Reply in thread**, **Save message** / **Remove from saved** and **More actions** (lucide `MoreHorizontal`). Only what the person may do is shown: previewers see Save and More (Copy link) only. Each control is a button in the tab order | AC-80 |
| More actions menu | "More actions" is pressed (Enter, Space, click or ↓) | A WAI-ARIA menu: **Mark unread** (members and participants, top-level messages; Slice 18, AC-88), **Follow thread** / **Unfollow thread** (a message with replies, or one already followed; Slice 18, AC-90), **Pin message** / **Unpin message** (members and participants, top-level only), **Copy link**, and for the author **Edit message** and **Delete message** (`danger`). ↑/↓ wrap, Home and End jump, Enter runs, Esc and Tab close; focus returns to the button except after Edit (the editor) and Delete (its dialog). Items come from one list (`MESSAGE_MENU_ITEMS`), so Slices 18 and 19 add Mark unread, Follow thread and Remind me there | AC-80, AC-60 |
| Copy link | "Copy link" in the menu | The AC-49 link (`/w/:ws/c/:id?at=<message>`, a reply `?at=<parent>&thread=<parent>&reply=<id>`) is copied; from Slice 20 a "Link copied" toast says so (before: a status on the bar for 2 s), or an error toast "Couldn't copy the link." The link opens the message highlighted for anyone who can read it, and "Not found" for anyone else | AC-80, AC-49, AC-100 |
| Reply summary (Slice 20) | A top-level message has replies (also under "This message was deleted.") | One button under the message: up to 3 small avatars of the most recent different repliers (newest first, decorative), "**n replies**" in `link` colour and "Last reply 5 minutes ago" in `ink-muted` ("just now", "n minutes ago", "n hours ago" the same day, "yesterday", then "1 Dec", with the year when it isn't this year; the reader's zone). Its name is its text. It updates with each reply (the parent is re-read on `message.updated`) and the time moves on each minute | AC-95, AC-20, AC-36 |
| Big emoji (Slice 20) | The text is only 1 to 3 standard (RGI) emoji, spaces allowed | The emoji in the `emoji-big` type (32/40); "(edited)" stays small. Nothing else changes for screen readers. Text, a mention, markup or a 4th emoji keeps the normal size | AC-96 |
| Jump to recent (Slice 20) | The reader is more than one screen above the newest message, or newer pages are still to load | A pill button centred at the bottom of the list (`accent`, lucide `ArrowDown`): "Jump to recent", or "3 new messages" once others posted after it appeared. Enter or click loads up to the newest (if needed) and scrolls there; focus goes to the list. A reader scrolled up keeps their place when a message arrives (their own message still scrolls into view) | AC-97 |
| New messages bar (Slice 20) | The visit started with unreads and the "New messages" line (AC-27) has scrolled out of view above | A bar over the top of the list (`accent`): "12 new messages since 10:42" ("25+" while newer pages are to load; the time of the first unread in the reader's zone), **Jump** (scrolls to the line) and **Mark as read** (as Esc, AC-63; the bar goes; a failure is an error toast). Mark unread (AC-88) moves the line and brings the bar back. Both controls are buttons in the tab order, and one polite `role="status"` repeats what they say when they appear or change | AC-97, AC-27, AC-88 |
| Conversation intro (Slice 20) | The first message of the channel is loaded (no older page) | Above the first message: a `#` or lock tile, "This is the very beginning of #name" (`title-lg` text, not a heading, so the conversation keeps one heading with its name; for a private channel it starts with hidden "Private channel."), the topic, "Created by Priya on 28 November 2026" (the channel row and the creator's name read under RLS; left out if unreadable), and **Add people** (admins; members of a private channel) and **Edit topic** (channel members who aren't guests), which open SCR-06 on Members and on Settings | AC-98, AC-08, AC-11, AC-64 |
| Hover card (Slice 20) | A name or avatar on a row (and in the members list and a one-to-one's header) is hovered for 0.5 s, or the name gets keyboard focus | See SCR-17 "Hover card" | AC-99 |
| Code block (Slice 20) | A fenced block | A tinted block with a header: the language ("TypeScript", "Plain text" with no label, or the label as typed for any other) and **Copy** (name "Copy code (TypeScript)"; a "Code copied" toast). For the 15 languages (JavaScript, TypeScript, JSX, TSX, JSON, Python, SQL, Shell, HTML, CSS, Go, Java, Ruby, YAML, Markdown, Diff) the text is coloured with the `code-*` tokens once the highlighter has loaded (the first block in a language loads it); until then and otherwise, plain monospace. Markup inside is always text | AC-102, AC-47, AC-100 |
| Action bar, narrow | Below `tablet` | The bar is always shown under the message with Add reaction and More actions; Reply in thread and Save move into the menu (Q-S16-3) | AC-80 |

**Request states in detail** (Slice 7, decided on the owner's behalf on 2026-11-28; `docs/plans/slice-7.md` D-1, D-2). All three are the Composer's *disabled-with-reason* variant (handoff §2): one bordered box (`border-ink-muted`, `radius-md`, `space-300` padding) in the composer's place, with the reason (`body-strong`, `ink`), an optional detail line (`small`, `ink-muted`) and at most one button on the right (it wraps below the text at narrow widths). No new components.

| State | Reason | Detail | Action |
|---|---|---|---|
| Non-member, private (workspace member) | "You're not a member of #[channel]" | — | **Request to join** · Button primary md; while sending: loading spinner, disabled |
| Request pending | "You're not a member of #[channel]" | "A channel member needs to approve your request." | **Request pending** · Button secondary md, disabled |
| Request declined | "You're not a member of #[channel]" | "Your request wasn't approved. You can ask again on [date]." The date is the decline + 7 days, in the viewer's locale ("5 December 2026") | none |
| Admin, not joined | "You're not a member of #[channel]" | "Joining is logged." | **Join channel** · Button primary md |

- After a decision the page follows `join_request.decided` without a reload: approved → "Membership granted"; declined → "Request declined". An expired request (14 days, AC-34) shows "Request to join" again.
- Guests never see these states: a private channel they aren't in is "Not found" (AC-37).
| **Admin, not joined** | Admin opens a private channel they're not in | Composer disabled; "Join channel" (joining is logged) | AC-14 (6) |
| **Membership granted** | Added while the channel is open | Messages load and the composer enables, without a reload | AC-14 (5) |
| Not found | Channel deleted, link invalid, or a guest opens a channel they aren't in | "This channel doesn't exist or you can't see it" with "Go to workspace home" | AC-37 |

**Role variants**

| Role | Differences |
|---|---|
| Member | As above |
| Admin | "Join channel" instead of "Request to join" on private channels |
| Guest (invited) | Same as member inside invited channels; guests can post (AC-14 (4)) |
| Guest (not invited) | Not found state, public or private (AC-37); never sees a preview |

- **ACs covered:** AC-06, AC-07, AC-11, AC-12, AC-13, AC-14 (1, 4, 5, 6), AC-15, AC-16, AC-17, AC-18, AC-19, AC-22, AC-24, AC-25, AC-27, AC-31, AC-32, AC-33, AC-36, AC-37, AC-41, AC-46, AC-47, AC-55, AC-56, AC-57, AC-58, AC-59, AC-60, AC-61, AC-62, AC-63, AC-64, AC-78, AC-79, AC-80, AC-81, AC-95, AC-96, AC-97, AC-98, AC-99, AC-100, AC-101, AC-102
- **Components:** channel-header, message-row, message-action-bar, menu, composer, avatar, typing-indicator, divider, date-divider, button, modal, empty-state, toast
- **Responsive:** narrow → the header keeps one row (name, members, pins, mute; the topic is hidden; the avatar is in the SCR-22 app bar); composer fixed at the bottom above the on-screen keyboard and the home indicator, 16 px text on touch screens, Enter makes a new line on touch screens, the formatting toolbar folded behind "Aa" (AC-106). No permanent action bar: each message has one "More actions" button (44 px hit area), and a 500 ms press on the message opens the same bottom action sheet: 6 quick reactions, the emoji picker, then the allowed More menu items (AC-105). Dialogs and pickers open as sheets (AC-107); every tapped control is at least 44 px (AC-108).

### SCR-05 · Thread panel

- **Purpose:** A side discussion on one message.
- **Entry points:** "Reply in thread" on a message · reply count on a parent · E-06 mention in a thread
- **Key elements:** header "Thread · #[channel]" with close · parent message · replies · composer with @mention

| State | When | What the user sees | AC |
|---|---|---|---|
| Default | Thread has replies | Parent, then replies oldest to newest | AC-20 |
| Empty | No replies yet | Parent, then "No replies yet" | NEW |
| Loading | Replies being fetched | Skeleton replies (avatar square and line bar, three rows; `role="status"` "Loading replies"; they pulse only without reduced motion) | AC-101 |
| Opening and closing (Slice 20) | The panel opens or closes | It slides in from the right and fades (`duration-base`, 180 ms) and slides out the same way before it goes; with reduced motion it appears and goes at once | AC-101 |
| Parent and replies (Slice 20) | As SCR-04 | Big emoji, highlighted code blocks with Copy, and the hover card on names and avatars, as in SCR-04; the parent has no reply summary here (the "n replies" line stands in) | AC-96, AC-99, AC-102 |
| Error | Replies fail to load | "Couldn't load replies" with Retry | NEW |
| Parent deleted | Parent removed after replies | "The original message was deleted"; replies stay | AC-36 |
| Non-member | User can't post in the channel | Composer disabled with the same reason as SCR-04 | AC-14 (1), AC-21 |
| Mention target | Opened from a mention | Mentioned reply highlighted | AC-22 |
| Files | As SCR-04: the thread composer attaches files (picker, drop, paste) and replies show them | The same list, errors and previews | AC-55, AC-56 |
| Reactions, formatting, draft | As SCR-04 | The parent and replies show reactions and formatting as in SCR-04; the thread composer keeps its own draft (per thread); ↑ in the empty composer edits your newest reply | AC-46, AC-47, AC-62, AC-63 |
| Grouped replies and dividers | As SCR-04 (Slice 16) | Replies group and get date dividers by the same rules; the parent stands alone above the "n replies" line | AC-78, AC-79 |
| Action bar | As SCR-04 (Slice 16) | The same bar and menu on the parent and the replies, without Reply in thread; Pin applies to the parent only; Copy link on a reply copies its thread link | AC-80 |

- **ACs covered:** AC-14 (1), AC-20, AC-21, AC-22, AC-23, AC-36, AC-46, AC-47, AC-55, AC-56, AC-62, AC-63, AC-78, AC-79, AC-80, AC-96, AC-99, AC-101, AC-102
- **Components:** thread-panel, message-row, composer, avatar, empty-state
- **Responsive:** desktop → beside the channel; tablet → overlay over the channel; narrow → full screen with a back button (no swipe back, MR-3); its composer and messages follow SCR-04's narrow rules (AC-105, AC-106).

### SCR-06 · Channel members + settings

- **Purpose:** See who's in a channel, add people, approve requests, change the topic, leave.
- **Entry points:** member count in the channel header
- **Key elements:**
  - **Tabs:** Members · Settings
  - **Members:** list with avatar, name, presence, "Guest" label · "Add people" (search members) · join requests (private channels)
  - **Settings:** topic · privacy (read-only) · "Invite link" (admins, Slice 15) · "Leave channel"

| State | When | What the user sees | AC |
|---|---|---|---|
| Default | Opened | Member list with presence | AC-11, AC-24 |
| Loading | Opening | Skeleton list | NEW |
| Add people | Clicked "Add people" | Search field; results exclude existing members (shown as "In channel") | AC-08 |
| Join requests | Private channel with pending requests | "Requests (n)" section at the top of Members with requester, time and Approve / Decline; the count also shows on the header's member button; updates live; requests expire after 14 days | AC-33, AC-34 |
| Request decided | Clicked Approve or Decline | The row leaves the list; toast "Approved [name]" / "Declined [name]"; an approved requester appears in the member list and the header count follows | AC-33 |
| Request gone | The request expired, or someone else decided it first | Toast "This request has expired." (410) or "This request was already handled." (404); the list re-reads | AC-33, AC-34 |
| Topic saved | A non-guest member saves a changed topic (AC-64, Slice 13) | "Topic saved"; the header topic and a system line in the channel ("Priya set the topic to “…”" or "Priya cleared the topic") follow for everyone in it without a reload. Saving the same text posts no line. A guest sees the topic read-only; a direct message has no topic | AC-11, AC-64 |
| Invite links | An admin opens Settings in a channel (not a direct message) | "Invite link" section: a create form and the active links (see below) | AC-73, AC-74 |
| Link created | Clicked "Create link" | The full link in a read-only field with **Copy**, and "Copy this link now. It won't be shown again."; the new link heads the list | AC-73 |
| Link revoked | Confirmed "Revoke" | The row leaves the list; toast "Link revoked" | AC-74 |
| Leave confirm | Clicked "Leave channel" | Dialog; private channels warn "You'll need to be added again to return" | AC-10 |
| Error | Action fails | Toast with the reason; list unchanged | NEW |
| Opened from the intro (Slice 20) | "Add people" or "Edit topic" in the conversation intro (SCR-04) | Opens on Members or on Settings; the same rules decide who sees them | AC-98 |

**Requests section in detail** (Slice 7, decided on the owner's behalf on 2026-11-28; `docs/plans/slice-7.md` D-1, Q-S7-1, Q-S7-16, Q-S7-17). Built from existing components and tokens only.

- **Where:** the top of the Members tab, above "Add people" and the member list; shown only to non-guest members of a private channel, and only while there is at least one pending request. Requests past their 14-day expiry are never listed or counted (AC-34).
- **Heading:** "Requests (n)" (`body-strong`), a list labelled "Join requests" below it, then a divider (`border-ink-muted`) before the rest of the tab.
- **Row:** the same row as the member list (Avatar md, `space-200` gap): name (`body`, truncates), below it the request time (`small`, `ink-muted`, "Requested 28 Nov, 14:05" in the viewer's locale), then **Approve** (Button primary, sm 30 px) and **Decline** (Button secondary, sm 30 px) on the right. Accessible names "Approve [name]" and "Decline [name]". Oldest request first. While a decision is sending, both buttons of that row are disabled and the pressed one shows the spinner.
- **Header count:** the channel header's member button reads "n members" followed by a count Badge (the sidebar's unread badge: `badge-bg` fill, `on-accent` text, `radius-pill`; "99+" above 99) when there are pending requests; its accessible name is "n members, m join requests". Same visibility rule as the section.
- **Live:** a new request (`join_request.created` on the channel's topic) updates the count and, with SCR-06 open, the list, without a reload. Decisions by other members aren't pushed to approvers (ADR-0010): opening SCR-06 re-reads the list and the count.
- **Narrow:** in the full-screen sheet the row keeps both buttons; the name truncates first.

**Invite link section in detail** (Slice 15, decided on the owner's behalf on 2026-12-02; `docs/decisions.md` §7, ADR-0022). Built from existing components and tokens only.

- **Where:** the Settings tab, below privacy and above "Leave channel"; admins only, in channels (never direct messages).
- **Heading:** "Invite link" (`body-strong`). Under it, `small` `ink-muted` text: "Anyone with the link can join this channel. People new to the workspace get an invitation email first."
- **Form:**
  - "New people join as": Guest (default) / Member.
  - "Expires after": 1 day / 7 days (default) / 30 days.
  - "Limit uses (optional)": a number from 1 to 500.
  - **Create link**: Button primary, with a spinner while sending.
  - Validation errors show inline under the field.
- **Created:** the link appears in a read-only Input with **Copy** (Button secondary; "Copied" for 2 seconds, announced through a polite live region), and the note above in `small`. The field stays until the dialog closes, then the link can't be shown again.
- **Active links:** a list labelled "Active invite links", newest first. Each row reads "Guest · 3 of 10 uses · Expires 9 Dec · Created by Arjun", or "Member · 4 uses · …" when there's no limit. **Revoke** (Button secondary, sm) opens a confirm: "Revoke this link? People who haven't used it yet won't be able to join, and invitation emails sent through it stop working." The empty state reads "No active links."
- **Narrow:** in the full-screen sheet the form fields stack; rows wrap below the text, with Revoke on its own line.

**Role variants**

| Role | Differences |
|---|---|
| Member (any channel with others) | Each person's name and avatar open the profile card (SCR-17, Slice 13), whose "Message" button starts or opens the one-to-one (SCR-09, AC-42); the status emoji shows after the name. The Slice 9 "Message" button on the row is replaced by the card. Direct messages have no SCR-06: they use SCR-09's participants dialog |
| Member, private channel | "Add people" shown; join requests shown, and any member can approve or decline (AC-33) |
| Member, public channel | No "Add people" (anyone can join); no join requests |
| Admin | "Invite link" section in Settings (Slice 15); "Add people" on any channel; join requests in private channels they're a member of, as any member |
| Guest | Read-only member list and "Leave channel" only; no join requests and no count (PRD §2.2) |

- **ACs covered:** AC-08, AC-10, AC-11, AC-24, AC-33, AC-34, AC-73, AC-74, AC-98 (opened from the intro), AC-99 (names)
- **Components:** modal, tabs, avatar, input, button, toast
- **Responsive:** narrow → full-screen sheet.

### SCR-07 · Create channel

- **Purpose:** Create a public or private channel.
- **Entry points:** "+" next to Channels; "Create a channel" in empty states
- **Key elements:** name · topic (optional) · Public / Private choice with one-line explanations · "Create"

| State | When | What the user sees | AC |
|---|---|---|---|
| Default | Opened | Empty form; Public selected; "Create" disabled until named | AC-05 |
| Submitting | After "Create" | Button spinner | AC-05 |
| Error: name taken | Name already used (any case) | Inline "A channel with this name exists" | AC-35 |
| Error: invalid name | Name breaks the rules | Inline "Use lowercase letters, numbers, hyphens and underscores (up to 80)" | AC-35 |
| Error: network | Request fails | Inline error; values kept | NEW |

- **ACs covered:** AC-05, AC-11, AC-35
- **Components:** modal, input, radio-group, button, inline-error
- **Responsive:** narrow → full-screen sheet.

### SCR-08 · Search

- **Purpose:** Find a past message or thread reply by its words, and open it (US-20). Slice 10; specified from existing components and tokens only (decided on the owner's behalf, 2026-11-29; `docs/plans/slice-10.md` Q-S10-5 to Q-S10-11, Q-S10-14, Q-S10-18; ADR-0018).
- **Entry points:** the sidebar's "Search" link (SCR-02) · "Search messages for …" in the quick switcher (SCR-04) · the URL `/w/:ws/search?q=…`
- **Key elements:**
  - **Search field** in a `role="search"` form: label "Search messages" (visible), placeholder `Search words, "a phrase", in:#channel, from:@person`, a "Search" button (primary). Submitting writes `?q=` to the URL (so Back works and a result list can be shared) and moves focus to the results heading.
  - **Filters hint** under the field (`small`, `ink-muted`): "Narrow with in:#channel and from:@person. Use quotes for an exact phrase."
  - **Results heading** (`title`): "n results" is not known in advance, so it reads "Results for “…”" with the count of loaded results in a polite live region ("20 results loaded").
  - **Result list** (`ol`, one `li` per message, each one a link to the message): channel (`#name` with a lock when private, or the people's names for a direct message, with a people icon) · "Not joined" label for a public channel the person hasn't joined · author (avatar sm, name) · time (`small`, `ink-muted`) · a snippet of about 160 characters of the text with the matched words in `mark` (`mention-me-bg` background, `ink` text; not colour alone: the match is also bold) · "Reply in thread" label for a thread reply. A deleted message is never listed.
  - **"Show more"** (secondary button) when there is another page; while loading it shows the spinner and is disabled.
- **Highlight rules:** whole words and phrase words match exactly (case-insensitive), the word being typed matches by prefix. Marks are React elements built from text: message text is never HTML (security rule 7).

| State | When | What the user sees | AC |
|---|---|---|---|
| Start | `/search` with no `q` | The field focused; the hint; "Search finds messages in channels and conversations you can read." | AC-48 |
| Add a word | `q` has filters only (`in:#general`) or nothing searchable | "Add a word to search for." under the field; no results region | AC-48 |
| Loading | A search is being read (server render shows the results, so this is the "Show more" and Retry case) | Spinner on the button; the list stays | AC-48 |
| Results | Matches found | The list, newest first; "Show more" if there is another page | AC-48 |
| No results | Nothing matches (including everything the person can't read) | "No messages match “…”." and a tip: "Check the spelling, use fewer words, or search another channel." Never says whether a private channel exists | AC-48, AC-07, AC-45 |
| Error | The read failed | "Couldn't search. Try again." with Retry | NEW |
| Channel unknown | `in:#name` names no channel the person can read | Same as No results (no hint that the channel exists) | AC-07 |
| Person unknown | `from:@name` matches nobody the person can see | Same as No results | AC-09 |
| Opening a result | A result link is followed | The channel or conversation page at that message (SCR-04 "Search target") | AC-49 |

**Role variants:** members and admins search the channels they're in, public channels (marked "Not joined") and their conversations; an admin gets no more than a member; a guest searches only their invited channels and their own conversations, and `from:@` finds only people they share a channel with.

- **ACs covered:** AC-48, AC-49 (opening), AC-07, AC-21, AC-45 (what never appears)
- **Components:** input, button, avatar, channel-list-item (icons), empty-state, inline-error
- **Responsive:** one column at all widths; the field and button stack below `tablet`; result rows wrap the snippet; the Search button is in the SCR-22 app bar.
- **Not live:** the list is a snapshot of when it was read; a message posted or deleted later changes it on the next search.

### SCR-09 · Direct messages

- **Purpose:** Talk privately with one person or a small group (2 to 8 people in all). Slice 9; specified from existing components and tokens only (decided on the owner's behalf, 2026-11-28; `docs/plans/slice-9.md` Q-S9-10 to Q-S9-16, ADR-0017).
- **Entry points:** the sidebar's "Direct messages" section (SCR-02) · the "New message" button beside its heading · "Message" on a row of the members list (SCR-06; stands in for a profile card until Slice 13) · Ctrl/⌘+K · a shared link (`/w/:ws/c/:id`, the same page as SCR-04)
- **Key elements:**
  - **Header:** a person icon (one-to-one) or people icon (group) · up to 3 overlapping avatars of the other participants (a one-to-one's with presence; from `tablet` up; Slice 16, AC-81) · the other participants' names (`title`, truncates; "Guest" label after a guest's name) · for a group a "n people" button that opens the participants dialog. No topic, no lock, no member count for a one-to-one. One row, as SCR-04.
  - **Message list, composer, typing indicator, thread panel:** exactly SCR-04 and SCR-05, with the conversation's names where a channel shows `#name`: list "Messages in Priya", composer "Message Priya", thread "Thread · Priya". Mentions offer only the participants. Reactions, formatting, drafts, shortcuts and files (AC-55 to AC-57; a DM's files read for its participants alone) as in SCR-04.
  - **"New message" dialog** (Modal default, native `dialog`): title "New message"; a search field "To" (combobox over `dm_candidates`: only people the caller may message) with the matches below it as a listbox; chosen people appear as chips (Chip with remove button) above the field, up to 7; helper text "Choose one person, or up to 7 for a group conversation."; primary button "Message" (one person) or "Start group" (2 to 7), disabled with none chosen; "Cancel". On success the dialog closes and the conversation opens (the existing one-to-one if there is one).
  - **Participants dialog** (Modal default): list of participants (Avatar md, name, "Guest" label) · "Add people" (groups only: the same search field and chips as New message, with the note "They'll see earlier messages.", and the count left "n of 8") · "Leave conversation" (groups only, Button destructive; confirm dialog "Leave this conversation? You won't see new messages. Others keep the conversation.").

| State | When | What the user sees | AC |
|---|---|---|---|
| Default | A participant opens a conversation | As SCR-04 default with the DM header | AC-42, AC-45 |
| Empty | No messages yet | "No messages yet. Start the conversation." (as SCR-04). Composer enabled | NEW |
| Existing | "Message" for someone they already have a one-to-one with | That conversation opens; no second one is made | AC-42 |
| New message: nobody found | The search matches nobody | "No one by that name" (people they may not message never appear) | AC-44 |
| New message: sending | "Message" or "Start group" clicked | Button shows the spinner and is disabled | NEW |
| New message: failed | 404 or network error | Inline error "Couldn't start the conversation. Try again." (404 reads "You can't message that person.") | AC-44 |
| Group at the limit | 8 people in a group | "Add people" disabled with the text "A conversation can have up to 8 people." (409 `limit_reached` shows the same) | AC-43 |
| Participants changed | Someone is added or leaves | The header names and the participants dialog update without a reload (`participants.changed`) | AC-43 |
| Left | The viewer leaves a group | The page returns to the workspace home; the conversation leaves the sidebar | AC-43 |
| Not found | A non-participant opens its link (members, admins and guests alike), or it was deleted | "This channel doesn't exist or you can't see it" with "Go to workspace home"; no name, no messages, no "Join" (admins get no override) | AC-45, AC-37 |
| Intro (Slice 20) | The first message is loaded | The participants' avatars and "This is the very beginning of your conversation with Priya" ("… with Priya and Vikram"; "… with yourself" in a conversation with yourself); no buttons | AC-98 |
| Header name (Slice 20) | A one-to-one | The other person's name in the `h1` is a button: hover card (AC-99) and profile card (SCR-17) | AC-99 |

**Role variants**

| Role | Differences |
|---|---|
| Member, admin | May message any member or admin, and a guest they share a channel with; in a group, the same for every pair that includes a guest |
| Guest | May message only people they share a channel with; the dialog lists only them; the sidebar section is shown |
| Admin who isn't a participant | Sees nothing of the conversation: not in the sidebar, not in Browse or search, "Not found" by link |

- **ACs covered:** AC-42, AC-43, AC-44, AC-45, AC-81, AC-98, AC-99 (and the AC-23, AC-26, AC-46, AC-47, AC-62, AC-63, AC-78, AC-79, AC-80, AC-95 to AC-97, AC-100 to AC-102 behaviour it shares with SCR-04)
- **Components:** modal, avatar, chip, input, button, channel-list-item, message-row, composer, empty-state
- **Responsive:** narrow → the dialogs are full-screen sheets; the header collapses to the names and the participants button.

### SCR-10 · Profile + presence

- **Purpose:** Set status and presence; sign out; open Settings (Slice 14: name and avatar are edited in SCR-15).
- **Entry points:** user avatar in the SCR-02 header
- **Key elements:** avatar · display name · status: online / away · **"Settings" link (Slice 14, to `/w/:id/settings`, with a gear icon, above "Sign out")** · "Sign out"

| State | When | What the user sees | AC |
|---|---|---|---|
| Default | Opened | Current details and status | AC-24 |
| Saving | After a change | Inline saving indicator | NEW |
| Error | Save fails | Inline error; previous values restored | NEW |

- **ACs covered:** AC-24, AC-58, AC-59
- **Components:** modal, avatar, input, segmented-control, button
- **Responsive:** narrow → full-screen sheet.

**Slice 11 additions (decided on the owner's behalf, 2026-11-29; `docs/plans/slice-11.md` Q-S11-9, Q-S11-13, Q-S11-15).** Below "Status" the dialog gets two groups:

- **Do not disturb** (`fieldset`, legend "Do not disturb"): four buttons "30 minutes", "1 hour", "Until tomorrow" (09:00 the next day in the browser's time zone), "Until I turn it off". While it is on, the group shows "Do not disturb is on until 3:30 PM" (or "…until you turn it off"), the chosen button is `aria-pressed`, and a "Turn off" button (secondary) ends it. Browser notifications stop; badges and counts don't. An error under the group reads "Couldn't change do not disturb. Try again."
- **Browser notifications** (a switch, `role="switch"`, label "Notify me about mentions and direct messages in this browser"): on needs the browser's permission, asked only when the switch is clicked; blocked shows "Notifications are blocked in your browser settings. Allow them for this site, then turn this on." and the switch off and disabled; unsupported browsers show "This browser can't show notifications." Helper text: "Only works while teamspace is open in a tab."

| State | When | What the user sees | AC |
|---|---|---|---|
| DND off | Default | The four buttons, none pressed | AC-54 |
| DND on | A button chosen | The pressed button, the end time, "Turn off"; the moon mark on the header avatar | AC-54 |
| DND saving | Request in flight | The buttons disabled | NEW |
| Notifications off, on, blocked, unsupported | See above | The switch states above | AC-52 |

The **do-not-disturb mark** is a small moon (lucide `Moon`) on the avatar, bottom-left, `bg-surface` disc with `ink-muted` icon, accessible name "Do not disturb"; it shows on every avatar of that person (message rows, thread replies, members, header) next to the presence dot, for anyone who can read their profile (AC-09).

**Slice 13 additions (decided on the owner's behalf, 2026-11-29; `docs/plans/slice-13.md` Q-S13-1, Q-S13-2, Q-S13-6, Q-S13-7).** Between the name and "Status" the dialog gets two groups, both built from the existing input and button styles:

- **Custom status** (`fieldset`, legend "Status message"): an emoji button (opens the same 12-emoji picker as reactions; shows the chosen emoji or "Add emoji"), a text field "What's your status?" (up to 100 characters, counter from 80), and a group "Clear after" of five buttons: "Don't clear", "30 minutes", "1 hour", "Today", "This week" (`aria-pressed`, default "Today"). "Save status" (primary) and, while one is set, "Clear status" (secondary). While one is set the group reads "Your status: 🌴 On holiday, clears at 5:00 PM" (or "…doesn't clear"). Error under the group: "Couldn't change your status. Try again."; saving disables the group.
- **About you** (`fieldset`, legend "About you"): "Title" (up to 80 characters) and "Time zone" (a text field with a list of the browser's IANA zones, `datalist`; required), "Save profile" (primary). The field starts with the browser's zone when none is saved (Q-S13-7). Errors: "Choose a time zone.", "That isn't a time zone we know, or the title is too long." or "Couldn't save your profile. Try again."

| State | When | What the user sees | AC |
|---|---|---|---|
| Status off | Default | Empty emoji and text, "Today" pressed, "Save status" disabled until an emoji is chosen | AC-58 |
| Status on | A status is set | The summary line and "Clear status"; the emoji appears after the name on rows, the members list and the profile card of every person who can read the profile | AC-58 |
| Status saving or failed | Request in flight, or refused | Group disabled; the inline error | AC-58 |
| Profile saved | "Save profile" succeeds | "Saved" in a polite status line; the card others open shows the new title and zone | AC-59 |

### SCR-11 · Activity and notifications

- **Purpose:** One place for what needs the person's attention: mentions of them, new direct messages, and replies in threads they started or replied in (US-22); and where they choose to be told in the browser (US-23). Slice 11; specified from existing components and tokens only (decided on the owner's behalf, 2026-11-29; `docs/plans/slice-11.md` Q-S11-1 to Q-S11-7, Q-S11-9; ADR-0019).
- **Entry points:** the sidebar's "Activity" link with its unread count (SCR-02) · a browser notification's click · the URL `/w/:ws/activity`
- **Key elements:**
  - **Header** (`title`, `h1`): "Activity", with a live count line "n unread" (polite status) and, on the right, the notification switch (as in SCR-10).
  - **Opt-in prompt** (banner at the top of every workspace page until answered, `role="region"` "Notifications"): "Get notified about mentions and direct messages. This works while teamspace is open in a tab; you won't be notified when it's closed." Buttons **Turn on** (primary) and **Not now** (secondary). Turn on asks the browser for permission; a refusal shows "Notifications are blocked in your browser settings." and removes the button. Not now hides it for this person in this browser.
  - **List** (`ol`, newest first, one `li` per item, each one link to the message, `data-activity-item`): an icon for the kind (at-sign for a mention, person or people for a conversation, reply arrow for a thread reply) · who and where ("Priya mentioned you in #general", "Priya in a direct message", "Priya replied in #general") · time (`small`, `ink-muted`) · a plain-text excerpt of up to 160 characters (`<@id>` shown as "@Name") · an **unread** mark: a filled dot with the hidden text "Unread" and the row's text in `body-strong`; read items are `body` with no dot. Sorted by time, not by read state.
  - **"Show more"** (secondary button) when there is another page; spinner and disabled while loading.
- **Opening an item** marks it read (the dot goes at once) and takes the person to the message: the channel or conversation with the message scrolled into view and highlighted (SCR-04 "Search target"), a reply in its thread (AC-49's jump).

| State | When | What the user sees | AC |
|---|---|---|---|
| Loading | The list is being read | Skeleton rows (3) with `aria-busy` | NEW |
| List | Items exist | The list; the sidebar count equals the unread dots (up to 99+) | AC-51 |
| Empty | No item in the last 30 days | "You're all caught up." and "Mentions, direct messages and thread replies show up here." | AC-51 |
| Error | The read failed | "Couldn't load activity. Try again." with Retry | NEW |
| Live | A new mention, message or reply arrives, or items are read in another tab | The list re-reads under RLS: a new item appears at the top with its dot, a read one loses it; no text arrives in the event | AC-51 |
| Item gone | A person is removed from a private channel, leaves it, or the message is deleted | Its items disappear on the next read (the count at once); opening an old link shows the usual Not found | AC-07, AC-21, AC-45 |
| Muted | An item from a muted channel or conversation | Listed, but not counted and not marked unread unless it is a mention (AC-53) | AC-53 |
| Notifications: prompt, on, blocked, unsupported | See SCR-10 and above | The banner or the switch states | AC-52 |

**Role variants:** the same for every role. A guest's list holds only mentions, replies and conversations in the channels and conversations they are in; an admin gets no more than a member (no private channel or conversation they aren't in).

- **ACs covered:** AC-51, AC-52 (prompt and switch), AC-53 (muted items), AC-07, AC-21, AC-45 (what never appears)
- **Components:** button, banner, avatar, empty-state, inline-error, channel-list-item (icons), switch
- **Responsive:** one column at all widths; rows wrap the excerpt; the switch moves under the heading below `tablet`. Below `tablet` (Slice 22, AC-114) Activity is a tab root: no app bar, the heading at the `display` size padded by the top safe area, and the tab bar below (SCR-22); the "Activity" entry is in the tablet drawer.

### SCR-12 · Invite people (admin)

- **Purpose:** Invite people by email as members or guests.
- **Entry points:** "Invite people" in the sidebar or empty states (admin only)
- **Key elements:** email field (multiple) · role: Member / Guest · channel picker (guests) · "Send invites" · pending invitations list with expiry and "Resend"

| State | When | What the user sees | AC |
|---|---|---|---|
| Default | Opened | Email field; Member selected | AC-28 |
| Guest selected | Role set to Guest | Channel picker appears; "Send invites" disabled until a channel is picked | AC-29 |
| Validation error | Invalid email or already a member | Inline message on that email | NEW |
| Sending | After "Send invites" | Button spinner | AC-28 |
| Sent | Invites sent | Confirmation toast; pending list updated with expiry dates | AC-28, AC-30 |
| Expired invite | An invitation passed 7 days | "Expired" label with "Resend" | AC-30 |

- **ACs covered:** AC-28, AC-29, AC-30
- **Components:** modal, input, chip, segmented-control, select, button, toast
- **Responsive:** narrow → full-screen sheet.

### SCR-13 · Browse channels

- **Purpose:** Find and join public channels.
- **Entry points:** "Browse channels" in the sidebar or empty states (members and admins)
- **Key elements:** filter field · list of public channels with name, topic, member count, "Joined" label or "Join" button

| State | When | What the user sees | AC |
|---|---|---|---|
| Default | Opened | Public channels, alphabetical | AC-06 |
| Loading | Fetching | Skeleton list | NEW |
| Empty | No public channels | "No public channels yet" with "Create a channel" | NEW |
| No results | Filter matches nothing | "No channels match '[text]'" | NEW |
| Error | Fetch fails | Error with Retry | NEW |

- **ACs covered:** AC-06, AC-07 (private channels never listed), AC-11
- **Components:** input, channel-list-item, button, empty-state
- **Responsive:** full width in the main area at all sizes.

### SCR-14 · Accept invitation

- **Purpose:** Turn an email invitation into an account in the workspace.
- **Entry points:** E-03 invitation link
- **Key elements:** workspace name · role ("You've been invited as a guest") · display name · password · "Join workspace"

| State | When | What the user sees | AC |
|---|---|---|---|
| Default | Valid invitation | Form with workspace name and role | AC-28 |
| Submitting | After "Join workspace" | Button spinner | AC-28 |
| Existing account | Email already has an account | "Sign in to accept" → SCR-01; no second account | AC-38 |
| Expired | Invitation older than 7 days | "This invitation has expired. Ask an admin to resend it." | AC-30 |
| Invalid | Link broken or already used | Error with link to sign in | NEW |

- **ACs covered:** AC-28, AC-30, AC-38
- **Components:** input, button, empty-state
- **Responsive:** single column at all widths.

---

### SCR-15 · Settings

- **Purpose:** One place for personal preferences and, for admins, the workspace and its people (US-28, US-29; R2-14).
- **Entry points:** "Settings" in SCR-10 (the profile menu); Ctrl/⌘+, from any workspace page (listed on `?`, AC-63); the URL `/w/:id/settings/<section>`.
- **Frame:** the workspace frame without the channel sidebar. Left, a section list (`nav`, "Settings sections", each a link; the open one has `aria-current="page"`): Profile, Notifications, Appearance, Account and, for admins only, Workspace and Members. Right, the open section (`main`, `h1` is the section name). **Narrow (below 768 px): the list and the section show one at a time**: `/settings` shows the list; a section shows a "Settings" back link above its `h1` and no list. From 768 px both show and `/settings` redirects to Profile (Q-S14-18).
- **A non-admin on `/settings/workspace` or `/settings/members`** gets the not-found page of SCR-04 (AC-37), status 404 (Q-S14-1).
- **Saving (AC-72, Q-S14-16).** No Save button. A text field saves on blur or Enter, a switch or choice on change. Each control has an indicator line (`role="status"`, polite) that says "Saving…" while a request runs, "Saved" for about two seconds, or an inline error (`role="alert"`, `text-danger`) and the field returns to the last saved value. Controls stay usable while another one saves.

| Section | Controls | States |
|---|---|---|
| **Profile** (AC-66) | Avatar (96 px) with "Upload" and, if set, "Remove"; choosing a file opens a crop dialog (square frame, a zoom slider, "Use this picture" and "Cancel"); then the upload saves. Display name (1 to 80), Title (up to 80), Time zone (a text field with the IANA zones as suggestions, detected from the browser when empty, Slice 13) | Default; saving; saved; error with the old value back; avatar errors: "Use a PNG, JPEG or WebP picture up to 5 MB." Without a picture, initials on the person's colour |
| **Notifications** (AC-67) | Switch "Browser notifications on this browser" (as SCR-10, states off, on, blocked, unsupported); group "Notify me about" with three switches: Direct messages, Mentions, Thread replies (these affect browser notifications only; Activity keeps everything, Q-S14-4); "Muted conversations": a list with the conversation's name and an "Unmute" button, "No muted conversations" when empty; "Do not disturb schedule": a switch, day buttons Mon to Sun (`aria-pressed`, the visible short name is the accessible name), "From" and "To" time fields, and the line "Uses your time zone, Asia/Kolkata. Colleagues can see these hours." | Default; each control saving; error; blocked; empty muted list |
| **Appearance** (AC-68) | Radio group "Theme": Light, Dark, Match system; radio group "Message spacing": Comfortable, Compact. Each choice applies at once and saves | Default (Match system, Comfortable); saving; error puts the previous choice back |
| **Account** (AC-69) | "Email" (read-only text, "You sign in with this address."); "Change password": Current password, New password, Confirm new password, "Change password" button; "Sign out of all other sessions" button (the result reads "Other sessions were signed out.") | Default; wrong current password ("Current password is incorrect." on the field); rate limited ("Too many attempts. Try again in 12 minutes."); weak new password; success ("Password changed. Your other sessions were signed out."); confirmation mismatch |
| **Workspace** (AC-70, admins) | Workspace name (1 to 80), saves on blur or Enter | Default; saving; error; the new name shows in the header and sidebar of everyone at once |
| **Members** (AC-71, admins) | Search box ("Search by name or email"); a table (cards below 768 px) with name and avatar, email, Role (a select: Member, Admin; read-only text "Guest" for a guest), Status ("Active" or "Deactivated"), Last active ("5 minutes ago", "Never"), and a button "Deactivate" or "Reactivate". Deactivate asks for confirmation ("Deactivate Priya? She will be signed out of this workspace and lose access to everything in it. Her messages stay and show 'deactivated'. You can reactivate her later.") | Default; empty search ("No one matches"); row saving; error inline in the row ("A workspace needs at least one admin."); you can't deactivate yourself (the button is disabled with a reason); the only admin's role select refuses with the same inline error and goes back |

**Deactivated notice (AC-71).** A person who is deactivated in the workspace they open sees, in place of the page, a centred message "Your access to this workspace was turned off" ("Ask an admin if this is a mistake."; the name isn't shown, because the workspace is no longer readable by them), a link to any other workspace of theirs and "Sign out". An open tab changes to it at once (`access.changed`) or within about 30 s (heartbeat).

**"Deactivated" label.** In message rows and thread replies, the name of a person who is deactivated is followed by "(deactivated)" in `ink-muted`; their avatar stays. They don't appear in mention menus, the quick switcher, the people picker or the members dialog.

**Avatars.** Everywhere an avatar shows a person it shows their picture when they have one, otherwise initials. The picture is a round crop of the 256 px square.

- **ACs covered:** AC-65, AC-66, AC-67, AC-68, AC-69, AC-70, AC-71, AC-72
- **Components:** page frame, input, button, switch, segmented control, select, table, avatar, dialog (crop and confirm)
- **Responsive:** list and section one at a time below 768 px; the members table becomes stacked cards; the crop dialog is a full-screen sheet.

### SCR-16 · Saved items

- **Purpose:** The person's private list of saved messages (AC-61).
- **Entry points:** "Saved" in the SCR-02 sidebar (above Search, bookmark icon; Slice 13, Q-S13-20) · "Save message" on any message
- **Key elements:** heading "Saved" · list of saved messages, newest saved first (20 per page, "Show more") · each row: avatar, author, the place ("#general", or the people of a conversation), time, plain-text excerpt (at most three lines; "Sent a file" for a files-only message), a link that opens the message (the Slice 10 jump, `?at=`; a reply opens its thread) and "Remove from saved"

| State | When | What the user sees | AC |
|---|---|---|---|
| Default | Something is saved | The list above | AC-61 |
| Empty | Nothing saved | "Nothing saved yet." and "Use the bookmark on a message to keep it here. Only you can see this list." | AC-61 |
| Loading | First read | Three skeleton rows | NEW |
| Error | The read fails | "Couldn't load saved messages. Try again." with Retry | NEW |
| Item gone | The person left the channel, was removed, or the message was deleted | The row is absent: the list is read under RLS, so a message the person can no longer read isn't there (it returns if they are added back, unless it was deleted) | AC-61 |
| Live | Saved or removed in another tab, or access lost | The list re-reads on `saved.changed` and `membership.changed` | AC-61 |

- **ACs covered:** AC-61, AC-49
- **Components:** page, message excerpt row, avatar, empty-state, button
- **Responsive:** one column; the sidebar is in the SCR-22 drawer below `desktop`.

### SCR-17 · Profile card

- **Purpose:** See who someone is and message them (AC-58, AC-59, AC-42).
- **Entry points:** a person's name or avatar on a message row (channel and thread), in the members list (SCR-06), in the participants dialog (SCR-09) and in a system line. Each is a button; Enter or Space opens it.
- **Key elements:** a native modal `dialog` labelled with the person's name (a centred card from `tablet`, a bottom sheet below it): large avatar with presence and do-not-disturb marks, display name, "Guest" label, title (or nothing), status ("🌴 On holiday", with when it clears), "Local time" with the time in their zone and how it compares with the viewer's ("9:41 PM, 4 h 30 min ahead of you"), the time zone's name, and **Message** (primary; not shown for oneself). "Close" button; Esc closes and focus returns to the opener.

| State | When | What the user sees | AC |
|---|---|---|---|
| Default | Opened for someone whose profile the viewer can read | The elements above | AC-58, AC-59 |
| Loading | Reading | Skeleton lines in the card | NEW |
| Unavailable | The viewer can't read the profile (a guest and a stranger), or it doesn't exist | "This profile isn't available." and Close | AC-09 |
| No time zone | The person has not saved one | "Time zone not set" in place of the time | AC-59 |
| Yourself | The viewer's own card | Same fields, no Message; "Edit your profile and status from the menu at the top right" | AC-59 |
| Message failed | `POST /dms` answers 404 or fails | Inline "You can't message that person." or "Couldn't start a conversation. Try again." | AC-42, AC-44 |
| Hover card (Slice 20) | A name or avatar (messages, the members list, a one-to-one header) is hovered for 0.5 s with a mouse, or the name gets keyboard focus | A small card (`surface`, `shadow-menu`, 288 px) under the name (over it when there is no room): avatar with presence, name, "Guest" or "(deactivated)", title, status (emoji and text), "Local time 3:42 PM", **Message** (only where AC-44 allows a direct message: not yourself, not a deactivated person, and with a guest on either side only when they share a channel) and **View profile** (opens this card). It is in the tab order right after the name; it stays while the pointer or focus is on the name or the card and closes when both leave, on any scroll, or with Esc (focus back on the name). On touch a tap opens this card instead. It reads the person with this card's loader and shows nothing this card does not | AC-99, AC-44, AC-59 |

The local time re-renders every 30 seconds while the card is open and stays correct across a daylight-saving change because it is formatted from the zone's name each time.

- **ACs covered:** AC-58, AC-59, AC-42, AC-44, AC-09, AC-99
- **Components:** modal, avatar, button
- **Responsive:** below `tablet` a bottom sheet.

### SCR-18 · Join by invite link (Slice 15)

- **Purpose:** Turn an invite link into channel membership (AC-75, AC-76).
- **Entry points:** `/join/<token>`, a link an admin shared (SCR-06). Reached signed in or signed out.
- **Key elements:** the SCR-14 single-column layout.
  - Workspace name, then "#channel-name" with a lock icon for a private channel.
  - For people new to the workspace, a line saying what they'll join as: "You'll join as a guest: you'll only see this channel." or "You'll join as a member."
  - Then the action for the state below.

| State | When | What the user sees | AC |
|---|---|---|---|
| Loading | Looking up the link | Skeleton lines | NEW |
| Join | Signed in, valid link, not in the channel | **Join #channel** (Button primary). Joining opens the channel | AC-75, AC-76 |
| Already in | Signed in and already in the channel | Goes straight to the channel; no use counted | AC-75 |
| Signed out | Valid link, no session | "New to [workspace]?" form: Name, Email, Password (new-password) and **Join #channel** (Button primary), which creates the account and opens the channel (ADR-0031). Below a divider: "Already have an account?" **Sign in to join** (to SCR-01, which returns here) | AC-76 |
| Account exists | 409 `account_exists` on sign-up | "An account with this email already exists. Sign in to join." under the Email field, with the Sign in to join link | AC-76 |
| Submitting | After either button | Button spinner; the other action disabled | NEW |
| Expired | 410 `invite_link_expired` | "This invite link has expired. Ask an admin for a new one." and a link to sign in. No workspace or channel name | AC-77 |
| Invalid | 404 `invite_link_not_found` | "This invite link isn't valid." and a link to sign in. No names | AC-77 |
| Access turned off | 403 `member_deactivated` | "Your access to [workspace] was turned off." with Sign out | AC-71, AC-77 |
| Workspace full | 409 `limit_reached` | "[workspace] has reached its member limit. Ask an admin." | AC-77 |
| Too many tries | 429 `rate_limited` | "Too many requests. Try again in a few minutes." | NEW |

- **ACs covered:** AC-75, AC-76, AC-77
- **Components:** input, button, empty-state, icon (lock)
- **Responsive:** single column at all widths; the page works signed out, so it has no sidebar.

### SCR-19 · Unreads (Slice 18)

- **Purpose:** catch up on every unread conversation in one place, and clear them one by one or all at once (US-34, AC-86). Specified from existing components and tokens only (decided by Claude on the owner's behalf, 2026-12-02; `docs/plans/slice-18.md`).
- **Entry points:** the sidebar's "Unreads" entry with its unread mark (SCR-02, AC-89) · the rail's Unreads button (AC-82) · the URL `/w/:ws/unreads`
- **Key elements:**
  - **Header** (`title`, `h1`): "Unreads" with an inbox icon; on the right **Mark all as read** (secondary button, check-check icon), shown while anything is listed.
  - **One section per conversation** (`ol` "Unread conversations", one `li` each, `data-unread-conversation`), most recently active first. Its heading row: the conversation icon (hash, lock, person or people) · the name as a link to the conversation (`body-strong`; a direct message shows its people's names) · the unread count badge (handoff Badge, "99+" above 99, hidden text "unread") · an at-sign with the unseen mention count when there is one · "Muted" with a bell-off icon for a muted conversation listed because of a mention · **Mark as read** (link-style button; its accessible name is "Mark as read ([name])", the name in hidden text, so it starts with the visible words).
  - **Messages:** the newest 50 unread top-level messages, oldest first, read-only: avatar, name, time and the text with the AC-47 formatting (React text only, never HTML); "Sent a file" for a message of files only. Above them, when there are more, a link "n earlier unread messages in [name]" opens the conversation, which opens at the first unread (AC-27).
  - A polite status line (`role="status"`, visually hidden) says "[name] marked as read" or "All conversations marked as read".
- **Mark as read** removes the section at once and moves the read position to the newest message shown (never beyond it), and marks the person's mentions in those messages seen. The sidebar's bold and counts clear in this tab and every other (`read_state.updated`, AC-26).

| State | When | What the user sees | AC |
|---|---|---|---|
| List | Conversations have unread messages | Sections, most recently active first; the Unreads mark equals the number of sections | AC-86, AC-89 |
| Loading (Slice 20) | The page is on its way | List-shaped skeleton (header bar, cards) beside the sidebar column; `role="status"` "Loading unreads"; no spinner, no pulse with reduced motion. Activity (SCR-11), Saved (SCR-16) and Search (SCR-08) use the same shape | AC-101 |
| Empty | Nothing unread | "You're all caught up." and "New messages in your channels and direct messages show up here until you read them." | AC-86 |
| Error | The read failed | "Couldn't load unreads. Try again." with Retry | NEW |
| Mark failed | The mark-as-read call failed | The sections come back, with "Couldn't mark as read. Try again." (`role="alert"`) | NEW |
| Live | A new message, a read or "Mark unread" in another tab, a mute | The list re-reads under RLS; ids only arrive in events | AC-86, AC-88 |
| Muted | A muted channel or conversation | Left out, unless it has an unseen mention of the person; then listed with "Muted" | AC-53, AC-86 |
| Gone | The person is removed from a private channel or leaves it | Its section disappears on the next read; it never appears for a conversation they can't read | AC-07, AC-21, AC-45 |

**Role variants:** the same for every role. A guest sees only the channels and conversations they are in; an admin sees no more than a member (no private channel or direct message they aren't in).

- **ACs covered:** AC-86, AC-101 (loading), AC-89 (the entry), AC-53 (muted), AC-07, AC-21, AC-45 (what never appears)
- **Components:** button, badge, avatar, empty-state, inline-error, channel-list-item (icons)
- **Responsive:** one column at all widths, max 2xl wide; the heading row wraps, with "Mark as read" at its end; "Mark all as read" wraps under the heading below `tablet`. The Unreads entry is in the SCR-22 drawer.

### SCR-20 · Threads (Slice 18)

- **Purpose:** keep up with and answer the threads the person follows (US-35, AC-87, AC-90). Specified from existing components and tokens only (decided by Claude on the owner's behalf, 2026-12-02).
- **Entry points:** the sidebar's "Threads" entry with its unread mark (SCR-02, AC-89) · the rail's Threads button (AC-82) · the URL `/w/:ws/threads`
- **Key elements:**
  - **Header** (`title`, `h1`): "Threads" with a two-bubbles icon.
  - **One card per followed thread** (`ol` "Followed threads", `article` per thread, `data-followed-thread`), most recent reply first. Its top row: an **unread** dot (accent, `aria-hidden`) and the conversation name in `body-strong` with hidden text "· n unread" when there are unread replies, or `body` with no dot · the conversation icon · "Muted" for a muted channel's thread · **Open thread** (link; opens the conversation with SCR-05 on this thread, which marks it read) · **Unfollow** (bell-off icon, `aria-label` "Unfollow thread in [name]").
  - **Parent:** the thread's first message, read-only (as SCR-19 rows); "This message was deleted." for a deleted parent that keeps its replies (AC-36).
  - "n more replies" (link to the thread) when there are more than the 3 shown, then the **latest 3 replies**, oldest first, indented with a left rule.
  - **Reply box:** the existing composer (Composer, unchanged), labelled "Reply in thread in [name]", placeholder "Reply…", with its own draft per thread (AC-62). Sending posts a reply to the thread; the card re-reads, shows the reply and loses its unread mark (replying marks the thread read).
  - **Show more** (secondary button) when there is another page; spinner and disabled while loading.
- **SCR-05 · Thread panel:** a **Follow** / **Unfollow** button (bell or bell-off icon, `aria-pressed`) next to the title; opening the panel, and each new reply read in it, marks a followed thread read (AC-87). **SCR-04 · Message row:** the message's More actions menu (AC-80) has **Mark unread** (members, top-level messages) and **Follow thread** / **Unfollow thread** (on a message with replies, or one already followed), before Pin.
- **Mark unread** (SCR-04): the read position moves to just before the message; the "New messages" line moves above it in this tab and every other tab showing the conversation, and the sidebar shows the conversation bold with the count from there (AC-88, AC-26, AC-27).

| State | When | What the user sees | AC |
|---|---|---|---|
| List | The person follows threads with replies | Cards, most recent reply first; the Threads mark counts the cards with unread replies | AC-87, AC-89 |
| Loading (Slice 20) | The page is on its way | List-shaped skeleton as SCR-19; `role="status"` "Loading threads" | AC-101 |
| Unread | Replies by others after the person last read the thread | The dot and bold name; "n unread" for screen readers | AC-87 |
| Empty | No followed thread has replies | "No threads yet." and "Threads you start, reply in or are mentioned in show up here. Follow any thread from its message or thread panel." | AC-87, AC-90 |
| Error | The read failed | "Couldn't load threads. Try again." with Retry | NEW |
| Reply refused | The reply was refused (no longer a member, too long, …) | The text stays in the box with the reason under it (the composer's error line) | AC-14 (1), AC-41 |
| Unfollowed | Unfollow here, in SCR-05 or on the message | The card leaves the list; later replies by others add no Activity item and no notification; mentions still arrive | AC-90, AC-51, AC-52 |
| Muted | The thread's channel is muted | Listed with "Muted", not marked unread, not counted | AC-53 |
| Gone | The person can no longer read the channel | The thread is not listed (its follow returns if access does) | AC-21 |
| Live | A reply, a follow change or a read in another tab | The list and the mark re-read under RLS | AC-87, AC-90 |

**Role variants:** the same for every role. A guest's list holds only threads in channels and conversations they are in; anyone who can read a public channel without joining it may follow its threads (the reply box then answers "You're not a member…").

- **ACs covered:** AC-87, AC-90, AC-101 (loading), AC-88 (Mark unread on SCR-04), AC-89 (the entry), AC-51, AC-52 (follows decide reply items and notifications), AC-21, AC-53
- **Components:** button, composer, avatar, empty-state, inline-error, badge
- **Responsive:** one column at all widths, max 2xl wide; each card's top row wraps, with Open thread and Unfollow at its end; the composer is full width. The Threads entry is in the SCR-22 drawer.

### SCR-21 · Scheduled (Slice 19)

- **Purpose:** see, edit, send now, reschedule or delete scheduled messages, and cancel reminders (AC-93, AC-94).
- **Entry points:** "Scheduled" in the SCR-02 sidebar (below Saved, lucide `Clock`; everyone, guests too) · the "See scheduled messages" link after scheduling (SCR-04) · `/w/[workspaceId]/scheduled`
- **Key elements:** heading "Scheduled" with "Only you can see these. Times are in [zone]." · section **Messages** (lucide `CalendarClock`): the person's waiting and not-sent messages in this workspace, soonest first. Each row (`article`, "Scheduled message to #general"): "To #general" (or the people of a conversation; "(thread reply)" for a reply; "a conversation you can no longer see" when the reader can't read it any more), "Sends Thu 3 Dec, 9:00 AM" (in the person's zone), the text as plain text (at most four lines), and **Edit**, **Send now** (primary), **Reschedule** (the SCR-04 schedule menu), **Delete** · section **Reminders** (lucide `AlarmClock`): waiting reminders, soonest first: "A message from Priya in #general", "Reminds you Thu 3 Dec, 9:00 AM", the excerpt (three lines), **Go to message** (the AC-49 jump) and **Cancel reminder**

| State | When | What the user sees | AC |
|---|---|---|---|
| Default | Something is waiting | The two lists above | AC-93, AC-94 |
| Loading (Slice 20) | The page is on its way | List-shaped skeleton (header bar, cards with an avatar square, a name bar and a line bar) beside the sidebar column; `role="status"` "Loading scheduled messages"; no spinner, no pulse with reduced motion | AC-101 |
| Empty | Nothing waiting | Messages: "No scheduled messages. Use the arrow beside Send to schedule one." Reminders: "No reminders. Use “Remind me” on a message to set one." | AC-93, AC-94 |
| Error | The read fails | "Couldn't load your scheduled messages. Try again." with Retry | NEW |
| Editing | Edit on a row | The text becomes a text area ("Edit scheduled message", mentions shown as @Name) with Save and Cancel; Esc cancels | AC-93 |
| Delete confirm | Delete on a row | Inline: "Delete this scheduled message?" with **Delete** (danger) and Cancel | AC-93 |
| Sent | Send now succeeded, or the time came | The row leaves the list (a hidden status says "Message sent."); the message is in the conversation as a normal one | AC-93 |
| **Not sent** | When it came to send (or on Send now) the person couldn't post there: they left, were removed, lost access or were deactivated | The row stays with "Not sent: you can't post there any more." (`text-danger`) in place of the time; only **Delete** is offered; the text stays readable so it can be copied. Other reasons: "Not sent: the thread it replied to was deleted." | AC-93, AC-71 |
| Already sent | Edit, Reschedule or Send now on a row that the timer sent a moment ago (409) | Inline `role="alert"`: "This message has already been sent or deleted."; the list re-reads | AC-93 |
| Reminder gone | The person can no longer read the message, or it was deleted | The reminder isn't listed (RLS), and when it comes due it is dropped without notice | AC-94 |
| Live | A message was sent, a reminder fired or anything changed in another tab | The page re-reads on `timers.changed` and `membership.changed` | AC-93, AC-94 |

- **ACs covered:** AC-93, AC-94, AC-59, AC-49, AC-100 (the schedule and reminder toasts), AC-101 (loading)
- **Components:** page, excerpt row, button, menu (shared with SCR-04), empty-state
- **Responsive:** one column; buttons wrap below the text; the sidebar is in the SCR-22 drawer below `desktop`.

### SCR-22 · Narrow app bar + sidebar drawer (Slice 21)

- **Purpose:** Move around the workspace with one thumb on a phone or tablet (AC-103, AC-104).
- **Changed in Slice 22 (AC-110, AC-112, ADR-0029):** below `tablet` the menu button and the drawer are gone. The app bar shows only on screens that aren't tabs, with a **Back** button (lucide `ChevronLeft`, 44 px, "Back to Home" / "Back to DMs" / "Back to Activity" / "Back to You") in its place, going to the tab the person came from (Home when none). The four tab roots (SCR-23, SCR-24, SCR-11, SCR-25) have no app bar and show the **tab bar**: a `nav` "Tabs" at the bottom on `surface` with a top border, four equal links (icon 22 px over a `caption` label: lucide `House` Home, `MessageSquare` DMs, `Bell` Activity, `CircleUser` You), the current one `aria-current="page"` with a `sidebar-active-bg` pill behind its icon and an `accent` label, the others `ink-muted`; DMs and Activity carry a count on `danger` (`on-danger` text, hidden text "unread direct messages" / "unread activity"); padded by the bottom safe area; hidden while a text field has focus on a touch screen. The drawer and its menu button remain at tablet width only, without the rail's links (the rail is beside it there).
- **Entry points:** every signed-in page below `desktop` (1024 px).
- **Key elements:**
  - **App bar** (below `tablet` only; 48 px, `surface`, a bottom border, padded by the top safe area): a **menu button** (lucide `Menu`, 44 px, "Open sidebar"; a dot when another conversation has unread messages, a count badge when any of those are mentions, hidden text "unread" or "n mentions") · the page's **title** (`title`, ellipsised: `#general`, a conversation's names, "Activity", "Saved", "Unreads", "Threads", "Scheduled", "Search", "Settings", "Browse channels") · a **Search** button (lucide `Search`, 44 px; opens SCR-08) · the **avatar** with presence (44 px hit area; opens SCR-10).
  - **Tablet menu button** (768–1023 px): the same menu button at the left of the top bar, before the workspace name.
  - **Drawer**: a modal `dialog` labelled "Sidebar", sliding in from the left (85 % wide, at most 320 px, full height, padded by the safe areas) over a scrim. It holds the workspace name and a "Close sidebar" button (lucide `X`), the rail entries (Home, Activity, Unreads, Threads, Saved with their marks, from `RAIL_ENTRIES`), then the full sidebar of SCR-02 (its links, starred, sections, Channels, Direct messages, Browse channels, Invite people), rows at least 44 px tall.
- **States:**

| State | Trigger | What the user sees | AC |
|---|---|---|---|
| Closed | Default | The app bar (narrow) or top bar (tablet); the conversation full width | AC-103, AC-104 |
| Open | The menu button | The drawer slides in (`duration-base`; none with reduced motion), focus moves to the current conversation's row (or the first entry), the page behind is inert | AC-103 |
| Closing | A destination is picked, the scrim is tapped, Esc, "Close sidebar", or a swipe to the left of more than a third of its width | The drawer slides out and focus returns to the menu button (or to the new page's main heading after navigating) | AC-103 |
| Unread elsewhere | Another conversation has unread messages | A dot on the menu button; a count when any are mentions; live | AC-103, AC-23, AC-26 |
| Guest | A guest | The drawer shows what the guest's SCR-02 sidebar shows | AC-09 |

- **ACs covered:** AC-103, AC-104, AC-108, AC-109 (and AC-23, AC-26, AC-82, AC-89 behaviour shared with SCR-02)
- **Components:** app-bar, drawer, channel-list-item, unread-badge, avatar, button
- **Responsive:** below `tablet` → the tab bar on tab roots, the app bar with Back elsewhere (Slice 22); `tablet` → top bar menu button and drawer; `desktop` and up → not shown (the sidebar is fixed).

### SCR-23 · Home tab (Slice 22)

- **Purpose:** The phone's starting place: catch up, then pick a conversation (AC-111).
- **Entry points:** the Home tab; Back from any screen opened from Home; `/w/:id/home`.
- **Key elements:**
  - **Header** (`sidebar`, padded by the top safe area): the workspace's initial on a `sidebar-active-bg` tile (a picture named "Workspace: name"), the workspace name (`title`, `sidebar-strong`, `h1`), and the person's avatar with presence (44 px; opens SCR-10). Below, a search field (a link styled as a field, `sidebar-hover`, lucide `Search`, "Search <workspace>") that opens SCR-08.
  - **Catch-up tiles** (`nav` "Catch up", three equal tiles on `surface-subtle`, `radius-xl`): Unreads (lucide `Inbox`), Threads (`MessagesSquare`), Saved (`Bookmark`), each an `accent` icon, a label and the rail's mark (a `badge-bg` count).
  - **The person's sidebar** on `surface` (`[data-surface-list]`): Starred, their sections and Channels (with the section menus, Create a channel and New section), Browse channels (members and admins), Invite people (admins), then Direct messages; rows at least 44 px; unread rows bold `ink`, read rows `ink-muted`; unread counts, mention badges, muted and draft marks as SCR-02.
  - **New message** button (56 px, `accent`, lucide `SquarePen`, `shadow-modal`), above the tab bar at the bottom right; opens SCR-09's new-message dialog.
- **States:**

| State | Trigger | What the user sees | AC |
|---|---|---|---|
| Default | Open | Header, tiles, the lists | AC-111 |
| Unread | Unread conversations, threads | Counts on tiles and rows, live | AC-111, AC-26, AC-89 |
| Empty | In no channels | "You're not in any channels yet." under Channels, with Browse and Create for members and admins | AC-111, AC-10 |
| Guest | A guest | Only their channels and DMs; no Create, Browse or Invite | AC-09, AC-111 |

- **ACs covered:** AC-111, AC-110 (and AC-23, AC-26, AC-53, AC-62, AC-83 to AC-85, AC-89 shared with SCR-02)
- **Components:** channel-list-item, unread-badge, avatar, button
- **Responsive:** below `tablet` as above. From `tablet` the page shows in the normal frame (sidebar beside it); its phone header and New message button are hidden and the tiles and lists fill the main area (TL-15).

### SCR-24 · DMs tab (Slice 22)

- **Purpose:** Every direct message and group conversation, with what was said last (AC-113).
- **Entry points:** the DMs tab; `/w/:id/dms`.
- **Key elements:** `h1` "Direct messages" (`display`) with a **New message** button (44 px, `accent` on `accent/15`); a **Find a DM** field (`surface-subtle`, lucide `Search`, 44 px); the list, one row per conversation (a link, at least 64 px): the other person's avatar with presence (a group: two avatars overlapped and the number of people), the names (`body-strong` when unread; a guest gets the Guest label), the last message's time (`small`, `accent` when unread), the preview (`small`, one line, `ink` when unread, else `ink-muted`; "You: " before the person's own), the unread count (`badge-bg`) and mention badge.
- **States:**

| State | Trigger | What the user sees | AC |
|---|---|---|---|
| Default | Open | The list, newest activity first | AC-113 |
| Unread | A new message arrives | The row moves to the top, its count and preview update (re-read under RLS; the event carries ids only) | AC-113, AC-26 |
| Filtered | Typing in Find a DM | Rows whose names match; "No conversations match" when none do | AC-113 |
| Empty | No conversations | "No direct messages yet" and New message | AC-113 |
| Guest | A guest | Only conversations they're in (AC-45) | AC-45 |

- **ACs covered:** AC-113, AC-110, AC-42, AC-45
- **Components:** avatar, unread-badge, input, button, empty-state
- **Responsive:** below `tablet` as above; from `tablet` in the normal frame, at most 42 rem wide.

### SCR-25 · You tab (Slice 22)

- **Purpose:** The person's own status, preferences and shortcuts (AC-115).
- **Entry points:** the You tab; `/w/:id/you`.
- **Key elements** (on `surface-subtle`, groups on `surface` with `radius-xl`):
  - **Profile header:** avatar (with presence), `h1` with the display name, "Active" or "Away" and the custom status.
  - **Status and notifications:** Update your status (SCR-10's status picker, AC-58), Online / Away (AC-24), Do not disturb with its choices and "Turn off" (AC-54), browser notifications (AC-52). These are SCR-10's controls, shared.
  - **Rows** (links, 52 px, an icon, a label and a chevron): Saved items (SCR-16), Scheduled messages (SCR-21), Preferences (SCR-15), Invite people (admins only, SCR-12).
  - **Sign out** (`danger` text, 48 px).
- **States:** Default; Do not disturb on ("Do not disturb is on until …", Turn off); Admin (with Invite people); Guest and member (without it).
- **ACs covered:** AC-115, AC-110, AC-24, AC-52, AC-54, AC-58
- **Components:** avatar, button, segmented control, switch
- **Responsive:** below `tablet` as above; from `tablet` in the normal frame, at most 36 rem wide.

## 4. Stretch screens (outline only)

| ID | Screen | Notes for later |
|---|---|---|
| — | (SCR-11 moved to §3 in Slice 11) | |

---

## 5. Shared components

The design system covers exactly these components.

| # | Component | Variants and states | Used on |
|---|---|---|---|
| 1 | Button | primary, secondary, ghost, destructive × default, hover, focus, disabled, loading | all |
| 2 | Input | default, focus, error, disabled; with label and helper text | 01, 03, 06, 07, 10, 12, 13, 14 |
| 3 | Composer | default, typing, sending, **disabled-with-reason** (reason + one action), with @mention list | 04, 05 |
| 4 | Channel list item | default, active, unread (bold + count), mention badge, private (lock), joined | 02, 13 |
| 5 | Message row | default, hover actions, own message, edited, not sent, highlighted, deleted placeholder, with reply count | 04, 05 |
| 6 | Avatar | sm, md × online, away, none; guest label | 02, 04, 05, 06, 10 |
| 7 | Badge | unread count, mention | 02 |
| 8 | Channel header | public, private, non-member | 04 |
| 9 | Thread panel | docked, overlay, full screen | 05 |
| 10 | Modal / sheet | default, confirm, destructive confirm; full-screen sheet on narrow | 04, 06, 07, 10, 12 |
| 11 | Toast + banner | success, error, info; offline banner | 02, 04, 06, 12 |
| 12 | Empty state | with action, without action | 02, 04, 05, 13, 14 |
| 13 | Profile card | default, loading, unavailable, no time zone, yourself (Slice 13) | 04, 05, 06, 09, 17 |
| 14 | System line | topic set, topic cleared (Slice 13) | 04 |

Smaller elements used inside these (tabs, chip, select, radio group, segmented control, divider, typing indicator, inline error) come from the design system's base set.

---

## 6. AC coverage

| AC | Screens | Notes |
|---|---|---|
| AC-01 | SCR-01 | |
| AC-02 | SCR-01 | |
| AC-03 | SCR-01, SCR-02 | |
| AC-04 | SCR-03 | |
| AC-05 | SCR-07 | |
| AC-06 | SCR-13, SCR-04 | |
| AC-07 | SCR-04, SCR-13 | |
| AC-08 | SCR-06 | |
| AC-09 | SCR-02 | Guest role variant |
| AC-10 | SCR-06, SCR-02 | |
| AC-11 | SCR-04, SCR-06, SCR-13 | |
| AC-12 | SCR-02, SCR-04 | |
| AC-13 | SCR-04 | Author and time shown; the record itself is server-side |
| AC-14 (1) | SCR-04, SCR-05 | Non-member state |
| AC-14 (2) | n/a | Server: 403, tested in Session 05 |
| AC-14 (3) | n/a | Server: audit log, tested in Session 05 |
| AC-14 (4) | SCR-04 | Invited guest variant |
| AC-14 (5) | SCR-04 | Membership granted state |
| AC-14 (6) | SCR-04 | Admin, not joined state |
| AC-15 | SCR-04 | |
| AC-16 | SCR-04 | Timing verified by performance test |
| AC-17 | SCR-04, SCR-05 | |
| AC-18 | SCR-04 | |
| AC-19 | SCR-04 | |
| AC-20 | SCR-04, SCR-05 | |
| AC-21 | SCR-05 | |
| AC-22 | SCR-04, SCR-05 | |
| AC-23 | SCR-02 | |
| AC-24 | SCR-04, SCR-06, SCR-10 | |
| AC-25 | SCR-04 | |
| AC-26 | SCR-02 | |
| AC-27 | SCR-02, SCR-04 | |
| AC-28 | SCR-12, SCR-14 | |
| AC-29 | SCR-12 | |
| AC-30 | SCR-12, SCR-14 | |
| AC-31 | SCR-04 | Send failed state; no duplicate is a server test |
| AC-32 | SCR-04 | Request pending state |
| AC-33 | SCR-06, SCR-04 | Join requests section; request declined state |
| AC-34 | SCR-06 | Expiry is a server rule |
| AC-35 | SCR-07 | |
| AC-36 | SCR-04, SCR-05 | Deleted placeholder; parent deleted |
| AC-37 | SCR-04 | Not found state |
| AC-38 | SCR-14 | Existing account state |
| AC-39 | SCR-03, SCR-02 | Creator lands as admin |
| AC-40 | SCR-01 | Reset password state |
| AC-41 | SCR-04, SCR-05 | Composer counter |
| AC-48 | SCR-08 | Results, no results, add a word; never lists what the person can't read |
| AC-49 | SCR-08, SCR-04, SCR-05 | Search target state; a reply opens its thread |
| AC-50 | SCR-04 | Quick switcher state |
| AC-51 | SCR-11, SCR-02 | List, empty, live, item gone; the sidebar count |
| AC-52 | SCR-11, SCR-10, SCR-02 | Opt-in prompt, switch states; the notification itself is the browser's |
| AC-53 | SCR-04, SCR-09, SCR-02 | Mute button in the header; the muted look in the sidebar |
| AC-54 | SCR-10 | Do not disturb group and the avatar mark |
| AC-55 | SCR-04, SCR-05, SCR-09 | Attaching, attachment refused |
| AC-56 | SCR-04, SCR-05, SCR-09 | With files, image viewer |
| AC-57 | SCR-04 | File unavailable; the access rule itself is server-side |
| AC-58 | SCR-10, SCR-04, SCR-06, SCR-17 | Status picker; the emoji after the name; live for others |
| AC-59 | SCR-10, SCR-17 | Title, time zone and local time; the card opens from names and avatars |
| AC-60 | SCR-04 | Pin action, "Pins n" header button and list; live |
| AC-61 | SCR-16, SCR-04 | Saved list; save action; items drop when unreadable |
| AC-64 | SCR-06, SCR-04 | Topic form (Slice 3) and the system line in the list |
| AC-65 | SCR-15, SCR-10 | Section list, narrow one-at-a-time, the Settings link and Ctrl/⌘+, |
| AC-66 | SCR-15 | Name, title, time zone, avatar upload and crop; initials |
| AC-67 | SCR-15 | Browser switch, kinds, muted list, do-not-disturb schedule |
| AC-68 | SCR-15 | Theme and spacing, applied at once |
| AC-69 | SCR-15 | Email, change password, sign out of other sessions |
| AC-70 | SCR-15 | Workspace name |
| AC-71 | SCR-15, SCR-04 | Members table, deactivate and reactivate, the notice and the "deactivated" label |
| AC-72 | SCR-15 | Saving indicator, inline error, previous value back |
| AC-73 | SCR-06 | Invite link form; the link shown once with Copy |
| AC-74 | SCR-06 | Active links list and Revoke |
| AC-75 | SCR-18 | Join, Already in |
| AC-76 | SCR-18 | Signed-out sign-up form (name, email, password) that joins at once; "Account exists" (ADR-0031) |
| AC-77 | SCR-18, SCR-14 | Expired, Invalid, Access turned off, Workspace full |
| AC-86 | SCR-19, SCR-02 | Unreads list, Mark as read, Mark all as read; the sidebar clears in every tab |
| AC-87 | SCR-20, SCR-05 | Threads list, unread mark, inline reply; opening a thread marks it read |
| AC-88 | SCR-04 | Mark unread action; the "New messages" line and bold sidebar in every tab |
| AC-89 | SCR-02 | Unreads and Threads entries with their marks, in the sidebar and the rail |
| AC-90 | SCR-04, SCR-05, SCR-20 | Follow thread / Unfollow thread; automatic follows are verified on the server |
| AC-91 | SCR-04, SCR-05, SCR-09 | Formatting toolbar and its shortcuts; `?` list |
| AC-92 | SCR-04, SCR-05, SCR-09 | Emoji suggestions and emoji picker |
| AC-93 | SCR-04, SCR-21 | Schedule menu; Scheduled list, Not sent |
| AC-94 | SCR-04, SCR-21, SCR-11 | Remind me; reminders in Scheduled; the Reminder item in Activity |
| AC-95 | SCR-04, SCR-09 | Reply summary under a parent and under the deleted placeholder (Slice 20) |
| AC-96 | SCR-04, SCR-05, SCR-09 | Big emoji |
| AC-97 | SCR-04, SCR-09 | Jump to recent / "N new messages"; the new messages bar with Jump and Mark as read |
| AC-98 | SCR-04, SCR-09, SCR-06 | Conversation intro; Add people and Edit topic open SCR-06 |
| AC-99 | SCR-04, SCR-05, SCR-06, SCR-09, SCR-17 | Person hover card on names and avatars; a tap opens SCR-17 |
| AC-100 | SCR-02, SCR-04, SCR-21 | Toasts (one region in the frame) |
| AC-101 | SCR-02, SCR-04, SCR-05, SCR-08, SCR-11, SCR-16, SCR-19, SCR-20, SCR-21 | Skeletons while a view loads; motion from the tokens, none with reduced motion |
| AC-102 | SCR-04, SCR-05, SCR-09 | Code blocks: language, Copy, highlighting from tokens (ADR-0027) |
| AC-103 | SCR-22, SCR-02 | Narrow app bar, menu button mark, drawer |
| AC-104 | SCR-22, SCR-02 | Tablet menu button and drawer |
| AC-105 | SCR-04, SCR-05, SCR-09 | More actions button and long-press action sheet |
| AC-106 | SCR-04, SCR-05, SCR-09 | Composer on touch screens |
| AC-107 | all dialogs and pickers; every route at 360 px | Sheets; no sideways scrolling |
| AC-108 | all, below `tablet` | 44 px targets, tap feedback, tap for hover-only features |
| AC-109 | SCR-02, SCR-22 | Safe areas, theme colour, manifest |
| AC-110 | SCR-22, SCR-23, SCR-24, SCR-11, SCR-25 | Phone tab bar and its marks |
| AC-111 | SCR-23 | Home tab |
| AC-112 | SCR-22, every screen that isn't a tab | Back in the app bar; tab bar hidden; hidden with the keyboard |
| AC-113 | SCR-24 | DMs tab with previews |
| AC-114 | SCR-11 | Activity as a tab |
| AC-115 | SCR-25 | You tab |
| AC-116 | SCR-01 | Sign-in frame, Reset password, set a new password |
| NFR-Reconnect | SCR-02 | Offline banner; no gaps is a server and end-to-end test |

Every MVP AC is covered by a screen or marked as verified on the server.

---

## 7. Resolved questions

Closed on 22 November 2026 (`docs/decisions.md`). The states above already reflect the answers.

| # | Question | Answer |
|---|---|---|
| F1 | Who approves "Request to join"? | Any channel member (AC-33) |
| F2 | Does an admin see private messages before joining? | No (PRD Q2) |
| F3 | Does a deleted message with replies leave a placeholder? | Yes (AC-36) |
| F4 | What's the maximum message length? | 4,000 characters (AC-41) |
| F5 | Is the requester told when a request is declined? | Yes, on their next visit (AC-33) |
