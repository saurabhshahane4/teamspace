"use client";

import { Loader2, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { ChannelView } from "@/lib/contracts/channels";
import type { ErrorBody } from "@/lib/contracts/errors";
import type { WorkspaceRole } from "@/lib/contracts/messages";
import { useSupabase } from "@/lib/realtime/provider";
import { JoinRequests } from "./join-requests";
import { Avatar } from "./message-list";

interface Person {
  id: string;
  displayName: string;
  avatarColor: number;
  role: WorkspaceRole;
}

type Members = { kind: "loading" } | { kind: "error" } | { kind: "ready"; people: Person[] };
type Tab = "members" | "settings";

const BUTTON =
  "h-control rounded-md border border-ink-muted px-300 body-strong text-ink focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus disabled:opacity-50";
const PRIMARY =
  "flex h-control items-center gap-100 rounded-md bg-accent px-300 body-strong text-on-accent focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus disabled:opacity-50";
const INPUT =
  "h-input w-full rounded-md border border-ink-muted bg-surface px-200 text-ink read-only:opacity-70 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus";

interface MembersDialogProps {
  workspaceId: string;
  view: ChannelView;
  viewer: { id: string; role: WorkspaceRole };
  open: boolean;
  onClose: () => void;
  /** The channel changed (topic saved, someone added): the header shows the new view. */
  onViewChange: (view: ChannelView) => void;
  /** Bumped by join_request.created on the channel's topic (AC-33). */
  requestsVersion?: number;
}

/**
 * SCR-06 · Channel members + settings (AC-08, AC-10, AC-11). A modal; full-screen sheet below
 * `tablet`. Members are read under RLS (api.md §4); every change goes through the API. Role
 * variants: "Add people" for members of a private channel and for admins; guests get the
 * read-only list and "Leave channel" only (Q-S3-2). Presence arrives in Slice 6. Join requests
 * (Slice 7, AC-33): "Requests (n)" at the top of Members for non-guest members of a private
 * channel; opening the dialog re-reads them and the header count (slice-7.md Q-S7-17).
 */
export function MembersDialog(props: MembersDialogProps) {
  const { workspaceId, view, viewer, open, onClose, onViewChange, requestsVersion = 0 } = props;
  const supabase = useSupabase();
  const router = useRouter();
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const [tab, setTab] = useState<Tab>("members");
  const [members, setMembers] = useState<Members>({ kind: "loading" });
  const [adding, setAdding] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [confirmLeave, setConfirmLeave] = useState(false);

  const isMember = view.membership === "member";
  const isGuest = viewer.role === "guest";
  const canAdd =
    viewer.role === "admin" ||
    (viewer.role === "member" && isMember && view.visibility === "private");
  /** PRD §2.2: any channel member decides join requests, guests excepted (Q-S7-1, Q-S7-14). */
  const canDecide = isMember && !isGuest && view.visibility === "private";

  const loadMembers = useCallback(async () => {
    setMembers({ kind: "loading" });
    const { data, error } = await supabase
      .from("channel_member")
      .select("user_id, profile!channel_member_user_id_fkey(display_name, avatar_color)")
      .eq("channel_id", view.id);
    if (error) {
      setMembers({ kind: "error" });
      return;
    }
    const ids = (data ?? []).map((row) => row.user_id);
    const roles = new Map<string, WorkspaceRole>();
    if (ids.length > 0) {
      const { data: rows, error: rolesError } = await supabase
        .from("workspace_member")
        .select("user_id, role")
        .eq("workspace_id", workspaceId)
        .in("user_id", ids);
      if (rolesError) {
        setMembers({ kind: "error" });
        return;
      }
      for (const row of rows ?? []) roles.set(row.user_id, row.role);
    }
    const people = (data ?? [])
      .map((row) => ({
        id: row.user_id,
        displayName: row.profile?.display_name ?? "",
        avatarColor: row.profile?.avatar_color ?? 0,
        role: roles.get(row.user_id) ?? "member",
      }))
      .sort((a, b) => a.displayName.localeCompare(b.displayName));
    setMembers({ kind: "ready", people });
  }, [supabase, workspaceId, view.id]);

  /** Re-reads the ChannelView so the header's member and request counts follow the list. */
  const refreshView = useCallback(async () => {
    const response = await fetch(`/api/channels/${view.id}`, { cache: "no-store" });
    if (response.ok) onViewChange(ChannelView.parse(await response.json()));
  }, [view.id, onViewChange]);

  useEffect(() => {
    const el = dialog.current;
    if (!el) return;
    if (open && !el.open) {
      el.showModal();
      // Opening reads the current members under RLS, and the counts (Q-S7-17).
      void loadMembers();
      if (canDecide) void refreshView();
    }
    if (!open && el.open) el.close();
  }, [open, loadMembers, refreshView, canDecide]);

  async function add(person: Person) {
    setToast(null);
    try {
      const response = await fetch(`/api/channels/${view.id}/members`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ userId: person.id }),
      });
      if (response.ok || response.status === 409) {
        await Promise.all([loadMembers(), refreshView()]);
        return;
      }
      const error = await (response.json() as Promise<ErrorBody>).catch(() => null);
      setToast(error?.error.message ?? `Couldn't add ${person.displayName}. Try again.`);
    } catch {
      setToast(`Couldn't add ${person.displayName}. Try again.`);
    }
  }

  /**
   * AC-42: "Message" on a row starts, or opens, the one-to-one with that person. It stands in for
   * a profile card until Slice 13; everyone listed shares this channel with the viewer, so the
   * server always allows it (AC-44).
   */
  async function message(person: Person) {
    setToast(null);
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
      setToast(
        response.status === 404
          ? "You can't message that person."
          : `Couldn't start a conversation with ${person.displayName}. Try again.`,
      );
    } catch {
      setToast(`Couldn't start a conversation with ${person.displayName}. Try again.`);
    }
  }

  async function leave() {
    setToast(null);
    try {
      const response = await fetch(`/api/channels/${view.id}/leave`, { method: "POST" });
      if (response.ok) {
        setConfirmLeave(false);
        onClose();
        // The workspace home opens the next channel, or the empty state after the last one.
        router.push(`/w/${workspaceId}`);
        router.refresh();
        return;
      }
      const error = await (response.json() as Promise<ErrorBody>).catch(() => null);
      setToast(error?.error.message ?? "Couldn't leave the channel. Try again.");
    } catch {
      setToast("Couldn't leave the channel. Try again.");
    }
    setConfirmLeave(false);
  }

  function onTabKey(event: KeyboardEvent) {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    event.preventDefault();
    const next: Tab = tab === "members" ? "settings" : "members";
    setTab(next);
    document.getElementById(`${id}-tab-${next}`)?.focus();
  }

  return (
    <dialog
      ref={dialog}
      aria-labelledby={`${id}-title`}
      onClose={(event) => {
        // React passes the nested leave dialog's close up the tree; only this dialog's counts.
        if (event.target !== event.currentTarget) return;
        setTab("members");
        setAdding(false);
        setToast(null);
        onClose();
      }}
      className="m-0 h-full max-h-none w-full max-w-none bg-surface p-500 text-ink backdrop:bg-ink/40 tablet:m-auto tablet:h-auto tablet:max-h-[80dvh] tablet:max-w-md tablet:rounded-lg tablet:shadow-modal"
    >
      <div className="flex flex-col gap-400">
        <div className="flex items-center justify-between gap-200">
          <h2 id={`${id}-title`} className="title truncate">
            #{view.name}
          </h2>
          <button
            type="button"
            aria-label="Close"
            onClick={() => dialog.current?.close()}
            className="flex size-control items-center justify-center rounded-md text-ink-muted hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus"
          >
            <X aria-hidden size={16} />
          </button>
        </div>

        <div
          role="tablist"
          aria-label="Channel details"
          className="flex gap-200 border-b border-ink-muted"
        >
          {(["members", "settings"] as const).map((name) => (
            <button
              key={name}
              id={`${id}-tab-${name}`}
              type="button"
              role="tab"
              aria-selected={tab === name}
              aria-controls={`${id}-panel-${name}`}
              tabIndex={tab === name ? 0 : -1}
              onClick={() => setTab(name)}
              onKeyDown={onTabKey}
              className="-mb-px border-b-2 border-transparent px-200 py-100 body-strong text-ink-muted aria-selected:border-accent aria-selected:text-ink focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus"
            >
              {name === "members" ? "Members" : "Settings"}
            </button>
          ))}
        </div>

        {/* SCR-06 "Error": the reason in a toast; the list stays as it was. */}
        <div role="status" aria-live="polite">
          {toast && (
            <p className="body rounded-md bg-ink px-300 py-200 text-surface shadow-menu">{toast}</p>
          )}
        </div>

        {tab === "members" ? (
          <div
            id={`${id}-panel-members`}
            role="tabpanel"
            aria-labelledby={`${id}-tab-members`}
            className="flex flex-col gap-300"
          >
            {open && canDecide && (
              <JoinRequests
                channelId={view.id}
                version={requestsVersion}
                onToast={setToast}
                onDecided={async () => {
                  await Promise.all([loadMembers(), refreshView()]);
                }}
              />
            )}
            {canAdd &&
              (adding ? (
                <AddPeople
                  workspaceId={workspaceId}
                  members={members.kind === "ready" ? members.people : []}
                  onAdd={add}
                  onDone={() => setAdding(false)}
                />
              ) : (
                <div>
                  <button type="button" className={BUTTON} onClick={() => setAdding(true)}>
                    Add people
                  </button>
                </div>
              ))}
            <MemberList
              members={members}
              onRetry={loadMembers}
              viewerId={viewer.id}
              onMessage={message}
            />
          </div>
        ) : (
          <div
            id={`${id}-panel-settings`}
            role="tabpanel"
            aria-labelledby={`${id}-tab-settings`}
            className="flex flex-col gap-400"
          >
            <TopicForm view={view} editable={isMember && !isGuest} onSaved={onViewChange} />
            <div className="flex flex-col gap-100">
              <h3 className="body-strong">Privacy</h3>
              <p className="body text-ink-muted">
                {view.visibility === "private"
                  ? "Private: only people who are added can see it."
                  : "Public: anyone in the workspace can find and join it."}
              </p>
            </div>
            {isMember && (
              <div>
                <button
                  type="button"
                  onClick={() => setConfirmLeave(true)}
                  className="h-control rounded-md border border-danger px-300 body-strong text-danger focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus"
                >
                  Leave channel
                </button>
              </div>
            )}
          </div>
        )}
      </div>
      <LeaveDialog
        open={confirmLeave}
        view={view}
        onCancel={() => setConfirmLeave(false)}
        onConfirm={leave}
      />
    </dialog>
  );
}

