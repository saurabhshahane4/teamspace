"use client";

import { Loader2 } from "lucide-react";
import { useCallback, useEffect, useId, useState } from "react";
import type { ErrorBody } from "@/lib/contracts/errors";
import { useSupabase } from "@/lib/realtime/provider";
import { Avatar } from "./message-list";

interface Request {
  id: string;
  requesterId: string;
  displayName: string;
  avatarColor: number;
  createdAt: string;
}

type Requests = { kind: "loading" } | { kind: "error" } | { kind: "ready"; requests: Request[] };

const BUTTON_SM =
  "flex h-control-sm shrink-0 items-center gap-100 rounded-md px-200 body-strong focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus disabled:opacity-50";
const PRIMARY_SM = `${BUTTON_SM} bg-accent text-on-accent`;
const SECONDARY_SM = `${BUTTON_SM} border border-ink-muted text-ink`;

const requestedAt = (iso: string) =>
  new Intl.DateTimeFormat(undefined, {
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(iso));

interface JoinRequestsProps {
  channelId: string;
  /** Bumped by join_request.created on the channel's topic: the list re-reads (AC-33). */
  version: number;
  /** A request was decided (or turned out to be gone): the member list and count re-read. */
  onDecided: () => Promise<void>;
  /** SCR-06's toast. */
  onToast: (message: string) => void;
}

/**
 * SCR-06 "Requests (n)" (AC-33, AC-34; screens.md "Requests section in detail"): pending join
 * requests not past their 14-day expiry, oldest first, read under RLS (api.md §4). Rows match
 * the member list; Approve and Decline go through the API. Shown only while there is one.
 */
export function JoinRequests({ channelId, version, onDecided, onToast }: JoinRequestsProps) {
  const supabase = useSupabase();
  const id = useId();
  const [state, setState] = useState<Requests>({ kind: "loading" });
  const [busy, setBusy] = useState<{ id: string; approve: boolean } | null>(null);

  /** Pending and not past expires_at (AC-34), oldest first, under RLS. */
  const read = useCallback(async (): Promise<Requests> => {
    const { data, error } = await supabase
      .from("join_request")
      .select(
        "id, created_at, requester_id, profile!join_request_requester_id_fkey(display_name, avatar_color)",
      )
      .eq("channel_id", channelId)
      .eq("status", "pending")
      .gt("expires_at", new Date().toISOString())
      .order("created_at", { ascending: true });
    if (error) return { kind: "error" };
    return {
      kind: "ready",
      requests: (data ?? []).map((row) => ({
        id: row.id,
        requesterId: row.requester_id,
        displayName: row.profile?.display_name ?? "",
        avatarColor: row.profile?.avatar_color ?? 0,
        createdAt: row.created_at,
      })),
    };
  }, [supabase, channelId]);

  const load = useCallback(async () => setState(await read()), [read]);

  // On mount (SCR-06 opened) and for each join_request.created.
  useEffect(() => {
    let cancelled = false;
    void read().then((next) => {
      if (!cancelled) setState(next);
    });
    return () => {
      cancelled = true;
    };
  }, [read, version]);

  async function decide(request: Request, approve: boolean) {
    setBusy({ id: request.id, approve });
    try {
      const response = await fetch(
        `/api/join-requests/${request.id}/${approve ? "approve" : "decline"}`,
        { method: "POST" },
      );
      if (response.ok) {
        onToast(`${approve ? "Approved" : "Declined"} ${request.displayName}`);
      } else {
        const error = await (response.json() as Promise<ErrorBody>).catch(() => null);
        const code = error?.error.code;
        onToast(
          code === "join_request_expired"
            ? "This request has expired."
            : code === "join_request_not_found"
              ? "This request was already handled."
              : (error?.error.message ?? "Couldn't decide the request. Try again."),
        );
      }
    } catch {
      onToast("Couldn't decide the request. Try again.");
    }
    await Promise.all([load(), onDecided()]);
    setBusy(null);
  }

  if (state.kind === "loading") return null;
  if (state.kind === "error")
    return (
      <div className="flex flex-col items-start gap-200 border-b border-ink-muted pb-300">
        <p className="body">Couldn&apos;t load join requests</p>
        <button type="button" className={SECONDARY_SM} onClick={() => void load()}>
          Retry
        </button>
      </div>
    );
  if (state.requests.length === 0) return null;

  return (
    <section
      aria-labelledby={`${id}-heading`}
      className="flex flex-col gap-200 border-b border-ink-muted pb-300"
    >
      <h3 id={`${id}-heading`} className="body-strong">
        Requests ({state.requests.length})
      </h3>
      <ul aria-label="Join requests" className="flex flex-col gap-200">
        {state.requests.map((request) => (
          <li key={request.id} className="flex items-center gap-200">
            <Avatar
              name={request.displayName}
              color={request.avatarColor}
              person={request.requesterId}
            />
            <div className="min-w-0 flex-1">
              <p className="body truncate">{request.displayName}</p>
              <p className="small text-ink-muted">Requested {requestedAt(request.createdAt)}</p>
            </div>
            <button
              type="button"
              aria-label={`Approve ${request.displayName}`}
              disabled={busy !== null}
              aria-busy={busy?.id === request.id && busy.approve}
              className={PRIMARY_SM}
              onClick={() => void decide(request, true)}
            >
              {busy?.id === request.id && busy.approve && (
                <Loader2 aria-hidden size={14} className="animate-spin" />
              )}
              Approve
            </button>
            <button
              type="button"
              aria-label={`Decline ${request.displayName}`}
              disabled={busy !== null}
              aria-busy={busy?.id === request.id && !busy.approve}
              className={SECONDARY_SM}
              onClick={() => void decide(request, false)}
            >
              {busy?.id === request.id && !busy.approve && (
                <Loader2 aria-hidden size={14} className="animate-spin" />
              )}
              Decline
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
