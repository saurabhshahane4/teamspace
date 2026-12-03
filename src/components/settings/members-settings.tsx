"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import { Avatar } from "@/components/channel/message-list";
import { primaryButtonClass, inputClass } from "@/components/auth/form-styles";
import { SaveStatus, sendJson, useAutosave } from "@/components/settings/autosave";
import type { MemberRow } from "@/lib/contracts/settings";
import { lastActiveText } from "@/lib/settings/relative";

const SECONDARY =
  "flex h-control items-center justify-center rounded-md border border-ink-muted px-300 body-strong text-ink disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus";

type Load = { kind: "loading" } | { kind: "error" } | { kind: "ready"; members: MemberRow[] };

/**
 * SCR-15 · Members (AC-71, admins only): everyone with role, status and last active, searchable by
 * name or email. Role and status changes save on their own; a refused one (the last admin) shows
 * inline and the row keeps what it had (AC-72). A table from 768 px, cards below.
 */
export function MembersSettings({
  workspaceId,
  viewerId,
}: {
  workspaceId: string;
  viewerId: string;
}) {
  const id = useId();
  const [q, setQ] = useState("");
  const [load, setLoad] = useState<Load>({ kind: "loading" });
  const [confirming, setConfirming] = useState<MemberRow | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const [now] = useState(() => Date.now());

  const read = useCallback(
    async (query: string) => {
      const result = await sendJson<{ members: MemberRow[] }>(
        "GET",
        `/api/workspaces/${workspaceId}/members${query ? `?q=${encodeURIComponent(query)}` : ""}`,
      );
      setLoad(
        result.ok && result.data
          ? { kind: "ready", members: result.data.members }
          : { kind: "error" },
      );
    },
    [workspaceId],
  );

  // Search as the person types, after a short pause.
  useEffect(() => {
    const timer = setTimeout(() => void read(q.trim()), q ? 200 : 0);
    return () => clearTimeout(timer);
  }, [q, read]);

  useEffect(() => {
    if (confirming) dialog.current?.showModal();
  }, [confirming]);

  return (
    <div className="flex flex-col gap-400">
      <div className="flex max-w-md flex-col gap-100">
        <label htmlFor={`${id}-q`} className="body-strong">
          Search members
        </label>
        <input
          id={`${id}-q`}
          type="search"
          value={q}
          maxLength={80}
          placeholder="Search by name or email"
          onChange={(event) => setQ(event.target.value)}
          className={inputClass}
        />
      </div>

      {load.kind === "loading" && <p className="body text-ink-muted">Loading members…</p>}
      {load.kind === "error" && (
        <p role="alert" className="body text-danger">
          Couldn&apos;t load the members. Try again.
        </p>
      )}
      {load.kind === "ready" && load.members.length === 0 && (
        <p className="body text-ink-muted">No one matches.</p>
      )}
      {load.kind === "ready" && load.members.length > 0 && (
        <ul
          aria-label="Members"
          data-members
          className="flex flex-col divide-y divide-ink-muted/40 rounded-lg border border-ink-muted"
        >
          {load.members.map((member) => (
            <MemberItem
              key={`${member.userId}:${member.role}:${member.status}`} // the row starts over when the list changes it
              member={member}
              workspaceId={workspaceId}
              isSelf={member.userId === viewerId}
              now={now}
              onChanged={() => void read(q.trim())}
              onDeactivate={() => setConfirming(member)}
            />
          ))}
        </ul>
      )}

      <dialog
        data-sheet="bottom"
        ref={dialog}
        aria-labelledby={`${id}-confirm`}
        onClose={() => setConfirming(null)}
        className="m-auto w-full max-w-md rounded-lg bg-surface p-500 text-ink shadow-modal backdrop:bg-ink/40"
      >
        {confirming && (
          <ConfirmDeactivate
            member={confirming}
            workspaceId={workspaceId}
            titleId={`${id}-confirm`}
            onDone={() => {
              dialog.current?.close();
              void read(q.trim());
            }}
            onCancel={() => dialog.current?.close()}
          />
        )}
      </dialog>
    </div>
  );
}

