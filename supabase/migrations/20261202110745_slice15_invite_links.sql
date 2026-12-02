-- Slice 15: channel invite links (docs/plans/slice-15.md §3.1; docs/data-model.md §4.10, §4.10a, §5, §6,
-- §8 row R2-16; docs/api.md §3.6a; ADR-0022; AC-73 to AC-77). Expand only: a new table, a nullable
-- column on invitation, new functions, and accept_invitation replaced with the same signature.
-- Tokens are made by the route handler; only their SHA-256 reaches the database (as ADR-0009).

create table public.channel_invite_link (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspace (id) on delete cascade,
  channel_id uuid not null,
  role public.workspace_role not null default 'guest' check (role in ('member', 'guest')), -- AC-73
  token_hash bytea not null unique check (octet_length(token_hash) = 32),
  created_by uuid not null references public.profile (id),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null, -- AC-73: 1, 7 or 30 days after created_at
  max_uses int check (max_uses between 1 and 500), -- null: no limit
  use_count int not null default 0 check (use_count >= 0 and (max_uses is null or use_count <= max_uses)),
  revoked_at timestamptz, -- AC-74
  revoked_by uuid references public.profile (id) on delete set null,
  constraint channel_invite_link_channel_workspace_fkey
    foreign key (channel_id, workspace_id) references public.channel (id, workspace_id) on delete cascade
);

-- The admin list (api.md §4) and the creation rate limit (api.md §5).
create index channel_invite_link_channel_idx on public.channel_invite_link (channel_id, created_at desc)
  where revoked_at is null;
create index channel_invite_link_workspace_created_idx on public.channel_invite_link (workspace_id, created_at desc);

-- AC-76: an invitation requested through a link remembers it, so accepting counts a use and revoking
-- the link revokes the invitation.
alter table public.invitation
  add column invite_link_id uuid references public.channel_invite_link (id) on delete set null;
create index invitation_invite_link_idx on public.invitation (invite_link_id, created_at desc)
  where invite_link_id is not null;

alter table public.channel_invite_link enable row level security;

revoke all on table public.channel_invite_link from anon, authenticated;
-- data-model §6: token_hash is never selectable by users, so the table is granted column by column.
grant select (id, workspace_id, channel_id, role, created_by, created_at, expires_at, max_uses, use_count,
              revoked_at, revoked_by)
  on table public.channel_invite_link to authenticated;
grant select (invite_link_id) on table public.invitation to authenticated;

-- AC-74: only the workspace's admins read its links.
create policy channel_invite_link_select on public.channel_invite_link
  for select to authenticated
  using (private.ws_role(workspace_id) = 'admin');

-- The API shape of a link (api.md §3.6a InviteLink): never the hash.
create function private.invite_link_json(p_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'id', l.id,
    'channelId', l.channel_id,
    'role', l.role,
    'createdBy', l.created_by,
    'createdAt', l.created_at,
    'expiresAt', l.expires_at,
    'maxUses', l.max_uses,
    'useCount', l.use_count
  )
    from public.channel_invite_link l
   where l.id = p_id;
$$;

-- AC-77: null for an active link, else the code to answer. Revoked reads as not found (like an
-- unknown token); expired or out of uses as expired. A link whose channel was deleted is not found.
create function private.invite_link_problem(p_link public.channel_invite_link)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when p_link.id is null or p_link.revoked_at is not null then 'invite_link_not_found'
    when not exists (select 1 from public.channel c where c.id = p_link.channel_id and c.deleted_at is null)
      then 'invite_link_not_found'
    when p_link.expires_at <= now() then 'invite_link_expired'
    when p_link.max_uses is not null and p_link.use_count >= p_link.max_uses then 'invite_link_expired'
    else null
  end;
$$;

revoke all on function private.invite_link_json(uuid) from public, anon, authenticated;
revoke all on function private.invite_link_problem(public.channel_invite_link) from public, anon, authenticated;

