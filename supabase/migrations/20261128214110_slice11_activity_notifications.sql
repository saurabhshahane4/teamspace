-- Slice 11 · activity and notifications (docs/plans/slice-11.md §3.1; docs/data-model.md §4.7b to
-- §4.7d, §5, §6, §7.2; ADR-0019; AC-51 to AC-54).
-- Three tables, each with RLS, SELECT-only grants and pgTAP in this slice (security rule 2); four
-- write functions for the service role; two read functions that run as the caller, so the feed shows
-- only what the caller's own `select` on `message` allows; events that carry ids and flags only
-- (security rule 3). Expand only: nothing existing changes.

-- §4.7b · the activity items a person has opened (Q-S11-3). No text, no channel.
create table public.activity_read (
  user_id uuid not null references public.profile (id) on delete cascade,
  message_id uuid not null references public.message (id) on delete cascade,
  read_at timestamptz not null default now(),
  primary key (user_id, message_id)
);

alter table public.activity_read enable row level security;
revoke all on table public.activity_read from anon, authenticated;
grant select on table public.activity_read to authenticated;

create policy activity_read_select on public.activity_read
  for select to authenticated
  using (user_id = (select auth.uid()));

-- §4.7c · a muted channel or conversation (AC-53), private to its owner.
create table public.channel_mute (
  user_id uuid not null references public.profile (id) on delete cascade,
  channel_id uuid not null references public.channel (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, channel_id)
);

alter table public.channel_mute enable row level security;
revoke all on table public.channel_mute from anon, authenticated;
grant select on table public.channel_mute to authenticated;

create policy channel_mute_select on public.channel_mute
  for select to authenticated
  using (user_id = (select auth.uid()) and private.can_read_channel(channel_id));

-- Leaving a channel clears its mute, so a later rejoin starts unmuted (Q-S11-11).
create function private.channel_mute_cleanup()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.channel_mute where user_id = old.user_id and channel_id = old.channel_id;
  return null;
end;
$$;

revoke all on function private.channel_mute_cleanup() from public, anon, authenticated;

create trigger channel_member_mute_cleanup
  after delete on public.channel_member
  for each row execute function private.channel_mute_cleanup();

-- §4.7d · do not disturb (AC-54). `until` null means until turned off.
create table public.do_not_disturb (
  user_id uuid primary key references public.profile (id) on delete cascade,
  until timestamptz,
  created_at timestamptz not null default now()
);

alter table public.do_not_disturb enable row level security;
revoke all on table public.do_not_disturb from anon, authenticated;
grant select on table public.do_not_disturb to authenticated;

-- In force only (no job removes expired rows), and only for the person and anyone who can read
-- their profile: the profile subquery runs under the caller's own RLS (Q-S11-14, AC-09).
create policy do_not_disturb_select on public.do_not_disturb
  for select to authenticated
  using (
    (until is null or until > now())
    and (
      user_id = (select auth.uid())
      or exists (select 1 from public.profile p where p.id = do_not_disturb.user_id)
    )
  );

-- The feed starts from the caller's mentions.
create index message_mention_user_idx on public.message_mention (user_id);

-- AC-51: marks activity items opened. Only messages the actor can read are recorded; the rest are
-- ignored without a word, so the call never says whether a message exists. At most 100 ids.
create function public.mark_activity_read(p_actor uuid, p_message_ids uuid[])
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_marked integer;
begin
  with ids as (
    select distinct i from unnest((coalesce(p_message_ids, '{}'::uuid[]))[1:100]) i
  ), readable as (
    select m.id
      from ids
      join public.message m on m.id = ids.i
     where private.actor_can_read_channel(p_actor, m.channel_id)
  ), added as (
    insert into public.activity_read (user_id, message_id)
    select p_actor, readable.id from readable
    on conflict do nothing
    returning 1
  )
  select count(*)::integer into v_marked from added;
  return jsonb_build_object('ok', true, 'marked', v_marked);
end;
$$;

-- AC-53: mutes or unmutes a channel or conversation for the actor. Idempotent (`changed`).
create function public.set_channel_mute(p_actor uuid, p_channel uuid, p_muted boolean)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_rows integer;
begin
  -- Someone who can't read it may not learn it exists (AC-37, AC-45): an admin who isn't a
  -- participant gets the same answer as for an unknown id.
  if p_channel is null or not private.actor_can_read_channel(p_actor, p_channel) then
    return jsonb_build_object('ok', false, 'code', 'channel_not_found');
  end if;
  if not exists (
    select 1 from public.channel_member cm where cm.channel_id = p_channel and cm.user_id = p_actor
  ) then
    return jsonb_build_object('ok', false, 'code', 'not_a_member');
  end if;
  if p_muted then
    insert into public.channel_mute (user_id, channel_id) values (p_actor, p_channel)
    on conflict do nothing;
  else
    delete from public.channel_mute where user_id = p_actor and channel_id = p_channel;
  end if;
  get diagnostics v_rows = row_count;
  return jsonb_build_object('ok', true, 'changed', v_rows > 0);
