-- Slice 13 · profiles, status, pins, saved items and topics (docs/plans/slice-13.md §3.1;
-- docs/data-model.md §4.1, §4.6, §4.7f to §4.7h, §5, §6, §7.2; AC-58, AC-59, AC-60, AC-61, AC-64).
-- Three tables, each with RLS, SELECT-only grants and pgTAP in this slice (security rule 2); seven
-- write functions for the service role; events that carry ids only (security rule 3). Expand only:
-- new columns are nullable or have defaults, and the replaced functions keep their signatures.
--
-- The file's timestamp is later than Slice 12's on purpose: `supabase migration new` named it from
-- the clock, which is earlier than the hand-set Slice 12 names, and migrations apply in name order.

-- ── 1 · profile title and time zone (AC-59) ────────────────────────────────────────────────────
-- Both are columns of `profile`, so the `profile` policy decides who reads them (AC-09).
alter table public.profile
  add column title text check (title is null or char_length(title) between 1 and 80),
  add column time_zone text check (time_zone is null or char_length(time_zone) between 1 and 64);

-- AC-59: applies the keys present in the patch (`title`, `timeZone`; null clears). The title is
-- trimmed, at most 80 characters and has no control characters; the time zone must be a name the
-- database knows (the route also checks it with Intl, so a name only one of them knows is refused).
create function public.update_profile(p_actor uuid, p_patch jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.profile%rowtype;
  v_title text;
  v_zone text;
begin
  if p_actor is null or p_patch is null or jsonb_typeof(p_patch) <> 'object' then
    return jsonb_build_object('ok', false, 'code', 'validation_failed');
  end if;
  select * into v_row from public.profile where id = p_actor for update;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'validation_failed');
  end if;
  v_title := v_row.title;
  v_zone := v_row.time_zone;

  if p_patch ? 'title' then
    if jsonb_typeof(p_patch -> 'title') not in ('string', 'null') then
      return jsonb_build_object('ok', false, 'code', 'validation_failed');
    end if;
    v_title := nullif(btrim(p_patch ->> 'title'), '');
    if v_title is not null and (char_length(v_title) > 80 or v_title ~ '[[:cntrl:]]') then
      return jsonb_build_object('ok', false, 'code', 'validation_failed');
    end if;
  end if;

  if p_patch ? 'timeZone' then
    if jsonb_typeof(p_patch -> 'timeZone') not in ('string', 'null') then
      return jsonb_build_object('ok', false, 'code', 'validation_failed');
    end if;
    v_zone := p_patch ->> 'timeZone';
    if v_zone is not null
       and (char_length(v_zone) > 64
            or not exists (select 1 from pg_catalog.pg_timezone_names z where z.name = v_zone)) then
      return jsonb_build_object('ok', false, 'code', 'validation_failed');
    end if;
  end if;

  update public.profile set title = v_title, time_zone = v_zone where id = p_actor;
  return jsonb_build_object('ok', true, 'title', v_title, 'timeZone', v_zone);
end;
$$;

-- ── 2 · user_status (AC-58) ────────────────────────────────────────────────────────────────────
create table public.user_status (
  user_id uuid primary key references public.profile (id) on delete cascade,
  emoji text not null check (char_length(emoji) between 1 and 32),
  text text not null default '' check (char_length(text) <= 100),
  clear_at timestamptz,
  updated_at timestamptz not null default now()
);

alter table public.user_status enable row level security;
revoke all on table public.user_status from anon, authenticated;
grant select on table public.user_status to authenticated;

-- In force only (no job removes expired rows), and only for the person and anyone who can read
-- their profile: the profile subquery runs under the caller's own RLS (Q-S13-5, AC-09), exactly as
-- `do_not_disturb` does.
create policy user_status_select on public.user_status
  for select to authenticated
  using (
    (clear_at is null or clear_at > now())
    and (
      user_id = (select auth.uid())
      or exists (select 1 from public.profile p where p.id = user_status.user_id)
    )
  );

