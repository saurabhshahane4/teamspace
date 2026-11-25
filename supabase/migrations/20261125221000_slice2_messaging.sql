-- Slice 2: messaging core (docs/plans/slice-2.md PR 2; docs/data-model.md §4.8, §5, §7.2;
-- ADR-0003, ADR-0007). message_revision, edit_message, delete_message, the post_message rate
-- limit, and message.updated / message.deleted on channel:{id}.
-- Write functions return { ok: false, code } instead of raising (ADR-0004).

-- §4.8: the text before each edit or delete, kept for investigation. Not readable by users in
-- the MVP (ADR-0007): RLS is on and there is no policy, so every user reads 0 rows.
create table public.message_revision (
  id uuid primary key default gen_random_uuid(),
  message_id uuid not null references public.message (id),
  body text not null,
  editor_id uuid not null references public.profile (id),
  created_at timestamptz not null default now()
);

create index message_revision_message_idx on public.message_revision (message_id);

alter table public.message_revision enable row level security;

revoke all on table public.message_revision from anon, authenticated;
grant select on table public.message_revision to authenticated;

-- The rate limit counts an author's recent messages.
create index message_author_created_idx on public.message (author_id, created_at desc);

-- The actor may read the channel: a member, or a public channel and a member/admin workspace
-- role (the same rule as private.can_read_channel, for an explicit actor).
create function private.actor_can_read_channel(p_actor uuid, p_channel uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
      from public.channel c
     where c.id = p_channel
       and c.deleted_at is null
       and (
         exists (
           select 1 from public.channel_member cm
            where cm.channel_id = c.id and cm.user_id = p_actor
         )
         or (
           c.visibility = 'public'
           and exists (
             select 1 from public.workspace_member wm
              where wm.workspace_id = c.workspace_id
                and wm.user_id = p_actor
                and wm.role in ('member', 'admin')
           )
         )
       )
  );
$$;

revoke all on function private.actor_can_read_channel(uuid, uuid) from public, anon, authenticated;

-- AC-18: the author edits their message. Returns { ok: true, message } or { ok: false, code }.
create function public.edit_message(p_actor uuid, p_message uuid, p_body text)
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
  if v_msg.author_id <> p_actor then
    return jsonb_build_object('ok', false, 'code', 'forbidden_role');
  end if;
  if v_msg.deleted_at is not null then
    return jsonb_build_object('ok', false, 'code', 'message_not_found');
  end if;
  if p_body is null or char_length(p_body) = 0 then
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

  return jsonb_build_object('ok', true, 'message', private.message_json(v_msg));
end;
$$;

-- AC-18: the author deletes their message (soft delete; the body is kept as a revision).
create function public.delete_message(p_actor uuid, p_message uuid)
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

  return jsonb_build_object('ok', true);
end;
$$;

revoke all on function public.edit_message(uuid, uuid, text) from public, anon, authenticated;
revoke all on function public.delete_message(uuid, uuid) from public, anon, authenticated;
grant execute on function public.edit_message(uuid, uuid, text) to service_role;
grant execute on function public.delete_message(uuid, uuid) to service_role;

-- post_message gains the rate limit; everything else is unchanged from 0005.
-- Returns { ok: true, created, message } or { ok: false, code } (ADR-0004 codes).
create or replace function public.post_message(
  p_actor uuid,
  p_channel uuid,
  p_parent uuid,
  p_body text,
  p_client_msg_id uuid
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
    -- Guests and outsiders may not learn the channel exists (ADR-0004 A12).
    if v_role is null or v_role = 'guest' then
      return jsonb_build_object('ok', false, 'code', 'channel_not_found');
    end if;
    return jsonb_build_object('ok', false, 'code', 'not_a_member'); -- AC-14 (2)
  end if;

  -- AC-31: the same client_msg_id returns the existing message.
  select * into v_msg
    from public.message
   where author_id = p_actor and client_msg_id = p_client_msg_id;
  if found then
    return jsonb_build_object('ok', true, 'created', false, 'message', private.message_json(v_msg));
  end if;

  if p_client_msg_id is null or p_body is null or char_length(p_body) = 0 then
    return jsonb_build_object('ok', false, 'code', 'validation_failed');
  end if;
  if char_length(p_body) > 4000 then
    return jsonb_build_object('ok', false, 'code', 'message_too_long'); -- AC-41
  end if;
  -- 10 messages per user per 10 s (docs/api.md §5, ADR-0007 step 2). A retry with a known
  -- client_msg_id returned above and is never counted (AC-31).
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

  if p_parent is not null then
    -- Threads arrive in Slice 5 (AC-20); until then every reply target is invalid.
    return jsonb_build_object('ok', false, 'code', 'invalid_parent');
  end if;

  update public.channel
     set last_seq = last_seq + 1
   where id = p_channel
  returning last_seq into v_seq;

  insert into public.message (channel_id, author_id, parent_id, seq, change_seq, body, client_msg_id)
  values (p_channel, p_actor, null, v_seq, v_seq, p_body, p_client_msg_id)
  on conflict (author_id, client_msg_id) do nothing
  returning * into v_msg;

  if not found then
    -- A concurrent request with the same client_msg_id won the insert.
    select * into v_msg
      from public.message
     where author_id = p_actor and client_msg_id = p_client_msg_id;
    return jsonb_build_object('ok', true, 'created', false, 'message', private.message_json(v_msg));
  end if;

  return jsonb_build_object('ok', true, 'created', true, 'message', private.message_json(v_msg));
end;
$$;

-- create or replace keeps the existing grants (service_role only).

-- data-model §7.2: message.updated / message.deleted on channel:{channel_id}. Ids only (ADR-0003).
create function private.message_changed_broadcast()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_event text := case
    when old.deleted_at is null and new.deleted_at is not null then 'message.deleted'
    else 'message.updated'
  end;
begin
  perform realtime.send(
    jsonb_build_object(
      'type', v_event,
      'messageId', new.id,
      'parentId', new.parent_id,
      'changeSeq', new.change_seq,
      'v', 1
    ),
    v_event,
    'channel:' || new.channel_id::text,
    true
  );
  return null;
end;
$$;

revoke all on function private.message_changed_broadcast() from public, anon, authenticated;

create trigger message_changed_broadcast
  after update on public.message
  for each row
  when (old.change_seq is distinct from new.change_seq)
  execute function private.message_changed_broadcast();
