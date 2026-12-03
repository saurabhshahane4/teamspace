"use client";

import { Loader2, X } from "lucide-react";
import { useRouter } from "next/navigation";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type FocusEvent,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
} from "react";
import { Avatar } from "@/components/channel/message-list";
import type { WorkspaceRole } from "@/lib/contracts/messages";
import { usePresence } from "@/lib/presence/provider";
import { useIsDeactivated } from "@/lib/profile/deactivated";
import { canMessage, cardPosition, HOVER_CLOSE_MS, HOVER_OPEN_MS } from "@/lib/profile/hover-card";
import { describeClear } from "@/lib/profile/status";
import { browserTimeZone, compareToViewer, formatLocalTime } from "@/lib/profile/time";
import { useSupabase } from "@/lib/realtime/provider";

// SCR-17 · Profile card (AC-58, AC-59, AC-42; docs/plans/slice-13.md Q-S13-8, Q-S13-9). One native
// modal dialog for the whole workspace layout, opened from a person's name or avatar; it reads the
// person under the viewer's own RLS, so a profile the viewer can't read is "not available". Every
// field is a React text node (security rule 7).

interface CardApi {
  /** Opens the card for a person; `opener` gets the focus back when it closes. */
  open: (person: { id: string; name: string }, opener?: HTMLElement | null) => void;
  workspaceId: string;
  viewerId: string;
  viewerRole: WorkspaceRole;
  /** AC-99: the hover card's reads, kept for the page (the same loader as the card's). */
  preview: (personId: string) => Promise<Preview>;
}

/** What the hover card shows: the SCR-17 read, plus whether AC-44 allows a direct message. */
type Preview = Read & { sharesChannel?: boolean };

/**
 * SCR-17's read of a person, as the viewer (RLS): no profile row means "not available" (AC-09).
 * Shared by the profile card and the hover card (AC-99), so neither shows more than the other.
 */
async function loadPerson(
  supabase: ReturnType<typeof useSupabase>,
  workspaceId: string,
  personId: string,
): Promise<Read> {
  const [profile, member] = await Promise.all([
    supabase
      .from("profile")
      .select("display_name, avatar_color, title, time_zone")
      .eq("id", personId)
      .maybeSingle(),
    supabase
      .from("workspace_member")
      .select("role")
      .eq("workspace_id", workspaceId)
      .eq("user_id", personId)
      .maybeSingle(),
  ]);
  if (profile.error) return { state: "error" };
  if (!profile.data) return { state: "unavailable" };
  return {
    state: "ready",
    displayName: profile.data.display_name,
    avatarColor: profile.data.avatar_color,
    title: profile.data.title,
    timeZone: profile.data.time_zone,
    role: member.data?.role ?? null,
  };
}

/** Whether the viewer and the person are both in some channel the viewer can see (AC-44). */
async function sharesAChannel(
  supabase: ReturnType<typeof useSupabase>,
  viewerId: string,
  personId: string,
): Promise<boolean> {
  const [mine, theirs] = await Promise.all([
    supabase.from("channel_member").select("channel_id").eq("user_id", viewerId),
    supabase.from("channel_member").select("channel_id").eq("user_id", personId),
  ]);
  if (mine.error || theirs.error) return false;
  const own = new Set((mine.data ?? []).map((row) => row.channel_id));
  return (theirs.data ?? []).some((row) => own.has(row.channel_id));
}

/** POST /api/workspaces/:wsId/dms: the conversation's id, or the words for a failure (AC-42). */
async function startDirectMessage(
  workspaceId: string,
  personId: string,
): Promise<{ id: string } | { error: string }> {
  try {
    const response = await fetch(`/api/workspaces/${workspaceId}/dms`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ userIds: [personId] }),
    });
    if (response.ok) return { id: ((await response.json()) as { id: string }).id };
    return {
      error:
        response.status === 404
          ? "You can't message that person."
          : "Couldn't start a conversation. Try again.",
    };
  } catch {
    return { error: "Couldn't start a conversation. Try again." };
  }
}

const ProfileCardContext = createContext<CardApi | null>(null);

/** null outside a ProfileCardProvider: names and avatars are then plain text. */
export function useProfileCard() {
  return useContext(ProfileCardContext);
}

interface Loaded {
  displayName: string;
  avatarColor: number;
  title: string | null;
  timeZone: string | null;
  role: WorkspaceRole | null;
}

type Read =
  | { state: "loading" }
  | { state: "unavailable" }
  | { state: "error" }
  | ({ state: "ready" } & Loaded);

