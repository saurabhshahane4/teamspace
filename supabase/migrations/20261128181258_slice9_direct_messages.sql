-- Slice 9 · direct messages (docs/plans/slice-9.md §3.1; docs/data-model.md §4.4, §5, §6, §7.2;
-- ADR-0017; AC-42 to AC-45). A direct message is a `channel` row with a kind, so messages, threads,
-- mentions, reactions, read state and the channel:{id} topic are reused. What is new is everything
-- that must NOT apply to a DM: the generic channel functions below are re-created to answer
-- "channels only", and DMs get their own write functions. Write functions return
-- { ok: false, code } instead of raising (ADR-0004); changes are audited in their transaction.

-- ── 1 · the kind, and what it forbids ──────────────────────────────────────────────────────────
create type public.channel_kind as enum ('channel', 'dm', 'group_dm');

alter table public.channel
  add column kind public.channel_kind not null default 'channel',
  add column dm_key text;

-- A DM is never public: can_read_channel then has no branch that lets an admin (or anyone who
-- isn't a participant) read it (AC-45).
alter table public.channel
  add constraint channel_dm_private check (kind = 'channel' or visibility = 'private'),
  add constraint channel_dm_key_check check ((kind = 'dm') = (dm_key is not null));

-- AC-35 stays "channel names are unique"; a DM's stored name can never take or block one (Q-S9-2).
alter table public.channel drop constraint channel_workspace_name_key;
create unique index channel_name_key on public.channel (workspace_id, name) where kind = 'channel';

-- AC-42: one one-to-one per pair, whatever the timing (Q-S9-3).
create unique index channel_dm_key_idx on public.channel (workspace_id, dm_key) where dm_key is not null;

-- ── 2 · who may read, who may talk to whom ─────────────────────────────────────────────────────
-- The public branch is for channels only (belt and braces next to channel_dm_private).
create or replace function private.can_read_channel(ch uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
      from public.channel c
     where c.id = ch
       and c.deleted_at is null
       and (
         exists (
           select 1 from public.channel_member cm
            where cm.channel_id = c.id
              and cm.user_id = (select auth.uid())
         )
         or (
           c.visibility = 'public'
           and c.kind = 'channel'
           and exists (
             select 1 from public.workspace_member wm
              where wm.workspace_id = c.workspace_id
                and wm.user_id = (select auth.uid())
                and wm.role in ('member', 'admin')
           )
         )
       )
  );
$$;

create or replace function private.actor_can_read_channel(p_actor uuid, p_channel uuid)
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
           and c.kind = 'channel'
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

-- Two people are members of a common live channel. A DM never counts, so a conversation can't be
-- used to bridge a guest to someone they may not meet (Q-S9-5).
create function private.share_live_channel(p_a uuid, p_b uuid, p_ws uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
      from public.channel_member a
      join public.channel_member b on b.channel_id = a.channel_id
      join public.channel c on c.id = a.channel_id
     where a.user_id = p_a and b.user_id = p_b
       and c.workspace_id = p_ws and c.kind = 'channel' and c.deleted_at is null
  );
$$;

-- AC-44, R2-5: `a` may message `b`. Both are in the workspace; members and admins may message each
-- other; if either is a guest they must share a live channel.
create function private.may_message(p_a uuid, p_b uuid, p_ws uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_a <> p_b
     and exists (select 1 from public.workspace_member where workspace_id = p_ws and user_id = p_a)
     and exists (select 1 from public.workspace_member where workspace_id = p_ws and user_id = p_b)
     and (
       not exists (
         select 1 from public.workspace_member
          where workspace_id = p_ws and user_id in (p_a, p_b) and role = 'guest'
       )
       or private.share_live_channel(p_a, p_b, p_ws)
     );
$$;

-- The caller may message `b`: what dm_candidates (security invoker) uses. It takes no actor, so it
-- can't be used to ask whether two other people share a channel.
create function private.can_message(p_b uuid, p_ws uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.may_message((select auth.uid()), p_b, p_ws);
$$;

revoke all on function private.share_live_channel(uuid, uuid, uuid), private.may_message(uuid, uuid, uuid)
  from public, anon, authenticated;
revoke all on function private.can_message(uuid, uuid) from public, anon;
grant execute on function private.can_message(uuid, uuid) to authenticated, service_role;

-- Defence in depth (ADR-0017): nobody becomes a participant of a DM except through start_dm and
-- add_dm_participants, which switch this on for their own transaction. A future function that
-- forgets the "channels only" rule fails here instead of leaking a conversation.
create function private.dm_membership_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if coalesce(current_setting('teamspace.dm_members', true), '') <> 'on'
     and exists (select 1 from public.channel c where c.id = new.channel_id and c.kind <> 'channel') then
    raise exception 'a direct message gains participants only through start_dm and add_dm_participants'
      using errcode = '42501';
  end if;
  return new;
end;
$$;

revoke all on function private.dm_membership_guard() from public, anon, authenticated;

create trigger dm_membership_guard
  before insert on public.channel_member
  for each row execute function private.dm_membership_guard();

-- Q-S9-14: someone joined or left a DM; the others re-read the conversation. Ids only.
create function private.participants_changed_broadcast()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_channel uuid := case when tg_op = 'DELETE' then old.channel_id else new.channel_id end;
begin
  if exists (select 1 from public.channel c where c.id = v_channel and c.kind <> 'channel') then
    perform realtime.send(
      jsonb_build_object('type', 'participants.changed', 'channelId', v_channel, 'v', 1),
      'participants.changed',
      'channel:' || v_channel::text,
      true
    );
  end if;
  return null;
end;
$$;

revoke all on function private.participants_changed_broadcast() from public, anon, authenticated;

create trigger participants_changed_broadcast
  after insert or delete on public.channel_member
  for each row execute function private.participants_changed_broadcast();

-- ── 3 · ChannelView: a DM exists only for its participants ─────────────────────────────────────
-- For a DM the view carries the other people's names as `name` and every participant (the caller
-- included); a non-participant gets null, an admin too (AC-45). Channels are as in Slice 7.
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

  if v_channel.kind <> 'channel' then
    -- AC-45: no preview, no name, no lock for anyone who isn't in the conversation.
    if v_member.user_id is null then
      return null;
    end if;
    return jsonb_build_object(
      'id', v_channel.id,
      'name', coalesce((
        select string_agg(p.display_name, ', ' order by lower(p.display_name), p.id)
          from public.channel_member cm
          join public.profile p on p.id = cm.user_id
         where cm.channel_id = p_channel and cm.user_id <> p_actor
      ), 'Just you'),
      'visibility', v_channel.visibility,
      'kind', v_channel.kind,
      'membership', 'member',
      'participants', coalesce((
        select jsonb_agg(jsonb_build_object(
                 'id', p.id, 'displayName', p.display_name, 'avatarColor', p.avatar_color, 'role', wm.role)
               order by lower(p.display_name), p.id)
          from public.channel_member cm
          join public.profile p on p.id = cm.user_id
          join public.workspace_member wm on wm.workspace_id = v_channel.workspace_id and wm.user_id = cm.user_id
         where cm.channel_id = p_channel
      ), '[]'::jsonb),
      'memberCount', (select count(*) from public.channel_member where channel_id = p_channel),
      'lastSeq', v_channel.last_seq,
      'lastReadSeq', v_member.last_read_seq
    );
  end if;

  v_view := jsonb_build_object(
    'id', v_channel.id,
    'name', v_channel.name,
    'visibility', v_channel.visibility,
    'kind', 'channel',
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


-- ── 4 · the generic channel functions answer "channels only" (ADR-0017) ─────────────────────────────
-- AC-35, BRD §8: names and the 200-channel cap are about channels, not direct messages.
create or replace function public.create_channel(
  p_actor uuid,
  p_workspace uuid,
  p_name text,
  p_visibility text,
  p_topic text default null,
  p_request_id text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_role public.workspace_role;
  v_name text := lower(btrim(coalesce(p_name, '')));
  v_topic text := nullif(btrim(coalesce(p_topic, '')), '');
  v_id uuid;
begin
  select role into v_role
    from public.workspace_member
   where workspace_id = p_workspace and user_id = p_actor;
  -- PRD §2.2 and Q1: guests can't create channels; outsiders can't either.
  if v_role is null or v_role = 'guest' then
    return jsonb_build_object('ok', false, 'code', 'forbidden_role');
  end if;

  -- AC-35: names are stored lowercase, so uniqueness ignores case (Q-S3-1).
  if v_name !~ '^[a-z0-9_-]{1,80}$'
     or p_visibility is null or p_visibility not in ('public', 'private')
     or char_length(coalesce(v_topic, '')) > 250 then
    return jsonb_build_object('ok', false, 'code', 'validation_failed');
  end if;

  -- Serialise creates per workspace so the cap and the name check can't race.
  perform 1 from public.workspace where id = p_workspace for update;

  -- The unique constraint covers deleted channels too (Q-S3-4).
  if exists (select 1 from public.channel where workspace_id = p_workspace and name = v_name and kind = 'channel') then
    return jsonb_build_object('ok', false, 'code', 'channel_name_taken');
  end if;
  -- BRD §8: at most 200 live channels per workspace.
  if (select count(*) from public.channel where workspace_id = p_workspace and kind = 'channel' and deleted_at is null) >= 200 then
    return jsonb_build_object('ok', false, 'code', 'limit_reached');
  end if;

  insert into public.channel (workspace_id, name, visibility, topic, created_by)
  values (p_workspace, v_name, p_visibility::public.channel_visibility, v_topic, p_actor)
  returning id into v_id;

  -- added_by is null: the creator joined themselves (data-model §4.5).
  insert into public.channel_member (channel_id, user_id, workspace_id)
  values (v_id, p_actor, p_workspace);

  insert into public.audit_event (workspace_id, actor_id, action, outcome, target_type, target_id, channel_id, request_id)
  values (p_workspace, p_actor, 'channel.created', 'allowed', 'channel', v_id, v_id, p_request_id);

  return jsonb_build_object('ok', true, 'channel', private.channel_view(p_actor, v_id));
end;
$$;

-- AC-11, AC-45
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

  update public.channel set topic = v_topic where id = p_channel;

  return jsonb_build_object('ok', true, 'channel', private.channel_view(p_actor, p_channel));
end;
$$;

-- AC-06, AC-14 (6), AC-45
create or replace function public.join_channel(p_actor uuid, p_channel uuid, p_request_id text default null)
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
  -- AC-45, R2-4: a direct message is never joinable, an admin included. A participant is simply in it.
  if v_channel.kind <> 'channel' then
    if exists (select 1 from public.channel_member where channel_id = p_channel and user_id = p_actor) then
      return jsonb_build_object('ok', false, 'code', 'already_member');
    end if;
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

-- AC-08, AC-45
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
  -- AC-45: nobody, an admin least of all, adds themselves or anyone to a direct message here.
  if v_channel.kind <> 'channel' then
    if exists (select 1 from public.channel_member where channel_id = p_channel and user_id = p_actor) then
      return jsonb_build_object('ok', false, 'code', 'forbidden_role');
    end if;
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

-- AC-32, AC-45
create or replace function public.request_join(p_actor uuid, p_channel uuid, p_request_id text default null)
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
  -- AC-45: a direct message takes no join requests.
  if v_channel.kind <> 'channel' then
    if exists (select 1 from public.channel_member where channel_id = p_channel and user_id = p_actor) then
      return jsonb_build_object('ok', false, 'code', 'already_member');
    end if;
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

-- AC-29, AC-45: a guest invitation names live channels, never a direct message.
create or replace function public.create_invitation(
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
            where id = any (v_channels) and workspace_id = p_workspace and kind = 'channel' and deleted_at is null)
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

-- AC-14 (2), AC-45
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
  v_parent public.message%rowtype;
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
       or v_parent.deleted_at is not null then
      return jsonb_build_object('ok', false, 'code', 'invalid_parent');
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

-- ── 5 · the DM write functions ─────────────────────────────────────────────────────────────────
-- AC-42, AC-43, AC-44: starts a one-to-one (or returns the existing one) or a group of 3 to 8.
create function public.start_dm(p_actor uuid, p_workspace uuid, p_users uuid[], p_request_id text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_users uuid[] := coalesce(p_users, array[]::uuid[]);
  v_n integer := coalesce(cardinality(p_users), 0);
  v_all uuid[];
  v_id uuid := gen_random_uuid();
  v_key text;
  v_kind public.channel_kind;
  v_created boolean := true;
begin
  if not exists (
    select 1 from public.workspace_member where workspace_id = p_workspace and user_id = p_actor
  ) then
    return jsonb_build_object('ok', false, 'code', 'workspace_not_found');
  end if;

  -- 1 to 7 other people, each once, never the caller (AC-43: 2 to 8 people in all).
  if v_n < 1 or v_n > 7
     or exists (select 1 from unnest(v_users) as u where u is null or u = p_actor)
     or (select count(distinct u) from unnest(v_users) as u) <> v_n then
    return jsonb_build_object('ok', false, 'code', 'validation_failed');
  end if;

  -- AC-44: a person who isn't in the workspace, or whom the caller may not message, is "not found".
  -- In a group the rule holds for every pair, so a guest never meets someone they couldn't DM (AC-09).
  v_all := v_users || p_actor;
  if exists (
    select 1 from unnest(v_users) as u
     where not exists (select 1 from public.workspace_member where workspace_id = p_workspace and user_id = u)
  ) or exists (
    select 1 from unnest(v_all) as a, unnest(v_all) as b
     where a < b and not private.may_message(a, b, p_workspace)
  ) then
    return jsonb_build_object('ok', false, 'code', 'channel_not_found');
  end if;

  perform set_config('teamspace.dm_members', 'on', true);

  if v_n = 1 then
    v_kind := 'dm';
    v_key := least(p_actor, v_users[1])::text || ':' || greatest(p_actor, v_users[1])::text;
    -- AC-42: the unique index decides; whoever loses a race reads the winner's row.
    insert into public.channel (id, workspace_id, name, visibility, kind, dm_key, created_by)
    values (v_id, p_workspace, 'dm-' || replace(v_id::text, '-', ''), 'private', 'dm', v_key, p_actor)
    on conflict (workspace_id, dm_key) where dm_key is not null do nothing;
    if not found then
      select id into v_id from public.channel where workspace_id = p_workspace and dm_key = v_key;
      v_created := false;
    end if;
  else
    v_kind := 'group_dm';
    insert into public.channel (id, workspace_id, name, visibility, kind, created_by)
    values (v_id, p_workspace, 'dm-' || replace(v_id::text, '-', ''), 'private', 'group_dm', p_actor);
  end if;

  if v_created then
    insert into public.channel_member (channel_id, user_id, workspace_id, added_by)
    select v_id, u, p_workspace, case when u = p_actor then null else p_actor end
      from unnest(v_all) as u;

    insert into public.audit_event (workspace_id, actor_id, action, outcome, target_type, target_id, channel_id, request_id, metadata)
    values (p_workspace, p_actor, 'dm.created', 'allowed', 'channel', v_id, v_id, p_request_id,
            jsonb_build_object('kind', v_kind, 'participants', cardinality(v_all)));
  end if;

  perform set_config('teamspace.dm_members', 'off', true);
  return jsonb_build_object('ok', true, 'created', v_created, 'channel', private.channel_view(p_actor, v_id));
end;
$$;

-- AC-43, AC-44: a participant adds people to a group, up to 8 in all. All or nothing.
create function public.add_dm_participants(p_actor uuid, p_channel uuid, p_users uuid[], p_request_id text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_channel public.channel%rowtype;
  v_users uuid[] := coalesce(p_users, array[]::uuid[]);
  v_n integer := coalesce(cardinality(p_users), 0);
  v_all uuid[];
begin
  select * into v_channel from public.channel where id = p_channel and deleted_at is null for update;
  -- AC-45: only a participant may know the conversation exists. An admin outside it is "not found".
  if not found or v_channel.kind = 'channel' or not exists (
    select 1 from public.channel_member where channel_id = p_channel and user_id = p_actor
  ) then
    return jsonb_build_object('ok', false, 'code', 'channel_not_found');
  end if;
  -- Extending a one-to-one would show its history to a third person (Q-S9-7).
  if v_channel.kind = 'dm' then
    return jsonb_build_object('ok', false, 'code', 'forbidden_role');
  end if;

  if v_n < 1 or v_n > 7
     or exists (select 1 from unnest(v_users) as u where u is null)
     or (select count(distinct u) from unnest(v_users) as u) <> v_n then
    return jsonb_build_object('ok', false, 'code', 'validation_failed');
  end if;

  if exists (
    select 1 from unnest(v_users) as u
     where not exists (select 1 from public.workspace_member where workspace_id = v_channel.workspace_id and user_id = u)
  ) then
    return jsonb_build_object('ok', false, 'code', 'channel_not_found');
  end if;
  if exists (select 1 from public.channel_member where channel_id = p_channel and user_id = any (v_users)) then
    return jsonb_build_object('ok', false, 'code', 'already_member');
  end if;

  select array_agg(user_id) || v_users into v_all from public.channel_member where channel_id = p_channel;
  -- AC-44: every new person against everyone who is in already.
  if exists (
    select 1 from unnest(v_users) as n, unnest(v_all) as o
     where n <> o and not private.may_message(n, o, v_channel.workspace_id)
  ) then
    return jsonb_build_object('ok', false, 'code', 'channel_not_found');
  end if;
  if cardinality(v_all) > 8 then
    return jsonb_build_object('ok', false, 'code', 'limit_reached');
  end if;

  perform set_config('teamspace.dm_members', 'on', true);
  insert into public.channel_member (channel_id, user_id, workspace_id, added_by)
  select p_channel, u, v_channel.workspace_id, p_actor from unnest(v_users) as u;

  insert into public.audit_event (workspace_id, actor_id, action, outcome, target_type, target_id, channel_id, request_id)
  select v_channel.workspace_id, p_actor, 'dm.participant_added', 'allowed', 'member', u, p_channel, p_request_id
    from unnest(v_users) as u;

  perform set_config('teamspace.dm_members', 'off', true);
  return jsonb_build_object('ok', true, 'channel', private.channel_view(p_actor, p_channel));
end;
$$;

-- AC-10, AC-15, AC-43: leaving. A group participant leaves and the conversation stays for the
-- others; the last one out deletes it. A one-to-one can't be left (Q-S9-6).
create or replace function public.leave_channel(p_actor uuid, p_channel uuid, p_request_id text default null)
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

  if v_channel.kind <> 'channel' then
    if not exists (select 1 from public.channel_member where channel_id = p_channel and user_id = p_actor) then
      return jsonb_build_object('ok', false, 'code', 'channel_not_found'); -- AC-45
    end if;
    if v_channel.kind = 'dm' then
      return jsonb_build_object('ok', false, 'code', 'forbidden_role');
    end if;
    perform 1 from public.channel where id = p_channel for update; -- the last one out can't race another
    delete from public.channel_member where channel_id = p_channel and user_id = p_actor;
    insert into public.audit_event (workspace_id, actor_id, action, outcome, target_type, target_id, channel_id, request_id)
    values (v_channel.workspace_id, p_actor, 'dm.left', 'allowed', 'channel', p_channel, p_channel, p_request_id);
    if not exists (select 1 from public.channel_member where channel_id = p_channel) then
      update public.channel set deleted_at = now() where id = p_channel;
    end if;
    return jsonb_build_object('ok', true);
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

revoke all on function public.start_dm(uuid, uuid, uuid[], text) from public, anon, authenticated;
revoke all on function public.add_dm_participants(uuid, uuid, uuid[], text) from public, anon, authenticated;
grant execute on function public.start_dm(uuid, uuid, uuid[], text) to service_role;
grant execute on function public.add_dm_participants(uuid, uuid, uuid[], text) to service_role;

-- ── 6 · the sidebar: channels as before, conversations from dm_state ───────────────────────────
-- sidebar_state keeps its signature and lists channels only, so the previous release's client never
-- shows a DM as a channel named dm-… during a deploy.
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

-- AC-23, AC-26, AC-45: the caller's conversations with the same unread and mention rules as
-- sidebar_state, the other participants, newest activity first. security invoker, so RLS applies.
create function public.dm_state(ws uuid)
returns table (
  id uuid,
  kind public.channel_kind,
  unread_count integer,
  mention_count integer,
  participants jsonb,
  last_activity timestamptz
)
language sql
stable
security invoker
set search_path = ''
as $$
  select c.id, c.kind,
         (select count(*)::integer
            from public.message m
           where m.channel_id = c.id
             and m.parent_id is null
             and m.seq > cm.last_read_seq
             and m.author_id <> (select auth.uid())
             and m.deleted_at is null),
         (select count(*)::integer
            from public.message_mention mm
            join public.message m on m.id = mm.message_id
           where mm.channel_id = c.id
             and mm.user_id = (select auth.uid())
             and mm.seen_at is null
             and m.deleted_at is null),
         coalesce((
           select jsonb_agg(jsonb_build_object(
                    'id', p.id, 'displayName', p.display_name, 'avatarColor', p.avatar_color, 'role', wm.role)
                  order by lower(p.display_name), p.id)
             from public.channel_member o
             join public.profile p on p.id = o.user_id
             left join public.workspace_member wm on wm.workspace_id = c.workspace_id and wm.user_id = o.user_id
            where o.channel_id = c.id and o.user_id <> (select auth.uid())
         ), '[]'::jsonb),
         coalesce((select max(m.created_at) from public.message m where m.channel_id = c.id), c.created_at) as last_activity
    from public.channel c
    join public.channel_member cm on cm.channel_id = c.id and cm.user_id = (select auth.uid())
   where c.workspace_id = ws
     and c.kind <> 'channel'
     and c.deleted_at is null
   order by last_activity desc, c.id;
$$;

-- AC-42, AC-44: people the caller may message whose name starts with the prefix, at most 20. A
-- guest the caller shares no channel with never appears, so the dialog can't offer what the server
-- would answer "not found" to. security invoker: profile and workspace_member RLS apply too.
create function public.dm_candidates(ws uuid, prefix text)
returns table (id uuid, display_name text, avatar_color integer, role public.workspace_role)
language sql
stable
security invoker
set search_path = ''
as $$
  select p.id, p.display_name, p.avatar_color::integer, wm.role
    from public.workspace_member wm
    join public.profile p on p.id = wm.user_id
   where wm.workspace_id = dm_candidates.ws
     and private.can_message(wm.user_id, wm.workspace_id)
     and lower(p.display_name) like
         replace(replace(replace(lower(coalesce(dm_candidates.prefix, '')), '\', '\\'), '%', '\%'), '_', '\_') || '%'
   order by lower(p.display_name), p.id
   limit 20;
$$;

revoke all on function public.dm_state(uuid) from public, anon;
revoke all on function public.dm_candidates(uuid, text) from public, anon;
grant execute on function public.dm_state(uuid) to authenticated, service_role;
grant execute on function public.dm_candidates(uuid, text) to authenticated, service_role;
