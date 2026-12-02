-- Slice 18 · thread follows, mark unread, and the reads behind the Unreads and Threads views
-- (docs/plans/slice-18.md §3.1; docs/data-model.md §4.7j, §5, §6, §7.2; docs/decisions.md FF-5;
-- AC-86 to AC-90). One table with RLS, a SELECT-only grant and pgTAP in this slice (security rule 2);
-- four write functions for the service role; three read functions that run as the caller
-- (`security invoker`), so they return only what the caller's own selects on `message`, `channel`,
-- `channel_member` and `thread_follow` allow; one new event that carries an id only (security rule
-- 3). Expand only: one new table, new functions, and `private.read_state_updated_broadcast` replaced
-- with the same trigger and one more flag in its payload. Activity changes (AC-51 now following
-- follows) are in the next migration, `20261203210000_slice18_activity_follows.sql`, on their own.

-- ── 1 · thread_follow (AC-87, AC-90) ──────────────────────────────────────────────────────────
-- One row per person and thread they follow or explicitly unfollowed. `message_id` is the thread's
-- parent (a top-level message). An unfollow is kept as `following = false`, so a later reply by
-- someone else doesn't follow the starter again (Q-S18-3). `last_read_seq` is the highest reply seq
-- the person has read in that thread (replies take their seq from the channel's counter).
create table public.thread_follow (
  user_id uuid not null references public.profile (id) on delete cascade,
  message_id uuid not null references public.message (id) on delete cascade,
  channel_id uuid not null references public.channel (id) on delete cascade,
  following boolean not null default true,
  last_read_seq bigint not null default 0 check (last_read_seq >= 0),
  updated_at timestamptz not null default now(),
  primary key (user_id, message_id)
);

create index thread_follow_user_idx on public.thread_follow (user_id) where following;
create index thread_follow_message_idx on public.thread_follow (message_id) where following;

alter table public.thread_follow enable row level security;
revoke all on table public.thread_follow from anon, authenticated;
grant select on table public.thread_follow to authenticated;

-- Private to the person, and only while they can read the thread's channel: a member removed from a
-- private channel, or who left it, keeps the row but sees nothing of it (AC-21, AC-87). It shows
-- again if access returns, as saved items do (Q-S13-21).
create policy thread_follow_select on public.thread_follow
  for select to authenticated
  using (user_id = (select auth.uid()) and private.can_read_channel(channel_id));

-- Backfill (FF-5): everyone who started a thread with replies, or replied in one, follows it. Existing
-- threads start read up to their newest reply, so nobody opens a wall of old unread threads (Q-S18-4).
-- Runs before the triggers below exist, so it sends no events.
insert into public.thread_follow (user_id, message_id, channel_id, following, last_read_seq)
select x.user_id, x.thread_id, x.channel_id, true, coalesce(n.max_seq, 0)
  from (
    select p.author_id as user_id, p.id as thread_id, p.channel_id
      from public.message p
     where p.parent_id is null and p.kind = 'user' and p.reply_count > 0
    union
    select r.author_id, r.parent_id, r.channel_id
      from public.message r
     where r.parent_id is not null and r.deleted_at is null
  ) x
  cross join lateral (
    select max(r.seq) as max_seq from public.message r where r.parent_id = x.thread_id
  ) n
on conflict (user_id, message_id) do nothing;

-- ── 2 · automatic follows (FF-5, AC-90) ───────────────────────────────────────────────────────
-- A reply follows its author (again, even after an unfollow: they took part) with the thread read up
-- to their own reply, and follows the thread's starter unless they unfollowed it.
create function private.thread_follow_on_reply()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.thread_follow (user_id, message_id, channel_id, following, last_read_seq)
  values (new.author_id, new.parent_id, new.channel_id, true, new.seq)
  on conflict (user_id, message_id) do update
    set following = true,
        last_read_seq = greatest(public.thread_follow.last_read_seq, excluded.last_read_seq),
        updated_at = now();

  insert into public.thread_follow (user_id, message_id, channel_id)
  select p.author_id, p.id, p.channel_id
    from public.message p
   where p.id = new.parent_id and p.author_id <> new.author_id and p.kind = 'user'
  on conflict (user_id, message_id) do nothing;
  return null;
end;
$$;

revoke all on function private.thread_follow_on_reply() from public, anon, authenticated;

create trigger thread_follow_on_reply
  after insert on public.message
  for each row
  when (new.parent_id is not null)
  execute function private.thread_follow_on_reply();

-- A mention in a reply follows the mentioned person (again, after an unfollow: they were asked in).
-- A mention in a thread's parent follows them too, unless they unfollowed it.
create function private.thread_follow_on_mention()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_parent uuid;
  v_channel uuid;
  v_kind text;
begin
  select m.parent_id, m.channel_id, m.kind into v_parent, v_channel, v_kind
    from public.message m where m.id = new.message_id;
  if not found or v_kind <> 'user' then
    return null;
  end if;
  if v_parent is not null then
    insert into public.thread_follow (user_id, message_id, channel_id, following)
    values (new.user_id, v_parent, v_channel, true)
    on conflict (user_id, message_id) do update
      set following = true, updated_at = now()
      where not public.thread_follow.following;
  else
    insert into public.thread_follow (user_id, message_id, channel_id)
    values (new.user_id, new.message_id, v_channel)
    on conflict (user_id, message_id) do nothing;
  end if;
  return null;
end;
$$;

revoke all on function private.thread_follow_on_mention() from public, anon, authenticated;

create trigger thread_follow_on_mention
  after insert on public.message_mention
  for each row execute function private.thread_follow_on_mention();

-- ── 3 · write functions (service role only; docs/data-model.md §5) ────────────────────────────

-- AC-90: follow or unfollow a thread the actor can read. Idempotent (`changed`). The target is a
-- top-level message of kind `user`; a deleted parent still has its thread while it has replies.
create function public.set_thread_follow(p_actor uuid, p_message uuid, p_following boolean)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_channel uuid;
  v_parent uuid;
  v_kind text;
  v_deleted timestamptz;
  v_replies integer;
  v_rows integer;
begin
  if p_following is null then
    return jsonb_build_object('ok', false, 'code', 'validation_failed');
  end if;
  select m.channel_id, m.parent_id, m.kind, m.deleted_at, m.reply_count
    into v_channel, v_parent, v_kind, v_deleted, v_replies
    from public.message m where m.id = p_message;
  -- Someone who can't read it may not learn it exists (AC-37, AC-45).
  if not found or not private.actor_can_read_channel(p_actor, v_channel) then
    return jsonb_build_object('ok', false, 'code', 'message_not_found');
  end if;
  if v_kind <> 'user' or (v_deleted is not null and v_replies = 0) then
    return jsonb_build_object('ok', false, 'code', 'message_not_found');
  end if;
  if v_parent is not null then
    return jsonb_build_object('ok', false, 'code', 'validation_failed');
  end if;

  if p_following then
    -- Following from here means reading it now: the thread starts read (Q-S18-5).
    insert into public.thread_follow (user_id, message_id, channel_id, following, last_read_seq)
    values (
      p_actor, p_message, v_channel, true,
      coalesce((select max(r.seq) from public.message r where r.parent_id = p_message), 0)
    )
    on conflict (user_id, message_id) do update
      set following = true, last_read_seq = excluded.last_read_seq, updated_at = now()
      where not public.thread_follow.following;
  else
    insert into public.thread_follow (user_id, message_id, channel_id, following)
    values (p_actor, p_message, v_channel, false)
    on conflict (user_id, message_id) do update
      set following = false, updated_at = now()
      where public.thread_follow.following;
  end if;
  get diagnostics v_rows = row_count;
  return jsonb_build_object('ok', true, 'changed', v_rows > 0, 'following', p_following);
end;
$$;

-- AC-87: opening a followed thread marks it read up to its newest reply. Only the actor's own row,
-- and only while they can read the thread; anything else is ignored without a word (as
-- mark_activity_read), so the call never says whether a message exists. Not following: nothing.
create function public.mark_thread_read(p_actor uuid, p_message uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_rows integer;
begin
  update public.thread_follow tf
     set last_read_seq = n.max_seq, updated_at = now()
    from (
      select coalesce(max(r.seq), 0) as max_seq from public.message r where r.parent_id = p_message
    ) n
   where tf.user_id = p_actor
     and tf.message_id = p_message
     and tf.following
     and tf.last_read_seq < n.max_seq
     and private.actor_can_read_channel(p_actor, tf.channel_id);
  get diagnostics v_rows = row_count;
  return jsonb_build_object('ok', true, 'changed', v_rows > 0);
end;
$$;

-- AC-88: "Mark unread" moves the actor's read position to just before a top-level message, back or
-- forward, so it and everything after it count as unread (AC-26) and the "new messages" line sits
-- above it (AC-27). The `read_state.updated` trigger tells every tab (`back` when it moved back).
create function public.mark_unread(p_actor uuid, p_message uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_channel uuid;
  v_parent uuid;
  v_kind text;
  v_deleted timestamptz;
  v_seq bigint;
  v_read bigint;
begin
  select m.channel_id, m.parent_id, m.kind, m.deleted_at, m.seq
    into v_channel, v_parent, v_kind, v_deleted, v_seq
    from public.message m where m.id = p_message;
  if not found or not private.actor_can_read_channel(p_actor, v_channel) then
    return jsonb_build_object('ok', false, 'code', 'message_not_found');
  end if;
  if v_kind <> 'user' or v_deleted is not null then
    return jsonb_build_object('ok', false, 'code', 'message_not_found');
  end if;
  if v_parent is not null then
    -- Replies aren't counted unread in a conversation (ADR-0008); a thread has its own mark.
    return jsonb_build_object('ok', false, 'code', 'validation_failed');
  end if;
  update public.channel_member
     set last_read_seq = greatest(v_seq - 1, 0)
   where channel_id = v_channel and user_id = p_actor
  returning last_read_seq into v_read;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'not_a_member');
  end if;
  return jsonb_build_object('ok', true, 'channelId', v_channel, 'lastReadSeq', v_read);
end;
$$;

-- AC-86: "Mark as read" for one conversation or "Mark all as read" for the Unreads view. Each item
-- is a conversation and the newest seq the person was shown: the read position moves forward to it
-- (never past the channel's counter, as mark_read, Q-S6-3), and the person's unseen mentions in the
-- conversation's messages up to it are marked seen (AC-23), so the badge clears with the bold.
-- Conversations the actor isn't in, or outside the workspace, are ignored without a word.
create function public.mark_conversations_read(
  p_actor uuid,
  p_workspace uuid,
  p_channels uuid[],
  p_seqs bigint[]
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_marked integer;
begin
  if not exists (
    select 1 from public.workspace_member wm
     where wm.workspace_id = p_workspace and wm.user_id = p_actor
  ) then
    return jsonb_build_object('ok', false, 'code', 'workspace_not_found');
  end if;
  if p_channels is null or p_seqs is null
     or cardinality(p_channels) <> cardinality(p_seqs)
     or cardinality(p_channels) > 500
     or exists (select 1 from unnest(p_seqs) s where s is null or s < 0) then
    return jsonb_build_object('ok', false, 'code', 'validation_failed');
  end if;

  -- Data-modifying CTEs run once each, whether or not the outer query reads them.
  with items as (
    select i.channel_id, least(max(i.seq), c.last_seq) as seq
      from unnest(p_channels, p_seqs) as i (channel_id, seq)
      join public.channel c on c.id = i.channel_id and c.workspace_id = p_workspace and c.deleted_at is null
      join public.channel_member cm on cm.channel_id = c.id and cm.user_id = p_actor
     group by i.channel_id, c.last_seq
  ),
  seen as (
    update public.message_mention mm
       set seen_at = now()
      from items i, public.message m
     where mm.user_id = p_actor
       and mm.channel_id = i.channel_id
       and mm.seen_at is null
       and m.id = mm.message_id
       and m.parent_id is null
       and m.seq <= i.seq
    returning 1
  ),
  marked as (
    update public.channel_member cm
       set last_read_seq = i.seq
      from items i
     where cm.channel_id = i.channel_id and cm.user_id = p_actor and cm.last_read_seq < i.seq
    returning 1
  )
  select count(*)::integer into v_marked from marked;

  return jsonb_build_object('ok', true, 'marked', v_marked);
end;
$$;

revoke all on function public.set_thread_follow(uuid, uuid, boolean) from public, anon, authenticated;
revoke all on function public.mark_thread_read(uuid, uuid) from public, anon, authenticated;
revoke all on function public.mark_unread(uuid, uuid) from public, anon, authenticated;
revoke all on function public.mark_conversations_read(uuid, uuid, uuid[], bigint[]) from public, anon, authenticated;
grant execute on function public.set_thread_follow(uuid, uuid, boolean) to service_role;
grant execute on function public.mark_thread_read(uuid, uuid) to service_role;
grant execute on function public.mark_unread(uuid, uuid) to service_role;
grant execute on function public.mark_conversations_read(uuid, uuid, uuid[], bigint[]) to service_role;

-- ── 4 · reads for the views (security invoker: the caller's RLS applies to every table) ────────

-- AC-86: each conversation the caller is in with others' unread top-level messages, most recently
-- active first. Muted ones (AC-53) only when they have an unseen mention. Counts as sidebar_state and
-- dm_state do (system lines and deleted messages don't count, AC-26, AC-64).
create function public.unread_conversations(ws uuid)
returns table (
  channel_id uuid,
  kind public.channel_kind,
  name text,
  visibility public.channel_visibility,
  last_read_seq bigint,
  unread_count integer,
  mention_count integer,
  muted boolean,
  latest_at timestamptz
)
language sql
stable
security invoker
set search_path = ''
as $$
  with mine as (
    select c.id, c.kind, c.name, c.visibility, cm.last_read_seq
      from public.channel_member cm
      join public.channel c on c.id = cm.channel_id
     where cm.user_id = (select auth.uid())
       and c.workspace_id = ws
       and c.deleted_at is null
  ),
  counted as (
    select mine.*, u.n, u.latest,
           (select count(*)::integer
              from public.message_mention mm
              join public.message m on m.id = mm.message_id
             where mm.channel_id = mine.id
               and mm.user_id = (select auth.uid())
               and mm.seen_at is null
               and m.deleted_at is null) as mentions,
           exists (
             select 1 from public.channel_mute mu
              where mu.channel_id = mine.id and mu.user_id = (select auth.uid())
           ) as is_muted
      from mine
      cross join lateral (
        select count(*)::integer as n, max(m.created_at) as latest
          from public.message m
         where m.channel_id = mine.id
           and m.parent_id is null
           and m.seq > mine.last_read_seq
           and m.author_id <> (select auth.uid())
           and m.deleted_at is null
           and m.kind = 'user'
      ) u
  )
  select c.id, c.kind, case when c.kind = 'channel' then c.name end, c.visibility, c.last_read_seq,
         c.n, c.mentions, c.is_muted, c.latest
    from counted c
   where c.n > 0 and (not c.is_muted or c.mentions > 0)
   order by c.latest desc, c.id;
$$;

-- AC-87: the threads the caller follows in a workspace, most recent reply first (keyset on
-- `(last_reply_at, id)`). Only threads with replies, in channels the caller can read now (RLS on
-- `thread_follow`, `message` and `channel`, AC-21). `unread_count` is others' live replies after the
-- caller's read mark; a muted channel's threads are listed but not counted unread (AC-53, Q-S18-8).
create function public.followed_threads(
  ws uuid,
  p_before_at timestamptz default null,
  p_before_id uuid default null,
  p_limit integer default 21
)
returns table (
  thread_id uuid,
  channel_id uuid,
  channel_kind public.channel_kind,
  channel_name text,
  channel_visibility public.channel_visibility,
  last_reply_at timestamptz,
  reply_count integer,
  unread_count integer,
  muted boolean
)
language sql
stable
security invoker
set search_path = ''
as $$
  select p.id, c.id, c.kind, case when c.kind = 'channel' then c.name end, c.visibility,
         p.last_reply_at, p.reply_count,
         case when mu.user_id is null then
           (select count(*)::integer
              from public.message r
             where r.parent_id = p.id
               and r.seq > tf.last_read_seq
               and r.author_id <> (select auth.uid())
               and r.deleted_at is null)
         else 0 end,
         mu.user_id is not null
    from public.thread_follow tf
    join public.message p on p.id = tf.message_id
    join public.channel c on c.id = p.channel_id and c.workspace_id = ws and c.deleted_at is null
    left join public.channel_mute mu on mu.channel_id = c.id and mu.user_id = (select auth.uid())
   where tf.user_id = (select auth.uid())
     and tf.following
     and p.reply_count > 0
     and p.last_reply_at is not null
     and (p_before_at is null or (p.last_reply_at, p.id) < (p_before_at, p_before_id))
   order by p.last_reply_at desc, p.id desc
   limit greatest(least(coalesce(p_limit, 21), 100), 0);
$$;

-- AC-89: how many followed threads have unread replies (counted up to 100; the sidebar shows "99+").
create function public.thread_unread_count(ws uuid)
returns integer
language sql
stable
security invoker
set search_path = ''
as $$
  select count(*)::integer from (
    select 1
      from public.thread_follow tf
      join public.message p on p.id = tf.message_id
      join public.channel c on c.id = p.channel_id and c.workspace_id = ws and c.deleted_at is null
     where tf.user_id = (select auth.uid())
       and tf.following
       and p.reply_count > 0
       and not exists (
         select 1 from public.channel_mute mu
          where mu.channel_id = c.id and mu.user_id = (select auth.uid())
       )
       and exists (
         select 1 from public.message r
          where r.parent_id = p.id
            and r.seq > tf.last_read_seq
            and r.author_id <> (select auth.uid())
            and r.deleted_at is null
       )
     limit 100
  ) x;
$$;

revoke all on function public.unread_conversations(uuid) from public, anon;
revoke all on function public.followed_threads(uuid, timestamptz, uuid, integer) from public, anon;
revoke all on function public.thread_unread_count(uuid) from public, anon;
grant execute on function public.unread_conversations(uuid) to authenticated;
grant execute on function public.followed_threads(uuid, timestamptz, uuid, integer) to authenticated;
grant execute on function public.thread_unread_count(uuid) to authenticated;

-- ── 5 · events (ids only, security rule 3; docs/data-model.md §7.2) ───────────────────────────

-- AC-87, AC-89, AC-90: a follow, unfollow or read mark changed: every tab re-reads the Threads view
-- and count, and the thread panel's Follow button, under RLS.
create function private.thread_follow_broadcast()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid;
  v_thread uuid;
begin
  if tg_op = 'DELETE' then
    v_user := old.user_id;
    v_thread := old.message_id;
  else
    v_user := new.user_id;
    v_thread := new.message_id;
  end if;
  perform realtime.send(
    jsonb_build_object('type', 'thread.changed', 'threadId', v_thread, 'v', 1),
    'thread.changed',
    'user:' || v_user::text,
    true
  );
  return null;
end;
$$;

revoke all on function private.thread_follow_broadcast() from public, anon, authenticated;

create trigger thread_follow_broadcast
  after insert or update or delete on public.thread_follow
  for each row execute function private.thread_follow_broadcast();

-- AC-88: read_state.updated now carries `back: true` when the read position moved back (Mark unread;
-- a forward move keeps the Slice 6 payload exactly), so a tab whose
-- count is 0 knows to re-read it, and an open conversation moves its "new messages" line. Replaces
-- the Slice 6 function body; the trigger is unchanged. Old clients ignore the extra key.
create or replace function private.read_state_updated_broadcast()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform realtime.send(
    jsonb_build_object(
      'type', 'read_state.updated',
      'channelId', new.channel_id,
      'lastReadSeq', new.last_read_seq,
      'v', 1
    ) || case when new.last_read_seq < old.last_read_seq
              then jsonb_build_object('back', true) else '{}'::jsonb end,
    'read_state.updated',
    'user:' || new.user_id::text,
    true
  );
  return null;
end;
$$;