export function ProfileCardProvider({
  workspaceId,
  viewerId,
  viewerRole = "member",
  children,
}: {
  workspaceId: string;
  viewerId: string;
  /** AC-99: who may be offered "Message" depends on the viewer's role too (AC-44). */
  viewerRole?: WorkspaceRole;
  children: ReactNode;
}) {
  const supabase = useSupabase();
  const [target, setTarget] = useState<{ id: string; name: string } | null>(null);
  const opener = useRef<HTMLElement | null>(null);
  const previews = useRef(new Map<string, Promise<Preview>>());
  const api = useMemo<CardApi>(
    () => ({
      open: (person, from) => {
        opener.current = from ?? (document.activeElement as HTMLElement | null);
        setTarget(person);
      },
      workspaceId,
      viewerId,
      viewerRole,
      preview: (personId) => {
        let found = previews.current.get(personId);
        if (!found) {
          found = (async (): Promise<Preview> => {
            const read = await loadPerson(supabase, workspaceId, personId);
            if (read.state !== "ready") return read;
            // AC-44's shared-channel rule only matters when a guest is involved.
            const needsChannel = viewerRole === "guest" || read.role === "guest";
            const sharesChannel = needsChannel
              ? await sharesAChannel(supabase, viewerId, personId)
              : false;
            return { ...read, sharesChannel };
          })().catch((): Preview => ({ state: "error" }));
          previews.current.set(personId, found);
          // A failure isn't kept: the next hover tries again.
          void found.then((read) => {
            if (read.state === "error") previews.current.delete(personId);
          });
        }
        return found;
      },
    }),
    [supabase, workspaceId, viewerId, viewerRole],
  );
  const close = useCallback(() => {
    setTarget(null);
    opener.current?.focus();
  }, []);
  return (
    <ProfileCardContext.Provider value={api}>
      {children}
      <ProfileCard workspaceId={workspaceId} viewerId={viewerId} target={target} onClose={close} />
    </ProfileCardContext.Provider>
  );
}

/**
 * A person's name as a button that opens their card (keyboard: Enter or Space). AC-99: hovering it
 * (after a short delay) or reaching it with the keyboard shows the hover card.
 */
export function ProfileButton({
  userId,
  name,
  className = "",
}: {
  userId: string;
  name: string;
  className?: string;
}) {
  const card = useProfileCard();
  const { setAnchor, ...hover } = useHoverCard();
  if (!card) return <span className={className}>{name}</span>;
  return (
    <span
      role="presentation"
      className="inline-flex min-w-0"
      onPointerEnter={hover.onPointerEnter}
      onPointerLeave={hover.onPointerLeave}
      onBlur={hover.onBlur}
      onKeyDown={hover.onKeyDown}
    >
      <button
        ref={setAnchor}
        type="button"
        aria-haspopup="dialog"
        onClick={(event) => {
          hover.close();
          card.open({ id: userId, name }, event.currentTarget);
        }}
        onFocus={hover.onFocus}
        // AC-108: a name in a line of text keeps its height; `hit-area` gives it a 44 px tap target.
        className={`hit-area flex min-w-0 rounded-sm text-left hover:underline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus ${className}`}
      >
        <span className="block truncate">{name}</span>
      </button>
      {hover.open && hover.anchor && (
        <HoverCard person={{ id: userId, name }} anchor={hover.anchor} onClose={hover.close} />
      )}
    </span>
  );
}

/**
 * An avatar that opens the person's card on a click. A pointer shortcut only: the name beside it is
 * a button and the keyboard route to the same card, so the avatar has no tab stop of its own. AC-99:
 * hovering it shows the hover card.
 */
export function ProfileAvatar({
  userId,
  name,
  children,
}: {
  userId: string;
  name: string;
  children: ReactNode;
}) {
  const card = useProfileCard();
  const { setAnchor, ...hover } = useHoverCard();
  if (!card) return <>{children}</>;
  return (
    <span
      role="presentation"
      className="flex shrink-0 self-start"
      onPointerEnter={hover.onPointerEnter}
      onPointerLeave={hover.onPointerLeave}
      onBlur={hover.onBlur}
      onKeyDown={hover.onKeyDown}
    >
      <span
        ref={setAnchor}
        role="presentation"
        onClick={() => {
          hover.close();
          card.open({ id: userId, name }, null);
        }}
        className="flex shrink-0 cursor-pointer self-start"
      >
        {children}
      </span>
      {hover.open && hover.anchor && (
        <HoverCard person={{ id: userId, name }} anchor={hover.anchor} onClose={hover.close} />
      )}
    </span>
  );
}