-- AC-73: an admin creates a link to a live channel (never a direct message).
create function public.create_invite_link(
  p_actor uuid,
  p_channel uuid,
  p_role text,
  p_expires_in_days int,
  p_max_uses int,
  p_token_hash bytea,
  p_request_id text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_channel public.channel%rowtype;
  v_role public.workspace_role;
  v_id uuid;
begin
  select * into v_channel from public.channel where id = p_channel and deleted_at is null;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'channel_not_found');
  end if;
  select role into v_role from public.workspace_member
   where workspace_id = v_channel.workspace_id and user_id = p_actor;
  -- An outsider may not learn the channel exists; a direct message has no links (ADR-0017).
  if v_role is null or v_channel.kind <> 'channel' then
    return jsonb_build_object('ok', false, 'code', 'channel_not_found');
  end if;
  if v_role <> 'admin' then
    return jsonb_build_object('ok', false, 'code', 'forbidden_role');
  end if;

  if p_role is null or p_role not in ('member', 'guest')
     or p_expires_in_days is null or p_expires_in_days not in (1, 7, 30)
     or (p_max_uses is not null and p_max_uses not between 1 and 500)
     or p_token_hash is null or octet_length(p_token_hash) <> 32 then
    return jsonb_build_object('ok', false, 'code', 'validation_failed');
  end if;

  -- api.md §5: 50 links per workspace per hour. Serialised per workspace so the count can't race.
  perform 1 from public.workspace where id = v_channel.workspace_id for update;
  if (select count(*) from public.channel_invite_link
       where workspace_id = v_channel.workspace_id and created_at > now() - interval '1 hour') >= 50 then
    return jsonb_build_object('ok', false, 'code', 'rate_limited');
  end if;

  insert into public.channel_invite_link (workspace_id, channel_id, role, token_hash, created_by, expires_at, max_uses)
  values (v_channel.workspace_id, p_channel, p_role::public.workspace_role, p_token_hash, p_actor,
          now() + make_interval(days => p_expires_in_days), p_max_uses)
  returning id into v_id;

  insert into public.audit_event (workspace_id, actor_id, action, outcome, target_type, target_id, channel_id, request_id, metadata)
  values (v_channel.workspace_id, p_actor, 'invite_link.created', 'allowed', 'channel', p_channel, p_channel, p_request_id,
          jsonb_build_object('linkId', v_id, 'role', p_role, 'expiresAt', now() + make_interval(days => p_expires_in_days),
                             'maxUses', p_max_uses));

  return jsonb_build_object('ok', true, 'link', private.invite_link_json(v_id));
end;
$$;

-- AC-74: an admin revokes a link; its pending invitations are revoked in the same transaction.
create function public.revoke_invite_link(p_actor uuid, p_link uuid, p_request_id text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_link public.channel_invite_link%rowtype;
  v_role public.workspace_role;
  v_revoked int;
begin
  select * into v_link from public.channel_invite_link where id = p_link for update;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'invite_link_not_found');
  end if;
  select role into v_role from public.workspace_member
   where workspace_id = v_link.workspace_id and user_id = p_actor;
  if v_role is null then
    return jsonb_build_object('ok', false, 'code', 'invite_link_not_found');
  end if;
  if v_role <> 'admin' then
    return jsonb_build_object('ok', false, 'code', 'forbidden_role');
  end if;
  if v_link.revoked_at is not null then
    return jsonb_build_object('ok', true);
  end if;

  update public.channel_invite_link set revoked_at = now(), revoked_by = p_actor where id = p_link;
  update public.invitation set status = 'revoked' where invite_link_id = p_link and status = 'pending';
  get diagnostics v_revoked = row_count;

  insert into public.audit_event (workspace_id, actor_id, action, outcome, target_type, target_id, channel_id, request_id, metadata)
  values (v_link.workspace_id, p_actor, 'invite_link.revoked', 'allowed', 'channel', v_link.channel_id, v_link.channel_id,
          p_request_id, jsonb_build_object('linkId', p_link, 'invitationsRevoked', v_revoked));

  return jsonb_build_object('ok', true);
end;
$$;

