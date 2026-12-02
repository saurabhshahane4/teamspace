"use client";

import { Hash, Loader2, Lock, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { z } from "zod";
import type { ChannelVisibility } from "@/lib/contracts/channels";
import { ERRORS, type ErrorBody } from "@/lib/contracts/errors";
import type { InvitationSent } from "@/lib/contracts/invitations";
import { useReturnTo } from "@/lib/navigation/provider";

const input =
  "h-input w-full rounded-md border border-ink-muted bg-surface px-200 text-ink read-only:opacity-70 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus";
const secondaryButton =
  "flex h-control items-center gap-100 rounded-md border border-ink-muted px-300 body-strong text-ink focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus disabled:opacity-50";

const INVALID_EMAIL = "Enter a valid email";
const GUEST_HINT = "Pick at least one channel for a guest.";
const EMAIL_NOT_SENT = "Invitation saved but the email didn't send. Use Resend.";

type Role = "member" | "guest";

const ROLES: { value: Role; label: string }[] = [
  { value: "member", label: "Member" },
  { value: "guest", label: "Guest" },
];

export interface PendingInvitation {
  id: string;
  email: string;
  role: Role;
  expiresAt: string;
  /** Pending and past `expires_at` when the page was read (AC-30). */
  expired: boolean;
  /** Names of the invited channels; null for one the admin can't read (AC-07). */
  channels: (string | null)[];
}

interface Invitee {
  email: string;
  error: string | null;
}

interface InviteDialogProps {
  workspaceId: string;
  channels: { id: string; name: string; visibility: ChannelVisibility }[];
  pending: PendingInvitation[];
}

const isEmail = (value: string) => z.email().safeParse(value).success;

/** "3 Dec 2026"; UTC so the server's and the browser's render agree. */
const formatDate = (iso: string) =>
  new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeZone: "UTC" }).format(new Date(iso));

/**
 * SCR-12 · Invite people (AC-28, AC-29, AC-30). Emails become chips (Enter or comma); an invalid
 * one shows "Enter a valid email" on its chip. Member is selected; Guest shows the channel picker
 * and "Send invites" stays disabled until a channel is picked (J-14 X1). The API takes one email
 * per request (Q-S4-6), so each chip is sent on its own: sent chips go, refused ones stay with
 * their message ("Already a member", J-14 X2). A toast confirms; the pending list re-reads with
 * expiry dates, "Expired" and "Resend". A modal; full-screen sheet below `tablet`. Closing goes
 * back where the person came from, else to the last conversation or #general, in one navigation
 * (never through /w/:id, whose redirect blanks the screen: useReturnTo).
 */
