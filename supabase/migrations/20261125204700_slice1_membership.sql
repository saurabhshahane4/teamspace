-- Slice 1: membership (docs/plans/slice-1.md PR 2; docs/data-model.md §5, §7; ADR-0004 A12; ADR-0005).
-- channel_preview, join_channel, add_channel_member, leave_channel, sidebar_state,
-- the user:{uuid} listen policy and membership.changed.
-- Write functions return { ok: false, code } instead of raising (ADR-0004), so the route
-- handler can audit and map the code; successful changes are audited in the same transaction.

-- ChannelView (docs/api.md §3.3) for p_actor, or null when the actor may not know the channel
-- exists (guest not invited, outsider, deleted, unknown: AC-37).
create function private.channel_view(p_actor uuid, p_channel uuid)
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
    return v_view || jsonb_build_object(
      'topic', v_channel.topic,
      'memberCount', (select count(*) from public.channel_member where channel_id = p_channel),
      'lastSeq', v_channel.last_seq,
      'lastReadSeq', v_member.last_read_seq
    );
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

  -- Private: name and lock only; admins may join (AC-07, AC-14 (6), Q2).
  -- joinRequest stays null until join requests arrive (Slice 7).
  return v_view || jsonb_build_object('canJoin', v_role = 'admin', 'joinRequest', null);
end;
$$;

revoke all on function private.channel_view(uuid, uuid) from public, anon, authenticated;

-- AC-07, AC-37: what the actor may see of one channel.
create function public.channel_preview(p_actor uuid, p_channel uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_view jsonb := private.channel_view(p_actor, p_channel);
begin
  if v_view is null then
    return jsonb_build_object('ok', false, 'code', 'channel_not_found');
  end if;
  return jsonb_build_object('ok', true, 'channel', v_view);
end;
$$;

-- AC-06, AC-14 (6): public → member or admin role; private → admin only, audited in this transaction.
create function public.join_channel(p_actor uuid, p_channel uuid, p_request_id text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_channel public.channel%rowtype;
  v_role public.workspace_role;
begin
  select * into v_channel from public.channel where id = p_channel and deleted_at is null for update;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'channel_not_found');
  end if;

  select role into v_role
    from public.workspace_member
   where workspace_id = v_channel.workspace_id and user_id = p_actor;

  if exists (select 1 from public.channel_member where channel_id = p_channel and user_id = p_actor) then
    return jsonb_build_object('ok', false, 'code', 'already_member');
  end if;
  -- Guests and outsiders may not learn the channel exists (ADR-0004 A12).
  if v_role is null or v_role = 'guest' then
    return jsonb_build_object('ok', false, 'code', 'channel_not_found');
  end if;
  if v_channel.visibility = 'private' and v_role <> 'admin' then
    return jsonb_build_object('ok', false, 'code', 'forbidden_role');
  end if;

  insert into public.channel_member (channel_id, user_id, workspace_id, added_by)
  values (p_channel, p_actor, v_channel.workspace_id, null);

  if v_channel.visibility = 'private' then
    insert into public.audit_event (workspace_id, actor_id, action, outcome, target_type, target_id, channel_id, request_id)
    values (v_channel.workspace_id, p_actor, 'channel.admin_joined', 'allowed', 'channel', p_channel, p_channel, p_request_id);
  end if;

  return jsonb_build_object('ok', true, 'channel', private.channel_view(p_actor, p_channel));
end;
$$;

-- AC-08, AC-14 (5): a channel member or an admin adds a workspace member.
create function public.add_channel_member(p_actor uuid, p_channel uuid, p_user uuid, p_request_id text default null)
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
  -- A guest target must already have been invited to this channel (J-05 X2). Invitations
  -- arrive in Slice 4; until then no guest can be added (docs/plans/slice-1.md Q-S1-2).
  if v_target_role = 'guest' then
    return jsonb_build_object('ok', false, 'code', 'forbidden_role');
  end if;

  insert into public.channel_member (channel_id, user_id, workspace_id, added_by)
  values (p_channel, p_user, v_channel.workspace_id, p_actor);

  insert into public.audit_event (workspace_id, actor_id, action, outcome, target_type, target_id, channel_id, request_id)
  values (v_channel.workspace_id, p_actor, 'channel.member_added', 'allowed', 'member', p_user, p_channel, p_request_id);

  return jsonb_build_object('ok', true, 'member', jsonb_build_object('channelId', p_channel, 'userId', p_user));
end;
$$;

-- AC-10, AC-15: leaving deletes the membership; messages keep author_id.
create function public.leave_channel(p_actor uuid, p_channel uuid, p_request_id text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_channel public.channel%rowtype;
begin
  select * into v_channel from public.channel where id = p_channel and deleted_at is null;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'channel_not_found');
  end if;

  delete from public.channel_member where channel_id = p_channel and user_id = p_actor;
  if not found then
    if private.channel_view(p_actor, p_channel) is null then
      return jsonb_build_object('ok', false, 'code', 'channel_not_found');
    end if;
    return jsonb_build_object('ok', false, 'code', 'not_a_member');
  end if;

  insert into public.audit_event (workspace_id, actor_id, action, outcome, target_type, target_id, channel_id, request_id)
  values (v_channel.workspace_id, p_actor, 'channel.left', 'allowed', 'channel', p_channel, p_channel, p_request_id);

  return jsonb_build_object('ok', true);
end;
$$;

revoke all on function public.channel_preview(uuid, uuid) from public, anon, authenticated;
revoke all on function public.join_channel(uuid, uuid, text) from public, anon, authenticated;
revoke all on function public.add_channel_member(uuid, uuid, uuid, text) from public, anon, authenticated;
revoke all on function public.leave_channel(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.channel_preview(uuid, uuid) to service_role;
grant execute on function public.join_channel(uuid, uuid, text) to service_role;
grant execute on function public.add_channel_member(uuid, uuid, uuid, text) to service_role;
grant execute on function public.leave_channel(uuid, uuid, text) to service_role;

-- AC-12: the caller's channels. security invoker, so RLS applies. Unread and mention
-- counts arrive with Slices 6 and 5; until then they are 0.
create function public.sidebar_state(ws uuid)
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
  select c.id, c.name, c.visibility, 0, 0
    from public.channel c
    join public.channel_member cm on cm.channel_id = c.id and cm.user_id = (select auth.uid())
   where c.workspace_id = ws
     and c.deleted_at is null
   order by c.name;
$$;

revoke all on function public.sidebar_state(uuid) from public, anon;
grant execute on function public.sidebar_state(uuid) to authenticated, service_role;

-- Realtime (data-model §7.1): user:{uuid} is readable by that user only.
create policy user_topic_listen on realtime.messages
  for select to authenticated
  using ((select realtime.topic()) = 'user:' || (select auth.uid())::text);

-- membership.changed on user:{user_id} (data-model §7.2; AC-14 (5)). Ids only.
create function private.membership_changed_broadcast()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.channel_member%rowtype;
  v_change text;
begin
  if tg_op = 'INSERT' then
    v_row := new;
    v_change := 'added';
  else
    v_row := old;
    v_change := 'removed';
  end if;

  perform realtime.send(
    jsonb_build_object('type', 'membership.changed', 'channelId', v_row.channel_id, 'change', v_change, 'v', 1),
    'membership.changed',
    'user:' || v_row.user_id::text,
    true
  );
  return null;
end;
$$;

revoke all on function private.membership_changed_broadcast() from public, anon, authenticated;

create trigger membership_changed_broadcast
  after insert or delete on public.channel_member
  for each row execute function private.membership_changed_broadcast();