/**
 * AC-99 · when the hover card is open: a mouse resting on the trigger for `HOVER_OPEN_MS`, or the
 * keyboard focusing it (`:focus-visible`). It stays while the pointer or focus is on the trigger or
 * the card (both inside one wrapper), and closes with Esc, which hands focus back to the trigger.
 * Touch never opens it: a tap is a click, which opens SCR-17.
 */
function useHoverCard() {
  const [open, setOpen] = useState(false);
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  /** Closed with Esc: keyboard focus doesn't reopen it until focus leaves the name. */
  const dismissed = useRef(false);
  // A change waiting for its delay; a newer one (or none) cancels it.
  const [pending, setPending] = useState<{ next: boolean; ms: number } | null>(null);
  useEffect(() => {
    if (!pending) return;
    const timer = setTimeout(() => {
      setOpen(pending.next);
      setPending(null);
    }, pending.ms);
    return () => clearTimeout(timer);
  }, [pending]);
  const set = useCallback((next: boolean, ms: number) => {
    if (ms > 0) return setPending({ next, ms });
    setPending(null);
    setOpen(next);
  }, []);
  const close = useCallback(() => set(false, 0), [set]);
  return {
    open,
    anchor,
    setAnchor,
    close,
    onPointerEnter: (event: PointerEvent<HTMLElement>) => {
      if (event.pointerType === "mouse") set(true, open ? 0 : HOVER_OPEN_MS);
    },
    onPointerLeave: (event: PointerEvent<HTMLElement>) => {
      if (event.pointerType === "mouse") set(false, HOVER_CLOSE_MS);
    },
    onFocus: (event: FocusEvent<HTMLElement>) => {
      // After Esc, focus comes back to the name without reopening the card.
      if (!dismissed.current && event.currentTarget.matches(":focus-visible")) set(true, 0);
    },
    /** Focus left the trigger and the card together. */
    onBlur: (event: FocusEvent<HTMLElement>) => {
      if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
        dismissed.current = false;
        set(false, 0);
      }
    },
    onKeyDown: (event: KeyboardEvent<HTMLElement>) => {
      if (event.key !== "Escape" || !open) return;
      // Esc closes the card only; it doesn't also mark the conversation read (AC-63).
      event.preventDefault();
      event.stopPropagation();
      dismissed.current = true;
      set(false, 0);
      anchor?.focus();
    },
  };
}
const CARD_SIZE = { width: 288, height: 240 };

/**
 * AC-99 · the card itself: avatar with presence, name, guest or deactivated label, title, status,
 * local time (AC-59), "Message" where AC-44 allows it and "View profile" (SCR-17). Nothing the
 * profile card doesn't show. Fixed to the window, so a scrolling list doesn't clip it; it sits in
 * the DOM right after its trigger, so Tab reaches its buttons next.
 */
