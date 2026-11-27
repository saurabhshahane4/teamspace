-- Slice 7 · join requests (docs/plans/slice-7.md PR 2; docs/data-model.md §4.9, §5, §6, §7; ADR-0010).
-- The table ships with its RLS, grants and pgTAP (security rule 2). Write functions return
-- { ok: false, code } instead of raising (ADR-0004) and audit successful changes in their own
-- transaction (ADR-0005). Events carry ids only (security rule 3). There is no expiry job: a
-- pending request past expires_at reads as expired everywhere and is flipped lazily (Q-S7-9).

create type public.join_request_status as enum ('pending', 'approved', 'declined', 'expired', 'cancelled');

create table public.join_request (
  id uuid primary key default gen_random_uuid(),
  channel_id uuid not null references public.channel (id) on delete cascade, -- AC-32
  workspace_id uuid not null references public.workspace (id) on delete cascade,
  requester_id uuid not null references public.profile (id) on delete cascade, -- AC-32
  status public.join_request_status not null default 'pending', -- AC-33
  decided_by uuid references public.profile (id) on delete set null, -- AC-33
  decided_at timestamptz, -- AC-33
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '14 days' -- AC-34
);

-- AC-32: one pending request per person and channel.
create unique index join_request_pending_idx on public.join_request (channel_id, requester_id) where status = 'pending';
-- SCR-06 Requests list and the header count.
create index join_request_channel_pending_idx on public.join_request (channel_id, created_at) where status = 'pending';
-- api.md §5 rate limit and the 7-day cooldown (AC-33).
create index join_request_requester_created_idx on public.join_request (requester_id, created_at desc);

alter table public.join_request enable row level security;

revoke all on table public.join_request from anon, authenticated;
grant select on table public.join_request to authenticated;

-- data-model §6 (Q-S7-1): the requester, or a channel member who isn't a guest (guests can't decide,
-- PRD §2.2, and only see people in their channels, AC-09).
create policy join_request_select on public.join_request
  for select to authenticated
  using (
    requester_id = (select auth.uid())
    or (private.is_channel_member(channel_id) and private.ws_role(workspace_id) <> 'guest')
  );

-- The API shape of a join request (api.md §3.4, Q-S7-3). Pending past expires_at reads as expired (AC-34).
create function private.join_request_json(p_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'id', r.id,
    'channelId', r.channel_id,
    'requesterId', r.requester_id,
    'status', case when r.status = 'pending' and r.expires_at <= now() then 'expired' else r.status::text end,
    'createdAt', r.created_at,
    'expiresAt', r.expires_at,
    'decidedAt', r.decided_at,
    'decidedBy', r.decided_by
  )
    from public.join_request r
   where r.id = p_id;
$$;

revoke all on function private.join_request_json(uuid) from public, anon, authenticated;

-- AC-32, AC-33: a workspace member asks to join a private channel.
create function public.request_join(p_actor uuid, p_channel uuid, p_request_id text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_channel public.channel%rowtype;
  v_role public.workspace_role;
  v_declined_at timestamptz;
  v_recent integer;
  v_oldest timestamptz;
  v_id uuid;
begin
  select * into v_channel from public.channel where id = p_channel and deleted_at is null;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'channel_not_found');
  end if;

  select role into v_role
    from public.workspace_member
   where workspace_id = v_channel.workspace_id and user_id = p_actor;
  -- Guests and outsiders may not learn the channel exists (ADR-0004 A12, ADR-0010, Q-S7-2).
  if v_role is null or (v_role = 'guest' and not exists (
    select 1 from public.channel_member where channel_id = p_channel and user_id = p_actor
  )) then
    return jsonb_build_object('ok', false, 'code', 'channel_not_found');
  end if;
  if exists (select 1 from public.channel_member where channel_id = p_channel and user_id = p_actor) then
    return jsonb_build_object('ok', false, 'code', 'already_member');
  end if;
  -- Anyone who may ask to join a public channel may simply join it (Q-S7-12).
  if v_channel.visibility = 'public' then
    return jsonb_build_object('ok', false, 'code', 'forbidden_role');
  end if;

  -- One request at a time per requester, so the checks below can't race (rate limit, pending).
  perform 1 from public.profile where id = p_actor for update;

  -- AC-34: the actor's own pending request past expires_at is expired, and no longer blocks.
  update public.join_request
     set status = 'expired'
   where channel_id = p_channel and requester_id = p_actor and status = 'pending' and expires_at <= now();

  if exists (
    select 1 from public.join_request
     where channel_id = p_channel and requester_id = p_actor and status = 'pending'
  ) then
    return jsonb_build_object('ok', false, 'code', 'request_pending');
  end if;

  -- AC-33: a declined requester may ask again 7 days after the latest decline (Q-S7-11).
  select max(decided_at) into v_declined_at
    from public.join_request
   where channel_id = p_channel and requester_id = p_actor and status = 'declined';
  if v_declined_at is not null and v_declined_at > now() - interval '7 days' then
    return jsonb_build_object(
      'ok', false,
      'code', 'request_cooldown',
      'retryAfter', greatest(1, ceil(extract(epoch from (v_declined_at + interval '7 days' - now()))))::int
    );
  end if;

  -- api.md §5: 10 requests per user per hour, whatever their status (Q-S7-10).
  select count(*), min(created_at) into v_recent, v_oldest
    from public.join_request
   where requester_id = p_actor and created_at > now() - interval '1 hour';
  if v_recent >= 10 then
    return jsonb_build_object(
      'ok', false,
      'code', 'rate_limited',
      'retryAfter', greatest(1, ceil(extract(epoch from (v_oldest + interval '1 hour' - now()))))::int
    );
  end if;

  insert into public.join_request (channel_id, workspace_id, requester_id)
  values (p_channel, v_channel.workspace_id, p_actor)
  returning id into v_id;

  insert into public.audit_event (workspace_id, actor_id, action, outcome, target_type, target_id, channel_id, request_id, metadata)
  values (v_channel.workspace_id, p_actor, 'join_request.created', 'allowed', 'channel', p_channel, p_channel, p_request_id,
          jsonb_build_object('joinRequestId', v_id));

  return jsonb_build_object('ok', true, 'joinRequest', private.join_request_json(v_id));
