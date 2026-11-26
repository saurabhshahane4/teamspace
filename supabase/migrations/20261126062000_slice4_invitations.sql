-- Slice 4: workspaces and invitations (docs/plans/slice-4.md PR 2; docs/data-model.md §4.10, §5, §6, §8 row 0008;
-- ADR-0004, ADR-0005, ADR-0009). Write functions return { ok: false, code } instead of raising (ADR-0004).
-- Tokens are made by the route handler; only their SHA-256 reaches the database.

create type public.invitation_status as enum ('pending', 'accepted', 'revoked', 'expired');

create table public.invitation (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspace (id) on delete cascade,
  email text not null check (email = lower(email) and char_length(email) between 3 and 254), -- AC-28
  role public.workspace_role not null check (role in ('member', 'guest')), -- admins are promoted, not invited
  invited_by uuid not null references public.profile (id), -- RULE-2
  token_hash bytea not null unique check (octet_length(token_hash) = 32),
  status public.invitation_status not null default 'pending', -- AC-30
  expires_at timestamptz not null default now() + interval '7 days', -- RULE-7, AC-30
  accepted_at timestamptz,
  created_at timestamptz not null default now()
);

-- ADR-0009: one pending invitation per workspace and email.
create unique index invitation_pending_email_idx on public.invitation (workspace_id, email) where status = 'pending';
-- api.md §5: 100 invitations per workspace per hour.
create index invitation_workspace_created_idx on public.invitation (workspace_id, created_at desc);

-- AC-29: the channels a guest invitation names.
create table public.invitation_channel (
  invitation_id uuid not null references public.invitation (id) on delete cascade,
  channel_id uuid not null references public.channel (id) on delete cascade,
  primary key (invitation_id, channel_id)
);

create index invitation_channel_channel_idx on public.invitation_channel (channel_id);

alter table public.invitation enable row level security;
alter table public.invitation_channel enable row level security;

revoke all on table public.invitation, public.invitation_channel from anon, authenticated;
-- data-model §6: token_hash is never selectable by users, so invitation is granted column by column.
grant select (id, workspace_id, email, role, invited_by, status, expires_at, accepted_at, created_at)
  on table public.invitation to authenticated;
grant select on table public.invitation_channel to authenticated;

-- RULE-2: only the workspace's admins read its invitations.
create policy invitation_select on public.invitation
  for select to authenticated
  using (private.ws_role(workspace_id) = 'admin');

create policy invitation_channel_select on public.invitation_channel
  for select to authenticated
  using (exists (
    select 1 from public.invitation i
     where i.id = invitation_id and private.ws_role(i.workspace_id) = 'admin'
  ));

-- The API shape of an invitation: never the hash. A pending invitation past expires_at reads as expired.
create function private.invitation_json(p_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'id', i.id,
    'workspaceId', i.workspace_id,
    'email', i.email,
    'role', i.role,
    'status', case when i.status = 'pending' and i.expires_at <= now() then 'expired' else i.status::text end,
    'channelIds', coalesce((select jsonb_agg(ic.channel_id order by ic.channel_id)
                              from public.invitation_channel ic where ic.invitation_id = i.id), '[]'::jsonb),
    'invitedBy', i.invited_by,
    'expiresAt', i.expires_at,
    'createdAt', i.created_at
  )
    from public.invitation i
   where i.id = p_id;
$$;

revoke all on function private.invitation_json(uuid) from public, anon, authenticated;