function HoverCard({
  person,
  anchor,
  onClose,
}: {
  person: { id: string; name: string };
  /** The name or avatar it belongs to. */
  anchor: HTMLElement;
  onClose: () => void;
}) {
  const card = useProfileCard()!;
  const router = useRouter();
  const presence = usePresence();
  const deactivated = useIsDeactivated(person.id);
  const [read, setRead] = useState<Preview>({ state: "loading" });
  const [now] = useState(() => new Date());
  const [place, setPlace] = useState<{ left: number; top: number } | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const element = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let current = true;
    void card.preview(person.id).then((result) => {
      if (current) setRead(result);
    });
    return () => {
      current = false;
    };
  }, [card, person.id]);

  // Placed under (or over) the trigger once its height is known; a scroll anywhere closes it, as
  // it would otherwise float away from its name.
  useLayoutEffect(() => {
    const rect = anchor.getBoundingClientRect();
    const height = element.current?.offsetHeight ?? CARD_SIZE.height;
    const next = cardPosition(
      rect,
      { width: window.innerWidth, height: window.innerHeight },
      { width: CARD_SIZE.width, height },
    );
    setPlace((current) =>
      current && current.left === next.left && current.top === next.top ? current : next,
    );
  }, [anchor, read.state]);
  useEffect(() => {
    const onScroll = (event: Event) => {
      if (!element.current?.contains(event.target as Node)) onClose();
    };
    window.addEventListener("scroll", onScroll, true);
    return () => window.removeEventListener("scroll", onScroll, true);
  }, [onClose]);

  const own = person.id === card.viewerId;
  const name = read.state === "ready" ? read.displayName : person.name;
  const status = presence?.customStatusOf(person.id) ?? null;
  const message =
    read.state === "ready" &&
    canMessage({
      own,
      deactivated,
      viewerRole: card.viewerRole,
      targetRole: read.role,
      sharesChannel: read.sharesChannel ?? false,
    });

  async function startMessage() {
    setFailure(null);
    const result = await startDirectMessage(card.workspaceId, person.id);
    if ("error" in result) return setFailure(result.error);
    onClose();
    router.push(`/w/${card.workspaceId}/c/${result.id}`);
    router.refresh();
  }

  return (
    <div
      ref={element}
      role="group"
      aria-label={`Profile preview: ${name}`}
      data-hover-card={person.id}
      style={place ? { left: place.left, top: place.top } : { visibility: "hidden" }}
      className="menu-motion fixed z-50 flex w-72 flex-col gap-200 rounded-lg border border-ink-muted/30 bg-surface p-300 text-left text-ink shadow-menu"
    >
      <div className="flex items-start gap-200">
        <Avatar
          name={name}
          color={read.state === "ready" ? read.avatarColor : 1}
          userId={read.state === "ready" ? person.id : undefined}
        />
        <div className="min-w-0">
          <p className="body-strong truncate">{name}</p>
          <p className="flex flex-wrap gap-100">
            {read.state === "ready" && read.role === "guest" && (
              <span className="small rounded-sm border border-ink-muted px-100 text-ink-muted">
                Guest
              </span>
            )}
            {deactivated && <span className="small text-ink-muted">(deactivated)</span>}
          </p>
          {read.state === "ready" && read.title && (
            <p className="small truncate text-ink-muted">{read.title}</p>
          )}
        </div>
      </div>
      {read.state === "loading" && <p className="small text-ink-muted">Loading profile</p>}
      {read.state === "unavailable" && <p className="small">This profile isn&apos;t available.</p>}
      {read.state === "error" && (
        <p className="small text-danger">Couldn&apos;t load this profile.</p>
      )}
      {read.state === "ready" && (
        <>
          {status && (
            <p className="small flex items-start gap-100" data-profile-status>
              <span aria-hidden>{status.emoji}</span>
              <span className="min-w-0 break-words">{status.text}</span>
            </p>
          )}
          {read.timeZone && formatLocalTime(now, read.timeZone) && (
            <p className="small text-ink-muted">
              Local time <span className="text-ink">{formatLocalTime(now, read.timeZone)}</span>
            </p>
          )}
        </>
      )}
      <div className="flex flex-wrap gap-200">
        {message && (
          <button type="button" className={PRIMARY_SM} onClick={() => void startMessage()}>
            Message
          </button>
        )}
        <button
          type="button"
          aria-haspopup="dialog"
          onClick={() => {
            onClose();
            card.open(person, anchor);
          }}
          className="small flex h-control-sm items-center rounded-md border border-ink-muted px-200 body-strong text-ink focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus"
        >
          View profile
        </button>
      </div>
      {failure && (
        <p role="alert" className="small text-danger">
          {failure}
        </p>
      )}
    </div>
  );
}

const PRIMARY_SM =
  "small flex h-control-sm items-center rounded-md bg-accent px-200 body-strong text-on-accent focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus";

const PRIMARY =
  "flex h-control items-center justify-center gap-100 rounded-md bg-accent px-300 body-strong text-on-accent disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus";

