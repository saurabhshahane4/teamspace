"use client";

import { Hash, Lock, Search, User, UserRound, Users } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { getBrowserClient } from "@/lib/supabase/browser";
import { readDms } from "@/lib/sidebar/read";
import { buildItems, type SwitcherItem, type SwitcherSource } from "@/lib/switcher/items";

/**
 * Ctrl/⌘+K (AC-50, AC-63; docs/screens.md SCR-04 "Quick switcher"; docs/plans/slice-10.md
 * Q-S10-15 to Q-S10-17): channels the person can see, their conversations and the people they may
 * message, then a search of messages. Every source is read as the signed-in person, so what RLS
 * hides never appears: private channels they aren't in (AC-07), conversations they aren't part of
 * (AC-45), people they may not message (AC-44). The WAI-ARIA combobox with a listbox: focus stays
 * in the field, `aria-activedescendant` points at the highlighted option, ↑/↓ move and wrap, Enter
 * opens, Esc closes.
 */

interface Loaded {
  channels: SwitcherSource["channels"];
  dms: SwitcherSource["dms"];
}

const GROUPS = [
  { type: "channel", label: "Channels" },
  { type: "dm", label: "Direct messages" },
  { type: "person", label: "People" },
  { type: "search", label: "Search" },
] as const;