-- AC-58: an emoji (the route checks it is one emoji), up to 100 characters of text, and an end that
-- is null or in the future and at most 8 days away (Q-S13-2).
create function public.set_status(p_actor uuid, p_emoji text, p_text text, p_clear_at timestamptz)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_text text := btrim(coalesce(p_text, ''));
begin
  if p_actor is null
     or not exists (select 1 from public.profile where id = p_actor)
     or p_emoji is null
     or char_length(p_emoji) not between 1 and 32
     or p_emoji ~ '[[:cntrl:]]'
     or char_length(v_text) > 100
     or v_text ~ '[[:cntrl:]]'
     or (p_clear_at is not null and (p_clear_at <= now() or p_clear_at > now() + interval '8 days')) then
    return jsonb_build_object('ok', false, 'code', 'validation_failed');
  end if;
  insert into public.user_status (user_id, emoji, text, clear_at, updated_at)
  values (p_actor, p_emoji, v_text, p_clear_at, now())
  on conflict (user_id) do update
    set emoji = excluded.emoji, text = excluded.text, clear_at = excluded.clear_at, updated_at = now();
  return jsonb_build_object('ok', true, 'emoji', p_emoji, 'text', v_text, 'clearAt', p_clear_at);
end;
$$;

create function public.clear_status(p_actor uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.user_status where user_id = p_actor;
  return jsonb_build_object('ok', true);
end;
$$;

-- Everyone in each of the person's workspaces re-reads the status rows they may see; the event
-- holds the user id and nothing else (emoji and text stay in the row, under RLS).
create function private.status_broadcast()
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
      jsonb_build_object('type', 'status.changed', 'userId', v_user, 'v', 1),
      'status.changed',
      'workspace:' || v_workspace::text,
      true
    );
  end loop;
  return null;
end;
$$;

revoke all on function private.status_broadcast() from public, anon, authenticated;

create trigger status_broadcast
  after insert or update or delete on public.user_status
  for each row execute function private.status_broadcast();

-- ── 3 · system lines (AC-64) ───────────────────────────────────────────────────────────────────
-- A system line is a top-level message with an empty body and its text in `system_text`: nothing
-- in the body to search, mention or count. Only `update_channel_topic` writes one.
alter table public.message
  add column kind text not null default 'user' check (kind in ('user', 'system')),
  add column system_text text,
  add constraint message_system_shape check (
    (kind = 'user' and system_text is null)
    or (kind = 'system' and parent_id is null and body = '')
  );

-- `message.created` also says what kind of message it is (still ids, numbers and a flag only).
create or replace function private.message_created_broadcast()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform realtime.send(
    jsonb_build_object(
      'type', 'message.created',
      'messageId', new.id,
      'parentId', new.parent_id,
      'authorId', new.author_id,
      'seq', new.seq,
      'changeSeq', new.change_seq,
      'kind', new.kind,
      'v', 1
    ),
    'message.created',
    'channel:' || new.channel_id::text,
    true
  );
  return null;
end;
$$;