-- AC-04, AC-39: any signed-in user creates a workspace and becomes its only admin; AC-03: it becomes their last one.
create function public.create_workspace(p_actor uuid, p_name text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_name text := btrim(coalesce(p_name, ''));
  v_id uuid;
begin
  if not exists (select 1 from public.profile where id = p_actor) then
    return jsonb_build_object('ok', false, 'code', 'forbidden_role');
  end if;
  if char_length(v_name) not between 1 and 80 then
    return jsonb_build_object('ok', false, 'code', 'validation_failed');
  end if;

  insert into public.workspace (name, created_by) values (v_name, p_actor) returning id into v_id;
  insert into public.workspace_member (workspace_id, user_id, role) values (v_id, p_actor, 'admin');
  update public.profile set last_workspace_id = v_id where id = p_actor;

  return jsonb_build_object('ok', true,
    'workspace', jsonb_build_object('id', v_id, 'name', v_name, 'role', 'admin'));
end;
$$;

-- AC-03: opening a workspace makes it the last one used. A non-member learns nothing (Q-S4-4).
create function public.open_workspace(p_actor uuid, p_workspace uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (select 1 from public.workspace_member where workspace_id = p_workspace and user_id = p_actor) then
    return jsonb_build_object('ok', false, 'code', 'workspace_not_found');
  end if;
  update public.profile set last_workspace_id = p_workspace where id = p_actor;
  return jsonb_build_object('ok', true);
end;
$$;

-- RULE-2, AC-28, AC-29, AC-30: an admin invites an email as member or guest.
create function public.create_invitation(
  p_actor uuid,
  p_workspace uuid,
  p_email text,
  p_role text,
  p_channel_ids uuid[],
  p_token_hash bytea,
  p_request_id text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_channels uuid[];
  v_id uuid;
begin
  if not exists (
    select 1 from public.workspace_member
     where workspace_id = p_workspace and user_id = p_actor and role = 'admin'
  ) then
    return jsonb_build_object('ok', false, 'code', 'forbidden_role');
  end if;

  if p_role is null or p_role not in ('member', 'guest')
     or v_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' or char_length(v_email) > 254
     or p_token_hash is null or octet_length(p_token_hash) <> 32 then
    return jsonb_build_object('ok', false, 'code', 'validation_failed');
  end if;

  -- AC-29: a guest names at least one live channel of this workspace. Member invitations name none.
  if p_role = 'guest' then
    v_channels := coalesce((select array_agg(distinct c) from unnest(p_channel_ids) as c where c is not null),
                           array[]::uuid[]);
    if cardinality(v_channels) = 0
       or (select count(*) from public.channel
            where id = any (v_channels) and workspace_id = p_workspace and deleted_at is null)
          <> cardinality(v_channels) then
      return jsonb_build_object('ok', false, 'code', 'validation_failed');
    end if;
  else
    v_channels := array[]::uuid[];
  end if;

  -- Serialise invitations per workspace so the rate limit and the pending check can't race.
  perform 1 from public.workspace where id = p_workspace for update;

  if exists (
    select 1 from public.workspace_member wm
      join auth.users u on u.id = wm.user_id
     where wm.workspace_id = p_workspace and lower(u.email) = v_email
  ) then
    return jsonb_build_object('ok', false, 'code', 'already_member');
  end if;

  if (select count(*) from public.invitation
       where workspace_id = p_workspace and created_at > now() - interval '1 hour') >= 100 then
    return jsonb_build_object('ok', false, 'code', 'rate_limited');
  end if;

  -- Q-S4-7: inviting again replaces an earlier pending (or expired) invitation, as Resend does.
  update public.invitation set status = 'revoked'
   where workspace_id = p_workspace and email = v_email and status = 'pending';

  insert into public.invitation (workspace_id, email, role, invited_by, token_hash)
  values (p_workspace, v_email, p_role::public.workspace_role, p_actor, p_token_hash)
  returning id into v_id;

  insert into public.invitation_channel (invitation_id, channel_id)
  select v_id, c from unnest(v_channels) as c;

  insert into public.audit_event (workspace_id, actor_id, action, outcome, target_type, target_id, request_id, metadata)
  values (p_workspace, p_actor, 'invitation.created', 'allowed', 'invitation', v_id, p_request_id,
          jsonb_build_object('role', p_role));

  return jsonb_build_object('ok', true, 'invitation', private.invitation_json(v_id));
end;
$$;

-- AC-30: resending revokes the old token and issues a new invitation with a fresh 7 days.
create function public.resend_invitation(p_actor uuid, p_invitation uuid, p_token_hash bytea, p_request_id text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_inv public.invitation%rowtype;
  v_id uuid;
begin
  select * into v_inv from public.invitation where id = p_invitation for update;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'invitation_not_found');
  end if;
  if not exists (
    select 1 from public.workspace_member
     where workspace_id = v_inv.workspace_id and user_id = p_actor and role = 'admin'
  ) then
    return jsonb_build_object('ok', false, 'code', 'forbidden_role');
  end if;
  -- Pending (expired or not) can be resent; accepted and revoked can't.
  if v_inv.status <> 'pending' then
    return jsonb_build_object('ok', false, 'code', 'invitation_not_found');
  end if;
  if p_token_hash is null or octet_length(p_token_hash) <> 32 then
    return jsonb_build_object('ok', false, 'code', 'validation_failed');
  end if;

  update public.invitation set status = 'revoked' where id = p_invitation;

  insert into public.invitation (workspace_id, email, role, invited_by, token_hash)
  values (v_inv.workspace_id, v_inv.email, v_inv.role, p_actor, p_token_hash)
  returning id into v_id;

  insert into public.invitation_channel (invitation_id, channel_id)
  select v_id, ic.channel_id from public.invitation_channel ic where ic.invitation_id = p_invitation;

  insert into public.audit_event (workspace_id, actor_id, action, outcome, target_type, target_id, request_id, metadata)
  values (v_inv.workspace_id, p_actor, 'invitation.resent', 'allowed', 'invitation', v_id, p_request_id,
          jsonb_build_object('previousId', p_invitation));

  return jsonb_build_object('ok', true, 'invitation', private.invitation_json(v_id));
end;
$$;

-- AC-28, AC-30, AC-38: the invited user (matched by email) joins with the invited role; guests join
-- the invited channels (AC-09). One transaction; data-model §4.2: at most 500 members per workspace.
create function public.accept_invitation(p_user uuid, p_token_hash bytea, p_request_id text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_inv public.invitation%rowtype;
  v_email text;
begin
  select * into v_inv from public.invitation where token_hash = p_token_hash for update;
  if not found or v_inv.status in ('accepted', 'revoked') then
    return jsonb_build_object('ok', false, 'code', 'invitation_not_found');
  end if;
  if v_inv.status = 'expired' or v_inv.expires_at <= now() then
    return jsonb_build_object('ok', false, 'code', 'invitation_expired');
  end if;

  select lower(u.email) into v_email from auth.users u where u.id = p_user;
  if v_email is null or v_email <> v_inv.email then
    return jsonb_build_object('ok', false, 'code', 'forbidden_role');
  end if;

  perform 1 from public.workspace where id = v_inv.workspace_id for update;
  if exists (select 1 from public.workspace_member where workspace_id = v_inv.workspace_id and user_id = p_user) then
    return jsonb_build_object('ok', false, 'code', 'already_member');
  end if;
  if (select count(*) from public.workspace_member where workspace_id = v_inv.workspace_id) >= 500 then
    return jsonb_build_object('ok', false, 'code', 'limit_reached');
  end if;

  insert into public.workspace_member (workspace_id, user_id, role)
  values (v_inv.workspace_id, p_user, v_inv.role);

  if v_inv.role = 'guest' then
    insert into public.channel_member (channel_id, user_id, workspace_id, added_by)
    select ic.channel_id, p_user, v_inv.workspace_id, v_inv.invited_by
      from public.invitation_channel ic
      join public.channel c on c.id = ic.channel_id and c.deleted_at is null
     where ic.invitation_id = v_inv.id
    on conflict do nothing;
  end if;

  update public.invitation set status = 'accepted', accepted_at = now() where id = v_inv.id;
  update public.profile set last_workspace_id = v_inv.workspace_id where id = p_user;

  insert into public.audit_event (workspace_id, actor_id, action, outcome, target_type, target_id, request_id, metadata)
  values (v_inv.workspace_id, p_user, 'invitation.accepted', 'allowed', 'invitation', v_inv.id, p_request_id,
          jsonb_build_object('role', v_inv.role));

  return jsonb_build_object('ok', true, 'workspaceId', v_inv.workspace_id, 'role', v_inv.role);
end;
$$;

-- AC-28, AC-30, AC-38: what SCR-14 shows before accepting. Called by the signed-out lookup route.
create function public.lookup_invitation(p_token_hash bytea)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_inv public.invitation%rowtype;
  v_name text;
begin
  select * into v_inv from public.invitation where token_hash = p_token_hash;
  if not found or v_inv.status in ('accepted', 'revoked') then
    return jsonb_build_object('ok', false, 'code', 'invitation_not_found');
  end if;
  if v_inv.status = 'expired' or v_inv.expires_at <= now() then
    return jsonb_build_object('ok', false, 'code', 'invitation_expired');
  end if;
  select name into v_name from public.workspace where id = v_inv.workspace_id;
  return jsonb_build_object(
    'ok', true,
    'workspaceName', v_name,
    'role', v_inv.role,
    'email', v_inv.email,
    'accountExists', exists (select 1 from auth.users u where lower(u.email) = v_inv.email)
  );
end;
$$;

-- Q-S1-2, J-05 X2, AC-08, AC-09: a guest may be added to a channel that an invitation they accepted named,
-- for example after leaving it. Any other guest target is still refused.
create or replace function public.add_channel_member(p_actor uuid, p_channel uuid, p_user uuid, p_request_id text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_channel public.channel%rowtype;
  v_actor_role public.workspace_role;
  v_target_role public.workspace_role;
  v_actor_is_member boolean;
begin
  select * into v_channel from public.channel where id = p_channel and deleted_at is null for update;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'channel_not_found');
  end if;

  select role into v_actor_role
    from public.workspace_member
   where workspace_id = v_channel.workspace_id and user_id = p_actor;
  v_actor_is_member := exists (
    select 1 from public.channel_member where channel_id = p_channel and user_id = p_actor
  );

  if v_actor_role is null or (v_actor_role = 'guest' and not v_actor_is_member) then
    return jsonb_build_object('ok', false, 'code', 'channel_not_found');
  end if;
  -- PRD §2.2: guests can't add people.
  if v_actor_role = 'guest' then
    return jsonb_build_object('ok', false, 'code', 'forbidden_role');
  end if;
  if v_actor_role <> 'admin' then
    if not v_actor_is_member then
      return jsonb_build_object('ok', false, 'code', 'not_a_member');
    end if;
    -- data-model §5: "channel member (private) or admin". Members adding people to a public
    -- channel isn't specified (docs/plans/progress.md, Slice 1 PR 2 note); refused until it is.
    if v_channel.visibility = 'public' then
      return jsonb_build_object('ok', false, 'code', 'forbidden_role');
    end if;
  end if;

  select role into v_target_role
    from public.workspace_member
   where workspace_id = v_channel.workspace_id and user_id = p_user;
  if v_target_role is null then
    return jsonb_build_object('ok', false, 'code', 'validation_failed');
  end if;
  if exists (select 1 from public.channel_member where channel_id = p_channel and user_id = p_user) then
    return jsonb_build_object('ok', false, 'code', 'already_member');
  end if;
  -- A guest target must have accepted an invitation that named this channel (J-05 X2, Q-S1-2).
  if v_target_role = 'guest' and not exists (
    select 1
      from public.invitation i
      join public.invitation_channel ic on ic.invitation_id = i.id
      join auth.users u on lower(u.email) = i.email
     where i.workspace_id = v_channel.workspace_id
       and i.status = 'accepted'
       and ic.channel_id = p_channel
       and u.id = p_user
  ) then
    return jsonb_build_object('ok', false, 'code', 'forbidden_role');
  end if;

  insert into public.channel_member (channel_id, user_id, workspace_id, added_by)
  values (p_channel, p_user, v_channel.workspace_id, p_actor);

  insert into public.audit_event (workspace_id, actor_id, action, outcome, target_type, target_id, channel_id, request_id)
  values (v_channel.workspace_id, p_actor, 'channel.member_added', 'allowed', 'member', p_user, p_channel, p_request_id);

  return jsonb_build_object('ok', true, 'member', jsonb_build_object('channelId', p_channel, 'userId', p_user));
end;
$$;

revoke all on function public.create_workspace(uuid, text) from public, anon, authenticated;
revoke all on function public.open_workspace(uuid, uuid) from public, anon, authenticated;
revoke all on function public.create_invitation(uuid, uuid, text, text, uuid[], bytea, text) from public, anon, authenticated;
revoke all on function public.resend_invitation(uuid, uuid, bytea, text) from public, anon, authenticated;
revoke all on function public.accept_invitation(uuid, bytea, text) from public, anon, authenticated;
revoke all on function public.lookup_invitation(bytea) from public, anon, authenticated;
grant execute on function public.create_workspace(uuid, text) to service_role;
grant execute on function public.open_workspace(uuid, uuid) to service_role;
grant execute on function public.create_invitation(uuid, uuid, text, text, uuid[], bytea, text) to service_role;
grant execute on function public.resend_invitation(uuid, uuid, bytea, text) to service_role;
grant execute on function public.accept_invitation(uuid, bytea, text) to service_role;
grant execute on function public.lookup_invitation(bytea) to service_role;
