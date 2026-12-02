-- Slice 19 · scheduled messages and reminders (docs/plans/slice-19.md; ADR-0025; AC-93, AC-94).
--
-- Two personal tables, each private to its owner, written only by the functions below (service
-- role), and one timer: `public.run_timers()`, which pg_cron calls every minute. A scheduled message
-- is posted by calling `public.post_message` as its author at send time, so it goes through exactly
-- the checks a normal post does (membership, guest scope, deactivation AC-71, 4,000 characters,
-- rate limit, idempotency). A reminder fires only if its owner can still read the message.
--
-- Expand only: new tables, new functions, new triggers. No existing function is replaced; Activity
-- gets reminder items from its own `reminder_feed` (unioned in the app), not from `activity_feed`.

-- ── 1 · scheduled_message (AC-93) ──────────────────────────────────────────────────────────────
create table public.scheduled_message (
  id uuid primary key default gen_random_uuid(),
  author_id uuid not null references public.profile (id) on delete cascade,
  workspace_id uuid not null references public.workspace (id) on delete cascade,
  channel_id uuid not null references public.channel (id) on delete cascade,
  -- A reply in a thread: the parent is checked when scheduling and again by post_message.
  parent_id uuid references public.message (id) on delete cascade,
  body text not null check (char_length(body) between 1 and 4000),
  -- The schedule request's own id (the API's idempotency key, AC-31 style).
  request_id uuid not null,
  -- The client_msg_id the post uses, made here so a retried run can never post twice (AC-31).
  client_msg_id uuid not null default gen_random_uuid(),
  send_at timestamptz not null,
  status text not null default 'pending' check (status in ('pending', 'sent', 'failed')),
  -- The post_message code that stopped it (channel_not_found, not_a_member, invalid_parent, ...).
  failure_code text,
  message_id uuid references public.message (id) on delete set null,
  attempts integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  sent_at timestamptz,
  unique (author_id, request_id),
  constraint scheduled_message_failure check ((status = 'failed') = (failure_code is not null)),
  constraint scheduled_message_sent check ((status = 'sent') = (sent_at is not null))
);

create index scheduled_message_due_idx on public.scheduled_message (send_at) where status = 'pending';
create index scheduled_message_author_idx on public.scheduled_message (author_id, send_at);

alter table public.scheduled_message enable row level security;
revoke all on table public.scheduled_message from anon, authenticated;
grant select on table public.scheduled_message to authenticated;

-- AC-93: private to the author until it posts (after that the posted message is read under the
-- message policy). No channel condition: a message that couldn't be sent stays visible to its
-- author with the reason, even when they can no longer read the channel.
create policy scheduled_message_select on public.scheduled_message
  for select to authenticated
  using (author_id = (select auth.uid()));

-- ── 2 · reminder (AC-94) ───────────────────────────────────────────────────────────────────────
create table public.reminder (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profile (id) on delete cascade,
  message_id uuid not null references public.message (id) on delete cascade,
  -- Copied from the message so RLS is one helper call (as saved_message).
  channel_id uuid not null references public.channel (id) on delete cascade,
  workspace_id uuid not null references public.workspace (id) on delete cascade,
  remind_at timestamptz not null,
  status text not null default 'pending' check (status in ('pending', 'fired')),
  fired_at timestamptz,
  -- Set when the Activity item is opened.
  read_at timestamptz,
  created_at timestamptz not null default now(),
  constraint reminder_fired check ((status = 'fired') = (fired_at is not null))
);

-- One pending reminder per person and message: setting it again moves it (Q-S19-6).
create unique index reminder_pending_once on public.reminder (user_id, message_id) where status = 'pending';
create index reminder_due_idx on public.reminder (remind_at) where status = 'pending';
create index reminder_feed_idx on public.reminder (user_id, fired_at desc, id desc) where status = 'fired';

alter table public.reminder enable row level security;
revoke all on table public.reminder from anon, authenticated;
grant select on table public.reminder to authenticated;

-- AC-94: private to its owner, and only while the owner can still read the message's channel.
create policy reminder_select on public.reminder
  for select to authenticated
  using (user_id = (select auth.uid()) and private.can_read_channel(channel_id));