-- AC-75, AC-77: what SCR-18 shows. Names only for an active link. `p_actor` is null when signed out.
create function public.invite_link_lookup(p_token_hash bytea, p_actor uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_link public.channel_invite_link%rowtype;
  v_problem text;
  v_channel public.channel%rowtype;
begin
  select * into v_link from public.channel_invite_link where token_hash = p_token_hash;
  v_problem := private.invite_link_problem(v_link);
  if v_problem is not null then
    return jsonb_build_object('ok', false, 'code', v_problem);
  end if;
  select * into v_channel from public.channel where id = v_link.channel_id;
  return jsonb_build_object(
    'ok', true,
    'workspaceId', v_link.workspace_id,
    'channelId', v_link.channel_id,
    'workspaceName', (select name from public.workspace where id = v_link.workspace_id),
    'channelName', v_channel.name,
    'visibility', v_channel.visibility,
    'role', v_link.role,
    'inWorkspace', p_actor is not null and exists (
      select 1 from public.workspace_member where workspace_id = v_link.workspace_id and user_id = p_actor),
    'inChannel', p_actor is not null and exists (
      select 1 from public.channel_member where channel_id = v_link.channel_id and user_id = p_actor)
  );
end;
$$;

-- AC-75, AC-76, AC-77: a signed-in person uses a link. The link row is locked first, so two people
-- can't both take its last use.
create function public.redeem_invite_link(p_actor uuid, p_token_hash bytea, p_request_id text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_link public.channel_invite_link%rowtype;
  v_problem text;
  v_role public.workspace_role;
  v_joined_workspace boolean := false;
begin
  select * into v_link from public.channel_invite_link where token_hash = p_token_hash for update;
  v_problem := private.invite_link_problem(v_link);
  if v_problem is not null then
    return jsonb_build_object('ok', false, 'code', v_problem);
  end if;
  if not exists (select 1 from public.profile where id = p_actor) then
    return jsonb_build_object('ok', false, 'code', 'forbidden_role');
  end if;

  -- AC-71: a deactivated person can't come back through a link.
  if exists (select 1 from public.workspace_member_deactivated
              where workspace_id = v_link.workspace_id and user_id = p_actor) then
    return jsonb_build_object('ok', false, 'code', 'member_deactivated');
  end if;

  -- Already in the channel: open it; no use counted (AC-75).
  if exists (select 1 from public.channel_member where channel_id = v_link.channel_id and user_id = p_actor) then
    return jsonb_build_object('ok', true, 'workspaceId', v_link.workspace_id, 'channelId', v_link.channel_id,
                              'joined', false, 'joinedWorkspace', false);
  end if;

  select role into v_role from public.workspace_member
   where workspace_id = v_link.workspace_id and user_id = p_actor;
  if v_role is null then
    -- AC-76: a signed-in outsider joins the workspace with the link's role (their account came from
    -- an invitation, so its email is proven). data-model §4.3: at most 500 members.
    perform 1 from public.workspace where id = v_link.workspace_id for update;
    if (select count(*) from public.workspace_member where workspace_id = v_link.workspace_id) >= 500 then
      return jsonb_build_object('ok', false, 'code', 'limit_reached');
    end if;
    insert into public.workspace_member (workspace_id, user_id, role)
    values (v_link.workspace_id, p_actor, v_link.role);
    update public.profile set last_workspace_id = v_link.workspace_id where id = p_actor;
    v_joined_workspace := true;
  end if;

  insert into public.channel_member (channel_id, user_id, workspace_id, added_by)
  values (v_link.channel_id, p_actor, v_link.workspace_id, v_link.created_by);

  update public.channel_invite_link set use_count = use_count + 1 where id = v_link.id;

  insert into public.audit_event (workspace_id, actor_id, action, outcome, target_type, target_id, channel_id, request_id, metadata)
  values (v_link.workspace_id, p_actor, 'invite_link.redeemed', 'allowed', 'channel', v_link.channel_id, v_link.channel_id,
          p_request_id, jsonb_build_object('linkId', v_link.id, 'via', 'direct', 'joinedWorkspace', v_joined_workspace));

  return jsonb_build_object('ok', true, 'workspaceId', v_link.workspace_id, 'channelId', v_link.channel_id,
                            'joined', true, 'joinedWorkspace', v_joined_workspace);
end;
$$;

-- AC-76: a signed-out newcomer asks for an invitation through a link. The answer is the same
-- { ok: true, send: false } whenever no email should go out, so the page can't tell who has an account.
create function public.request_link_invitation(
  p_token_hash bytea,
  p_email text,
  p_invitation_token_hash bytea,
  p_request_id text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_link public.channel_invite_link%rowtype;
  v_problem text;
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_id uuid;
  v_quiet constant jsonb := jsonb_build_object('ok', true, 'send', false);
begin
  select * into v_link from public.channel_invite_link where token_hash = p_token_hash for update;
  v_problem := private.invite_link_problem(v_link);
  if v_problem is not null then
    return jsonb_build_object('ok', false, 'code', v_problem);
  end if;
  if v_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' or char_length(v_email) > 254
     or p_invitation_token_hash is null or octet_length(p_invitation_token_hash) <> 32 then
    return jsonb_build_object('ok', false, 'code', 'validation_failed');
  end if;

  -- Serialise per workspace, as create_invitation does, so the limits and pending checks can't race.
  perform 1 from public.workspace where id = v_link.workspace_id for update;

  -- api.md §5: 20 per link per hour, and the workspace's 100 invitations per hour.
  if (select count(*) from public.invitation
       where invite_link_id = v_link.id and created_at > now() - interval '1 hour') >= 20
     or (select count(*) from public.invitation
          where workspace_id = v_link.workspace_id and created_at > now() - interval '1 hour') >= 100 then
    return jsonb_build_object('ok', false, 'code', 'rate_limited');
  end if;

  -- Quiet cases: already in the workspace, deactivated there, holding an admin's pending invitation
  -- (Q-S15-2), or sent one through this link in the last 10 minutes.
  if exists (
       select 1 from public.workspace_member wm join auth.users u on u.id = wm.user_id
        where wm.workspace_id = v_link.workspace_id and lower(u.email) = v_email)
     or exists (
       select 1 from public.workspace_member_deactivated wd join auth.users u on u.id = wd.user_id
        where wd.workspace_id = v_link.workspace_id and lower(u.email) = v_email)
     or exists (
       select 1 from public.invitation
        where workspace_id = v_link.workspace_id and email = v_email and status = 'pending'
          and invite_link_id is null and expires_at > now())
     or exists (
       select 1 from public.invitation
        where invite_link_id = v_link.id and email = v_email and created_at > now() - interval '10 minutes') then
    return v_quiet;
  end if;

  -- An earlier pending invitation (from a link, or an expired one) is replaced, as Q-S4-7.
  update public.invitation set status = 'revoked'
   where workspace_id = v_link.workspace_id and email = v_email and status = 'pending';

  insert into public.invitation (workspace_id, email, role, invited_by, token_hash, invite_link_id)
  values (v_link.workspace_id, v_email, v_link.role, v_link.created_by, p_invitation_token_hash, v_link.id)
  returning id into v_id;
  insert into public.invitation_channel (invitation_id, channel_id) values (v_id, v_link.channel_id);

  insert into public.audit_event (workspace_id, actor_id, action, outcome, target_type, target_id, channel_id, request_id, metadata)
  values (v_link.workspace_id, null, 'invitation.created', 'allowed', 'invitation', v_id, v_link.channel_id, p_request_id,
          jsonb_build_object('role', v_link.role, 'inviteLinkId', v_link.id));

  return jsonb_build_object(
    'ok', true,
    'send', true,
    'email', v_email,
    'role', v_link.role,
    'workspaceName', (select name from public.workspace where id = v_link.workspace_id)
  );
end;
$$;

-- AC-28, AC-30, AC-38, AC-71, AC-76: as Slice 14's version, plus:
-- - every invitation_channel row is joined, whatever the role (a link invitation names its channel
--   for members too; admin member invitations name none, so they are unchanged);
-- - for an invitation sent through a link, the link is locked and must not be used up
--   (invite_link_expired); accepting counts one use and writes invite_link.redeemed;
-- - the result names the channel to open (channelId) for a link invitation.
create or replace function public.accept_invitation(p_user uuid, p_token_hash bytea, p_request_id text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_inv public.invitation%rowtype;
  v_email text;
  v_link public.channel_invite_link%rowtype;
  v_problem text;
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

  if v_inv.invite_link_id is not null then
    select * into v_link from public.channel_invite_link where id = v_inv.invite_link_id for update;
    v_problem := private.invite_link_problem(v_link);
    -- An expired link doesn't cancel invitations already sent (Q-S15-3); revoked or used up does.
    if v_problem = 'invite_link_not_found'
       or (v_link.max_uses is not null and v_link.use_count >= v_link.max_uses) then
      return jsonb_build_object('ok', false, 'code', 'invite_link_expired');
    end if;
  end if;

  perform 1 from public.workspace where id = v_inv.workspace_id for update;
  if exists (select 1 from public.workspace_member where workspace_id = v_inv.workspace_id and user_id = p_user) then
    return jsonb_build_object('ok', false, 'code', 'already_member');
  end if;
  if exists (select 1 from public.workspace_member_deactivated where workspace_id = v_inv.workspace_id and user_id = p_user) then
    return jsonb_build_object('ok', false, 'code', 'member_deactivated');
  end if;
  if (select count(*) from public.workspace_member where workspace_id = v_inv.workspace_id) >= 500 then
    return jsonb_build_object('ok', false, 'code', 'limit_reached');
  end if;

  insert into public.workspace_member (workspace_id, user_id, role)
  values (v_inv.workspace_id, p_user, v_inv.role);

  insert into public.channel_member (channel_id, user_id, workspace_id, added_by)
  select ic.channel_id, p_user, v_inv.workspace_id, v_inv.invited_by
    from public.invitation_channel ic
    join public.channel c on c.id = ic.channel_id and c.deleted_at is null
   where ic.invitation_id = v_inv.id
  on conflict do nothing;

  update public.invitation set status = 'accepted', accepted_at = now() where id = v_inv.id;
  update public.profile set last_workspace_id = v_inv.workspace_id where id = p_user;

  insert into public.audit_event (workspace_id, actor_id, action, outcome, target_type, target_id, request_id, metadata)
  values (v_inv.workspace_id, p_user, 'invitation.accepted', 'allowed', 'invitation', v_inv.id, p_request_id,
          jsonb_build_object('role', v_inv.role));

  if v_inv.invite_link_id is not null then
    update public.channel_invite_link set use_count = use_count + 1 where id = v_link.id;
    insert into public.audit_event (workspace_id, actor_id, action, outcome, target_type, target_id, channel_id, request_id, metadata)
    values (v_inv.workspace_id, p_user, 'invite_link.redeemed', 'allowed', 'channel', v_link.channel_id, v_link.channel_id,
            p_request_id, jsonb_build_object('linkId', v_link.id, 'via', 'invitation', 'joinedWorkspace', true));
    return jsonb_build_object('ok', true, 'workspaceId', v_inv.workspace_id, 'role', v_inv.role,
                              'channelId', v_link.channel_id);
  end if;

  return jsonb_build_object('ok', true, 'workspaceId', v_inv.workspace_id, 'role', v_inv.role);
end;
$$;

revoke all on function public.create_invite_link(uuid, uuid, text, int, int, bytea, text) from public, anon, authenticated;
revoke all on function public.revoke_invite_link(uuid, uuid, text) from public, anon, authenticated;
revoke all on function public.invite_link_lookup(bytea, uuid) from public, anon, authenticated;
revoke all on function public.redeem_invite_link(uuid, bytea, text) from public, anon, authenticated;
revoke all on function public.request_link_invitation(bytea, text, bytea, text) from public, anon, authenticated;
revoke all on function public.accept_invitation(uuid, bytea, text) from public, anon, authenticated;
grant execute on function public.create_invite_link(uuid, uuid, text, int, int, bytea, text) to service_role;
grant execute on function public.revoke_invite_link(uuid, uuid, text) to service_role;
grant execute on function public.invite_link_lookup(bytea, uuid) to service_role;
grant execute on function public.redeem_invite_link(uuid, bytea, text) to service_role;
grant execute on function public.request_link_invitation(bytea, text, bytea, text) to service_role;
grant execute on function public.accept_invitation(uuid, bytea, text) to service_role;