function MemberItem({
  member,
  workspaceId,
  isSelf,
  now,
  onChanged,
  onDeactivate,
}: {
  member: MemberRow;
  workspaceId: string;
  isSelf: boolean;
  now: number;
  onChanged: () => void;
  onDeactivate: () => void;
}) {
  const id = useId();
  const [role, setRole] = useState(member.role);
  const { state, run } = useAutosave();
  const deactivated = member.status === "deactivated";

  async function changeRole(next: "member" | "admin") {
    const previous = role;
    setRole(next);
    const result = await run(() =>
      sendJson("PATCH", `/api/workspaces/${workspaceId}/members/${member.userId}`, { role: next }),
    );
    if (result.ok) onChanged();
    else setRole(previous); // the previous role comes back
  }

  async function reactivate() {
    const result = await run(() =>
      sendJson("PATCH", `/api/workspaces/${workspaceId}/members/${member.userId}`, {
        status: "active",
      }),
    );
    if (result.ok) onChanged();
  }

  return (
    <li
      data-member={member.userId}
      data-status={member.status}
      className="grid grid-cols-[auto_1fr] items-center gap-x-300 gap-y-200 p-300 tablet:grid-cols-[minmax(0,2fr)_minmax(0,2fr)_9rem_7rem_9rem_9rem] tablet:gap-y-0"
    >
      <div className="flex min-w-0 items-center gap-200 max-tablet:col-span-2">
        <Avatar name={member.displayName} color={1} person={member.userId} />
        <span className="body-strong min-w-0 truncate">
          {member.displayName}
          {isSelf && <span className="small text-ink-muted"> (you)</span>}
        </span>
      </div>
      <span className="body min-w-0 truncate text-ink-muted max-tablet:col-span-2">
        {member.email}
      </span>
      <div className="flex flex-col gap-100 max-tablet:col-span-2">
        <label htmlFor={`${id}-role`} className="small text-ink-muted tablet:sr-only">
          Role
        </label>
        {member.role === "guest" || deactivated ? (
          <span className="body capitalize" id={`${id}-role`}>
            {member.role}
          </span>
        ) : (
          <select
            id={`${id}-role`}
            value={role}
            onChange={(event) => void changeRole(event.target.value as "member" | "admin")}
            className="h-input rounded-md border border-ink-muted bg-surface px-200 text-ink focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus"
          >
            <option value="member">Member</option>
            <option value="admin">Admin</option>
          </select>
        )}
      </div>
      <span className="body max-tablet:col-span-2">
        <span className="small text-ink-muted tablet:sr-only">Status: </span>
        {deactivated ? "Deactivated" : "Active"}
      </span>
      <span className="body text-ink-muted max-tablet:col-span-2">
        <span className="small tablet:sr-only">Last active: </span>
        {lastActiveText(member.lastActiveAt, now)}
      </span>
      <div className="flex flex-col items-start gap-100 max-tablet:col-span-2">
        {deactivated ? (
          <button type="button" className={SECONDARY} onClick={() => void reactivate()}>
            Reactivate
          </button>
        ) : (
          <button
            type="button"
            className={SECONDARY}
            disabled={isSelf}
            aria-describedby={isSelf ? `${id}-self` : undefined}
            onClick={onDeactivate}
          >
            Deactivate
          </button>
        )}
        {isSelf && (
          <span id={`${id}-self`} className="small text-ink-muted">
            Ask another admin to deactivate you.
          </span>
        )}
      </div>
      <div className="col-span-2 tablet:col-span-6">
        <SaveStatus state={state} />
      </div>
    </li>
  );
}

function ConfirmDeactivate({
  member,
  workspaceId,
  titleId,
  onDone,
  onCancel,
}: {
  member: MemberRow;
  workspaceId: string;
  titleId: string;
  onDone: () => void;
  onCancel: () => void;
}) {
  const { state, run } = useAutosave();
  async function confirm() {
    const result = await run(() =>
      sendJson("PATCH", `/api/workspaces/${workspaceId}/members/${member.userId}`, {
        status: "deactivated",
      }),
    );
    if (result.ok) onDone();
  }
  return (
    <div className="flex flex-col gap-300">
      <h2 id={titleId} className="title">
        Deactivate {member.displayName}?
      </h2>
      <p className="body">
        They will be signed out of this workspace and lose access to everything in it. Their
        messages stay and show &ldquo;deactivated&rdquo;. You can reactivate them later.
      </p>
      <SaveStatus state={state} />
      <div className="flex justify-end gap-200">
        <button type="button" className={SECONDARY} onClick={onCancel}>
          Cancel
        </button>
        <button
          type="button"
          className={primaryButtonClass}
          disabled={state.status === "saving"}
          onClick={() => void confirm()}
        >
          Deactivate
        </button>
      </div>
    </div>
  );
}