end;
$$;

-- AC-33, AC-34, AC-14 (5): a channel member (not a guest) approves or declines a pending request.
create function public.decide_join_request(p_actor uuid, p_request uuid, p_approve boolean, p_request_id text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_request public.join_request%rowtype;
  v_role public.workspace_role;
  v_is_member boolean;
  v_added jsonb;
begin
  if p_approve is null then
    return jsonb_build_object('ok', false, 'code', 'validation_failed');
  end if;

  select * into v_request from public.join_request where id = p_request for update;
  if not found or not exists (
    select 1 from public.channel where id = v_request.channel_id and deleted_at is null
  ) then
    return jsonb_build_object('ok', false, 'code', 'join_request_not_found');
  end if;

  select role into v_role
    from public.workspace_member
   where workspace_id = v_request.workspace_id and user_id = p_actor;
  v_is_member := exists (
    select 1 from public.channel_member where channel_id = v_request.channel_id and user_id = p_actor
  );
  -- Outsiders and guests outside the channel may not learn the request exists.
  if v_role is null or (v_role = 'guest' and not v_is_member) then
    return jsonb_build_object('ok', false, 'code', 'join_request_not_found');
  end if;
  if not v_is_member then
    return jsonb_build_object('ok', false, 'code', 'not_a_member');
  end if;
  -- PRD §2.2: guests can't approve or decline (Q-S7-14).
  if v_role = 'guest' then
    return jsonb_build_object('ok', false, 'code', 'forbidden_role');
  end if;

  if v_request.status = 'expired' then
    return jsonb_build_object('ok', false, 'code', 'join_request_expired');
  end if;
  if v_request.status <> 'pending' then
    return jsonb_build_object('ok', false, 'code', 'join_request_not_found'); -- already decided
  end if;
  -- AC-34: past expires_at it's expired, and is stored as such now.
  if v_request.expires_at <= now() then
    update public.join_request set status = 'expired' where id = p_request;
    return jsonb_build_object('ok', false, 'code', 'join_request_expired');
  end if;
  -- A requester who has left the workspace can't be added; the request is moot.
  if not exists (
    select 1 from public.workspace_member
     where workspace_id = v_request.workspace_id and user_id = v_request.requester_id
  ) then
    update public.join_request set status = 'cancelled', decided_at = now() where id = p_request;
    return jsonb_build_object('ok', false, 'code', 'join_request_not_found');
  end if;

  update public.join_request
     set status = case when p_approve then 'approved'::public.join_request_status else 'declined'::public.join_request_status end,
         decided_by = p_actor,
         decided_at = now()
   where id = p_request;

  if p_approve then
    -- The existing membership path: channel.member_added is audited and membership.changed
    -- reaches the requester, whose open channel enables without a reload (AC-14 (5)).
    v_added := public.add_channel_member(p_actor, v_request.channel_id, v_request.requester_id, p_request_id);
    if not (v_added ->> 'ok')::boolean then
      raise exception 'decide_join_request: add_channel_member refused: %', v_added ->> 'code';
    end if;
  end if;

  insert into public.audit_event (workspace_id, actor_id, action, outcome, target_type, target_id, channel_id, request_id, metadata)
  values (v_request.workspace_id, p_actor,
          case when p_approve then 'join_request.approved' else 'join_request.declined' end,
          'allowed', 'member', v_request.requester_id, v_request.channel_id, p_request_id,
          jsonb_build_object('joinRequestId', p_request));

  return jsonb_build_object('ok', true, 'joinRequest', private.join_request_json(p_request));
end;
$$;

revoke all on function public.request_join(uuid, uuid, text) from public, anon, authenticated;
revoke all on function public.decide_join_request(uuid, uuid, boolean, text) from public, anon, authenticated;
grant execute on function public.request_join(uuid, uuid, text) to service_role;
grant execute on function public.decide_join_request(uuid, uuid, boolean, text) to service_role;

-- data-model §7.2: join_request.created on channel:{channel_id} (only channel members may listen),
-- join_request.decided on user:{requester_id}. Ids only.
create function private.join_request_created_broadcast()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform realtime.send(
    jsonb_build_object('type', 'join_request.created', 'requestId', new.id, 'v', 1),
    'join_request.created',
    'channel:' || new.channel_id::text,
    true
  );
  return null;
end;
$$;

create function private.join_request_decided_broadcast()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform realtime.send(
    jsonb_build_object('type', 'join_request.decided', 'requestId', new.id, 'channelId', new.channel_id,
                       'status', new.status, 'v', 1),
    'join_request.decided',
    'user:' || new.requester_id::text,
    true
  );
  return null;
end;
$$;

revoke all on function private.join_request_created_broadcast() from public, anon, authenticated;
revoke all on function private.join_request_decided_broadcast() from public, anon, authenticated;

create trigger join_request_created_broadcast
  after insert on public.join_request
  for each row execute function private.join_request_created_broadcast();

create trigger join_request_decided_broadcast
  after update of status on public.join_request
  for each row
  when (new.status is distinct from old.status)
  execute function private.join_request_decided_broadcast();

-- Q-S7-5: someone who becomes a member by another path ("Add people", an admin's join) no longer
-- has a pending request for that channel.
create function private.join_request_cancel_on_join()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.join_request
     set status = 'cancelled', decided_at = now()
   where channel_id = new.channel_id and requester_id = new.user_id and status = 'pending';
  return null;
end;
$$;

revoke all on function private.join_request_cancel_on_join() from public, anon, authenticated;

create trigger join_request_cancel_on_join
  after insert on public.channel_member
  for each row execute function private.join_request_cancel_on_join();

-- ChannelView (api.md §3.3) gains the join request state: joinRequest for a non-member of a private
-- channel (pending, or declined less than 7 days ago with retryAfter), and pendingRequests for its
-- members who aren't guests (Q-S7-4). Expired requests count in neither (AC-34).
create or replace function private.channel_view(p_actor uuid, p_channel uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_channel public.channel%rowtype;
  v_role public.workspace_role;
  v_member public.channel_member%rowtype;
  v_view jsonb;
  v_declined_at timestamptz;
  v_join_request jsonb := null;
begin
  select * into v_channel from public.channel where id = p_channel and deleted_at is null;
  if not found then
    return null;
  end if;

  select role into v_role
    from public.workspace_member
   where workspace_id = v_channel.workspace_id and user_id = p_actor;
  if v_role is null then
    return null;
  end if;

  select * into v_member
    from public.channel_member
   where channel_id = p_channel and user_id = p_actor;

  v_view := jsonb_build_object(
    'id', v_channel.id,
    'name', v_channel.name,
    'visibility', v_channel.visibility,
    'membership', case when v_member.user_id is null then 'none' else 'member' end
  );

  if v_member.user_id is not null then
    v_view := v_view || jsonb_build_object(
      'topic', v_channel.topic,
      'memberCount', (select count(*) from public.channel_member where channel_id = p_channel),
      'lastSeq', v_channel.last_seq,
      'lastReadSeq', v_member.last_read_seq
    );
    if v_channel.visibility = 'private' and v_role <> 'guest' then
      v_view := v_view || jsonb_build_object(
        'pendingRequests', (select count(*) from public.join_request
                             where channel_id = p_channel and status = 'pending' and expires_at > now())
      );
    end if;
    return v_view;
  end if;

  -- Not a member. Guests see only channels they were invited to (AC-09, AC-37).
  if v_role = 'guest' then
    return null;
  end if;

  if v_channel.visibility = 'public' then
    -- Public preview for members and admins (AC-06).
    return v_view || jsonb_build_object(
      'topic', v_channel.topic,
      'memberCount', (select count(*) from public.channel_member where channel_id = p_channel),
      'lastSeq', v_channel.last_seq,
      'canJoin', true,
      'joinRequest', null
    );
  end if;

  -- Private: name and lock only; admins may join (AC-07, AC-14 (6), Q2). The caller's own request
  -- state (AC-32, AC-33): pending and not expired, or declined less than 7 days ago.
  if exists (
    select 1 from public.join_request
     where channel_id = p_channel and requester_id = p_actor and status = 'pending' and expires_at > now()
  ) then
    v_join_request := jsonb_build_object('status', 'pending');
  else
    select max(decided_at) into v_declined_at
      from public.join_request
     where channel_id = p_channel and requester_id = p_actor and status = 'declined';
    if v_declined_at is not null and v_declined_at > now() - interval '7 days' then
      v_join_request := jsonb_build_object(
        'status', 'declined',
        'retryAfter', greatest(1, ceil(extract(epoch from (v_declined_at + interval '7 days' - now()))))::int
      );
    end if;
  end if;

  return v_view || jsonb_build_object('canJoin', v_role = 'admin', 'joinRequest', v_join_request);
end;
$$;
