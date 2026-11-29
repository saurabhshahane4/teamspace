-- Slice 10 · Search and quick switcher (AC-48, AC-49, AC-50, NFR-Search; ADR-0018,
-- docs/plans/slice-10.md). Expand only: one index, three read functions, no table rewrite, no new
-- table, no write function. The previous release never calls any of it.
--
-- Visibility: `search_messages` returns a message only when `private.can_read_channel(channel_id)`
-- holds for the signed-in caller, the very helper the `message` policy uses (AC-07, AC-21, AC-45).
-- It has to be a security definer function and ask once per channel instead of once per row,
-- because under row-level security Postgres refuses to use the text index (the `@@` operator isn't
-- leakproof) and the same search reads every row of every channel it may see: 2.5 s at 100,000
-- messages (ADR-0018 §Options). The caller is always `auth.uid()`; there is no actor argument.
-- supabase/tests/search.test.sql proves it returns exactly what a plain `select` on `message` as
-- that person would, for every role in the matrix.

-- The text index. An expression index on the live messages, not a generated column: a generated
-- column would rewrite the whole table under an exclusive lock, the index only builds. `simple`
-- (no stemming, no stop words) so names, ids and any language match what was typed (ADR-0018).
-- A deleted message has its body blanked and `deleted_at` set (AC-18), so it leaves the partial
-- index; an edit replaces the body, so only the current text is indexed (AC-48).
-- On a large production table run it by hand as `create index concurrently` first (it can't run
-- inside a migration's transaction); `if not exists` then makes this a no-op.
create index if not exists message_search_idx
  on public.message using gin (to_tsvector('simple', body))
  where deleted_at is null;

-- The newest-first scan behind `search_messages` when the words are common (see there): the live
-- messages in the order a search lists them. Expand only, like the index above.
create index if not exists message_created_idx
  on public.message (created_at desc, id desc)
  where deleted_at is null;

-- Turns the parsed query into one tsquery that can't be malformed, whatever the user typed. The
-- application parses `in:` and `from:` out and quotes phrases (src/lib/search/query.ts); this
-- repeats the safety on the database side so a direct call can't raise a syntax error either:
--   words     every one must appear (whole words)
--   phrases   each must appear as written, words next to each other
--   prefix    the word still being typed: matches any word that starts with it (2+ characters)
-- Anything that isn't a letter, digit or underscore is dropped from words and prefix before they
-- reach to_tsquery, so `'`, `&`, `|`, `!`, `:`, `*`, `(`, `)`, `<` are only ever text. Returns null
-- when nothing searchable is left (stop-less `simple` config: only punctuation, or empty input).
create function private.search_tsquery(p_words text[], p_phrases text[], p_prefix text)
returns tsquery
language plpgsql
immutable
set search_path = ''
as $$
declare
  q tsquery;
  item text;
  clean text;
  part tsquery;
  n int := 0;
begin
  foreach item in array coalesce(p_phrases, '{}'::text[]) loop
    exit when n >= 5;
    part := phraseto_tsquery('simple', left(item, 200));
    if numnode(part) > 0 then
      q := case when q is null then part else q && part end;
      n := n + 1;
    end if;
  end loop;

  n := 0;
  foreach item in array coalesce(p_words, '{}'::text[]) loop
    exit when n >= 10;
    clean := btrim(regexp_replace(left(item, 100), '[^[:alnum:]_]+', ' ', 'g'));
    if clean <> '' then
      part := plainto_tsquery('simple', clean);
      if numnode(part) > 0 then
        q := case when q is null then part else q && part end;
        n := n + 1;
      end if;
    end if;
  end loop;

  if p_prefix is not null then
    clean := btrim(regexp_replace(left(p_prefix, 100), '[^[:alnum:]_]+', ' ', 'g'));
    if clean <> '' then
      -- "foo bar" typed as one prefix can't happen from the parser; a direct call gets every
      -- piece as a whole word except the last, which is the prefix.
      if position(' ' in clean) > 0 then
        part := plainto_tsquery('simple', left(clean, length(clean) - length(split_part(clean, ' ', -1))));
        if numnode(part) > 0 then
          q := case when q is null then part else q && part end;
        end if;
        clean := split_part(clean, ' ', -1);
      end if;
      if char_length(clean) >= 2 then
        part := to_tsquery('simple', clean || ':*');
      else
        part := plainto_tsquery('simple', clean);
      end if;
      if numnode(part) > 0 then
        q := case when q is null then part else q && part end;
      end if;
    end if;
  end if;
  return q;
end;
$$;

revoke all on function private.search_tsquery(text[], text[], text) from public, anon;
grant execute on function private.search_tsquery(text[], text[], text) to authenticated, service_role;

-- AC-48: messages and thread replies whose current text matches, newest first, in one workspace,
-- only in channels and conversations the caller can read now.
--   p_in       a channel name (no #): only that channel; a name the caller can't read finds nothing
--   p_authors  only messages by these people (the application resolves `from:@name` to ids under
--              the caller's own row-level security, so names the caller can't see match nothing)
--   p_before_at / p_before_id   keyset cursor: the last row of the previous page
-- Returns at most p_limit rows (1 to 51; the application asks for one more than it shows to know
-- whether there is a next page). With no word, phrase or prefix it returns nothing. Author names
-- are not returned: the application reads them as the caller, under the `profile` policy (AC-09).
--
-- Two ways to find the newest matches, because the right one depends on how common the words are:
--   1. look through the newest 5,000 messages of the workspace, newest first, and test each one
--      the caller can read: when the words are common, 21 matches turn up almost at once and the
--      text index is never touched;
--   2. otherwise the text index, restricted to the readable channels, then sort the matches.
-- (1) is only used when it fills the page, so its answer is exactly (2)'s: every message newer than
-- the 21st match is inside the window it looked through.
create function public.search_messages(
  ws uuid,
  p_words text[] default '{}',
  p_phrases text[] default '{}',
  p_prefix text default null,
  p_in text default null,
  p_authors uuid[] default null,
  p_before_at timestamptz default null,
  p_before_id uuid default null,
  p_limit integer default 21
)
returns table (
  message_id uuid,
  channel_id uuid,
  parent_id uuid,
  author_id uuid,
  body text,
  created_at timestamptz,
  edited_at timestamptz,
  channel_name text,
  channel_kind public.channel_kind,
  channel_visibility public.channel_visibility
)
language plpgsql
stable
security definer
set search_path = ''
-- The text index only pays off when the planner sees the actual words (a common word and a rare
-- one need different plans), so every call is planned with its own values.
set plan_cache_mode = 'force_custom_plan'
as $$
declare
  v_limit constant integer := least(greatest(coalesce(p_limit, 21), 1), 51);
  v_window constant integer := 5000;
  v_tsq tsquery := private.search_tsquery(p_words, p_phrases, p_prefix);
  v_ids uuid[];
  v_found integer;
begin
  if v_tsq is null or (select auth.uid()) is null then
    return;
  end if;

  -- The one place visibility is decided: the same helper as the `message` policy, per channel.
  v_ids := array(
    select c.id
      from public.channel c
     where c.workspace_id = search_messages.ws
       and c.deleted_at is null
       and (search_messages.p_in is null
            or (c.kind = 'channel' and c.name = lower(search_messages.p_in)))
       and private.can_read_channel(c.id)
  );
  if cardinality(v_ids) = 0 then
    return;
  end if;

  -- (1) the newest messages, newest first
  select count(*) into v_found
    from (
      select 1
        from (
          select m.channel_id, m.author_id, m.body
            from public.message m
           where m.deleted_at is null
             and (p_before_at is null or (m.created_at, m.id) < (p_before_at, p_before_id))
           order by m.created_at desc, m.id desc
           limit v_window
        ) w
       where w.channel_id = any (v_ids)
         and (p_authors is null or w.author_id = any (p_authors))
         and to_tsvector('simple', w.body) @@ v_tsq
       limit v_limit
    ) hits;

  if v_found >= v_limit then
    return query
    select w.id, w.channel_id, w.parent_id, w.author_id, w.body, w.created_at, w.edited_at,
           case when c.kind = 'channel' then c.name end, c.kind, c.visibility
      from (
        select m.*
          from public.message m
         where m.deleted_at is null
           and (p_before_at is null or (m.created_at, m.id) < (p_before_at, p_before_id))
         order by m.created_at desc, m.id desc
         limit v_window
      ) w
      join public.channel c on c.id = w.channel_id
     where w.channel_id = any (v_ids)
       and (p_authors is null or w.author_id = any (p_authors))
       and to_tsvector('simple', w.body) @@ v_tsq
     order by w.created_at desc, w.id desc
     limit v_limit;
    return;
  end if;

  -- (2) the text index. Materialised so the planner finds the matches through the index first and
  -- only then sorts them: left to itself it can pick the newest-first index and walk the whole
  -- table when the word is rare (it can't tell a rare word from a common one beforehand).
  return query
  with hits as materialized (
    select m.id, m.channel_id, m.parent_id, m.author_id, m.body, m.created_at, m.edited_at
      from public.message m
     where m.deleted_at is null
       and m.channel_id = any (v_ids)
       and to_tsvector('simple', m.body) @@ v_tsq
       and (p_authors is null or m.author_id = any (p_authors))
       and (p_before_at is null or (m.created_at, m.id) < (p_before_at, p_before_id))
  )
  select h.id, h.channel_id, h.parent_id, h.author_id, h.body, h.created_at, h.edited_at,
         case when c.kind = 'channel' then c.name end, c.kind, c.visibility
    from hits h
    join public.channel c on c.id = h.channel_id
   order by h.created_at desc, h.id desc
   limit v_limit;
end;
$$;

revoke all on function public.search_messages(uuid, text[], text[], text, text, uuid[], timestamptz, uuid, integer)
  from public, anon, service_role;
grant execute on function public.search_messages(uuid, text[], text[], text, text, uuid[], timestamptz, uuid, integer)
  to authenticated;

-- AC-50: people the caller may message (AC-44) whose name, or any word of it, starts with `q`;
-- at most 8, never the caller. dm_candidates only matches the start of the whole name.
create function public.find_people(ws uuid, q text)
returns table (id uuid, display_name text, avatar_color integer, role public.workspace_role)
language sql
stable
security invoker
set search_path = ''
as $$
  select p.id, p.display_name, p.avatar_color::integer, wm.role
    from public.workspace_member wm
    join public.profile p on p.id = wm.user_id
   where wm.workspace_id = find_people.ws
     and wm.user_id <> (select auth.uid())
     and private.can_message(wm.user_id, wm.workspace_id)
     and (lower(p.display_name) like
            replace(replace(replace(lower(btrim(coalesce(find_people.q, ''))), '\', '\\'), '%', '\%'), '_', '\_') || '%'
       or lower(p.display_name) like
            '% ' || replace(replace(replace(lower(btrim(coalesce(find_people.q, ''))), '\', '\\'), '%', '\%'), '_', '\_') || '%')
   order by lower(p.display_name), p.id
   limit 8;
$$;

revoke all on function public.find_people(uuid, text) from public, anon;
grant execute on function public.find_people(uuid, text) to authenticated, service_role;