function MemberList({
  members,
  onRetry,
  viewerId,
  onMessage,
}: {
  members: Members;
  onRetry: () => void;
  viewerId: string;
  onMessage: (person: Person) => void;
}) {
  if (members.kind === "loading") {
    return (
      <ul aria-label="Members" aria-busy className="flex flex-col gap-200">
        {[0, 1, 2].map((i) => (
          <li key={i} aria-hidden className="flex items-center gap-200">
            <span className="size-avatar rounded-md bg-ink-muted/20" />
            <span className="h-input w-1/2 rounded-sm bg-ink-muted/20" />
          </li>
        ))}
      </ul>
    );
  }
  if (members.kind === "error") {
    return (
      <div className="flex flex-col items-start gap-200">
        <p className="body">Couldn&apos;t load members</p>
        <button type="button" className={BUTTON} onClick={onRetry}>
          Retry
        </button>
      </div>
    );
  }
  return (
    <ul aria-label="Members" className="flex flex-col gap-200">
      {members.people.map((person) => (
        <li key={person.id} className="flex items-center gap-200">
          <Avatar name={person.displayName} color={person.avatarColor} userId={person.id} />
          <span className="body truncate">{person.displayName}</span>
          {person.role === "guest" && (
            <span className="small rounded-sm border border-ink-muted px-100 text-ink-muted">
              Guest
            </span>
          )}
          {person.id !== viewerId && (
            <button
              type="button"
              aria-label={`Message ${person.displayName}`}
              onClick={() => onMessage(person)}
              className="small ml-auto shrink-0 rounded-sm px-100 text-ink-muted underline-offset-2 hover:text-ink hover:underline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus"
            >
              Message
            </button>
          )}
        </li>
      ))}
    </ul>
  );
}

