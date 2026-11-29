"use client";

import { Loader2, Lock, User, Users } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useMemo, useRef, useState, useTransition } from "react";
import { Avatar } from "@/components/channel/message-list";
import { inputClass, primaryButtonClass } from "@/components/auth/form-styles";
import { useSupabase } from "@/lib/realtime/provider";
import { isEmptyQuery, parseQuery } from "@/lib/search/query";
import {
  resultHref,
  type SearchCursor,
  type SearchPage,
  type SearchResult,
  searchMessages,
} from "@/lib/search/read";
import { snippet } from "@/lib/search/snippet";

interface SearchScreenProps {
  workspaceId: string;
  viewerId: string;
  /** The box text as it was in the URL (`?q=`), untrimmed: a trailing space ends the last word. */
  text: string;
  /** The first page, read on the server as the signed-in person; null when it couldn't be read. */
  initial: SearchPage | null;
  initialFailed: boolean;
}

/**
 * SCR-08 · Search (AC-48; docs/screens.md SCR-08). A form that writes `?q=` to the URL, so the
 * server reads the first page; "Show more" reads the next ones here, as the same person (RLS, no
 * endpoint). Each result is one link to the message (AC-49). Matches are marked with React
 * elements built from plain text parts: message text is never HTML (security rule 7).
 */
