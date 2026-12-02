"use client";

import { Bell, BellOff, Hash, Lock, Pin, User, Users } from "lucide-react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { z } from "zod";
import { DmParticipantsDialog } from "@/components/dm/participants-dialog";
import { accessOf } from "@/lib/channels/access";
import { ChannelView } from "@/lib/contracts/channels";
import { draftKey, EMPTY_DRAFT } from "@/lib/drafts/store";
import { ReactionsProvider, useReactionsStore } from "@/lib/reactions/provider";
import { useDraft } from "@/lib/drafts/use-draft";
import { MarksProvider, type MarksValue } from "@/lib/marks/context";
import { ThreadFollowsProvider } from "@/lib/catch-up/follows";
import { PIN_LIMIT, SAVED_LIMIT } from "@/lib/contracts/pins";
import { useMentionCounts } from "@/lib/mentions/counts";
import { useMutes } from "@/lib/notifications/mutes";
import { useSaved } from "@/lib/saved/provider";
import { useMarkReadShortcut } from "@/lib/shortcuts/provider";
import type { Attachment } from "@/lib/contracts/files";
import { ERRORS, type ErrorBody } from "@/lib/contracts/errors";
import type { Message } from "@/lib/contracts/messages";
import { type MembershipChanged, TYPING_EVENT } from "@/lib/contracts/realtime";
import { applyChange, applyDelete, prependOlder } from "@/lib/messages/apply";
import {
  AROUND_UNREAD,
  latestMessages,
  messageById,
  newerMessages,
  olderMessages,
  PAGE_SIZE,
} from "@/lib/messages/read";
import { channelChanges, createCatchUp } from "@/lib/realtime/catch-up";
import { createTypingList, createTypingSender } from "@/lib/presence/typing";
import {
  type TopicSend,
  useChannelTopic,
  useSupabase,
  useTypingTopic,
  useUserTopic,
} from "@/lib/realtime/provider";
import { firstUnreadIndex, formatUnread } from "@/lib/unreads";
import { useUnreadCounts } from "@/lib/unreads/counts";
import { Composer, DisabledComposer } from "./composer";
import { MembersDialog } from "./members-dialog";
import { MentionViewProvider } from "./mentions";
import { PinsDialog } from "./pins-dialog";
import { MessageList, type Row } from "./message-list";
import { ChannelNotFound } from "./not-found";
import { ThreadPanel } from "./thread-panel";
import { TypingIndicator } from "./typing-indicator";
import { ProfileMenu } from "@/components/workspace/profile-menu";

interface ChannelScreenProps {
  workspaceId: string;
  channelId: string;
  viewer: Message["author"];
  /** null: the SCR-04 "Not found" state (AC-37). */
  initialView: ChannelView | null;
  /**
   * Only for members and the public preview (AC-06); empty otherwise, so a non-member's DOM
   * never holds a private channel's messages (AC-07).
   */
  initialMessages: Message[];
  /**
   * Messages of this channel with an unseen mention of the viewer, earliest first (AC-22, AC-23):
   * highlighted for this visit (Q-S5-4); E-06 opens at the first one.
   */
  initialMentions: { id: string; parentId: string | null }[];
  /**
   * The member's last_read_seq when the visit started with unreads, else null (AC-27): the
   * messages are then the 25 either side of it, and the "New messages" line sits above the first
   * message after it for the whole visit.
   */
  initialLastReadSeq?: number | null;
  /** More messages after the 25 unreads loaded (AC-27). */
  initialHasNewer?: boolean;
  /**
   * Opened from a search result (AC-49): the messages are the window around this one. It is scrolled
   * to the middle of the list and, when `mark` is set, highlighted (a reply's parent isn't marked;
   * the reply is, in its thread). `hasOlder` says the window starts before the channel does.
   */
  initialTarget?: { id: string; mark: boolean; hasOlder: boolean } | null;
}

/**
 * SCR-04 · Channel view. The state follows `ChannelView` (ADR-0004 A12): member, non-member of a
 * private channel, admin not joined, or not found. `membership.changed` on `user:{id}` moves
 * between them without a reload (AC-14 (5)); messages are always refetched under RLS.
 */