end;
$$;

-- AC-54: do not disturb until a time, or until turned off (null). The time is in the future and at
-- most 72 hours away (Q-S11-13); the browser works out "tomorrow".
create function public.set_dnd(p_actor uuid, p_until timestamptz)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_until is not null and (p_until <= now() or p_until > now() + interval '72 hours') then
    return jsonb_build_object('ok', false, 'code', 'validation_failed');
  end if;
  insert into public.do_not_disturb (user_id, until) values (p_actor, p_until)
  on conflict (user_id) do update set until = excluded.until, created_at = now();
  return jsonb_build_object('ok', true, 'until', p_until);
end;
$$;

create function public.clear_dnd(p_actor uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.do_not_disturb where user_id = p_actor;
  return jsonb_build_object('ok', true);
end;
$$;

revoke all on function public.mark_activity_read(uuid, uuid[]) from public, anon, authenticated;
revoke all on function public.set_channel_mute(uuid, uuid, boolean) from public, anon, authenticated;
revoke all on function public.set_dnd(uuid, timestamptz) from public, anon, authenticated;
revoke all on function public.clear_dnd(uuid) from public, anon, authenticated;
grant execute on function public.mark_activity_read(uuid, uuid[]) to service_role;
grant execute on function public.set_channel_mute(uuid, uuid, boolean) to service_role;
grant execute on function public.set_dnd(uuid, timestamptz) to service_role;
grant execute on function public.clear_dnd(uuid) to service_role;

-- AC-51: the caller's activity items in a workspace (Q-S11-1 to Q-S11-4). `security invoker`: the
-- reads of `message`, `channel`, `message_mention` and `channel_member` run under the caller's RLS,
-- so a person removed from a private channel, an admin who isn't a participant of a conversation
-- or a guest outside a channel gets nothing of it. Three branches, each driven by an index: the
-- caller's mentions, the messages of conversations they're in, and replies in threads they started
-- or replied in. A message in several branches is one item, the first kind of mention, dm, reply.
create function public.activity_feed(
  ws uuid,
  p_before_at timestamptz default null,
  p_before_id uuid default null,
  p_limit integer default 21,
  p_unread_only boolean default false
)
returns table (
  message_id uuid,
  channel_id uuid,
  parent_id uuid,
  kind text,
  body text,
  author_id uuid,
  created_at timestamptz,
  channel_name text,
  channel_kind public.channel_kind,
  channel_visibility public.channel_visibility,
  muted boolean,
  unread boolean
)
language sql
stable
security invoker
set search_path = ''
as $$
  with threads as (
    select p.id
      from public.message p
     where p.author_id = (select auth.uid()) and p.parent_id is null and p.reply_count > 0
    union
    select r.parent_id
      from public.message r
     where r.author_id = (select auth.uid()) and r.parent_id is not null and r.deleted_at is null
  ),
  cand as (
    select m.id, 1 as prio
      from public.message_mention mm
      join public.message m on m.id = mm.message_id
      join public.channel c on c.id = m.channel_id and c.workspace_id = ws
     where mm.user_id = (select auth.uid())
       and m.deleted_at is null
       and m.author_id <> (select auth.uid())
       and m.created_at > now() - interval '30 days'
    union all
    select m.id, 2
      from public.channel_member cm
      join public.channel c on c.id = cm.channel_id and c.workspace_id = ws and c.kind <> 'channel'
      join public.message m on m.channel_id = c.id and m.parent_id is null
     where cm.user_id = (select auth.uid())
       and m.deleted_at is null
       and m.author_id <> (select auth.uid())
       and m.created_at > now() - interval '30 days'
       and m.created_at >= cm.joined_at
    union all
    select m.id, 3
      from threads t
      join public.message m on m.parent_id = t.id
      join public.channel c on c.id = m.channel_id and c.workspace_id = ws
     where m.deleted_at is null
       and m.author_id <> (select auth.uid())
       and m.created_at > now() - interval '30 days'
  ),
  best as (
    select id, min(prio) as prio from cand group by id
  ),
  items as (
    select m.id as message_id,
           m.channel_id,
           m.parent_id,
           case b.prio when 1 then 'mention' when 2 then 'dm' else 'reply' end as kind,
           m.body,
           m.author_id,
           m.created_at,
           case when c.kind = 'channel' then c.name end as channel_name,
           c.kind as channel_kind,
           c.visibility as channel_visibility,
           (mu.user_id is not null) as muted,
           (
             ar.message_id is null
             and case b.prio
                   when 1 then mm.seen_at is null
                   when 2 then mu.user_id is null and m.seq > coalesce(cm.last_read_seq, 0)
                   else mu.user_id is null
                 end
           ) as unread
      from best b
      join public.message m on m.id = b.id
      join public.channel c on c.id = m.channel_id
      left join public.message_mention mm
        on mm.message_id = m.id and mm.user_id = (select auth.uid())
      left join public.channel_member cm
        on cm.channel_id = m.channel_id and cm.user_id = (select auth.uid())
      left join public.channel_mute mu
        on mu.channel_id = m.channel_id and mu.user_id = (select auth.uid())
      left join public.activity_read ar
        on ar.message_id = m.id and ar.user_id = (select auth.uid())
  )
  select i.message_id, i.channel_id, i.parent_id, i.kind, i.body, i.author_id, i.created_at,
         i.channel_name, i.channel_kind, i.channel_visibility, i.muted, i.unread
    from items i
   where (not p_unread_only or i.unread)
     and (p_before_at is null or (i.created_at, i.message_id) < (p_before_at, p_before_id))
   order by i.created_at desc, i.message_id desc
   limit greatest(least(coalesce(p_limit, 21), 100), 0);
$$;

-- AC-51: how many items are unread, counted up to 100 (the sidebar shows "99+").
create function public.activity_unread_count(ws uuid)
returns integer
language sql
stable
security invoker
set search_path = ''
as $$
  select count(*)::integer from public.activity_feed(ws, null, null, 100, true);
$$;

revoke all on function public.activity_feed(uuid, timestamptz, uuid, integer, boolean) from public, anon;
revoke all on function public.activity_unread_count(uuid) from public, anon;
grant execute on function public.activity_feed(uuid, timestamptz, uuid, integer, boolean) to authenticated;
grant execute on function public.activity_unread_count(uuid) to authenticated;

-- §7.2 · events, ids and flags only (security rule 3).

-- A reply tells the thread's author and everyone who replied before, except the replier. A person
-- who can no longer read the channel gets an id they can do nothing with; the feed re-reads under RLS.
create function private.activity_created_broadcast()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_person uuid;
begin
  if new.parent_id is null then
    return null;
  end if;
  for v_person in
    select p.author_id from public.message p where p.id = new.parent_id
    union
    select r.author_id from public.message r where r.parent_id = new.parent_id and r.deleted_at is null
  loop
    if v_person = new.author_id then
      continue;
    end if;
    perform realtime.send(
      jsonb_build_object(
        'type', 'activity.created',
        'messageId', new.id,
        'channelId', new.channel_id,
        'v', 1
      ),
      'activity.created',
      'user:' || v_person::text,
      true
    );
  end loop;
  return null;
end;
$$;

create function private.activity_read_broadcast()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform realtime.send(
    jsonb_build_object('type', 'activity.read', 'messageId', new.message_id, 'v', 1),
    'activity.read',
    'user:' || new.user_id::text,
    true
  );
  return null;
end;
$$;

create function private.channel_mute_broadcast()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid;
  v_channel uuid;
begin
  if tg_op = 'DELETE' then
    v_user := old.user_id;
    v_channel := old.channel_id;
  else
    v_user := new.user_id;
    v_channel := new.channel_id;
  end if;
  perform realtime.send(
    jsonb_build_object('type', 'mute.changed', 'channelId', v_channel, 'muted', tg_op <> 'DELETE', 'v', 1),
    'mute.changed',
    'user:' || v_user::text,
    true
  );
  return null;
end;
$$;

-- Everyone in each of the person's workspaces re-reads the DND rows they may see; the event holds
-- the user id and nothing else (the end time stays in the row, under RLS).
create function private.dnd_broadcast()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid;
  v_workspace uuid;
begin
  v_user := case when tg_op = 'DELETE' then old.user_id else new.user_id end;
  for v_workspace in select wm.workspace_id from public.workspace_member wm where wm.user_id = v_user
  loop
    perform realtime.send(
      jsonb_build_object('type', 'dnd.changed', 'userId', v_user, 'v', 1),
      'dnd.changed',
      'workspace:' || v_workspace::text,
      true
    );
  end loop;
  return null;
end;
$$;

revoke all on function private.activity_created_broadcast() from public, anon, authenticated;
revoke all on function private.activity_read_broadcast() from public, anon, authenticated;
revoke all on function private.channel_mute_broadcast() from public, anon, authenticated;
revoke all on function private.dnd_broadcast() from public, anon, authenticated;

create trigger activity_created_broadcast
  after insert on public.message
  for each row execute function private.activity_created_broadcast();

create trigger activity_read_broadcast
  after insert on public.activity_read
  for each row execute function private.activity_read_broadcast();

create trigger channel_mute_broadcast
  after insert or delete on public.channel_mute
  for each row execute function private.channel_mute_broadcast();

create trigger dnd_broadcast
  after insert or update or delete on public.do_not_disturb
  for each row execute function private.dnd_broadcast();