export function SearchScreen({
  workspaceId,
  viewerId,
  text,
  initial,
  initialFailed,
}: SearchScreenProps) {
  const supabase = useSupabase();
  const router = useRouter();
  const fieldId = useId();
  const field = useRef<HTMLInputElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const [value, setValue] = useState(text);
  const [results, setResults] = useState<SearchResult[]>(initial?.results ?? []);
  const [next, setNext] = useState<SearchCursor | null>(initial?.next ?? null);
  const [failed, setFailed] = useState(initialFailed);
  const [loading, setLoading] = useState(false);
  const [searching, start] = useTransition();
  const parsed = useMemo(() => parseQuery(text), [text]);
  const nothingToFind = isEmptyQuery(parsed);

  // The start page waits for words with the field focused; a finished search moves to its results.
  useEffect(() => {
    if (text === "") field.current?.focus();
    else heading.current?.focus();
  }, [text]);

  function submit(event: React.FormEvent) {
    event.preventDefault();
    const q = value.trim() === "" ? "" : `?q=${encodeURIComponent(value)}`;
    start(() => router.push(`/w/${workspaceId}/search${q}`));
  }

  async function more() {
    if (!next || loading) return;
    setLoading(true);
    setFailed(false);
    try {
      const page = await searchMessages(supabase, workspaceId, parsed, viewerId, next);
      setResults((current) => [...current, ...page.results]);
      setNext(page.next);
    } catch {
      setFailed(true);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-300 p-400">
        <h1 className="title">Search</h1>
        <form role="search" onSubmit={submit} className="flex flex-col gap-100">
          <label htmlFor={fieldId} className="body-strong">
            Search messages
          </label>
          <div className="flex flex-col gap-200 tablet:flex-row">
            <input
              ref={field}
              id={fieldId}
              type="search"
              name="q"
              autoComplete="off"
              value={value}
              onChange={(event) => setValue(event.target.value)}
              placeholder={'Search words, "a phrase", in:#channel, from:@person'}
              aria-describedby={`${fieldId}-hint`}
              className={`${inputClass} min-w-0 flex-1`}
            />
            <button type="submit" disabled={searching} className={primaryButtonClass}>
              {searching && <Loader2 aria-hidden size={16} className="animate-spin" />}
              Search
            </button>
          </div>
          <p id={`${fieldId}-hint`} className="small text-ink-muted">
            Narrow with in:#channel and from:@person. Use quotes for an exact phrase.
          </p>
        </form>

        {text === "" ? (
          <p className="body text-ink-muted">
            Search finds messages in channels and conversations you can read.
          </p>
        ) : nothingToFind ? (
          <p className="body text-ink-muted">Add a word to search for.</p>
        ) : (
          <section aria-labelledby={`${fieldId}-results`} className="flex flex-col gap-200">
            <h2
              id={`${fieldId}-results`}
              ref={heading}
              tabIndex={-1}
              className="title outline-none"
            >
              Results for “{text.trim()}”
            </h2>
            {/* Loaded results are announced; the list itself isn't a live region. */}
            <p role="status" className="sr-only">
              {failed && results.length === 0
                ? "Couldn't search."
                : `${results.length} ${results.length === 1 ? "result" : "results"} loaded`}
            </p>
            {failed && results.length === 0 ? (
              <p role="alert" className="body text-danger">
                Couldn&apos;t search.{" "}
                <button
                  type="button"
                  onClick={() => router.refresh()}
                  className="rounded-sm text-link underline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus"
                >
                  Try again
                </button>
              </p>
            ) : results.length === 0 ? (
              <div className="flex flex-col gap-100">
                <p className="body">No messages match “{text.trim()}”.</p>
                <p className="small text-ink-muted">
                  Check the spelling, use fewer words, or search another channel.
                </p>
              </div>
            ) : (
              <>
                <ol aria-label="Search results" className="flex flex-col gap-100">
                  {results.map((result) => (
                    <li key={result.id}>
                      <ResultCard workspaceId={workspaceId} result={result} query={text} />
                    </li>
                  ))}
                </ol>
                {failed && (
                  <p role="alert" className="small text-danger">
                    Couldn&apos;t load more. Try again.
                  </p>
                )}
                {next && (
                  <button
                    type="button"
                    onClick={() => void more()}
                    disabled={loading}
                    className="flex h-control items-center justify-center gap-100 self-start rounded-md border border-ink-muted bg-surface px-300 body-strong text-ink disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus"
                  >
                    {loading && <Loader2 aria-hidden size={16} className="animate-spin" />}
                    Show more
                  </button>
                )}
              </>
            )}
          </section>
        )}
      </div>
    </div>
  );
}

/** One result: the place, the person, the time and the matched text; the whole card is the link. */
function ResultCard({
  workspaceId,
  result,
  query,
}: {
  workspaceId: string;
  result: SearchResult;
  query: string;
}) {
  const { channel, author } = result;
  const parsed = useMemo(() => parseQuery(query), [query]);
  const { parts, before, after } = useMemo(
    () => snippet(result.body, parsed),
    [result.body, parsed],
  );
  const notJoined =
    channel.kind === "channel" && channel.visibility === "public" && !channel.joined;
  return (
    <Link
      href={resultHref(workspaceId, result)}
      className="flex gap-200 rounded-md border border-transparent p-200 hover:border-ink-muted focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus"
    >
      <Avatar
        name={author?.displayName ?? "?"}
        color={author?.avatarColor ?? 1}
        person={author?.id}
      />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-baseline gap-x-200 gap-y-0">
          <span className="body-strong">{author?.displayName ?? "Someone"}</span>
          <span className="small flex items-center gap-050 text-ink-muted">
            {channel.kind === "dm" ? (
              <User aria-hidden size={12} />
            ) : channel.kind === "group_dm" ? (
              <Users aria-hidden size={12} />
            ) : channel.visibility === "private" ? (
              <Lock aria-hidden size={12} />
            ) : null}
            {channel.kind === "channel" ? (
              <>
                {channel.visibility === "private" && (
                  <span className="sr-only">private channel </span>
                )}
                #{channel.label}
              </>
            ) : (
              <>
                <span className="sr-only">conversation with </span>
                {channel.label}
              </>
            )}
          </span>
          {notJoined && <span className="small text-ink-muted">Not joined</span>}
          <time
            dateTime={result.createdAt}
            className="small text-ink-muted"
            suppressHydrationWarning
          >
            {new Date(result.createdAt).toLocaleString(undefined, {
              dateStyle: "medium",
              timeStyle: "short",
            })}
          </time>
          {result.parentId && <span className="small text-ink-muted">Reply in thread</span>}
        </div>
        <p className="body break-words">
          {before && "… "}
          {parts.map((part, index) =>
            part.match ? (
              <mark
                key={index}
                className="rounded-sm bg-mention-me-bg px-050 font-semibold text-ink"
              >
                {part.text}
              </mark>
            ) : (
              <span key={index}>{part.text}</span>
            ),
          )}
          {after && " …"}
        </p>
      </div>
    </Link>
  );
}