export function QuickSwitcher({
  workspaceId,
  open,
  onClose,
}: {
  workspaceId: string;
  open: boolean;
  onClose: () => void;
}) {
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const ids = useId();
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [people, setPeople] = useState<{ for: string; list: SwitcherSource["people"] } | null>(
    null,
  );
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);

  useEffect(() => {
    const el = dialog.current;
    if (!el) return;
    if (open && !el.open) {
      el.showModal();
      input.current?.focus();
    }
    if (!open && el.open) el.close();
  }, [open]);

  // Read the places when the switcher opens, so they match the sidebar the person has right now.
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    const supabase = getBrowserClient();
    void Promise.all([
      supabase.rpc("sidebar_state", { ws: workspaceId }),
      // Own channels and public ones (RLS decides which rows exist), not conversations.
      supabase
        .from("channel")
        .select("id, name, visibility")
        .eq("workspace_id", workspaceId)
        .eq("kind", "channel")
        .is("deleted_at", null)
        .order("name"),
      readDms(supabase, workspaceId),
    ]).then(([mine, readable, dms]) => {
      if (cancelled) return;
      const own = (mine.data ?? []).map((row) => row.id);
      const ownSet = new Set(own);
      const byId = new Map((readable.data ?? []).map((row) => [row.id, row]));
      // The sidebar's order first, then the public channels the person could join.
      const channels: Loaded["channels"] = [
        ...(mine.data ?? []).map((row) => ({
          id: row.id,
          name: row.name,
          visibility: row.visibility,
          joined: true,
        })),
        ...(readable.data ?? [])
          .filter((row) => !ownSet.has(row.id) && byId.has(row.id))
          .map((row) => ({
            id: row.id,
            name: row.name,
            visibility: row.visibility,
            joined: false,
          })),
      ];
      setLoaded({
        channels,
        dms: dms.map((dm) => ({
          id: dm.id,
          kind: dm.kind,
          title: dm.title,
          otherIds: dm.participants.map((participant) => participant.id),
        })),
      });
    });
    return () => {
      cancelled = true;
    };
  }, [open, workspaceId]);

  // People are looked up as the person types (a little after the last key).
  const text = query.trim();
  useEffect(() => {
    if (!open || text === "") return;
    let cancelled = false;
    const timer = setTimeout(() => {
      void getBrowserClient()
        .rpc("find_people", { ws: workspaceId, q: text })
        .then(({ data }) => {
          if (cancelled) return;
          setPeople({
            for: text,
            list: (data ?? []).map((row) => ({ id: row.id, displayName: row.display_name })),
          });
        });
    }, 120);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [open, text, workspaceId]);

  const items = useMemo<SwitcherItem[]>(
    () =>
      loaded
        ? buildItems(
            { ...loaded, people: people && people.for === text && text !== "" ? people.list : [] },
            query,
          )
        : [],
    [loaded, people, query, text],
  );
  const current = Math.min(active, Math.max(items.length - 1, 0));

  useEffect(() => {
    document.getElementById(`${ids}-option-${current}`)?.scrollIntoView({ block: "nearest" });
  }, [current, ids, items]);

  function close() {
    setQuery("");
    setActive(0);
    setError(null);
    onClose();
  }

  async function choose(item: SwitcherItem | undefined) {
    if (!item || starting) return;
    setError(null);
    if (item.type === "channel" || item.type === "dm") {
      close();
      router.push(`/w/${workspaceId}/c/${item.id}`);
    } else if (item.type === "search") {
      close();
      router.push(`/w/${workspaceId}/search?q=${encodeURIComponent(item.query)}`);
    } else {
      // A person: the one-to-one opens, or starts (AC-42, the same call as "Message" in SCR-06).
      setStarting(true);
      try {
        const response = await fetch(`/api/workspaces/${workspaceId}/dms`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ userIds: [item.id] }),
        });
        if (response.ok) {
          const view = (await response.json()) as { id: string };
          close();
          router.push(`/w/${workspaceId}/c/${view.id}`);
        } else {
          setError(
            response.status === 404
              ? "You can't message that person."
              : "Couldn't start the conversation. Try again.",
          );
        }
      } catch {
        setError("Couldn't start the conversation. Try again.");
      } finally {
        setStarting(false);
      }
    }
  }

  const status =
    loaded === null
      ? "Loading"
      : items.filter((item) => item.type !== "search").length === 0
        ? text === ""
          ? "Nothing to show yet"
          : "No matches"
        : `${items.length} ${items.length === 1 ? "result" : "results"}`;
  const labelOf = (type: SwitcherItem["type"]) =>
    GROUPS.find((group) => group.type === type)!.label;
  const indexOf = (item: SwitcherItem) => items.indexOf(item);

  return (
    <dialog
      ref={dialog}
      data-quick-switcher
      aria-labelledby={`${ids}-title`}
      onClose={close}
      className="m-auto mt-[15vh] w-full max-w-md rounded-lg bg-surface p-400 text-ink shadow-modal backdrop:bg-ink/40 max-tablet:mt-0 max-tablet:h-dvh max-tablet:max-w-none max-tablet:rounded-none"
    >
      <h2 id={`${ids}-title`} className="title">
        Quick switcher
      </h2>
      <input
        ref={input}
        role="combobox"
        aria-label="Go to a channel, conversation or person"
        aria-expanded={items.length > 0}
        aria-controls={`${ids}-list`}
        aria-autocomplete="list"
        aria-activedescendant={items.length > 0 ? `${ids}-option-${current}` : undefined}
        autoComplete="off"
        value={query}
        placeholder="Type a name"
        onChange={(event) => {
          setQuery(event.target.value);
          setActive(0);
          setError(null);
        }}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            event.preventDefault();
            if (items.length > 0)
              setActive(
                (event.key === "ArrowDown" ? current + 1 : current - 1 + items.length) %
                  items.length,
              );
          } else if (event.key === "Enter" && !event.nativeEvent.isComposing) {
            event.preventDefault();
            void choose(items[current]);
          }
        }}
        className="body mt-300 h-input w-full rounded-md border border-ink-muted bg-surface px-200 text-ink placeholder:text-ink-muted focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus"
      />
      <p role="status" className="small mt-200 text-ink-muted">
        {status}
      </p>
      {error && (
        <p role="alert" className="small mt-100 text-danger">
          {error}
        </p>
      )}
      <div
        id={`${ids}-list`}
        role="listbox"
        aria-label="Results"
        className="mt-100 max-h-80 overflow-y-auto"
      >
        {GROUPS.map(({ type }) => {
          const group = items.filter((item) => item.type === type);
          if (group.length === 0) return null;
          const headingId = `${ids}-group-${type}`;
          return (
            <div key={type} role="group" aria-labelledby={headingId}>
              <div
                id={headingId}
                role="presentation"
                className="small px-200 pt-100 text-ink-muted"
              >
                {labelOf(type)}
              </div>
              {group.map((item) => {
                const index = indexOf(item);
                return (
                  <div
                    key={item.key}
                    id={`${ids}-option-${index}`}
                    role="option"
                    tabIndex={-1}
                    aria-selected={index === current}
                    onMouseDown={(event) => {
                      event.preventDefault(); // keep focus in the field
                      void choose(item);
                    }}
                    className="flex h-row cursor-pointer items-center gap-150 rounded-sm px-200 body text-ink aria-selected:bg-accent aria-selected:text-on-accent"
                  >
                    <Icon item={item} />
                    <span className="truncate">{item.label}</span>
                    <Hint item={item} />
                  </div>
                );
              })}
            </div>
          );
        })}
      </div>
    </dialog>
  );
}

function Icon({ item }: { item: SwitcherItem }) {
  const props = { "aria-hidden": true, size: 14, className: "shrink-0" } as const;
  if (item.type === "search") return <Search {...props} />;
  if (item.type === "person") return <UserRound {...props} />;
  if (item.type === "dm") return item.kind === "dm" ? <User {...props} /> : <Users {...props} />;
  return item.visibility === "private" ? <Lock {...props} /> : <Hash {...props} />;
}

/** What a screen reader needs beyond the name, and the "Not joined" tag everyone sees. */
function Hint({ item }: { item: SwitcherItem }) {
  if (item.type === "channel")
    return (
      <>
        {item.visibility === "private" && <span className="sr-only">(private channel)</span>}
        {!item.joined && <span className="small shrink-0 opacity-80">Not joined</span>}
      </>
    );
  if (item.type === "dm")
    return (
      <span className="sr-only">
        {item.kind === "dm" ? "(direct message)" : "(group conversation)"}
      </span>
    );
  if (item.type === "person") return <span className="sr-only">(person)</span>;
  return null;
}
