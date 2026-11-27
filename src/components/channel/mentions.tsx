"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { toParts } from "@/lib/messages/parts";
import { useSupabase } from "@/lib/realtime/provider";

// AC-22, AC-23 · what one visit to a channel knows about mentions: display names for chips, the
// messages that mention the viewer and were unseen when the visit started (highlighted for the
// whole visit, docs/plans/slice-5.md Q-S5-4), and an IntersectionObserver that reports them as
// seen once they are on screen in a visible tab.

interface MentionView {
  viewerId: string;
  /** Display names by id: null when the person can't be read (rendered "@unknown"). */
  names: ReadonlyMap<string, string | null>;
  /** Asks for a name not in `names` yet. */
  requestName: (userId: string) => void;
  isHighlighted: (messageId: string) => boolean;
  /** Watches a highlighted row; returns the cleanup. */
  observe: (element: Element, messageId: string) => () => void;
}

const MentionViewContext = createContext<MentionView | null>(null);

interface ProviderProps {
  viewerId: string;
  /** Message ids with an unseen mention of the viewer (start of visit, plus live arrivals). */
  highlighted: ReadonlySet<string>;
  /** Called with a batch of highlighted messages that came into view. */
  onSeen: (messageIds: string[]) => void;
  children: ReactNode;
}

export function MentionViewProvider({ viewerId, highlighted, onSeen, children }: ProviderProps) {
  const supabase = useSupabase();
  const [names, setNames] = useState<ReadonlyMap<string, string | null>>(new Map());
  const requested = useRef(new Set<string>());
  const pendingNames = useRef(new Set<string>());
  const nameTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Names come from `profile` under RLS: an id the viewer can't read stays unknown (plan §5).
  const requestNames = useCallback(() => {
    if (nameTimer.current) return;
    nameTimer.current = setTimeout(async () => {
      nameTimer.current = null;
      const ids = [...pendingNames.current];
      pendingNames.current.clear();
      if (ids.length === 0) return;
      const { data } = await supabase.from("profile").select("id, display_name").in("id", ids);
      setNames((current) => {
        const next = new Map(current);
        for (const id of ids) next.set(id, null);
        for (const row of data ?? []) next.set(row.id, row.display_name);
        return next;
      });
    }, 0);
  }, [supabase]);

  const requestName = useCallback(
    (userId: string) => {
      if (requested.current.has(userId)) return;
      requested.current.add(userId);
      pendingNames.current.add(userId);
      requestNames();
    },
    [requestNames],
  );

  // Seen: rows at least half on screen while the tab is visible, batched (plan §5 risk).
  const seenHandler = useRef(onSeen);
  useEffect(() => {
    seenHandler.current = onSeen;
  });
  const watched = useRef(new Map<Element, string>());
  const inView = useRef(new Set<string>());
  const reported = useRef(new Set<string>());
  const batch = useRef(new Set<string>());
  const batchTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const observer = useRef<IntersectionObserver | null>(null);

  const flush = useCallback(() => {
    if (document.visibilityState !== "visible") return;
    for (const id of inView.current) {
      if (reported.current.has(id)) continue;
      reported.current.add(id);
      batch.current.add(id);
    }
    if (batch.current.size === 0 || batchTimer.current) return;
    batchTimer.current = setTimeout(() => {
      batchTimer.current = null;
      const ids = [...batch.current];
      batch.current.clear();
      if (ids.length > 0) seenHandler.current(ids);
    }, 250);
  }, []);

  useEffect(() => {
    const onVisible = () => flush();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      observer.current?.disconnect();
      if (batchTimer.current) clearTimeout(batchTimer.current);
      if (nameTimer.current) clearTimeout(nameTimer.current);
    };
  }, [flush]);

  const observe = useCallback(
    (element: Element, messageId: string) => {
      if (!observer.current)
        observer.current = new IntersectionObserver(
          (entries) => {
            for (const entry of entries) {
              const id = watched.current.get(entry.target);
              if (!id) continue;
              if (entry.isIntersecting) inView.current.add(id);
              else inView.current.delete(id);
            }
            flush();
          },
          { threshold: 0.5 },
        );
      watched.current.set(element, messageId);
      observer.current.observe(element);
      return () => {
        watched.current.delete(element);
        inView.current.delete(messageId);
        observer.current?.unobserve(element);
      };
    },
    [flush],
  );

  const value = useMemo<MentionView>(
    () => ({
      viewerId,
      names,
      requestName,
      isHighlighted: (id) => highlighted.has(id),
      observe,
    }),
    [viewerId, names, requestName, highlighted, observe],
  );
  return <MentionViewContext.Provider value={value}>{children}</MentionViewContext.Provider>;
}

export function useMentionView() {
  return useContext(MentionViewContext);
}

/**
 * A message body as text nodes and mention chips (handoff §2 Mention: you · other). Never HTML
 * (security rule 7); a token for someone the viewer can't read shows "@unknown".
 */
export function MessageBody({ body }: { body: string }) {
  const view = useMentionView();
  return (
    <>
      {toParts(body).map((part, index) =>
        part.type === "text" ? (
          part.text
        ) : (
          <MentionChip key={index} userId={part.userId} view={view} />
        ),
      )}
    </>
  );
}

function MentionChip({ userId, view }: { userId: string; view: MentionView | null }) {
  const name = view?.names.get(userId);
  const known = view ? view.names.has(userId) : true;
  useEffect(() => {
    if (!known) view?.requestName(userId);
  }, [known, view, userId]);
  const me = view?.viewerId === userId;
  return (
    <span
      data-mention={me ? "me" : "other"}
      className={`rounded-sm px-050 body-strong ${me ? "bg-mention-me-bg text-ink" : "text-link"}`}
    >
      @{known ? (name ?? "unknown") : "…"}
    </span>
  );
}
