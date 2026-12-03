"use client";

import { Loader2 } from "lucide-react";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import type { ErrorBody } from "@/lib/contracts/errors";
import type { InviteLinkCreated } from "@/lib/contracts/invite-links";
import { useSupabase } from "@/lib/realtime/provider";

// The same control styles as SCR-06 (members-dialog.tsx).
const BUTTON =
  "h-control rounded-md border border-ink-muted px-300 body-strong text-ink focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus disabled:opacity-50";
const PRIMARY =
  "flex h-control items-center gap-100 rounded-md bg-accent px-300 body-strong text-on-accent focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus disabled:opacity-50";
const INPUT =
  "h-input w-full rounded-md border border-ink-muted bg-surface px-200 text-ink read-only:opacity-70 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus";

interface Row {
  id: string;
  role: "member" | "guest";
  expiresAt: string;
  maxUses: number | null;
  useCount: number;
  createdBy: string;
}

type Links = { kind: "loading" } | { kind: "error" } | { kind: "ready"; rows: Row[] };

const roleLabel = { guest: "Guest", member: "Member" } as const;

function describe(row: Row) {
  const uses =
    row.maxUses === null
      ? `${row.useCount} ${row.useCount === 1 ? "use" : "uses"}`
      : `${row.useCount} of ${row.maxUses} uses`;
  const expires = new Date(row.expiresAt).toLocaleDateString(undefined, {
    day: "numeric",
    month: "short",
  });
  return `${roleLabel[row.role]} · ${uses} · Expires ${expires} · Created by ${row.createdBy}`;
}

/**
 * SCR-06 Settings · "Invite link" (Slice 15; AC-73, AC-74; docs/screens.md). Admins only, in
 * channels. The form creates a link through the API, which returns the full link once; it stays
 * in a read-only field with Copy until the dialog closes. Active links are read under RLS
 * (admins only, never the hash; api.md §4) and revoked through the API after a confirm.
 */