/**
 * SCR-06 "Add people" (AC-08): searches the workspace's members and admins by name; people
 * already in the channel read "In channel". Guests can only be added once invitations exist
 * (Slice 4, Q-S1-2), so they aren't offered.
 */
function AddPeople({
  workspaceId,
  members,
  onAdd,
  onDone,
}: {
  workspaceId: string;
  members: Person[];
  onAdd: (person: Person) => Promise<void>;
  onDone: () => void;
}) {
  const supabase = useSupabase();
  const id = useId();
  const [people, setPeople] = useState<Person[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [search, setSearch] = useState("");
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const { data, error } = await supabase
        .from("workspace_member")
        .select("user_id, role, profile!workspace_member_user_id_fkey(display_name, avatar_color)")
        .eq("workspace_id", workspaceId)
        .in("role", ["member", "admin"]);
      if (cancelled) return;
      if (error) {
        setFailed(true);
        return;
      }
      setPeople(
        (data ?? [])
          .map((row) => ({
            id: row.user_id,
            displayName: row.profile?.display_name ?? "",
            avatarColor: row.profile?.avatar_color ?? 0,
            role: row.role,
          }))
          .sort((a, b) => a.displayName.localeCompare(b.displayName)),
      );
    })();
    return () => {
      cancelled = true;
    };
  }, [supabase, workspaceId]);

  const inChannel = new Set(members.map((m) => m.id));
  const query = search.trim().toLowerCase();
  const matches = query
    ? (people ?? []).filter((p) => p.displayName.toLowerCase().includes(query))
    : [];

  return (
    <div className="flex flex-col gap-200">
      <div className="flex items-end gap-200">
        <div className="flex flex-1 flex-col gap-100">
          <label htmlFor={`${id}-search`} className="body-strong">
            Search people
          </label>
          <input
            id={`${id}-search`}
            type="search"
            autoComplete="off"
            className={INPUT}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <button type="button" className={BUTTON} onClick={onDone}>
          Done
        </button>
      </div>
      {failed ? (
        <p className="small text-danger">Couldn&apos;t load people. Close and try again.</p>
      ) : people === null ? (
        <p className="small text-ink-muted">Loading people…</p>
      ) : query && matches.length === 0 ? (
        <p className="small text-ink-muted">No people match &apos;{search.trim()}&apos;</p>
      ) : (
        query && (
          <ul aria-label="People" className="flex flex-col gap-200">
            {matches.map((person) => (
              <li key={person.id} className="flex items-center gap-200">
                <Avatar name={person.displayName} color={person.avatarColor} />
                <span className="body flex-1 truncate">{person.displayName}</span>
                {inChannel.has(person.id) ? (
                  <span className="small text-ink-muted">In channel</span>
                ) : (
                  <button
                    type="button"
                    aria-label={`Add ${person.displayName}`}
                    disabled={busy !== null}
                    className={PRIMARY}
                    onClick={async () => {
                      setBusy(person.id);
                      await onAdd(person);
                      setBusy(null);
                    }}
                  >
                    {busy === person.id && (
                      <Loader2 aria-hidden size={16} className="animate-spin" />
                    )}
                    Add
                  </button>
                )}
              </li>
            ))}
          </ul>
        )
      )}
    </div>
  );
}