function ProfileCard({
  workspaceId,
  viewerId,
  target,
  onClose,
}: {
  workspaceId: string;
  viewerId: string;
  target: { id: string; name: string } | null;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const id = useId();

  useEffect(() => {
    const el = dialog.current;
    if (!el) return;
    if (target && !el.open) el.showModal();
    if (!target && el.open) el.close();
  }, [target]);

  return (
    <dialog
      ref={dialog}
      aria-labelledby={`${id}-name`}
      onClose={onClose}
      className="m-0 mt-auto w-full max-w-none rounded-t-lg bg-surface p-500 text-ink shadow-modal backdrop:bg-ink/40 tablet:m-auto tablet:max-w-sm tablet:rounded-lg"
    >
      {/* Keyed by person, so a second card never shows the first one's data. */}
      {target && (
        <CardBody
          key={target.id}
          nameId={`${id}-name`}
          workspaceId={workspaceId}
          viewerId={viewerId}
          person={target}
          onClose={() => dialog.current?.close()}
        />
      )}
    </dialog>
  );
}

function CardBody({
  nameId,
  workspaceId,
  viewerId,
  person,
  onClose,
}: {
  nameId: string;
  workspaceId: string;
  viewerId: string;
  person: { id: string; name: string };
  onClose: () => void;
}) {
  const supabase = useSupabase();
  const router = useRouter();
  const presence = usePresence();
  const [read, setRead] = useState<Read>({ state: "loading" });
  const [now, setNow] = useState(() => new Date());
  const [messaging, setMessaging] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    // No profile row: the viewer can't read this profile (AC-09), or it doesn't exist.
    loadPerson(supabase, workspaceId, person.id).then(
      (result) => {
        if (!cancelled) setRead(result);
      },
      () => {
        if (!cancelled) setRead({ state: "error" });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [supabase, workspaceId, person.id]);

  // AC-59: the local time stays right while the card is open.
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 30_000);
    return () => clearInterval(timer);
  }, []);

  async function message() {
    setMessaging(true);
    setFailure(null);
    const result = await startDirectMessage(workspaceId, person.id);
    setMessaging(false);
    if ("error" in result) return setFailure(result.error);
    onClose();
    router.push(`/w/${workspaceId}/c/${result.id}`);
    router.refresh();
  }

  const own = person.id === viewerId;
  const name = read.state === "ready" ? read.displayName : person.name;
  const status = presence?.customStatusOf(person.id) ?? null;
  const viewerZone = browserTimeZone();
  const compared =
    read.state === "ready" && read.timeZone && viewerZone && !own
      ? compareToViewer(now, read.timeZone, viewerZone)
      : null;

  return (
    <div className="flex flex-col gap-400">
      <div className="flex items-start justify-between gap-200">
        <div className="flex min-w-0 items-center gap-300">
          <Avatar
            name={name}
            color={read.state === "ready" ? read.avatarColor : 1}
            userId={read.state === "ready" ? person.id : undefined}
          />
          <div className="min-w-0">
            <h2 id={nameId} className="title truncate">
              {name}
            </h2>
            {read.state === "ready" && read.role === "guest" && (
              <span className="small rounded-sm border border-ink-muted px-100 text-ink-muted">
                Guest
              </span>
            )}
          </div>
        </div>
        <button
          type="button"
          aria-label="Close"
          onClick={onClose}
          className="flex size-control shrink-0 items-center justify-center rounded-md text-ink-muted hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus"
        >
          <X aria-hidden size={16} />
        </button>
      </div>

      {read.state === "loading" && (
        <p role="status" aria-busy className="flex items-center gap-100 text-ink-muted">
          <Loader2 aria-hidden size={16} className="animate-spin" />
          <span className="body">Loading profile</span>
        </p>
      )}
      {read.state === "error" && (
        <p role="alert" className="body text-danger">
          Couldn&apos;t load this profile. Close it and try again.
        </p>
      )}
      {read.state === "unavailable" && <p className="body">This profile isn&apos;t available.</p>}

      {read.state === "ready" && (
        <>
          {read.title && <p className="body">{read.title}</p>}
          {status && (
            <p className="body flex items-start gap-100" data-profile-status>
              <span aria-hidden>{status.emoji}</span>
              <span className="min-w-0">
                {status.text && <span className="block break-words">{status.text}</span>}
                <span className="small block text-ink-muted">
                  {describeClear(status.clearAt ? new Date(status.clearAt) : null, now)}
                </span>
              </span>
            </p>
          )}
          <div className="flex flex-col gap-050">
            <h3 className="small text-ink-muted">Local time</h3>
            {read.timeZone && formatLocalTime(now, read.timeZone) ? (
              <>
                <p data-local-time className="body-strong">
                  {formatLocalTime(now, read.timeZone)}
                </p>
                <p className="small text-ink-muted">
                  {compared ? `${compared} · ` : ""}
                  <span>{read.timeZone}</span>
                </p>
              </>
            ) : (
              <p className="body text-ink-muted">Time zone not set</p>
            )}
          </div>
          {own ? (
            <p className="small text-ink-muted">
              Edit your profile and status from the menu at the top right.
            </p>
          ) : (
            <div className="flex flex-col gap-100">
              <div>
                <button
                  type="button"
                  className={PRIMARY}
                  disabled={messaging}
                  onClick={() => void message()}
                >
                  {messaging && <Loader2 aria-hidden size={16} className="animate-spin" />}
                  Message
                </button>
              </div>
              {failure && (
                <p role="alert" className="small text-danger">
                  {failure}
                </p>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}