export function InviteLinks({ channelId }: { channelId: string }) {
  const supabase = useSupabase();
  const id = useId();
  const [role, setRole] = useState<"guest" | "member">("guest");
  const [days, setDays] = useState<1 | 7 | 30>(7);
  const [maxUses, setMaxUses] = useState("");
  const [creating, setCreating] = useState(false);
  const [fields, setFields] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [links, setLinks] = useState<Links>({ kind: "loading" });
  const [revoking, setRevoking] = useState<Row | null>(null);
  const [status, setStatus] = useState<string | null>(null);

  const load = useCallback(async () => {
    const { data, error: readError } = await supabase
      .from("channel_invite_link")
      .select(
        "id, role, expires_at, max_uses, use_count, profile!channel_invite_link_created_by_fkey(display_name)",
      )
      .eq("channel_id", channelId)
      .is("revoked_at", null)
      .gt("expires_at", new Date().toISOString())
      .order("created_at", { ascending: false });
    if (readError) {
      setLinks({ kind: "error" });
      return;
    }
    const rows = (data ?? [])
      .map((link) => ({
        id: link.id,
        role: link.role as Row["role"],
        expiresAt: link.expires_at,
        maxUses: link.max_uses,
        useCount: link.use_count,
        createdBy: link.profile?.display_name ?? "an admin",
      }))
      // Used up: shown nowhere (api.md §4).
      .filter((row) => row.maxUses === null || row.useCount < row.maxUses);
    setLinks({ kind: "ready", rows });
  }, [supabase, channelId]);

  useEffect(() => {
    // The first read; a refresh re-reads after creating or revoking.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  async function create() {
    setCreating(true);
    setFields({});
    setError(null);
    setStatus(null);
    const limit = maxUses.trim() === "" ? undefined : Number(maxUses);
    if (limit !== undefined && (!Number.isInteger(limit) || limit < 1 || limit > 500)) {
      setFields({ maxUses: "Enter a whole number from 1 to 500, or leave it empty." });
      setCreating(false);
      return;
    }
    try {
      const response = await fetch(`/api/channels/${channelId}/invite-links`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ role, expiresInDays: days, maxUses: limit }),
      });
      if (response.status === 201) {
        const body = (await response.json()) as InviteLinkCreated;
        setCreated(body.url);
        setCopied(false);
        setMaxUses("");
        await load();
      } else {
        const body = (await response.json().catch(() => null)) as ErrorBody | null;
        if (body?.error.code === "validation_failed" && body.error.fields)
          setFields(body.error.fields);
        else if (body?.error.code === "rate_limited")
          setError("Too many links were created in the last hour. Try again later.");
        else setError(body?.error.message ?? "Couldn't create the link. Try again.");
      }
    } catch {
      setError("Couldn't create the link. Check your connection and try again.");
    } finally {
      setCreating(false);
    }
  }

  async function copy() {
    if (!created) return;
    try {
      await navigator.clipboard.writeText(created);
      setCopied(true);
      setStatus("Link copied");
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setStatus("Couldn't copy. Select the link and copy it.");
    }
  }

  async function revoke(row: Row) {
    try {
      const response = await fetch(`/api/invite-links/${row.id}/revoke`, { method: "POST" });
      if (response.status === 204 || response.status === 404) {
        setStatus("Link revoked");
        await load();
      } else {
        const body = (await response.json().catch(() => null)) as ErrorBody | null;
        setStatus(body?.error.message ?? "Couldn't revoke the link. Try again.");
      }
    } catch {
      setStatus("Couldn't revoke the link. Try again.");
    } finally {
      setRevoking(null);
    }
  }

  return (
    <section aria-labelledby={`${id}-heading`} className="flex flex-col gap-300">
      <div className="flex flex-col gap-050">
        <h3 id={`${id}-heading`} className="body-strong">
          Invite link
        </h3>
        <p className="small text-ink-muted">
          Anyone with the link can join this channel. People new to the workspace get an invitation
          email first.
        </p>
      </div>

      <form
        className="flex flex-col gap-200"
        aria-busy={creating}
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          void create();
        }}
      >
        <div className="flex flex-col gap-200 tablet:flex-row">
          <div className="flex flex-1 flex-col gap-050">
            <label htmlFor={`${id}-role`} className="small text-ink-muted">
              New people join as
            </label>
            <select
              id={`${id}-role`}
              className={INPUT}
              value={role}
              disabled={creating}
              onChange={(e) => setRole(e.target.value as "guest" | "member")}
            >
              <option value="guest">Guest</option>
              <option value="member">Member</option>
            </select>
          </div>
          <div className="flex flex-1 flex-col gap-050">
            <label htmlFor={`${id}-days`} className="small text-ink-muted">
              Expires after
            </label>
            <select
              id={`${id}-days`}
              className={INPUT}
              value={days}
              disabled={creating}
              onChange={(e) => setDays(Number(e.target.value) as 1 | 7 | 30)}
            >
              <option value={1}>1 day</option>
              <option value={7}>7 days</option>
              <option value={30}>30 days</option>
            </select>
          </div>
        </div>
        <div className="flex flex-col gap-050">
          <label htmlFor={`${id}-uses`} className="small text-ink-muted">
            Limit uses (optional)
          </label>
          <input
            id={`${id}-uses`}
            inputMode="numeric"
            autoComplete="off"
            className={INPUT}
            value={maxUses}
            readOnly={creating}
            placeholder="No limit"
            aria-invalid={fields.maxUses ? true : undefined}
            aria-describedby={fields.maxUses ? `${id}-uses-error` : undefined}
            onChange={(e) => setMaxUses(e.target.value)}
          />
          {fields.maxUses && (
            <p id={`${id}-uses-error`} className="small text-danger">
              {fields.maxUses}
            </p>
          )}
        </div>
        <div className="flex items-center gap-200">
          <button type="submit" disabled={creating} className={PRIMARY}>
            {creating && <Loader2 aria-hidden size={16} className="animate-spin" />}
            Create link
          </button>
          {error && (
            <p role="alert" className="small text-danger">
              {error}
            </p>
          )}
        </div>
      </form>

      {created && (
        <div className="flex flex-col gap-100">
          <label htmlFor={`${id}-url`} className="small text-ink-muted">
            New invite link
          </label>
          <div className="flex gap-200">
            <input
              id={`${id}-url`}
              readOnly
              value={created}
              className={`${INPUT} min-w-0 flex-1`}
              onFocus={(e) => e.target.select()}
            />
            <button type="button" onClick={() => void copy()} className={BUTTON}>
              {copied ? "Copied" : "Copy"}
            </button>
          </div>
          <p className="small text-ink-muted">Copy this link now. It won&apos;t be shown again.</p>
        </div>
      )}

      <p role="status" aria-live="polite" className="small text-ink-muted">
        {status}
      </p>

      <div className="flex flex-col gap-100">
        <h4 id={`${id}-active`} className="small text-ink-muted">
          Active invite links
        </h4>
        {links.kind === "loading" && <p className="small text-ink-muted">Loading…</p>}
        {links.kind === "error" && (
          <p className="small text-danger">
            Couldn&apos;t load the links.{" "}
            <button type="button" className="underline" onClick={() => void load()}>
              Try again
            </button>
          </p>
        )}
        {links.kind === "ready" && links.rows.length === 0 && (
          <p className="small text-ink-muted">No active links.</p>
        )}
        {links.kind === "ready" && links.rows.length > 0 && (
          <ul aria-labelledby={`${id}-active`} className="flex flex-col gap-100">
            {links.rows.map((row) => (
              <li
                key={row.id}
                className="flex flex-col gap-100 rounded-md border border-ink-muted p-200 tablet:flex-row tablet:items-center"
              >
                <span className="small min-w-0 flex-1 text-ink">{describe(row)}</span>
                <button
                  type="button"
                  aria-label={`Revoke link: ${describe(row)}`}
                  onClick={() => setRevoking(row)}
                  className={`${BUTTON} self-start`}
                >
                  Revoke
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      <RevokeDialog
        row={revoking}
        onCancel={() => setRevoking(null)}
        onConfirm={(row) => revoke(row)}
      />
    </section>
  );
}

/** SCR-06 revoke confirm (AC-74). */
function RevokeDialog({
  row,
  onCancel,
  onConfirm,
}: {
  row: Row | null;
  onCancel: () => void;
  onConfirm: (row: Row) => Promise<void>;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const id = useId();
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const el = dialog.current;
    if (!el) return;
    if (row && !el.open) el.showModal();
    if (!row && el.open) el.close();
  }, [row]);

  return (
    <dialog
      data-sheet="bottom"
      ref={dialog}
      role="alertdialog"
      aria-labelledby={`${id}-title`}
      aria-describedby={`${id}-body`}
      onClose={onCancel}
      className="m-auto w-full max-w-md rounded-lg bg-surface p-500 text-ink shadow-modal backdrop:bg-ink/40"
    >
      <h2 id={`${id}-title`} className="title">
        Revoke this link?
      </h2>
      <p id={`${id}-body`} className="body mt-200 text-ink-muted">
        People who haven&apos;t used it yet won&apos;t be able to join, and invitation emails sent
        through it stop working.
      </p>
      <div className="mt-400 flex justify-end gap-200">
        <button type="button" onClick={onCancel} className={BUTTON}>
          Cancel
        </button>
        <button
          type="button"
          disabled={busy || !row}
          onClick={async () => {
            if (!row) return;
            setBusy(true);
            await onConfirm(row);
            setBusy(false);
          }}
          className="flex h-control items-center gap-100 rounded-md bg-danger px-300 body-strong text-on-danger focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus disabled:opacity-50"
        >
          {busy && <Loader2 aria-hidden size={16} className="animate-spin" />}
          Revoke
        </button>
      </div>
    </dialog>
  );
}