export function InviteDialog({ workspaceId, channels, pending }: InviteDialogProps) {
  const router = useRouter();
  const returnTo = useReturnTo(workspaceId);
  const dialog = useRef<HTMLDialogElement>(null);
  const id = useId();
  const [draft, setDraft] = useState("");
  const [invitees, setInvitees] = useState<Invitee[]>([]);
  const [role, setRole] = useState<Role>("member");
  const [channelIds, setChannelIds] = useState<string[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [resending, setResending] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [toast, setToast] = useState("");

  useEffect(() => {
    const el = dialog.current;
    if (el && !el.open) el.showModal();
  }, []);

  const needsChannel = role === "guest" && channelIds.length === 0;
  const sendable = invitees.some((i) => !i.error) || isEmail(draft.trim());
  const canSend = sendable && !needsChannel && !submitting;

  /** Adds the typed addresses as chips; returns the list including them. */
  function commitDraft(text = draft): Invitee[] {
    const added = text
      .split(/[,\s]+/)
      .map((e) => e.trim().toLowerCase())
      .filter(Boolean);
    const next = [...invitees];
    for (const email of added) {
      if (next.some((i) => i.email === email)) continue;
      next.push({ email, error: isEmail(email) ? null : INVALID_EMAIL });
    }
    setInvitees(next);
    setDraft("");
    return next;
  }

  function onDraftKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Enter" || event.key === ",") {
      event.preventDefault();
      if (draft.trim()) commitDraft();
    } else if (event.key === "Backspace" && !draft && invitees.length > 0) {
      setInvitees(invitees.slice(0, -1));
    }
  }

  function remove(email: string) {
    setInvitees((list) => list.filter((i) => i.email !== email));
  }

  function toggleChannel(channelId: string, checked: boolean) {
    setChannelIds((ids) =>
      checked ? [...ids, channelId] : ids.filter((existing) => existing !== channelId),
    );
  }

  function confirm(sent: number, notEmailed: number) {
    if (notEmailed > 0) setToast(EMAIL_NOT_SENT);
    else if (sent === 1) setToast("Invitation sent");
    else if (sent > 1) setToast(`${sent} invitations sent`);
  }

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    const list = draft.trim() ? commitDraft() : invitees;
    if (needsChannel || submitting) return;
    const toSend = list.filter((i) => !i.error);
    if (toSend.length === 0) return;

    setSubmitting(true);
    setFormError(null);
    setToast("");
    const results = new Map<string, string | null>();
    let sent = 0;
    let notEmailed = 0;
    for (const invitee of toSend) {
      try {
        const response = await fetch(`/api/workspaces/${workspaceId}/invitations`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            email: invitee.email,
            role,
            ...(role === "guest" ? { channelIds } : {}),
          }),
        });
        if (response.ok) {
          const invitation = (await response.json()) as InvitationSent;
          sent += 1;
          if (!invitation.emailSent) notEmailed += 1;
          results.set(invitee.email, null);
          continue;
        }
        const body = await (response.json() as Promise<ErrorBody>).catch(() => null);
        const code = body?.error.code;
        if (code === "already_member") results.set(invitee.email, "Already a member");
        else if (code === "validation_failed" && body?.error.fields?.channelIds) {
          setFormError("Pick channels of this workspace.");
          results.set(invitee.email, "Not sent");
        } else if (code === "validation_failed") results.set(invitee.email, INVALID_EMAIL);
        else if (code === "rate_limited") {
          setFormError(ERRORS.rate_limited.message);
          results.set(invitee.email, "Not sent");
        } else results.set(invitee.email, "Couldn't send. Try again.");
      } catch {
        results.set(invitee.email, "Couldn't send. Check your connection and try again.");
      }
    }

    setInvitees((current) =>
      current
        .filter((i) => results.get(i.email) !== null)
        .map((i) => (results.has(i.email) ? { ...i, error: results.get(i.email) ?? null } : i)),
    );
    setSubmitting(false);
    confirm(sent, notEmailed);
    if (sent > 0) router.refresh();
  }

  async function resend(invitation: PendingInvitation) {
    if (resending) return;
    setResending(invitation.id);
    setFormError(null);
    setToast("");
    try {
      const response = await fetch(`/api/invitations/${invitation.id}/resend`, { method: "POST" });
      if (response.ok) {
        const sent = (await response.json()) as InvitationSent;
        confirm(1, sent.emailSent ? 0 : 1);
        router.refresh();
      } else {
        const body = await (response.json() as Promise<ErrorBody>).catch(() => null);
        setFormError(
          body?.error.code === "rate_limited"
            ? ERRORS.rate_limited.message
            : `Couldn't resend to ${invitation.email}. Try again.`,
        );
      }
    } catch {
      setFormError(`Couldn't resend to ${invitation.email}. Check your connection and try again.`);
    } finally {
      setResending(null);
    }
  }

  return (
    <dialog
      ref={dialog}
      aria-labelledby={`${id}-title`}
      onClose={returnTo.close}
      className="m-0 h-full max-h-none w-full max-w-none overflow-y-auto bg-surface p-500 text-ink backdrop:bg-ink/40 tablet:m-auto tablet:h-fit tablet:max-h-[90dvh] tablet:max-w-lg tablet:rounded-lg tablet:shadow-modal"
    >
      <div className="flex flex-col gap-500">
        <div className="flex items-start justify-between gap-200">
          <h2 id={`${id}-title`} className="title">
            Invite people
          </h2>
          <button
            type="button"
            aria-label="Close"
            onClick={() => dialog.current?.close()}
            className="rounded-sm p-100 text-ink-muted focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus"
          >
            <X aria-hidden size={20} />
          </button>
        </div>

        <form
          className="flex flex-col gap-400"
          onSubmit={onSubmit}
          noValidate
          aria-busy={submitting}
        >
          <div className="flex flex-col gap-100">
            <label htmlFor={`${id}-emails`} className="body-strong">
              Email addresses
            </label>
            <span id={`${id}-emails-hint`} className="small text-ink-muted">
              Press Enter or comma after each address.
            </span>
            {invitees.length > 0 && (
              <ul aria-label="Invitees" className="flex flex-wrap gap-100">
                {invitees.map((invitee) => (
                  <li
                    key={invitee.email}
                    className={`flex flex-col rounded-md border px-200 py-050 ${
                      invitee.error ? "border-danger" : "border-ink-muted"
                    }`}
                  >
                    <span className="flex items-center gap-100 body">
                      {invitee.email}
                      <button
                        type="button"
                        aria-label={`Remove ${invitee.email}`}
                        disabled={submitting}
                        onClick={() => remove(invitee.email)}
                        className="rounded-sm text-ink-muted focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus"
                      >
                        <X aria-hidden size={14} />
                      </button>
                    </span>
                    {invitee.error && <span className="small text-danger">{invitee.error}</span>}
                  </li>
                ))}
              </ul>
            )}
            <input
              id={`${id}-emails`}
              type="text"
              inputMode="email"
              autoComplete="off"
              className={input}
              value={draft}
              readOnly={submitting}
              aria-describedby={`${id}-emails-hint`}
              onChange={(e) => {
                const value = e.target.value;
                if (value.includes(",")) commitDraft(value);
                else setDraft(value);
              }}
              onKeyDown={onDraftKeyDown}
              onBlur={() => {
                if (draft.trim()) commitDraft();
              }}
            />
          </div>

          <fieldset className="flex flex-col gap-100">
            <legend className="body-strong mb-100">Role</legend>
            <div className="flex w-fit rounded-md border border-ink-muted p-050">
              {ROLES.map((option) => (
                <label
                  key={option.value}
                  className="relative rounded-sm px-300 py-100 body-strong has-[:checked]:bg-accent has-[:checked]:text-on-accent"
                >
                  <input
                    type="radio"
                    name={`${id}-role`}
                    value={option.value}
                    checked={role === option.value}
                    disabled={submitting}
                    onChange={() => setRole(option.value)}
                    className="absolute inset-0 cursor-pointer appearance-none rounded-sm focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus"
                  />
                  {option.label}
                </label>
              ))}
            </div>
          </fieldset>

          {role === "guest" && (
            <fieldset className="flex flex-col gap-100" aria-describedby={`${id}-guest-hint`}>
              <legend className="body-strong mb-100">Channels</legend>
              <span id={`${id}-guest-hint`} className="small text-ink-muted">
                A guest sees only the channels you pick.
              </span>
              <ul className="flex max-h-[12rem] flex-col gap-050 overflow-y-auto">
                {channels.map((channel) => {
                  const Icon = channel.visibility === "private" ? Lock : Hash;
                  return (
                    <li key={channel.id}>
                      <label className="flex items-center gap-150 body">
                        <input
                          type="checkbox"
                          checked={channelIds.includes(channel.id)}
                          disabled={submitting}
                          onChange={(e) => toggleChannel(channel.id, e.target.checked)}
                          className="accent-accent focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus"
                        />
                        <Icon aria-hidden size={14} className="shrink-0" />
                        {channel.name}
                      </label>
                    </li>
                  );
                })}
              </ul>
            </fieldset>
          )}

          {needsChannel && (
            <p id={`${id}-send-hint`} className="small text-ink-muted">
              {GUEST_HINT}
            </p>
          )}
          {formError && (
            <p role="alert" className="small text-danger">
              {formError}
            </p>
          )}
          <div className="flex justify-end">
            <button
              type="submit"
              disabled={!canSend}
              aria-describedby={needsChannel ? `${id}-send-hint` : undefined}
              className="flex h-control items-center gap-100 rounded-md bg-accent px-300 body-strong text-on-accent focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus disabled:opacity-50"
            >
              {submitting && <Loader2 aria-hidden size={16} className="animate-spin" />}
              Send invites
            </button>
          </div>
        </form>

        <p role="status" className="small min-h-[1lh] text-ink">
          {toast}
        </p>

        <section className="flex flex-col gap-200" aria-labelledby={`${id}-pending`}>
          <h3 id={`${id}-pending`} className="body-strong">
            Pending invitations
          </h3>
          {pending.length === 0 ? (
            <p className="small text-ink-muted">No pending invitations.</p>
          ) : (
            <ul
              aria-labelledby={`${id}-pending`}
              className="flex flex-col divide-y divide-ink-muted"
            >
              {pending.map((invitation) => {
                const named = invitation.channels.filter((c): c is string => c !== null);
                const hidden = invitation.channels.length - named.length;
                return (
                  <li
                    key={invitation.id}
                    className="flex flex-wrap items-center justify-between gap-200 py-200"
                  >
                    <div className="flex min-w-0 flex-col">
                      <span className="truncate body-strong">{invitation.email}</span>
                      <span className="small text-ink-muted">
                        {invitation.role === "guest" ? "Guest" : "Member"}
                        {named.length > 0 && ` · ${named.map((n) => `#${n}`).join(", ")}`}
                        {hidden > 0 &&
                          ` · ${hidden} private ${hidden === 1 ? "channel" : "channels"}`}
                        {invitation.expired ? "" : ` · Expires ${formatDate(invitation.expiresAt)}`}
                      </span>
                    </div>
                    <div className="flex items-center gap-200">
                      {invitation.expired && (
                        <span className="rounded-sm border border-danger px-100 small text-danger">
                          Expired
                        </span>
                      )}
                      <button
                        type="button"
                        disabled={resending !== null}
                        onClick={() => resend(invitation)}
                        className={secondaryButton}
                      >
                        {resending === invitation.id && (
                          <Loader2 aria-hidden size={16} className="animate-spin" />
                        )}
                        Resend
                        <span className="sr-only"> to {invitation.email}</span>
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>
    </dialog>
  );
}