export function ChannelScreen(props: ChannelScreenProps) {
  const { workspaceId, channelId, viewer, initialView, initialMessages, initialMentions } = props;
  const { initialLastReadSeq = null, initialHasNewer = false, initialTarget = null } = props;
  const supabase = useSupabase();
  const router = useRouter();
  const [view, setView] = useState<ChannelView | null>(initialView);
  const [rows, setRows] = useState<Row[]>(initialMessages);
  /** AC-49: the message a search result opened this visit at; fixed for the visit. */
  const [target] = useState(initialTarget);
  const [hasOlder, setHasOlder] = useState(
    target
      ? target.hasOlder
      : initialLastReadSeq === null
        ? initialMessages.length >= PAGE_SIZE
        : initialMessages.filter((m) => m.seq <= initialLastReadSeq).length >= AROUND_UNREAD,
  );
  const [loadingOlder, setLoadingOlder] = useState(false);
  // AC-27: opened at the first unread, the messages after the loaded ones come page by page as
  // the reader scrolls down; until then live messages aren't appended (they'd leave a gap).
  const [hasNewer, setHasNewer] = useState(initialHasNewer);
  const [loadingNewer, setLoadingNewer] = useState(false);
  const newerPending = useRef(initialHasNewer);
  /** The visit's starting last_read_seq: the "New messages" line stays put (AC-27, ADR-0008). */
  const [visitLastReadSeq, setVisitLastReadSeq] = useState(initialLastReadSeq);
  const unreads = useUnreadCounts();
  const [atBottom, setAtBottom] = useState(false);
  const [visible, setVisible] = useState(true);
  // AC-62: unsent text lives in the browser (per user, workspace and channel), not in this screen.
  const [draft, setDraft] = useDraft(draftKey(viewer.id, workspaceId, channelId));
  const draftNow = useRef(draft);
  useEffect(() => {
    draftNow.current = draft;
  });
  /** The message being edited inline; ↑ in the empty composer picks the viewer's newest (AC-63). */
  const [editingId, setEditingId] = useState<string | null>(null);
  const [composerError, setComposerError] = useState<string | null>(null);
  const [joining, setJoining] = useState(false);
  const [joinError, setJoinError] = useState<string | null>(null);
  const [membersOpen, setMembersOpen] = useState(false);
  // AC-53: the header's Mute button (members and participants only).
  const mutes = useMutes();
  const [muteFailed, setMuteFailed] = useState(false);
  /** SCR-09: the participants dialog of a direct message (AC-43). */
  const [participantsOpen, setParticipantsOpen] = useState(false);
  // AC-60: the conversation's pinned message ids, newest pin first (read under RLS), the list's
  // dialog, and a failed pin or save. AC-61: saved ids come from the layout's SavedProvider.
  const [pins, setPins] = useState<string[]>([]);
  const [pinsOpen, setPinsOpen] = useState(false);
  const [marksError, setMarksError] = useState<string | null>(null);
  const saved = useSaved();
  /** Bumped by join_request.created, so an open SCR-06 re-reads its Requests (AC-33). */
  const [requestsVersion, setRequestsVersion] = useState(0);
  // SCR-05 is addressed as ?thread=<messageId>, so it survives a reload (docs/plans/slice-5.md §2).
  const searchParams = useSearchParams();
  const pathname = usePathname();
  const threadParam = searchParams.get("thread");
  const threadId = threadParam && z.uuid().safeParse(threadParam).success ? threadParam : null;
  // AC-49: a search result for a reply opens its thread with this reply marked.
  const replyParam = searchParams.get("reply");
  const replyId = replyParam && z.uuid().safeParse(replyParam).success ? replyParam : null;
  /** Bumped for every event touching the open thread, so the panel refetches it (AC-20). */
  const [threadVersion, setThreadVersion] = useState(0);
  const counts = useMentionCounts();
  /** AC-22: unseen at the start of the visit, plus mentions arriving live; kept all visit. */
  const [highlighted, setHighlighted] = useState<ReadonlySet<string>>(
    () => new Set(initialMentions.map((mention) => mention.id)),
  );
  const access = view ? accessOf(view) : null;
  /** A direct message (ADR-0017): the same page, with its people for a header (SCR-09). */
  const kind = view?.kind ?? "channel";
  const isDm = kind !== "channel";
  const isMember = access?.kind === "member";
  // AC-46: reactions of the messages on screen; members react, previewers only look.
  const reactions = useReactionsStore(viewer.id, isMember);
  /** SCR-04 "Public, not joined": a member or admin previews a public channel read-only. */
  const isPreview = !isMember && view?.visibility === "public" && access?.kind === "can-join";

  // NFR-Reconnect (hld §4.5): the highest changeSeq seen; a gap or a rejoin reads what was missed.
  const [catchUp] = useState(() =>
    createCatchUp({
      initial: Math.max(0, ...initialMessages.map((m) => m.changeSeq)),
      read: channelChanges(supabase, workspaceId, channelId, viewer.id),
      apply: (message) => {
        if (message.parentId === null) setRows((current) => applyLoaded(current, message));
      },
    }),
  );
  const joinedBefore = useRef(false);
  const [joinedOnce, setJoinedOnce] = useState(false);
  const [catchingUp, setCatchingUp] = useState(false);
  /** Sends made while the connection is down, flushed in order after catch-up (AC-31). */
  const queued = useRef<Row[]>([]);

  /** applyChange, except that a message after the loaded page waits for its page (AC-27). */
  function applyLoaded(current: Row[], message: Message) {
    if (newerPending.current) {
      const newest = current.findLast((row) => row.status === undefined);
      if (newest && message.seq > newest.seq) return current;
    }
    return applyChange(current, message);
  }

  const upsert = useCallback((message: Message) => {
    setRows((current) => applyLoaded(current, message));
  }, []);

  /** Loads the latest page under RLS; retries once if the new membership isn't visible yet. */
  const loadMessages = useCallback(async () => {
    let messages = await latestMessages(supabase, workspaceId, channelId, viewer.id);
    if (messages.length === 0) {
      await new Promise((resolve) => setTimeout(resolve, 300));
      messages = await latestMessages(supabase, workspaceId, channelId, viewer.id);
    }
    setRows(messages);
    setHasOlder(messages.length >= PAGE_SIZE);
    newerPending.current = false;
    setHasNewer(false);
  }, [supabase, workspaceId, channelId, viewer.id]);

  /** AC-60: the pins of this conversation, as the caller (RLS), newest pin first. */
  const refreshPins = useCallback(async () => {
    const { data, error } = await supabase
      .from("message_pin")
      .select("message_id")
      .eq("channel_id", channelId)
      .order("created_at", { ascending: false });
    if (!error) setPins((data ?? []).map((row) => row.message_id));
  }, [supabase, channelId]);

  /** AC-27: the page after the newest loaded message, until the channel's newest is loaded. */
  const loadNewer = useCallback(async () => {
    const newest = rows.findLast((row) => row.status === undefined);
    if (!newest || loadingNewer) return;
    setLoadingNewer(true);
    try {
      const newer = await newerMessages(supabase, workspaceId, channelId, viewer.id, newest.seq);
      const more = newer.length >= PAGE_SIZE;
      newerPending.current = more;
      setRows((current) => prependOlder(current, newer));
      setHasNewer(more);
    } finally {
      setLoadingNewer(false);
    }
  }, [rows, loadingNewer, supabase, workspaceId, channelId, viewer.id]);

  /** AC-19: the page before the oldest loaded message; stops at the channel's first. */
  const loadOlder = useCallback(async () => {
    const oldest = rows.find((row) => row.status === undefined);
    if (!oldest || loadingOlder) return;
    setLoadingOlder(true);
    try {
      const older = await olderMessages(supabase, workspaceId, channelId, viewer.id, oldest.seq);
      setRows((current) => prependOlder(current, older));
      setHasOlder(older.length >= PAGE_SIZE);
    } finally {
      setLoadingOlder(false);
    }
  }, [rows, loadingOlder, supabase, workspaceId, channelId, viewer.id]);

  /** Re-reads ChannelView and switches state; hides messages when no longer a member. */
  const refreshView = useCallback(async () => {
    const response = await fetch(`/api/channels/${channelId}`, { cache: "no-store" });
    let next: ChannelView | null = null;
    if (response.ok) next = ChannelView.parse(await response.json());
    else if (response.status !== 404) return view;
    setView(next);
    if (next?.membership !== "member") setRows([]);
    return next;
  }, [channelId, view]);

  /**
   * Events carry ids only (security rule 3): refetch the row under RLS and apply it. Replies stay
   * out of the channel list (ADR-0008); their parent's own message.updated brings the new count.
   * A message that can no longer be read is removed.
   */
  /**
   * AC-27 with AC-16: a live message while newer pages are still to load brings the list up to
   * the newest first, so it shows without a gap; the reader keeps their place (hasNewer).
   */
  const rowsNow = useRef(rows);
  useEffect(() => {
    rowsNow.current = rows;
  });
  const toNewest = useRef<Promise<void> | null>(null);
  const loadToNewest = useCallback(() => {
    toNewest.current ??= (async () => {
      try {
        while (newerPending.current) {
          const newest = rowsNow.current.findLast((row) => row.status === undefined);
          const page = await newerMessages(
            supabase,
            workspaceId,
            channelId,
            viewer.id,
            newest?.seq ?? 0,
          );
          newerPending.current = page.length >= PAGE_SIZE;
          rowsNow.current = prependOlder(rowsNow.current, page);
          setRows((current) => prependOlder(current, page));
        }
        setHasNewer(false);
      } finally {
        toNewest.current = null;
      }
    })();
    return toNewest.current;
  }, [supabase, workspaceId, channelId, viewer.id]);

  const refetch = useCallback(
    async (event: { messageId: string; parentId: string | null; changeSeq: number }) => {
      if (event.parentId === threadId || event.messageId === threadId)
        setThreadVersion((v) => v + 1);
      if (event.parentId !== null) return;
      if (newerPending.current) await loadToNewest().catch(() => {});
      const message = await messageById(supabase, workspaceId, event.messageId, viewer.id);
      if (message) upsert(message);
      else setRows((current) => applyDelete(current, event));
      // AC-64: a system line means the topic changed; the header shows the new one for everyone.
      if (message?.kind === "system") void refreshView();
    },
    [supabase, workspaceId, viewer.id, upsert, threadId, loadToNewest, refreshView],
  );

  // AC-25: who else is typing here (dropped after 5 s, or when their message arrives), and a
  // throttled `typing` event while this person's composer has text, both on typing:{id}
  // (ADR-0015, api.md §5).
  const [typists, setTypists] = useState<readonly string[]>([]);
  const [typing] = useState(() => createTypingList(setTypists));
  useEffect(() => () => typing.stop(), [typing]);
  const sendOnTopic = useRef<TopicSend | null>(null);
  const [onTyping] = useState(() =>
    createTypingSender(() => sendOnTopic.current?.(TYPING_EVENT, { userId: viewer.id })),
  );
  useTypingTopic(
    channelId,
    (userId) => {
      if (userId !== viewer.id) typing.typing(userId);
    },
    isMember,
    sendOnTopic,
  );

  /** AC-63: ↑ in an empty composer edits the viewer's newest message here, if there is one. */
  function editLast() {
    const mine = rows.findLast(
      (row) =>
        row.author.id === viewer.id &&
        row.status === undefined &&
        !row.deleted &&
        row.kind === "user", // not the line a topic change left (AC-64)
    );
    if (mine) setEditingId(mine.id);
  }

  function openThread(id: string) {
    // Native history keeps Next's search params in sync without a server round trip.
    window.history.pushState(null, "", `${pathname}?thread=${id}`);
  }

  function closeThread() {
    window.history.pushState(null, "", pathname);
  }

  const live = useChannelTopic(
    channelId,
    {
      onCreated: (event) => {
        typing.messageFrom(event.authorId);
        // AC-26: the sidebar counts it unless this channel is being read.
        unreads?.onEvent({ ...event, channelId });
        void catchUp.onEvent(event.changeSeq, () => refetch(event));
      },
      onUpdated: (event) => void catchUp.onEvent(event.changeSeq, () => refetch(event)),
      // AC-36: a deleted parent with replies stays as a placeholder, so read it back.
      onDeleted: (event) => void catchUp.onEvent(event.changeSeq, () => refetch(event)),
      // AC-33: someone asked to join; ids only, so the count and the list are re-read.
      // AC-46: ids only, so that message's reactions are read again under RLS.
      onReactionChanged: (event) => reactions.refresh(event.messageId),
      onJoinRequestCreated: () => {
        setRequestsVersion((v) => v + 1);
        void refreshView();
      },
      // AC-43: someone joined or left this conversation; ids only, so the view is read again.
      onParticipantsChanged: () => void refreshView(),
      // AC-60: a pin changed; ids only, so the conversation's pins are read again under RLS.
      onPinChanged: () => void refreshPins(),
      onJoined: () => {
        // The first join catches up silently (changes between the page render and the join);
        // a rejoin keeps the banner until the missed changes are applied.
        const rejoin = joinedBefore.current;
        joinedBefore.current = true;
        setJoinedOnce(true);
        void refreshPins(); // pin events may have been missed
        if (rejoin) {
          reactions.refreshAll(); // reaction events missed while offline
          setCatchingUp(true);
          setThreadVersion((v) => v + 1); // the open thread may have missed replies
        }
        void catchUp
          .resync()
          .catch(() => {}) // the next event or rejoin tries again
          .finally(async () => {
            setCatchingUp(false);
            for (const row of queued.current.splice(0)) await deliver(row);
          });
      },
    },
    isMember,
  );
  /** "Reconnecting…" from leaving SUBSCRIBED until the catch-up after the rejoin (SCR-02). */
  const reconnecting = isMember && joinedOnce && (live !== "joined" || catchingUp);

  /** AC-18: PATCH /api/messages/:id; the row is replaced with the server's copy. */
  async function edit(id: string, body: string): Promise<string | null> {
    try {
      const response = await fetch(`/api/messages/${id}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ body }),
      });
      if (response.ok) {
        upsert((await response.json()) as Message);
        return null;
      }
      const error = await (response.json() as Promise<ErrorBody>).catch(() => null);
      if (error?.error.code === "message_too_long")
        return "Messages can be up to 4,000 characters.";
      if (error?.error.code === "message_not_found") return "This message was deleted.";
    } catch {
      // Network failure: reported below; the editor keeps the text.
    }
    return "Couldn't save your edit. Try again.";
  }

  /**
   * AC-18: DELETE /api/messages/:id after the dialog confirms; the row goes away, or stays as
   * "This message was deleted." when it has replies (AC-36).
   */
  async function remove(id: string) {
    try {
      const response = await fetch(`/api/messages/${id}`, { method: "DELETE" });
      if (!response.ok && response.status !== 404) return;
      const message = await messageById(supabase, workspaceId, id, viewer.id).catch(() => null);
      if (message?.deleted && message.replyCount > 0) upsert(message);
      else setRows((current) => current.filter((row) => row.id !== id));
      if (id === threadId) setThreadVersion((v) => v + 1);
    } catch {
      // Network failure: the message stays; the user can try again.
    }
  }

  // AC-60: whoever may read the conversation sees its pins; the list is empty for anyone else.
  const readable = isMember || isPreview;
  const shownPins = readable ? pins : [];
  useEffect(() => {
    if (!readable) return;
    let cancelled = false;
    void supabase
      .from("message_pin")
      .select("message_id")
      .eq("channel_id", channelId)
      .order("created_at", { ascending: false })
      .then(({ data, error }) => {
        if (!cancelled && !error) setPins((data ?? []).map((row) => row.message_id));
      });
    return () => {
      cancelled = true;
    };
  }, [readable, supabase, channelId]);

  /** AC-60, AC-61: pins or unpins, saves or unsaves one message; a failure shows in the header. */
  const changeMark = useCallback(
    async (kind: "pin" | "saved", messageId: string, on: boolean) => {
      setMarksError(null);
      if (kind === "saved") {
        const outcome = await saved?.set(messageId, on);
        if (outcome === "limit")
          setMarksError(`You can save up to ${SAVED_LIMIT} messages. Remove one first.`);
        else if (outcome === "failed") setMarksError("Couldn't change saved. Try again.");
        return;
      }
      // Optimistic, as the saved one: the count and the mark follow at once, then the truth.
      setPins((current) =>
        on
          ? [messageId, ...current.filter((id) => id !== messageId)]
          : current.filter((id) => id !== messageId),
      );
      try {
        const response = await fetch(`/api/messages/${messageId}/pin`, {
          method: on ? "PUT" : "DELETE",
        });
        if (!response.ok) {
          setMarksError(
            response.status === 409
              ? `This conversation has ${PIN_LIMIT} pinned messages. Unpin one first.`
              : "Couldn't change the pin. Try again.",
          );
        }
      } catch {
        setMarksError("Couldn't change the pin. Try again.");
      }
      void refreshPins();
    },
    [saved, refreshPins],
  );
  const marks: MarksValue = {
    pinned: new Set(shownPins),
    canPin: isMember,
    saved: saved?.ids ?? new Set<string>(),
    change: (kind, messageId, on) => void changeMark(kind, messageId, on),
  };

  const userLive = useUserTopic(
    viewer.id,
    async (event: MembershipChanged) => {
      if (event.channelId === channelId) {
        const next = await refreshView();
        if (next?.membership === "member") await loadMessages();
      }
      router.refresh(); // the sidebar's channel list (AC-12)
    },
    (event) => {
      // AC-23: the badge rises; a mention in this channel is highlighted when it shows up.
      void counts?.refresh();
      if (event.channelId === channelId)
        setHighlighted((current) => new Set(current).add(event.messageId));
    },
    // AC-27: read in another tab or device, or here: the count clears everywhere.
    (event) => {
      unreads?.onEvent(event);
      // AC-88: "Mark unread" here or in another tab moves the "New messages" line.
      if (event.back && event.channelId === channelId) setVisitLastReadSeq(event.lastReadSeq);
    },
    // AC-33: this channel's request was decided (or expired, or cancelled): re-read the view.
    // An approval also arrives as membership.changed, which loads the messages (AC-14 (5)).
    async (event) => {
      if (event.channelId !== channelId) return;
      const next = await refreshView();
      if (event.status === "approved" && next?.membership === "member") await loadMessages();
    },
    // Q-S9-20 (AC-26): a new message in one of the viewer's other conversations raises its count;
    // the open one has its own topic, which counts it already.
    (event) => {
      if (event.channelId !== channelId)
        unreads?.onEvent({ ...event, type: "message.created", kind: "user" });
    },
  );

  // hld §4.6: being read = a member, in a visible tab, with the channel's newest message in view.
  useEffect(() => {
    const onVisible = () => setVisible(document.visibilityState === "visible");
    onVisible();
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, []);
  const reading = isMember && atBottom && visible && !hasNewer;
  useEffect(() => {
    unreads?.setReading(reading ? channelId : null);
    return () => unreads?.setReading(null);
  }, [unreads, reading, channelId]);

  // AC-27: mark read up to the newest top-level message once it's in view, and again for each
  // newer one that arrives while it stays in view. The server only moves forward (Q-S6-3).
  const marked = useRef(-1);
  const newestSeq = rows.reduce(
    (max, row) =>
      row.status === undefined && row.parentId === null ? Math.max(max, row.seq) : max,
    -1,
  );
  useEffect(() => {
    if (!reading || newestSeq <= marked.current) return;
    const seq = newestSeq;
    const before = marked.current;
    marked.current = seq;
    void fetch(`/api/channels/${channelId}/read`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ seq }),
    })
      .then((response) => {
        if (!response.ok) throw new Error(String(response.status));
        // read_state.updated clears every tab; re-read here too in case it was missed.
        return unreads?.refresh();
      })
      .catch(() => {
        if (marked.current === seq) marked.current = before; // tried again on the next change
      });
  }, [reading, newestSeq, channelId, unreads]);

  // AC-63 (Q-S8-11): Esc marks the channel read up to its newest message, loading to the newest
  // first when pages are pending, whether or not the end of the list is in view. The "New messages"
  // line stays for the visit, as for any other read.
  const markAllRead = useCallback(async (): Promise<boolean> => {
    if (newerPending.current) await loadToNewest().catch(() => {});
    const newest = rowsNow.current.reduce(
      (max, row) =>
        row.status === undefined && row.parentId === null ? Math.max(max, row.seq) : max,
      view?.lastSeq ?? 0,
    );
    try {
      const response = await fetch(`/api/channels/${channelId}/read`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ seq: newest }),
      });
      if (!response.ok) return false;
      marked.current = Math.max(marked.current, newest);
      await unreads?.refresh();
      return true;
    } catch {
      return false;
    }
  }, [channelId, view?.lastSeq, loadToNewest, unreads]);
  useMarkReadShortcut(isMember ? markAllRead : null);

  const firstUnreadId = (() => {
    if (visitLastReadSeq === null) return null;
    const settled = rows.filter((row) => row.status === undefined);
    return settled[firstUnreadIndex(settled, visitLastReadSeq)]?.id ?? null;
  })();

  /** AC-23: highlighted messages that came into view; the badge clears in every tab. */
  const markSeen = useCallback(
    async (messageIds: string[]) => {
      try {
        const response = await fetch("/api/mentions/seen", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ messageIds }),
        });
        if (!response.ok) return;
        await counts?.refresh();
        counts?.announce();
      } catch {
        // The badge stays; the mention is reported again on the next visit.
      }
    },
    [counts],
  );

  // E-06: open at the earliest unseen mention; a reply opens its thread (plan 5.5).
  const opened = useRef(false);
  useEffect(() => {
    if (opened.current) return;
    opened.current = true;
    if (target) return; // opened from a search result: the list scrolls to that message (AC-49)
    const first = initialMentions[0];
    if (!first) return;
    if (first.parentId) {
      if (!threadId) window.history.replaceState(null, "", `${pathname}?thread=${first.parentId}`);
      return;
    }
    document.querySelector(`[data-message-id="${first.id}"]`)?.scrollIntoView({ block: "center" });
  }, [initialMentions, threadId, pathname, target]);

  async function join() {
    setJoining(true);
    setJoinError(null);
    try {
      const response = await fetch(`/api/channels/${channelId}/join`, { method: "POST" });
      if (response.ok) {
        setView(ChannelView.parse(await response.json()));
        await loadMessages();
        router.refresh();
      } else {
        setJoinError("Couldn't join the channel. Try again.");
      }
    } catch {
      setJoinError("Couldn't join the channel. Try again.");
    } finally {
      setJoining(false);
    }
  }

  /**
   * AC-32: "Request to join" → POST; the view is re-read, so the button becomes "Request pending"
   * (or shows the decline if one is still within its 7 days).
   */
  async function requestJoin() {
    setJoining(true);
    setJoinError(null);
    try {
      const response = await fetch(`/api/channels/${channelId}/join-requests`, { method: "POST" });
      if (response.ok || response.status === 409 || response.status === 403) {
        await refreshView();
        return;
      }
      const error = await (response.json() as Promise<ErrorBody>).catch(() => null);
      if (response.status === 404) await refreshView();
      else
        setJoinError(
          error?.error.code === "rate_limited"
            ? ERRORS.rate_limited.message
            : "Couldn't send your request. Try again.",
        );
    } catch {
      setJoinError("Couldn't send your request. Try again.");
    } finally {
      setJoining(false);
    }
  }

  function send(body: string, attachments: Attachment[]) {
    const clientMsgId = crypto.randomUUID();
    const optimistic: Row = {
      id: `pending:${clientMsgId}`,
      channelId,
      parentId: null,
      author: viewer,
      body,
      seq: Number.MAX_SAFE_INTEGER,
      changeSeq: 0,
      createdAt: new Date().toISOString(),
      editedAt: null,
      deleted: false,
      replyCount: 0,
      lastReplyAt: null,
      mentions: [],
      attachments,
      clientMsgId,
      kind: "user",
      system: null,
      status: "sending",
    };
    setDraft(EMPTY_DRAFT);
    setComposerError(null);
    setRows((current) => [...current, optimistic]);
    // Offline: the row stays "Sending" and is posted after reconnecting (hld §4.5).
    if (reconnecting) queued.current.push(optimistic);
    else void deliver(optimistic);
  }

  /** AC-31: Retry resends the same body and clientMsgId, so the server never stores it twice. */
  function retry(row: Row) {
    setRows((current) =>
      current.map((r) => (r.id === row.id ? { ...r, status: "sending" as const } : r)),
    );
    void deliver(row);
  }

  /** POSTs an optimistic row; on failure it stays as "Not sent" with Retry (AC-31, hld §4.1). */
  async function deliver(row: Row) {
    const { body, clientMsgId, attachments } = row;
    try {
      const response = await fetch(`/api/channels/${channelId}/messages`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          body,
          clientMsgId,
          attachmentIds: attachments.map((file) => file.id),
        }),
      });
      if (response.ok) {
        upsert((await response.json()) as Message);
        return;
      }
      const error = await (response.json() as Promise<ErrorBody>).catch(() => null);
      const code = error?.error.code;
      const refusedFiles =
        code === "attachment_not_found" ||
        code === "attachment_not_ready" ||
        code === "too_many_files";
      if (
        code === "not_a_member" ||
        code === "channel_not_found" ||
        code === "message_too_long" ||
        refusedFiles
      ) {
        // Keep the unsent text in the composer (ADR-0004, AC-14 (1); AC-41 for a 413).
        setRows((current) => current.filter((r) => r.id !== row.id));
        if (body && draftNow.current.text === "") setDraft({ text: body, picks: [] });
        if (code === "message_too_long" || refusedFiles) setComposerError(ERRORS[code].message);
        else await refreshView();
        return;
      }
      // 429 rate_limited and other failures: "Not sent" with Retry.
    } catch {
      // Network failure or a lost response: "Not sent" with Retry.
    }
    setRows((current) =>
      current.map((r) => (r.id === row.id ? { ...r, status: "failed" as const } : r)),
    );
  }

  return (
    <div data-user-realtime={userLive} className="flex min-h-0 flex-1 flex-col">
      {/* Always present so the change is announced; inverted offline banner (handoff Banner). */}
      <div role="status">
        {reconnecting && (
          <p className="body-strong bg-ink px-400 py-200 text-center text-surface">Reconnecting…</p>
        )}
      </div>
      <header className="flex h-header items-center justify-between gap-300 border-b border-ink-muted px-400">
        {view && isDm ? (
          <div className="flex min-w-0 items-center gap-300">
            <div className="flex min-w-0 items-center gap-100">
              <span
                role="img"
                aria-label={kind === "dm" ? "Direct message" : "Group conversation"}
                className="text-ink-muted"
              >
                {kind === "dm" ? <User aria-hidden size={16} /> : <Users aria-hidden size={16} />}
              </span>
              <h1 className="title truncate">{view.name}</h1>
            </div>
            {view.participants && (
              <button
                type="button"
                aria-haspopup="dialog"
                onClick={() => setParticipantsOpen(true)}
                className="small shrink-0 rounded-sm text-ink-muted underline-offset-2 hover:text-ink hover:underline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus"
              >
                {view.participants.length} people
              </button>
            )}
          </div>
        ) : view ? (
          <div className="flex min-w-0 items-center gap-300">
            <div className="flex min-w-0 items-center gap-100">
              <span
                role="img"
                aria-label={view.visibility === "private" ? "Private channel" : "Public channel"}
                className="text-ink-muted"
              >
                {view.visibility === "private" ? (
                  <Lock aria-hidden size={16} />
                ) : (
                  <Hash aria-hidden size={16} />
                )}
              </span>
              <h1 className="title truncate">#{view.name}</h1>
            </div>
            {/* AC-11: topic and member count; a private channel's non-member gets neither. */}
            {view.topic && (
              <p className="small hidden min-w-0 truncate text-ink-muted tablet:block">
                {view.topic}
              </p>
            )}
            {/* The member count opens SCR-06 (members and settings); pending join requests
                show as a count badge on it (AC-33, screens.md SCR-06). */}
            {view.memberCount !== undefined && (
              <button
                type="button"
                aria-haspopup="dialog"
                onClick={() => setMembersOpen(true)}
                className="small flex shrink-0 items-center gap-100 rounded-sm text-ink-muted underline-offset-2 hover:text-ink hover:underline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus"
              >
                {view.pendingRequests ? (
                  // Accessible name "n members, m join requests"; the badge shows m.
                  <>
                    <span aria-hidden>{membersLabel(view.memberCount)}</span>
                    <span
                      aria-hidden
                      data-pending-requests={view.pendingRequests}
                      className="rounded-pill bg-badge-bg px-150 small text-badge-text"
                    >
                      {formatUnread(view.pendingRequests)}
                    </span>
                    <span className="sr-only">
                      {`${membersLabel(view.memberCount)}, ${view.pendingRequests} join ${view.pendingRequests === 1 ? "request" : "requests"}`}
                    </span>
                  </>
                ) : (
                  membersLabel(view.memberCount)
                )}
              </button>
            )}
          </div>
        ) : (
          <span />
        )}
        <div className="flex shrink-0 items-center gap-200">
          {marksError && (
            <span role="alert" className="small text-danger">
              {marksError}
            </span>
          )}
          {readable && (shownPins.length > 0 || isMember) && (
            <button
              type="button"
              aria-haspopup="dialog"
              onClick={() => setPinsOpen(true)}
              className="small flex h-control items-center gap-100 rounded-md px-200 text-ink-muted hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus"
            >
              <Pin aria-hidden size={16} />
              {/* The name comes from the content: "Pins", or "Pins 3 pinned messages" (WCAG 2.5.3). */}
              <span className="max-tablet:sr-only">Pins</span>
              {shownPins.length > 0 && (
                <>
                  <span
                    aria-hidden
                    data-pin-count={shownPins.length}
                    className="rounded-pill bg-badge-bg px-150 small text-badge-text"
                  >
                    {formatUnread(shownPins.length)}
                  </span>
                  <span className="sr-only">
                    {shownPins.length} pinned {shownPins.length === 1 ? "message" : "messages"}
                  </span>
                </>
              )}
            </button>
          )}
          {isMember && mutes && (
            <>
              {muteFailed && (
                <span role="alert" className="small text-danger">
                  Couldn&apos;t change mute. Try again.
                </span>
              )}
              <button
                type="button"
                aria-label={mutes.isMuted(channelId) ? "Unmute" : "Mute"}
                aria-pressed={mutes.isMuted(channelId)}
                onClick={async () => {
                  setMuteFailed(false);
                  const ok = await mutes.setMuted(channelId, !mutes.isMuted(channelId));
                  if (!ok) setMuteFailed(true);
                }}
                className="small flex h-control items-center gap-100 rounded-md px-200 text-ink-muted hover:text-ink aria-pressed:text-ink focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus"
              >
                {mutes.isMuted(channelId) ? (
                  <BellOff aria-hidden size={16} />
                ) : (
                  <Bell aria-hidden size={16} />
                )}
                <span aria-hidden className="hidden tablet:inline">
                  {mutes.isMuted(channelId) ? "Unmute" : "Mute"}
                </span>
              </button>
            </>
          )}
          <ProfileMenu />
        </div>
      </header>
      {view && readable && (
        <PinsDialog
          workspaceId={workspaceId}
          channelId={channelId}
          viewerId={viewer.id}
          ids={shownPins}
          open={pinsOpen}
          canUnpin={isMember}
          onUnpin={(id) => void changeMark("pin", id, false)}
          onClose={() => setPinsOpen(false)}
        />
      )}
      {view && isDm && (
        <DmParticipantsDialog
          workspaceId={workspaceId}
          view={view}
          viewerId={viewer.id}
          open={participantsOpen}
          onClose={() => setParticipantsOpen(false)}
          onViewChange={setView}
        />
      )}
      {view && !isDm && view.memberCount !== undefined && (
        <MembersDialog
          workspaceId={workspaceId}
          view={view}
          viewer={viewer}
          open={membersOpen}
          onClose={() => setMembersOpen(false)}
          onViewChange={setView}
          requestsVersion={requestsVersion}
        />
      )}

      {!view || !access ? (
        <ChannelNotFound />
      ) : (
        <MentionViewProvider viewerId={viewer.id} highlighted={highlighted} onSeen={markSeen}>
          <ReactionsProvider value={reactions.value}>
            <MarksProvider value={marks}>
              {/* Slice 18 (AC-88, AC-90): Follow thread and Mark unread for rows and the panel. */}
              <ThreadFollowsProvider
                channelId={channelId}
                readable={isMember || isPreview}
                isMember={isMember}
                onMarkedUnread={setVisitLastReadSeq}
              >
                <div className="relative flex min-h-0 flex-1">
                  <div className="flex min-w-0 flex-1 flex-col">
                    {isMember || isPreview ? (
                      <MessageList
                        channelName={view.name}
                        kind={kind}
                        rows={rows}
                        live={live}
                        viewerId={viewer.id}
                        hasOlder={hasOlder}
                        loadingOlder={loadingOlder}
                        onLoadOlder={loadOlder}
                        editing={editingId}
                        onEditingChange={setEditingId}
                        onEdit={edit}
                        onDelete={remove}
                        onRetry={retry}
                        onOpenThread={openThread}
                        firstUnreadId={firstUnreadId}
                        targetId={target?.id ?? null}
                        markTarget={target?.mark ?? false}
                        hasNewer={hasNewer}
                        loadingNewer={loadingNewer}
                        onLoadNewer={loadNewer}
                        onAtBottom={setAtBottom}
                      />
                    ) : (
                      <div className="flex-1" aria-hidden />
                    )}
                    {isMember && <TypingIndicator userIds={typists} />}
                    <div className="border-t border-ink-muted p-400">
                      {access.kind === "member" ? (
                        <Composer
                          channelId={channelId}
                          channelName={view.name}
                          kind={kind}
                          draft={draft}
                          onDraftChange={(next) => {
                            setDraft(next);
                            setComposerError(null);
                            onTyping(next.text);
                          }}
                          onEditLast={editLast}
                          onSend={send}
                          error={composerError}
                        />
                      ) : (
                        <DisabledComposer
                          access={access}
                          joining={joining}
                          error={joinError}
                          onJoin={join}
                          onRequest={requestJoin}
                        />
                      )}
                    </div>
                  </div>
                  {/* SCR-05 beside the channel; only where the channel's messages are readable (AC-21). */}
                  {threadId && (isMember || isPreview) && (
                    <ThreadPanel
                      key={threadId}
                      workspaceId={workspaceId}
                      channelId={channelId}
                      channelName={view.name}
                      kind={kind}
                      parentId={threadId}
                      highlightReplyId={replyId}
                      viewer={viewer}
                      version={threadVersion}
                      reconnecting={reconnecting}
                      onClose={closeThread}
                      onTyping={onTyping}
                      disabledComposer={
                        access.kind === "member" ? null : (
                          <DisabledComposer
                            access={access}
                            joining={joining}
                            error={joinError}
                            onJoin={join}
                            onRequest={requestJoin}
                          />
                        )
                      }
                    />
                  )}
                </div>
              </ThreadFollowsProvider>
            </MarksProvider>
          </ReactionsProvider>
        </MentionViewProvider>
      )}
    </div>
  );
}

/** "1 member", "4 members" (AC-11). */
function membersLabel(count: number) {
  return `${count} ${count === 1 ? "member" : "members"}`;
}
