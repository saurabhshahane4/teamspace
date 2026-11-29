# ADR-0019 · Browser notifications come from open tabs, not from a push service

**Status:** Accepted · **Date:** 2026-11-29 · **Answers:** `docs/decisions.md` §6 ("browser notifications: Notification API vs. Web Push") · **ACs:** AC-52, AC-54 · **Extends:** ADR-0010 (notifications were UI-only in the MVP)

## Context
AC-52 asks for a browser notification for a mention or direct message while the teamspace tab isn't focused, after the person opts in, and R2-9 says the Realtime event carries ids only and the client fetches the text under RLS. ADR-0010 said the MVP had no notification centre and told people through the UI alone. Two ways exist to show a browser notification: the Notification API from a page that is open, or Web Push, where a server sends a message to a service worker that shows it even when no tab is open. The decision was delegated to Claude by the owner.

## Options
1. **Web Push** (service worker, `PushManager` subscription, a push server, VAPID keys). Works with every tab closed. Needs a table of push subscriptions, a server that sends on every mention and DM, secrets to hold and rotate, a service worker to ship and update, and a payload: either it carries text (breaks security rule 3 and R2-9) or the worker fetches it with the user's session, which a service worker can't do cleanly with cookie sessions. Safari and iOS add install requirements.
2. **The Notification API from an open tab.** The tab already holds a Realtime connection to `user:{id}` and receives `mention.created` and `dm.message.created` (ids only). It reads the message under RLS, then shows the notification. No new server, no secret, no table. A closed browser or closed tab gets nothing.

## Decision
Option 2.

- **Closed tabs get nothing.** The opt-in prompt says so ("This works while teamspace is open in a tab"). If people ask for it, a later ADR can add Web Push and supersede this one for the closed-tab case; the decision logic and the id-only events stay.
- **Opt-in is per browser**, kept in `localStorage`, because the browser permission is per browser. The permission dialog is requested only from a click on "Turn on" (prompt, profile dialog or Activity screen); never on load.
- **Ids only, text under RLS.** The tab reads the message, its author and its channel with the signed-in person's session. If RLS returns no row (removed from a private channel, deleted), nothing is shown. The notification body is plain text.
- **Who is notified, decided in the tab** by a pure function (`decideNotification`): opted in and permission granted; no tab of this browser has focus; not in do-not-disturb (AC-54); not the person's own message; a message in a muted channel or conversation is skipped unless it mentions them (AC-53).
- **One tab shows each notification.** A browser may have several teamspace tabs, each with its own Realtime connection. Each asks the Web Locks API for `notify:<messageId>` with `ifAvailable`; the tab that gets it shows the notification and keeps the lock for ten seconds, so the others' requests fail. Where Web Locks is missing, a `BroadcastChannel` claim with a random tab id, lowest wins after 150 ms. The notification `tag` is the message id as a last guard. Tabs also tell each other when they gain or lose focus, so a focused tab silences the background ones.
- **One subscription to `user:{id}`.** The workspace layout owns it (`UserEventsProvider`); the channel screen and the notification code register handlers on it. supabase-js keeps one channel object per topic, so a second subscriber would break the first, and Realtime caps topics per connection (Slice 9, Q-S9-20).
- **Do-not-disturb** is a table row read under RLS, so a person's own tabs and their teammates see the same state; the mark on the avatar needs the same row. Mute is a table row private to its owner.

## Consequences
- No new infrastructure, secrets or service worker; `.env.example` and `infra/README.md` don't change.
- A person who closes the tab is never notified; a person with several tabs gets one notification.
- Notification text never travels in a Realtime event or through our server, and a person who loses access loses the notification with it.
- Testing is possible in Playwright: grant `notifications`, replace `window.Notification` with a recorder, make the tab "unfocused" by overriding `document.hasFocus`. The real browser behaviour (focus on click, OS settings, Safari) needs a human pass.
- Realtime delivery is best effort: a message sent while the connection is down is not notified (the Activity view and unread counts still show it).