/** SCR-06 Settings · topic (AC-11): channel members save it through PATCH; empty clears it. */
function TopicForm({
  view,
  editable,
  onSaved,
}: {
  view: ChannelView;
  editable: boolean;
  onSaved: (view: ChannelView) => void;
}) {
  const id = useId();
  const [topic, setTopic] = useState(view.topic ?? "");
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  if (!editable) {
    return (
      <div className="flex flex-col gap-100">
        <h3 className="body-strong">Topic</h3>
        <p className="body text-ink-muted">{view.topic || "No topic"}</p>
      </div>
    );
  }

  async function save() {
    setSaving(true);
    setMessage(null);
    try {
      const response = await fetch(`/api/channels/${view.id}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ topic }),
      });
      if (response.ok) {
        onSaved(ChannelView.parse(await response.json()));
        setMessage({ ok: true, text: "Topic saved" });
      } else {
        const error = await (response.json() as Promise<ErrorBody>).catch(() => null);
        setMessage({
          ok: false,
          text:
            error?.error.code === "validation_failed"
              ? "Topics can be up to 250 characters."
              : (error?.error.message ?? "Couldn't save the topic. Try again."),
        });
      }
    } catch {
      setMessage({ ok: false, text: "Couldn't save the topic. Try again." });
    } finally {
      setSaving(false);
    }
  }

  return (
    <form
      className="flex flex-col gap-100"
      aria-busy={saving}
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      <label htmlFor={`${id}-topic`} className="body-strong">
        Topic
      </label>
      <input
        id={`${id}-topic`}
        className={INPUT}
        value={topic}
        maxLength={250}
        autoComplete="off"
        readOnly={saving}
        onChange={(e) => {
          setTopic(e.target.value);
          setMessage(null);
        }}
      />
      <div className="flex items-center gap-200">
        <button type="submit" disabled={saving} className={PRIMARY}>
          {saving && <Loader2 aria-hidden size={16} className="animate-spin" />}
          Save topic
        </button>
        <p
          role="status"
          className={`small ${message?.ok === false ? "text-danger" : "text-ink-muted"}`}
        >
          {message?.text}
        </p>
      </div>
    </form>
  );
}

/** SCR-06 "Leave confirm" (AC-10): private channels warn that only being added brings you back. */
function LeaveDialog({
  open,
  view,
  onCancel,
  onConfirm,
}: {
  open: boolean;
  view: ChannelView;
  onCancel: () => void;
  onConfirm: () => Promise<void>;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const id = useId();
  const [leaving, setLeaving] = useState(false);

  useEffect(() => {
    const el = dialog.current;
    if (!el) return;
    if (open && !el.open) el.showModal();
    if (!open && el.open) el.close();
  }, [open]);

  return (
    <dialog
      ref={dialog}
      role="alertdialog"
      aria-labelledby={`${id}-title`}
      aria-describedby={view.visibility === "private" ? `${id}-warning` : undefined}
      onClose={onCancel}
      className="m-auto w-full max-w-md rounded-lg bg-surface p-500 text-ink shadow-modal backdrop:bg-ink/40"
    >
      <h2 id={`${id}-title`} className="title">
        Leave #{view.name}?
      </h2>
      {view.visibility === "private" && (
        <p id={`${id}-warning`} className="body mt-200 text-ink-muted">
          You&apos;ll need to be added again to return
        </p>
      )}
      <div className="mt-400 flex justify-end gap-200">
        <button type="button" onClick={onCancel} className={BUTTON}>
          Cancel
        </button>
        <button
          type="button"
          disabled={leaving}
          onClick={async () => {
            setLeaving(true);
            await onConfirm();
            setLeaving(false);
          }}
          className="flex h-control items-center gap-100 rounded-md bg-danger px-300 body-strong text-on-danger focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus disabled:opacity-50"
        >
          {leaving && <Loader2 aria-hidden size={16} className="animate-spin" />}
          Leave
        </button>
      </div>
    </dialog>
  );
}
