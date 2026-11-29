"use client";

import { Loader2, X } from "lucide-react";
import { useRouter } from "next/navigation";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { Avatar } from "@/components/channel/message-list";
import type { WorkspaceRole } from "@/lib/contracts/messages";
import { usePresence } from "@/lib/presence/provider";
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
  children,
}: {
  workspaceId: string;
  viewerId: string;
  children: ReactNode;
}) {
  const [target, setTarget] = useState<{ id: string; name: string } | null>(null);
  const opener = useRef<HTMLElement | null>(null);
  const api = useMemo<CardApi>(
    () => ({
      open: (person, from) => {
        opener.current = from ?? (document.activeElement as HTMLElement | null);
        setTarget(person);
      },
    }),
    [],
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

/** A person's name as a button that opens their card (keyboard: Enter or Space). */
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
  if (!card) return <span className={className}>{name}</span>;
  return (
    <button
      type="button"
      aria-haspopup="dialog"
      onClick={(event) => card.open({ id: userId, name }, event.currentTarget)}
      className={`min-w-0 truncate rounded-sm text-left hover:underline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus ${className}`}
    >
      {name}
    </button>
  );
}

/**
 * An avatar that opens the person's card on a click. A pointer shortcut only: the name beside it is
 * a button and the keyboard route to the same card, so the avatar has no tab stop of its own.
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
  if (!card) return <>{children}</>;
  return (
    <span
      role="presentation"
      onClick={() => card.open({ id: userId, name }, null)}
      className="flex shrink-0 cursor-pointer self-start"
    >
      {children}
    </span>
  );
}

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
    (async () => {
      const [profile, member] = await Promise.all([
        supabase
          .from("profile")
          .select("display_name, avatar_color, title, time_zone")
          .eq("id", person.id)
          .maybeSingle(),
        supabase
          .from("workspace_member")
          .select("role")
          .eq("workspace_id", workspaceId)
          .eq("user_id", person.id)
          .maybeSingle(),
      ]);
      if (cancelled) return;
      if (profile.error) return setRead({ state: "error" });
      // No row: the viewer can't read this profile (AC-09), or it doesn't exist.
      if (!profile.data) return setRead({ state: "unavailable" });
      setRead({
        state: "ready",
        displayName: profile.data.display_name,
        avatarColor: profile.data.avatar_color,
        title: profile.data.title,
        timeZone: profile.data.time_zone,
        role: member.data?.role ?? null,
      });
    })().catch(() => {
      if (!cancelled) setRead({ state: "error" });
    });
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
    try {
      const response = await fetch(`/api/workspaces/${workspaceId}/dms`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ userIds: [person.id] }),
      });
      if (response.ok) {
        const conversation = (await response.json()) as { id: string };
        onClose();
        router.push(`/w/${workspaceId}/c/${conversation.id}`);
        router.refresh();
        return;
      }
      setFailure(
        response.status === 404
          ? "You can't message that person."
          : "Couldn't start a conversation. Try again.",
      );
    } catch {
      setFailure("Couldn't start a conversation. Try again.");
    } finally {
      setMessaging(false);
    }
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
