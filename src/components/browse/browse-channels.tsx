"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useId, useState } from "react";
import { CreateChannelButton } from "@/components/sidebar/create-channel-button";
import { useSupabase } from "@/lib/realtime/provider";

interface BrowseRow {
  id: string;
  name: string;
  topic: string | null;
  memberCount: number;
  joined: boolean;
}

type State = { kind: "loading" } | { kind: "error" } | { kind: "ready"; channels: BrowseRow[] };

interface BrowseChannelsProps {
  workspaceId: string;
  viewerId: string;
}

/**
 * SCR-13 · Browse channels (AC-06). A direct read under RLS (api.md §4): `channel` with its
 * member count, and the caller's own memberships for "Joined". RLS lets a member or admin read
 * public channels and the private ones they belong to; only public rows are asked for, so a
 * private channel is never listed (AC-07).
 */
export function BrowseChannels({ workspaceId, viewerId }: BrowseChannelsProps) {
  const supabase = useSupabase();
  const router = useRouter();
  const filterId = useId();
  const [state, setState] = useState<State>({ kind: "loading" });
  const [filter, setFilter] = useState("");
  const [joining, setJoining] = useState<string | null>(null);
  const [joinError, setJoinError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setState({ kind: "loading" });
    const [channels, mine] = await Promise.all([
      supabase
        .from("channel")
        .select("id, name, topic, channel_member(count)")
        .eq("workspace_id", workspaceId)
        .eq("visibility", "public")
        .is("deleted_at", null)
        .order("name"),
      supabase
        .from("channel_member")
        .select("channel_id")
        .eq("workspace_id", workspaceId)
        .eq("user_id", viewerId),
    ]);
    if (channels.error || mine.error) {
      setState({ kind: "error" });
      return;
    }
    const joined = new Set((mine.data ?? []).map((row) => row.channel_id));
    setState({
      kind: "ready",
      channels: (channels.data ?? []).map((row) => ({
        id: row.id,
        name: row.name,
        topic: row.topic,
        // PostgREST's embedded aggregate: `[{ count }]` (typed loosely by the generator).
        memberCount: (row.channel_member as unknown as { count: number }[])[0]?.count ?? 0,
        joined: joined.has(row.id),
      })),
    });
  }, [supabase, workspaceId, viewerId]);

  useEffect(() => {
    // Initial read on mount; the state updates happen once the request settles.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  async function join(channel: BrowseRow) {
    setJoining(channel.id);
    setJoinError(null);
    try {
      const response = await fetch(`/api/channels/${channel.id}/join`, { method: "POST" });
      if (response.ok) {
        router.push(`/w/${workspaceId}/c/${channel.id}`);
        router.refresh();
        return;
      }
    } catch {
      // Reported below.
    }
    setJoinError(`Couldn't join #${channel.name}. Try again.`);
    setJoining(null);
  }

  const needle = filter.trim().toLowerCase();
  const visible =
    state.kind === "ready"
      ? state.channels.filter(
          (c) => c.name.includes(needle) || (c.topic ?? "").toLowerCase().includes(needle),
        )
      : [];

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-400 overflow-y-auto p-400">
      <h1 className="title">Browse channels</h1>
      <div className="flex flex-col gap-100">
        <label htmlFor={filterId} className="body-strong">
          Filter channels
        </label>
        <input
          id={filterId}
          type="search"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          className="h-input w-full rounded-md border border-ink-muted bg-surface px-200 text-ink focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus"
        />
      </div>
      {joinError && (
        <p role="alert" className="small text-danger">
          {joinError}
        </p>
      )}

      {state.kind === "loading" && (
        <ul aria-busy="true" aria-label="Loading channels" className="flex flex-col gap-200">
          {[0, 1, 2].map((i) => (
            <li key={i} className="h-1200 animate-pulse rounded-md bg-ink-muted/20" />
          ))}
        </ul>
      )}

      {state.kind === "error" && (
        <div role="alert" className="flex flex-col items-start gap-200">
          <p className="body">Couldn&apos;t load channels.</p>
          <button
            type="button"
            onClick={() => void load()}
            className="h-control rounded-md border border-ink-muted px-300 body-strong text-ink focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus"
          >
            Retry
          </button>
        </div>
      )}

      {state.kind === "ready" && state.channels.length === 0 && (
        <div className="flex flex-col items-center gap-300 p-600 text-center">
          <p className="body-strong">No public channels yet</p>
          <CreateChannelButton workspaceId={workspaceId} variant="button" />
        </div>
      )}

      {state.kind === "ready" && state.channels.length > 0 && visible.length === 0 && (
        <p className="body text-ink-muted">No channels match &apos;{filter.trim()}&apos;</p>
      )}

      {visible.length > 0 && (
        <ul aria-label="Public channels" className="flex flex-col divide-y divide-ink-muted/40">
          {visible.map((channel) => (
            <li key={channel.id} className="flex items-center justify-between gap-300 py-300">
              <div className="flex min-w-0 flex-col">
                <Link
                  href={`/w/${workspaceId}/c/${channel.id}`}
                  className="body-strong text-ink underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus"
                >
                  #{channel.name}
                </Link>
                {channel.topic && <p className="small truncate text-ink-muted">{channel.topic}</p>}
                <p className="small text-ink-muted">
                  {channel.memberCount} {channel.memberCount === 1 ? "member" : "members"}
                </p>
              </div>
              {channel.joined ? (
                <span className="small shrink-0 rounded-pill bg-badge-bg px-200 py-050 text-ink">
                  Joined
                </span>
              ) : (
                <button
                  type="button"
                  aria-label={`Join #${channel.name}`}
                  disabled={joining !== null}
                  aria-busy={joining === channel.id}
                  onClick={() => void join(channel)}
                  className="h-control shrink-0 rounded-md bg-accent px-300 body-strong text-on-accent focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus disabled:opacity-50"
                >
                  Join
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