-- AC-11, AC-45, AC-64: sets the topic, and when it changed posts the system line in the same
-- transaction (Q-S13-16). The checks and codes are Slice 9's.
create or replace function public.update_channel_topic(p_actor uuid, p_channel uuid, p_topic text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_channel public.channel%rowtype;
  v_role public.workspace_role;
  v_topic text := nullif(btrim(coalesce(p_topic, '')), '');
  v_seq bigint;
begin
  select * into v_channel from public.channel where id = p_channel and deleted_at is null for update;
  -- A guest or outsider who can't see the channel learns nothing (AC-37, ADR-0004 A12).
  if not found or private.channel_view(p_actor, p_channel) is null then
    return jsonb_build_object('ok', false, 'code', 'channel_not_found');
  end if;
  -- AC-45: a direct message has no topic (a non-participant was refused above: channel_view is null).
  if v_channel.kind <> 'channel' then
    return jsonb_build_object('ok', false, 'code', 'forbidden_role');
  end if;

  if not exists (select 1 from public.channel_member where channel_id = p_channel and user_id = p_actor) then
    return jsonb_build_object('ok', false, 'code', 'not_a_member');
  end if;

  select role into v_role
    from public.workspace_member
   where workspace_id = v_channel.workspace_id and user_id = p_actor;
  if v_role = 'guest' then
    return jsonb_build_object('ok', false, 'code', 'forbidden_role');
  end if;

  if char_length(coalesce(v_topic, '')) > 250 then
    return jsonb_build_object('ok', false, 'code', 'validation_failed');
  end if;

  -- AC-64: nothing changed, nothing to say.
  if v_channel.topic is distinct from v_topic then
    update public.channel
       set topic = v_topic, last_seq = last_seq + 1
     where id = p_channel
    returning last_seq into v_seq;

    insert into public.message (channel_id, author_id, seq, change_seq, body, client_msg_id, kind, system_text)
    values (p_channel, p_actor, v_seq, v_seq, '', gen_random_uuid(), 'system', coalesce(v_topic, ''));
  end if;

  return jsonb_build_object('ok', true, 'channel', private.channel_view(p_actor, p_channel));
end;
$$;

-- AC-46, AC-60, AC-64: the message a reaction or a pin is for. A system line is no target.
create or replace function private.reaction_target(p_actor uuid, p_message uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_channel uuid;
begin
  select m.channel_id into v_channel
    from public.message m
   where m.id = p_message and m.deleted_at is null and m.kind = 'user'; -- Q-S8-7, Q-S13-15
  if v_channel is null or not private.actor_can_read_channel(p_actor, v_channel) then
    return jsonb_build_object('ok', false, 'code', 'message_not_found');
  end if;
  if not exists (
    select 1 from public.channel_member cm where cm.channel_id = v_channel and cm.user_id = p_actor
  ) then
    return jsonb_build_object('ok', false, 'code', 'not_a_member');
  end if;
  return jsonb_build_object('ok', true, 'channelId', v_channel);
end;
$$;

-- ── 4 · message_pin (AC-60) ────────────────────────────────────────────────────────────────────
create table public.message_pin (
  message_id uuid primary key references public.message (id) on delete cascade,
  channel_id uuid not null references public.channel (id) on delete cascade,
  pinned_by uuid not null references public.profile (id),
  created_at timestamptz not null default now()
);

create index message_pin_channel_idx on public.message_pin (channel_id, created_at desc);

alter table public.message_pin enable row level security;
revoke all on table public.message_pin from anon, authenticated;
grant select on table public.message_pin to authenticated;

create policy message_pin_select on public.message_pin
  for select to authenticated
  using (private.can_read_channel(channel_id));

-- AC-60 (Q-S13-10, Q-S13-11): anyone who can post where the message is pins it: a top-level, live,
-- user message, at most 100 pins in the conversation. Idempotent.
create function public.pin_message(p_actor uuid, p_message uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_target jsonb := private.reaction_target(p_actor, p_message);
  v_channel uuid;
  v_parent uuid;
begin
  if not (v_target ->> 'ok')::boolean then
    return v_target;
  end if;
  v_channel := (v_target ->> 'channelId')::uuid;
  select parent_id into v_parent from public.message where id = p_message;
  if v_parent is not null then
    return jsonb_build_object('ok', false, 'code', 'validation_failed');
  end if;

  -- One pin at a time per conversation, so the cap can't be passed by two at once.
  perform 1 from public.channel where id = v_channel for update;
  if exists (select 1 from public.message_pin where message_id = p_message) then
    return jsonb_build_object('ok', true, 'changed', false, 'channelId', v_channel);
  end if;
  if (select count(*) from public.message_pin where channel_id = v_channel) >= 100 then
    return jsonb_build_object('ok', false, 'code', 'limit_reached');
  end if;
  insert into public.message_pin (message_id, channel_id, pinned_by) values (p_message, v_channel, p_actor);
  return jsonb_build_object('ok', true, 'changed', true, 'channelId', v_channel);
end;
$$;

create function public.unpin_message(p_actor uuid, p_message uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_target jsonb := private.reaction_target(p_actor, p_message);
  v_rows integer;
begin
  if not (v_target ->> 'ok')::boolean then
    return v_target;
  end if;
  delete from public.message_pin where message_id = p_message;
  get diagnostics v_rows = row_count;
  return jsonb_build_object('ok', true, 'changed', v_rows > 0, 'channelId', v_target -> 'channelId');
end;
$$;

create function private.pin_broadcast()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.message_pin := case when tg_op = 'DELETE' then old else new end;
begin
  perform realtime.send(
    jsonb_build_object('type', 'pin.changed', 'messageId', v_row.message_id, 'v', 1),
    'pin.changed',
    'channel:' || v_row.channel_id::text,
    true
  );
  return null;
end;
$$;

revoke all on function private.pin_broadcast() from public, anon, authenticated;

create trigger pin_broadcast
  after insert or delete on public.message_pin
  for each row execute function private.pin_broadcast();

-- ── 5 · saved_message (AC-61) ──────────────────────────────────────────────────────────────────
create table public.saved_message (
  user_id uuid not null references public.profile (id) on delete cascade,
  message_id uuid not null references public.message (id) on delete cascade,
  channel_id uuid not null references public.channel (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, message_id)
);

create index saved_message_user_idx on public.saved_message (user_id, created_at desc);

alter table public.saved_message enable row level security;
revoke all on table public.saved_message from anon, authenticated;
grant select on table public.saved_message to authenticated;

-- Private to its owner, and only while the owner can still read the message's channel: a person
-- who left or was removed no longer sees the item, whatever the page does (Q-S13-21, AC-61).
create policy saved_message_select on public.saved_message
  for select to authenticated
  using (user_id = (select auth.uid()) and private.can_read_channel(channel_id));

-- AC-61 (Q-S13-13): any live user message the actor can read, replies included; at most 500.
create function public.save_message(p_actor uuid, p_message uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_channel uuid;
begin
  select m.channel_id into v_channel
    from public.message m
   where m.id = p_message and m.deleted_at is null and m.kind = 'user';
  if v_channel is null or not private.actor_can_read_channel(p_actor, v_channel) then
    return jsonb_build_object('ok', false, 'code', 'message_not_found');
  end if;

  perform pg_advisory_xact_lock(hashtextextended(p_actor::text, 13));
  if exists (select 1 from public.saved_message where user_id = p_actor and message_id = p_message) then
    return jsonb_build_object('ok', true, 'changed', false, 'channelId', v_channel);
  end if;
  if (select count(*) from public.saved_message where user_id = p_actor) >= 500 then
    return jsonb_build_object('ok', false, 'code', 'limit_reached');
  end if;
  insert into public.saved_message (user_id, message_id, channel_id) values (p_actor, p_message, v_channel);
  return jsonb_build_object('ok', true, 'changed', true, 'channelId', v_channel);
end;
$$;

-- AC-61: a person can always clear what they saved, readable or not. Only their own row.
create function public.unsave_message(p_actor uuid, p_message uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_rows integer;
begin
  delete from public.saved_message where user_id = p_actor and message_id = p_message;
  get diagnostics v_rows = row_count;
  return jsonb_build_object('ok', true, 'changed', v_rows > 0);
end;
$$;

create function private.saved_broadcast()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.saved_message := case when tg_op = 'DELETE' then old else new end;
begin
  perform realtime.send(
    jsonb_build_object('type', 'saved.changed', 'messageId', v_row.message_id, 'v', 1),
    'saved.changed',
    'user:' || v_row.user_id::text,
    true
  );
  return null;
end;
$$;

revoke all on function private.saved_broadcast() from public, anon, authenticated;

create trigger saved_broadcast
  after insert or delete on public.saved_message
  for each row execute function private.saved_broadcast();

-- AC-60, AC-61: a deleted message is no longer pinned or saved by anyone (its row stays, blanked).
create function private.message_deleted_cleanup()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.message_pin where message_id = new.id;
  delete from public.saved_message where message_id = new.id;
  return null;
end;
$$;

revoke all on function private.message_deleted_cleanup() from public, anon, authenticated;

create trigger message_deleted_cleanup
  after update of deleted_at on public.message
  for each row
  when (old.deleted_at is null and new.deleted_at is not null)
  execute function private.message_deleted_cleanup();

-- ── 6 · grants of the new functions ────────────────────────────────────────────────────────────
revoke all on function public.update_profile(uuid, jsonb) from public, anon, authenticated;
revoke all on function public.set_status(uuid, text, text, timestamptz) from public, anon, authenticated;
revoke all on function public.clear_status(uuid) from public, anon, authenticated;
revoke all on function public.pin_message(uuid, uuid) from public, anon, authenticated;
revoke all on function public.unpin_message(uuid, uuid) from public, anon, authenticated;
revoke all on function public.save_message(uuid, uuid) from public, anon, authenticated;
revoke all on function public.unsave_message(uuid, uuid) from public, anon, authenticated;
grant execute on function public.update_profile(uuid, jsonb) to service_role;
grant execute on function public.set_status(uuid, text, text, timestamptz) to service_role;
grant execute on function public.clear_status(uuid) to service_role;
grant execute on function public.pin_message(uuid, uuid) to service_role;
grant execute on function public.unpin_message(uuid, uuid) to service_role;
grant execute on function public.save_message(uuid, uuid) to service_role;
grant execute on function public.unsave_message(uuid, uuid) to service_role;

-- ── 7 · the functions a system line must be refused by ─────────────────────────────────────────
-- Copied from Slice 12 (post_message, edit_message, delete_message) and Slice 9 (sidebar_state)
-- with one condition added each: a system line is no parent, can't be edited or deleted, and isn't
-- counted as unread. `create or replace` keeps their grants.

create or replace function public.post_message(
  p_actor uuid,
  p_channel uuid,
  p_parent uuid,
  p_body text,
  p_client_msg_id uuid,
  p_attachments uuid[] default array[]::uuid[]
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_channel public.channel%rowtype;
  v_role public.workspace_role;
  v_msg public.message%rowtype;
  v_parent public.message%rowtype;
  v_att uuid[] := coalesce(p_attachments, array[]::uuid[]);
  v_seq bigint;
  v_recent integer;
  v_oldest timestamptz;
begin
  -- Locks the channel row: posts in one channel take their seq one at a time.
  select * into v_channel
    from public.channel
   where id = p_channel
     and deleted_at is null
     for update;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'channel_not_found');
  end if;

  -- Membership re-checked here even though authorize() already did (data-model §1.4).
  if not exists (
    select 1 from public.channel_member
     where channel_id = p_channel and user_id = p_actor
  ) then
    select role into v_role
      from public.workspace_member
     where workspace_id = v_channel.workspace_id and user_id = p_actor;
    -- Guests and outsiders may not learn the channel exists (ADR-0004 A12); nor may anyone who isn't in a
    -- direct message (AC-45: an admin gets no override, and no hint that it exists).
    if v_role is null or v_role = 'guest' or v_channel.kind <> 'channel' then
      return jsonb_build_object('ok', false, 'code', 'channel_not_found');
    end if;
    return jsonb_build_object('ok', false, 'code', 'not_a_member'); -- AC-14 (2), AC-21
  end if;

  -- AC-31: the same client_msg_id returns the existing message, before attachments are looked at,
  -- so a resend after a lost response never fails on "already attached" (Q-S12-8).
  select * into v_msg
    from public.message
   where author_id = p_actor and client_msg_id = p_client_msg_id;
  if found then
    return jsonb_build_object('ok', true, 'created', false, 'message', private.message_json(v_msg));
  end if;

  if p_client_msg_id is null or p_body is null then
    return jsonb_build_object('ok', false, 'code', 'validation_failed');
  end if;
  -- AC-55: at most 10 files, none twice; the text may be empty only with a file (Q-S12-5).
  if cardinality(v_att) > 10 then
    return jsonb_build_object('ok', false, 'code', 'too_many_files');
  end if;
  if (select count(distinct a) from unnest(v_att) a) <> cardinality(v_att)
     or (char_length(p_body) = 0 and cardinality(v_att) = 0) then
    return jsonb_build_object('ok', false, 'code', 'validation_failed');
  end if;
  if char_length(p_body) > 4000 then
    return jsonb_build_object('ok', false, 'code', 'message_too_long'); -- AC-41
  end if;
  -- 10 messages per user per 10 s (docs/api.md §5, ADR-0007 step 2). Replies count too.
  select count(*), min(created_at) into v_recent, v_oldest
    from public.message
   where author_id = p_actor
     and created_at > now() - interval '10 seconds';
  if v_recent >= 10 then
    return jsonb_build_object(
      'ok', false,
      'code', 'rate_limited',
      'retryAfter', greatest(1, ceil(extract(epoch from (v_oldest + interval '10 seconds' - now()))))::int
    );
  end if;

  -- AC-20: a reply's parent is top level, in this channel and not deleted (one level of threads).
  if p_parent is not null then
    select * into v_parent from public.message where id = p_parent for update;
    if not found
       or v_parent.channel_id <> p_channel
       or v_parent.parent_id is not null
       or v_parent.kind <> 'user' -- AC-64: a system line has no replies
       or v_parent.deleted_at is not null then
      return jsonb_build_object('ok', false, 'code', 'invalid_parent');
    end if;
  end if;

  -- AC-55, AC-57: every file is the poster's, unattached, uploaded for this channel (not found
  -- otherwise: no hint whose or where it is), and then complete and still backed by its object.
  if cardinality(v_att) > 0 then
    perform 1 from public.attachment where id = any (v_att) order by id for update;
    if exists (
      select 1 from unnest(v_att) as want(id)
       where not exists (
         select 1 from public.attachment a
          where a.id = want.id and a.uploader_id = p_actor and a.channel_id = p_channel
            and a.status in ('pending', 'ready')
       )
    ) then
      return jsonb_build_object('ok', false, 'code', 'attachment_not_found');
    end if;
    if exists (
      select 1 from public.attachment a
       where a.id = any (v_att)
         and (a.status <> 'ready' or not private.attachment_object_ok(a.storage_path, a.size_bytes))
    ) then
      return jsonb_build_object('ok', false, 'code', 'attachment_not_ready');
    end if;
  end if;

  update public.channel
     set last_seq = last_seq + 1
   where id = p_channel
  returning last_seq into v_seq;

  insert into public.message (channel_id, author_id, parent_id, seq, change_seq, body, client_msg_id)
  values (p_channel, p_actor, p_parent, v_seq, v_seq, p_body, p_client_msg_id)
  on conflict (author_id, client_msg_id) do nothing
  returning * into v_msg;

  if not found then
    -- A concurrent request with the same client_msg_id won the insert.
    select * into v_msg
      from public.message
     where author_id = p_actor and client_msg_id = p_client_msg_id;
    return jsonb_build_object('ok', true, 'created', false, 'message', private.message_json(v_msg));
  end if;

  if cardinality(v_att) > 0 then
    update public.attachment a
       set status = 'attached', message_id = v_msg.id, position = (w.n - 1)::smallint
      from unnest(v_att) with ordinality as w(id, n)
     where a.id = w.id;
  end if;

  -- AC-20: the parent's count and a new change_seq (n+1), so its message.updated follows the
  -- reply's message.created without a gap (ADR-0003).
  if p_parent is not null then
    update public.channel
       set last_seq = last_seq + 1
     where id = p_channel
    returning last_seq into v_seq;

    update public.message
       set reply_count = reply_count + 1,
           last_reply_at = v_msg.created_at,
           change_seq = v_seq
     where id = p_parent;
  end if;

  perform private.sync_mentions(v_msg.id); -- AC-22

  return jsonb_build_object('ok', true, 'created', true, 'message', private.message_json(v_msg));
end;
$$;

create or replace function public.edit_message(p_actor uuid, p_message uuid, p_body text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_msg public.message%rowtype;
  v_seq bigint;
begin
  select * into v_msg from public.message where id = p_message for update;
  -- A caller who can't read the channel may not learn the message exists (AC-37).
  if not found or not private.actor_can_read_channel(p_actor, v_msg.channel_id) then
    return jsonb_build_object('ok', false, 'code', 'message_not_found');
  end if;
  -- AC-64: a system line can't be edited or deleted, even by the person whose change it records.
  if v_msg.kind <> 'user' then
    return jsonb_build_object('ok', false, 'code', 'forbidden_role');
  end if;
  if v_msg.author_id <> p_actor then
    return jsonb_build_object('ok', false, 'code', 'forbidden_role');
  end if;
  if v_msg.deleted_at is not null then
    return jsonb_build_object('ok', false, 'code', 'message_not_found');
  end if;
  -- AC-55: the text may be cleared only while the message still has files.
  if p_body is null
     or (char_length(p_body) = 0
         and not exists (select 1 from public.attachment where message_id = v_msg.id)) then
    return jsonb_build_object('ok', false, 'code', 'validation_failed');
  end if;
  if char_length(p_body) > 4000 then
    return jsonb_build_object('ok', false, 'code', 'message_too_long'); -- AC-41
  end if;

  -- Every mutation in a channel takes the next last_seq as its change_seq (ADR-0003).
  update public.channel
     set last_seq = last_seq + 1
   where id = v_msg.channel_id
  returning last_seq into v_seq;

  insert into public.message_revision (message_id, body, editor_id)
  values (v_msg.id, v_msg.body, p_actor);

  update public.message
     set body = p_body,
         edited_at = now(),
         change_seq = v_seq
   where id = v_msg.id
  returning * into v_msg;

  perform private.sync_mentions(v_msg.id); -- AC-22

  return jsonb_build_object('ok', true, 'message', private.message_json(v_msg));
end;
$$;

create or replace function public.delete_message(p_actor uuid, p_message uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_msg public.message%rowtype;
  v_seq bigint;
begin
  select * into v_msg from public.message where id = p_message for update;
  if not found or not private.actor_can_read_channel(p_actor, v_msg.channel_id) then
    return jsonb_build_object('ok', false, 'code', 'message_not_found');
  end if;
  -- AC-64: a system line can't be edited or deleted, even by the person whose change it records.
  if v_msg.kind <> 'user' then
    return jsonb_build_object('ok', false, 'code', 'forbidden_role');
  end if;
  if v_msg.author_id <> p_actor then
    return jsonb_build_object('ok', false, 'code', 'forbidden_role');
  end if;
  if v_msg.deleted_at is not null then
    return jsonb_build_object('ok', false, 'code', 'message_not_found');
  end if;

  update public.channel
     set last_seq = last_seq + 1
   where id = v_msg.channel_id
  returning last_seq into v_seq;

  insert into public.message_revision (message_id, body, editor_id)
  values (v_msg.id, v_msg.body, p_actor);

  update public.message
     set body = '',
         deleted_at = now(),
         change_seq = v_seq
   where id = v_msg.id;

  delete from public.message_mention where message_id = v_msg.id;

  with gone as (
    delete from public.attachment where message_id = v_msg.id returning storage_path
  )
  insert into public.attachment_cleanup (storage_path) select storage_path from gone on conflict do nothing;

  -- AC-36: a reply's parent counts only replies that aren't deleted, and takes the next change_seq.
  if v_msg.parent_id is not null then
    update public.channel
       set last_seq = last_seq + 1
     where id = v_msg.channel_id
    returning last_seq into v_seq;

    update public.message
       set reply_count = greatest(reply_count - 1, 0),
           change_seq = v_seq
     where id = v_msg.parent_id;
  end if;

  return jsonb_build_object('ok', true);
end;
$$;

create or replace function public.sidebar_state(ws uuid)
returns table (
  id uuid,
  name text,
  visibility public.channel_visibility,
  unread_count integer,
  mention_count integer
)
language sql
stable
security invoker
set search_path = ''
as $$
  select c.id, c.name, c.visibility,
         (select count(*)::integer
            from public.message m
           where m.channel_id = c.id
             and m.parent_id is null
             and m.seq > cm.last_read_seq
             and m.author_id <> (select auth.uid())
             and m.kind = 'user' -- AC-64: a topic change isn't an unread message
             and m.deleted_at is null),
         (select count(*)::integer
            from public.message_mention mm
            join public.message m on m.id = mm.message_id
           where mm.channel_id = c.id
             and mm.user_id = (select auth.uid())
             and mm.seen_at is null
             and m.deleted_at is null)
    from public.channel c
    join public.channel_member cm on cm.channel_id = c.id and cm.user_id = (select auth.uid())
   where c.workspace_id = ws
     and c.kind = 'channel'
     and c.deleted_at is null
   order by c.name;
$$;