-- ── 3 · shapes returned to the API ─────────────────────────────────────────────────────────────
create function private.scheduled_json(s public.scheduled_message)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select jsonb_build_object(
    'id', s.id,
    'channelId', s.channel_id,
    'parentId', s.parent_id,
    'body', s.body,
    'sendAt', s.send_at,
    'status', s.status,
    'failureCode', s.failure_code,
    'messageId', s.message_id,
    'createdAt', s.created_at
  );
$$;

create function private.reminder_json(r public.reminder)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select jsonb_build_object(
    'id', r.id,
    'messageId', r.message_id,
    'channelId', r.channel_id,
    'remindAt', r.remind_at,
    'status', r.status
  );
$$;

-- AC-93, AC-94 (Q-S19-3): a time in the future and at most 120 days away.
create function private.timer_time_ok(p_at timestamptz)
returns boolean
language sql
stable
set search_path = ''
as $$
  select p_at is not null and p_at > now() and p_at <= now() + interval '120 days';
$$;

-- ── 4 · posting one scheduled message (the timer and "Send now" share it) ─────────────────────
-- The caller holds the row's lock. post_message does every check a normal post does, as the
-- author, now: a person who left, was removed or was deactivated gets channel_not_found or
-- not_a_member and the row is marked failed with that code. rate_limited leaves it pending for the
-- next run. The post's client_msg_id is fixed on the row, so a repeat can't post twice (AC-31).
create function private.fire_scheduled(p_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.scheduled_message%rowtype;
  v_post jsonb;
  v_code text;
begin
  select * into v_row from public.scheduled_message where id = p_id;
  if not found then
    return jsonb_build_object('status', 'gone');
  end if;
  if v_row.status <> 'pending' then
    return jsonb_build_object('status', v_row.status, 'code', v_row.failure_code);
  end if;

  v_post := public.post_message(
    v_row.author_id, v_row.channel_id, v_row.parent_id, v_row.body, v_row.client_msg_id
  );

  if coalesce((v_post ->> 'ok')::boolean, false) then
    update public.scheduled_message
       set status = 'sent',
           message_id = (v_post -> 'message' ->> 'id')::uuid,
           sent_at = now(),
           attempts = attempts + 1,
           updated_at = now()
     where id = p_id;
    return jsonb_build_object('status', 'sent', 'message', v_post -> 'message');
  end if;

  v_code := coalesce(v_post ->> 'code', 'internal_error');
  if v_code = 'rate_limited' then
    update public.scheduled_message set attempts = attempts + 1 where id = p_id;
    return jsonb_build_object('status', 'retry', 'code', v_code, 'retryAfter', v_post -> 'retryAfter');
  end if;

  update public.scheduled_message
     set status = 'failed', failure_code = v_code, attempts = attempts + 1, updated_at = now()
   where id = p_id;
  return jsonb_build_object('status', 'failed', 'code', v_code);
end;
$$;

-- ── 5 · the timer (ADR-0025) ───────────────────────────────────────────────────────────────────
-- Called by pg_cron every minute, and directly by tests. Due rows are taken with
-- `for update skip locked`, so two overlapping runs (or a run and "Send now") never take the same
-- row; each row is posted in its own subtransaction, so one bad row can't stop the rest. Returns
-- counts for the cron log. Housekeeping: sent rows and fired reminders older than 30 days go.
create function public.run_timers(p_limit integer default 200)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
  v_rem public.reminder%rowtype;
  v_status text;
  v_sent integer := 0;
  v_failed integer := 0;
  v_retry integer := 0;
  v_fired integer := 0;
  v_dropped integer := 0;
  v_limit integer := greatest(least(coalesce(p_limit, 200), 1000), 1);
begin
  for v_id in
    select s.id
      from public.scheduled_message s
     where s.status = 'pending' and s.send_at <= now()
     order by s.send_at, s.id
     limit v_limit
     for update skip locked
  loop
    begin
      v_status := private.fire_scheduled(v_id) ->> 'status';
    exception when others then
      -- Left pending and tried again on the next run; never posted half-way (subtransaction).
      raise warning 'run_timers: scheduled message % not posted: %', v_id, sqlerrm;
      v_status := 'retry';
    end;
    case v_status
      when 'sent' then v_sent := v_sent + 1;
      when 'failed' then v_failed := v_failed + 1;
      when 'retry' then v_retry := v_retry + 1;
      else null;
    end case;
  end loop;

  -- AC-94: a reminder fires only if its owner can still read a live message; otherwise it is
  -- dropped without notice (deleted: nothing is kept that the owner can't see).
  for v_rem in
    select r.*
      from public.reminder r
     where r.status = 'pending' and r.remind_at <= now()
     order by r.remind_at, r.id
     limit v_limit
     for update skip locked
  loop
    if exists (
         select 1 from public.message m
          where m.id = v_rem.message_id and m.deleted_at is null
       )
       and private.actor_can_read_channel(v_rem.user_id, v_rem.channel_id) then
      update public.reminder set status = 'fired', fired_at = now() where id = v_rem.id;
      -- Ids only (security rule 3): the tab reads the message under RLS before showing anything.
      perform realtime.send(
        jsonb_build_object(
          'type', 'reminder.fired',
          'reminderId', v_rem.id,
          'messageId', v_rem.message_id,
          'channelId', v_rem.channel_id,
          'v', 1
        ),
        'reminder.fired',
        'user:' || v_rem.user_id::text,
        true
      );
      v_fired := v_fired + 1;
    else
      delete from public.reminder where id = v_rem.id;
      v_dropped := v_dropped + 1;
    end if;
  end loop;

  delete from public.scheduled_message
   where id in (
     select id from public.scheduled_message
      where status = 'sent' and sent_at < now() - interval '30 days'
      limit 500
   );
  delete from public.reminder
   where id in (
     select id from public.reminder
      where status = 'fired' and fired_at < now() - interval '30 days'
      limit 500
   );

  return jsonb_build_object(
    'sent', v_sent, 'failed', v_failed, 'retry', v_retry, 'fired', v_fired, 'dropped', v_dropped
  );
end;
$$;

-- ── 6 · write functions (service role; docs/data-model.md §5) ──────────────────────────────────

-- AC-93: schedule a message where the actor can post now (it is checked again when it sends).
create function public.schedule_message(
  p_actor uuid,
  p_channel uuid,
  p_parent uuid,
  p_body text,
  p_send_at timestamptz,
  p_request_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_channel public.channel%rowtype;
  v_role public.workspace_role;
  v_parent public.message%rowtype;
  v_row public.scheduled_message%rowtype;
begin
  if p_request_id is null then
    return jsonb_build_object('ok', false, 'code', 'validation_failed');
  end if;
  -- A repeated request answers with what it made the first time (AC-31 style).
  select * into v_row
    from public.scheduled_message
   where author_id = p_actor and request_id = p_request_id;
  if found then
    return jsonb_build_object('ok', true, 'created', false, 'scheduled', private.scheduled_json(v_row));
  end if;

  select * into v_channel from public.channel where id = p_channel and deleted_at is null;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'channel_not_found');
  end if;
  -- The same membership answer as post_message (AC-14, AC-37, AC-45, AC-71).
  if not exists (
    select 1 from public.channel_member where channel_id = p_channel and user_id = p_actor
  ) then
    select role into v_role
      from public.workspace_member
     where workspace_id = v_channel.workspace_id and user_id = p_actor;
    if v_role is null or v_role = 'guest' or v_channel.kind <> 'channel' then
      return jsonb_build_object('ok', false, 'code', 'channel_not_found');
    end if;
    return jsonb_build_object('ok', false, 'code', 'not_a_member');
  end if;

  if p_parent is not null then
    select * into v_parent from public.message where id = p_parent;
    if not found
       or v_parent.channel_id <> p_channel
       or v_parent.parent_id is not null
       or v_parent.kind <> 'user'
       or v_parent.deleted_at is not null then
      return jsonb_build_object('ok', false, 'code', 'invalid_parent');
    end if;
  end if;

  if p_body is null or char_length(btrim(p_body)) = 0 then
    return jsonb_build_object('ok', false, 'code', 'validation_failed');
  end if;
  if char_length(p_body) > 4000 then
    return jsonb_build_object('ok', false, 'code', 'message_too_long'); -- AC-41
  end if;
  if not private.timer_time_ok(p_send_at) then
    return jsonb_build_object('ok', false, 'code', 'validation_failed');
  end if;

  -- At most 100 waiting per person (Q-S19-3); one lock per person so two requests can't both pass.
  perform pg_advisory_xact_lock(hashtextextended(p_actor::text, 1931));
  if (select count(*) from public.scheduled_message where author_id = p_actor and status = 'pending') >= 100 then
    return jsonb_build_object('ok', false, 'code', 'limit_reached');
  end if;

  insert into public.scheduled_message (author_id, workspace_id, channel_id, parent_id, body, request_id, send_at)
  values (p_actor, v_channel.workspace_id, p_channel, p_parent, p_body, p_request_id, p_send_at)
  on conflict (author_id, request_id) do nothing
  returning * into v_row;
  if not found then
    select * into v_row
      from public.scheduled_message
     where author_id = p_actor and request_id = p_request_id;
    return jsonb_build_object('ok', true, 'created', false, 'scheduled', private.scheduled_json(v_row));
  end if;
  return jsonb_build_object('ok', true, 'created', true, 'scheduled', private.scheduled_json(v_row));
end;
$$;

-- AC-93: edit the text and/or the time of a waiting message (null leaves a field as it is).
create function public.update_scheduled_message(
  p_actor uuid,
  p_id uuid,
  p_body text,
  p_send_at timestamptz
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.scheduled_message%rowtype;
begin
  select * into v_row from public.scheduled_message where id = p_id for update;
  if not found or v_row.author_id <> p_actor then
    return jsonb_build_object('ok', false, 'code', 'scheduled_not_found');
  end if;
  if v_row.status <> 'pending' then
    return jsonb_build_object('ok', false, 'code', 'scheduled_not_pending');
  end if;
  if p_body is null and p_send_at is null then
    return jsonb_build_object('ok', false, 'code', 'validation_failed');
  end if;
  if p_body is not null and char_length(btrim(p_body)) = 0 then
    return jsonb_build_object('ok', false, 'code', 'validation_failed');
  end if;
  if p_body is not null and char_length(p_body) > 4000 then
    return jsonb_build_object('ok', false, 'code', 'message_too_long');
  end if;
  if p_send_at is not null and not private.timer_time_ok(p_send_at) then
    return jsonb_build_object('ok', false, 'code', 'validation_failed');
  end if;

  update public.scheduled_message
     set body = coalesce(p_body, body),
         send_at = coalesce(p_send_at, send_at),
         updated_at = now()
   where id = p_id
  returning * into v_row;
  return jsonb_build_object('ok', true, 'scheduled', private.scheduled_json(v_row));
end;
$$;

-- AC-93: "Send now". Waits for a run that holds the row, then posts through fire_scheduled. Sent
-- already: answers with that message (idempotent). Refused: the row is marked failed with the code,
-- and the code is returned for the route to audit and answer.
create function public.send_scheduled_now(p_actor uuid, p_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.scheduled_message%rowtype;
  v_result jsonb;
  v_message public.message%rowtype;
begin
  select * into v_row from public.scheduled_message where id = p_id for update;
  if not found or v_row.author_id <> p_actor then
    return jsonb_build_object('ok', false, 'code', 'scheduled_not_found');
  end if;
  if v_row.status = 'sent' then
    select * into v_message from public.message where id = v_row.message_id;
    return jsonb_build_object(
      'ok', true, 'created', false,
      'message', case when v_message.id is null then null else private.message_json(v_message) end
    );
  end if;
  if v_row.status <> 'pending' then
    return jsonb_build_object('ok', false, 'code', 'scheduled_not_pending');
  end if;

  v_result := private.fire_scheduled(p_id);
  if v_result ->> 'status' = 'sent' then
    return jsonb_build_object('ok', true, 'created', true, 'message', v_result -> 'message');
  end if;
  return jsonb_build_object('ok', false, 'code', v_result ->> 'code', 'retryAfter', v_result -> 'retryAfter');
end;
$$;

-- AC-93: delete a waiting or failed message. A sent one isn't in the list any more.
create function public.delete_scheduled_message(p_actor uuid, p_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.scheduled_message%rowtype;
begin
  select * into v_row from public.scheduled_message where id = p_id for update;
  if not found or v_row.author_id <> p_actor then
    return jsonb_build_object('ok', false, 'code', 'scheduled_not_found');
  end if;
  if v_row.status = 'sent' then
    return jsonb_build_object('ok', false, 'code', 'scheduled_not_pending');
  end if;
  delete from public.scheduled_message where id = p_id;
  return jsonb_build_object('ok', true);
end;
$$;

-- AC-94: remind the actor about a message they can read. Setting it again moves the waiting one.
create function public.set_reminder(p_actor uuid, p_message uuid, p_remind_at timestamptz)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_channel uuid;
  v_workspace uuid;
  v_row public.reminder%rowtype;
begin
  select m.channel_id, c.workspace_id into v_channel, v_workspace
    from public.message m
    join public.channel c on c.id = m.channel_id
   where m.id = p_message and m.deleted_at is null and m.kind = 'user';
  if v_channel is null or not private.actor_can_read_channel(p_actor, v_channel) then
    return jsonb_build_object('ok', false, 'code', 'message_not_found');
  end if;
  if not private.timer_time_ok(p_remind_at) then
    return jsonb_build_object('ok', false, 'code', 'validation_failed');
  end if;

  perform pg_advisory_xact_lock(hashtextextended(p_actor::text, 1941));
  update public.reminder
     set remind_at = p_remind_at
   where user_id = p_actor and message_id = p_message and status = 'pending'
  returning * into v_row;
  if found then
    return jsonb_build_object('ok', true, 'created', false, 'reminder', private.reminder_json(v_row));
  end if;
  if (select count(*) from public.reminder where user_id = p_actor and status = 'pending') >= 100 then
    return jsonb_build_object('ok', false, 'code', 'limit_reached');
  end if;
  insert into public.reminder (user_id, message_id, channel_id, workspace_id, remind_at)
  values (p_actor, p_message, v_channel, v_workspace, p_remind_at)
  returning * into v_row;
  return jsonb_build_object('ok', true, 'created', true, 'reminder', private.reminder_json(v_row));
end;
$$;

-- AC-94: cancel one's own reminder (idempotent; works whether or not the message is still readable).
create function public.cancel_reminder(p_actor uuid, p_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_rows integer;
begin
  delete from public.reminder where id = p_id and user_id = p_actor;
  get diagnostics v_rows = row_count;
  return jsonb_build_object('ok', true, 'changed', v_rows > 0);
end;
$$;

-- AC-94: the Activity "Reminder" items that were opened (own fired reminders only, first 100).
create function public.mark_reminders_read(p_actor uuid, p_ids uuid[])
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_rows integer;
begin
  update public.reminder
     set read_at = now()
   where id = any ((coalesce(p_ids, array[]::uuid[]))[1:100])
     and user_id = p_actor
     and status = 'fired'
     and read_at is null;
  get diagnostics v_rows = row_count;
  return jsonb_build_object('ok', true, 'changed', v_rows);
end;
$$;

-- ── 7 · reads for Activity (security invoker: RLS on reminder, message and channel) ───────────
-- AC-94: the caller's fired reminders in a workspace, newest first (keyset on (fired_at, id)), the
-- last 30 days, for messages they can read now and that aren't deleted. The app merges these with
-- `activity_feed` (same cursor shape), so activity_feed itself is unchanged.
create function public.reminder_feed(
  ws uuid,
  p_before_at timestamptz default null,
  p_before_id uuid default null,
  p_limit integer default 21
)
returns table (
  reminder_id uuid,
  message_id uuid,
  channel_id uuid,
  parent_id uuid,
  body text,
  author_id uuid,
  fired_at timestamptz,
  channel_name text,
  channel_kind public.channel_kind,
  channel_visibility public.channel_visibility,
  unread boolean
)
language sql
stable
security invoker
set search_path = ''
as $$
  select r.id, m.id, m.channel_id, m.parent_id, m.body, m.author_id, r.fired_at,
         case when c.kind = 'channel' then c.name end, c.kind, c.visibility,
         r.read_at is null
    from public.reminder r
    join public.message m on m.id = r.message_id and m.deleted_at is null
    join public.channel c on c.id = m.channel_id and c.workspace_id = ws
   where r.user_id = (select auth.uid())
     and r.status = 'fired'
     and r.fired_at > now() - interval '30 days'
     and (p_before_at is null or (r.fired_at, r.id) < (p_before_at, p_before_id))
   order by r.fired_at desc, r.id desc
   limit greatest(least(coalesce(p_limit, 21), 100), 0);
$$;

-- AC-94: unread reminder items, counted up to 100 (added to activity_unread_count by the app).
create function public.reminder_unread_count(ws uuid)
returns integer
language sql
stable
security invoker
set search_path = ''
as $$
  select count(*)::integer
    from (
      select 1 from public.reminder_feed(ws, null, null, 100) f where f.unread
    ) x;
$$;

-- ── 8 · events: ids only (security rule 3) ─────────────────────────────────────────────────────
-- The Scheduled view and the Activity count re-read under RLS when the person's timers change.
create function private.timers_broadcast()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_owner uuid;
  v_id uuid;
begin
  if tg_table_name = 'scheduled_message' then
    v_owner := case when tg_op = 'DELETE' then old.author_id else new.author_id end;
  else
    v_owner := case when tg_op = 'DELETE' then old.user_id else new.user_id end;
  end if;
  v_id := case when tg_op = 'DELETE' then old.id else new.id end;
  perform realtime.send(
    jsonb_build_object(
      'type', 'timers.changed',
      'kind', case when tg_table_name = 'scheduled_message' then 'scheduled' else 'reminder' end,
      'id', v_id,
      'v', 1
    ),
    'timers.changed',
    'user:' || v_owner::text,
    true
  );
  return null;
end;
$$;

create trigger scheduled_message_broadcast
  after insert or update or delete on public.scheduled_message
  for each row execute function private.timers_broadcast();
create trigger reminder_broadcast
  after insert or update or delete on public.reminder
  for each row execute function private.timers_broadcast();

-- ── 9 · grants ─────────────────────────────────────────────────────────────────────────────────
revoke all on function private.scheduled_json(public.scheduled_message) from public, anon, authenticated;
revoke all on function private.reminder_json(public.reminder) from public, anon, authenticated;
revoke all on function private.timer_time_ok(timestamptz) from public, anon, authenticated;
revoke all on function private.fire_scheduled(uuid) from public, anon, authenticated;
revoke all on function private.timers_broadcast() from public, anon, authenticated;

revoke all on function public.run_timers(integer) from public, anon, authenticated;
revoke all on function public.schedule_message(uuid, uuid, uuid, text, timestamptz, uuid) from public, anon, authenticated;
revoke all on function public.update_scheduled_message(uuid, uuid, text, timestamptz) from public, anon, authenticated;
revoke all on function public.send_scheduled_now(uuid, uuid) from public, anon, authenticated;
revoke all on function public.delete_scheduled_message(uuid, uuid) from public, anon, authenticated;
revoke all on function public.set_reminder(uuid, uuid, timestamptz) from public, anon, authenticated;
revoke all on function public.cancel_reminder(uuid, uuid) from public, anon, authenticated;
revoke all on function public.mark_reminders_read(uuid, uuid[]) from public, anon, authenticated;
grant execute on function public.run_timers(integer) to service_role;
grant execute on function public.schedule_message(uuid, uuid, uuid, text, timestamptz, uuid) to service_role;
grant execute on function public.update_scheduled_message(uuid, uuid, text, timestamptz) to service_role;
grant execute on function public.send_scheduled_now(uuid, uuid) to service_role;
grant execute on function public.delete_scheduled_message(uuid, uuid) to service_role;
grant execute on function public.set_reminder(uuid, uuid, timestamptz) to service_role;
grant execute on function public.cancel_reminder(uuid, uuid) to service_role;
grant execute on function public.mark_reminders_read(uuid, uuid[]) to service_role;

revoke all on function public.reminder_feed(uuid, timestamptz, uuid, integer) from public, anon;
revoke all on function public.reminder_unread_count(uuid) from public, anon;
grant execute on function public.reminder_feed(uuid, timestamptz, uuid, integer) to authenticated;
grant execute on function public.reminder_unread_count(uuid) to authenticated;

-- ── 10 · the schedule (ADR-0025) ───────────────────────────────────────────────────────────────
-- pg_cron ships with Supabase (local, CI and hosted) and is preloaded; it can only be created in
-- the database named by cron.database_name (`postgres`). Anywhere it can't be enabled the
-- migration still applies, with a warning, and the timers run only when called (tests call
-- `run_timers()` directly). Staging check: infra/README.md "Scheduled messages and reminders".
do $do$
begin
  if not exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    raise warning 'slice19: pg_cron is not available; run public.run_timers() every minute another way';
    return;
  end if;
  begin
    create extension if not exists pg_cron;
  exception when others then
    raise warning 'slice19: pg_cron could not be enabled here (%); timers run only when called', sqlerrm;
    return;
  end;
  -- Same name again replaces the job, so re-running this is harmless.
  perform cron.schedule('teamspace-run-timers', '* * * * *', 'select public.run_timers()');
  -- pg_cron logs every run; keep a week of it.
  perform cron.schedule(
    'teamspace-cron-history',
    '17 3 * * *',
    $$delete from cron.job_run_details where end_time < now() - interval '7 days'$$
  );
end
$do$;
