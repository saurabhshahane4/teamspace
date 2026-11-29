-- Slice 14 · settings (docs/plans/slice-14.md §3.1, §5; docs/data-model.md §4.1, §4.3, §4.3a, §4.5a,
-- §4.7i, §5, §6, §7; ADR-0021; AC-65 to AC-72). The new tables ship with their RLS, SELECT-only
-- grants and pgTAP (security rule 2). The write functions return { ok: false, code } instead of
-- raising (ADR-0004). Expand only: every column is nullable or has a default, nothing is dropped.
-- The file name is later than the Slice 13 migration on purpose (`supabase migration new` took the
-- clock time, which sorts earlier); see the plan, §2 notes.

-- ── 1 · profile: avatar, theme, density, notification kinds ──────────────────────────────────
alter table public.profile
  add column avatar_path text,
  add column avatar_updated_at timestamptz,
  add column theme text not null default 'system',
  add column density text not null default 'comfortable',
  add column notify_dms boolean not null default true,
  add column notify_mentions boolean not null default true,
  add column notify_replies boolean not null default true,
  add constraint profile_theme_check check (theme in ('system', 'light', 'dark')),
  add constraint profile_density_check check (density in ('comfortable', 'compact')),
  add constraint profile_avatar_path_check check (avatar_path is null or char_length(avatar_path) <= 200);

alter table public.workspace_member add column last_active_at timestamptz;

-- The private bucket for avatars: no policy for anon or authenticated, so only the /api routes
-- (service role) can write, delete or sign (security rule 1, ADR-0020). 5 MiB, three image types.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('avatars', 'avatars', false, 5242880, array['image/webp', 'image/png', 'image/jpeg'])
on conflict (id) do update
  set public = false, file_size_limit = 5242880, allowed_mime_types = array['image/webp', 'image/png', 'image/jpeg'];

-- ── 2 · deactivation: the rows move out of the live tables (plan §5.2) ───────────────────────
create table public.workspace_member_deactivated (
  workspace_id uuid not null references public.workspace (id) on delete cascade,
  user_id uuid not null references public.profile (id) on delete cascade,
  role public.workspace_role not null,
  joined_at timestamptz not null,
  last_active_at timestamptz,
  deactivated_at timestamptz not null default now(),
  deactivated_by uuid references public.profile (id) on delete set null,
  primary key (workspace_id, user_id)
);
create index workspace_member_deactivated_user_idx on public.workspace_member_deactivated (user_id);

create table public.channel_member_dormant (
  channel_id uuid not null references public.channel (id) on delete cascade,
  user_id uuid not null references public.profile (id) on delete cascade,
  workspace_id uuid not null references public.workspace (id) on delete cascade,
  added_by uuid references public.profile (id) on delete set null,
  joined_at timestamptz not null,
  last_read_seq bigint not null default 0,
  set_aside_at timestamptz not null default now(),
  primary key (channel_id, user_id)
);
create index channel_member_dormant_user_idx on public.channel_member_dormant (user_id, workspace_id);

alter table public.workspace_member_deactivated enable row level security;
alter table public.channel_member_dormant enable row level security;
revoke all on table public.workspace_member_deactivated, public.channel_member_dormant from anon, authenticated;
grant select on table public.workspace_member_deactivated, public.channel_member_dormant to authenticated;

-- A guest who shares a (dormant) channel with `other`, a non-guest member of the workspace, or the
-- person themselves may read the deactivated row (the "deactivated" label, and the notice).
create function private.sees_deactivated(other uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
      from public.workspace_member_deactivated d
      join public.workspace_member me
        on me.workspace_id = d.workspace_id and me.user_id = (select auth.uid())
     where d.user_id = other
       and (
         me.role <> 'guest'
         or exists (
           select 1
             from public.channel_member_dormant dm
             join public.channel_member cm on cm.channel_id = dm.channel_id and cm.user_id = me.user_id
            where dm.user_id = other and dm.workspace_id = d.workspace_id
         )
       )
  );
$$;

-- The profile rule of AC-09 without the deactivated exception: the caller is the person, shares a
-- workspace with them as a non-guest, or shares a channel. Status and do-not-disturb use it.
create function private.can_see_person(other uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select other = (select auth.uid()) or private.shares_workspace(other) or private.shares_channel(other);
$$;

revoke all on function private.sees_deactivated(uuid), private.can_see_person(uuid) from public, anon;
grant execute on function private.sees_deactivated(uuid), private.can_see_person(uuid) to authenticated, service_role;

create policy profile_select_deactivated on public.profile
  for select to authenticated
  using (private.sees_deactivated(id));

create policy workspace_member_deactivated_select on public.workspace_member_deactivated
  for select to authenticated
  using (
    user_id = (select auth.uid())
    or private.ws_role(workspace_id) in ('member', 'admin')
    or private.sees_deactivated(user_id)
  );

-- Status and do not disturb stop showing for a person the viewer can only see because they were
-- deactivated (docs/data-model.md §6).
drop policy user_status_select on public.user_status;
create policy user_status_select on public.user_status
  for select to authenticated
  using (
    (clear_at is null or clear_at > now())
    and (user_id = (select auth.uid()) or private.can_see_person(user_id))
  );

drop policy do_not_disturb_select on public.do_not_disturb;
create policy do_not_disturb_select on public.do_not_disturb
  for select to authenticated
  using (
    (until is null or until > now())
    and (user_id = (select auth.uid()) or private.can_see_person(user_id))
  );

-- ── 3 · the do-not-disturb schedule (AC-67, Q-S14-15) ────────────────────────────────────────
create table public.dnd_schedule (
  user_id uuid primary key references public.profile (id) on delete cascade,
  enabled boolean not null,
  days smallint[] not null,
  start_minute smallint not null check (start_minute between 0 and 1439),
  end_minute smallint not null check (end_minute between 0 and 1439),
  updated_at timestamptz not null default now(),
  check (cardinality(days) <= 7 and days <@ array[0, 1, 2, 3, 4, 5, 6]::smallint[])
);
alter table public.dnd_schedule enable row level security;
revoke all on table public.dnd_schedule from anon, authenticated;
grant select on table public.dnd_schedule to authenticated;

create policy dnd_schedule_select on public.dnd_schedule
  for select to authenticated
  using (user_id = (select auth.uid()) or private.can_see_person(user_id));

create trigger dnd_schedule_broadcast
  after insert or update or delete on public.dnd_schedule
  for each row execute function private.dnd_broadcast();

-- ── 4 · workspace.renamed ────────────────────────────────────────────────────────────────────
create function private.workspace_renamed_broadcast()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform realtime.send(
    jsonb_build_object('type', 'workspace.renamed', 'workspaceId', new.id, 'v', 1),
    'workspace.renamed',
    'workspace:' || new.id::text,
    true
  );
  return null;
end;
$$;
revoke all on function private.workspace_renamed_broadcast() from public, anon, authenticated;

create trigger workspace_renamed_broadcast
  after update of name on public.workspace
  for each row when (old.name is distinct from new.name)
  execute function private.workspace_renamed_broadcast();

-- ── 5 · write functions (service role only) ──────────────────────────────────────────────────
create function public.rename_workspace(p_actor uuid, p_workspace uuid, p_name text, p_request_id text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_name text := btrim(coalesce(p_name, ''));
  v_old text;
begin
  if not exists (
    select 1 from public.workspace_member
     where workspace_id = p_workspace and user_id = p_actor and role = 'admin'
  ) then
    return jsonb_build_object('ok', false, 'code', 'forbidden_role');
  end if;
  if char_length(v_name) not between 1 and 80 or v_name ~ '[[:cntrl:]]' then
    return jsonb_build_object('ok', false, 'code', 'validation_failed');
  end if;
  select name into v_old from public.workspace where id = p_workspace for update;
  if v_old is distinct from v_name then
    update public.workspace set name = v_name where id = p_workspace;
    insert into public.audit_event (workspace_id, actor_id, action, outcome, target_type, target_id, request_id, metadata)
    values (p_workspace, p_actor, 'workspace.renamed', 'allowed', 'workspace', p_workspace, p_request_id,
            jsonb_build_object('from', v_old, 'to', v_name));
  end if;
  return jsonb_build_object('ok', true, 'name', v_name);
end;
$$;

-- The last admin can't leave the admin set, whoever asks and however many ask at once: every
-- change to the set takes the workspace's advisory lock first, then counts (plan §6).
create function public.set_member_role(
  p_actor uuid, p_workspace uuid, p_user uuid, p_role text, p_request_id text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_target public.workspace_role;
begin
  perform pg_advisory_xact_lock(hashtextextended('ws-admins:' || p_workspace::text, 0));
  if not exists (
    select 1 from public.workspace_member
     where workspace_id = p_workspace and user_id = p_actor and role = 'admin'
  ) then
    return jsonb_build_object('ok', false, 'code', 'forbidden_role');
  end if;
  if p_role is null or p_role not in ('member', 'admin') then
    return jsonb_build_object('ok', false, 'code', 'validation_failed');
  end if;
  select role into v_target from public.workspace_member where workspace_id = p_workspace and user_id = p_user;
  if v_target is null then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  if v_target = 'guest' then -- Q-S14-8
    return jsonb_build_object('ok', false, 'code', 'validation_failed');
  end if;
  if v_target::text = p_role then
    return jsonb_build_object('ok', true, 'role', p_role, 'status', 'active');
  end if;
  if v_target = 'admin' and (
    select count(*) from public.workspace_member where workspace_id = p_workspace and role = 'admin'
  ) <= 1 then
    insert into public.audit_event (workspace_id, actor_id, action, outcome, target_type, target_id, reason, request_id, metadata)
    values (p_workspace, p_actor, 'member.denied', 'denied', 'member', p_user, 'last_admin', p_request_id,
            jsonb_build_object('operation', 'role'));
    return jsonb_build_object('ok', false, 'code', 'last_admin');
  end if;
  update public.workspace_member set role = p_role::public.workspace_role
   where workspace_id = p_workspace and user_id = p_user;
  insert into public.audit_event (workspace_id, actor_id, action, outcome, target_type, target_id, request_id, metadata)
  values (p_workspace, p_actor, 'member.role_changed', 'allowed', 'member', p_user, p_request_id,
          jsonb_build_object('from', v_target::text, 'to', p_role));
  return jsonb_build_object('ok', true, 'role', p_role, 'status', 'active');
end;
$$;

create function public.set_member_status(
  p_actor uuid, p_workspace uuid, p_user uuid, p_active boolean, p_request_id text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.workspace_member%rowtype;
  v_dead public.workspace_member_deactivated%rowtype;
begin
  perform pg_advisory_xact_lock(hashtextextended('ws-admins:' || p_workspace::text, 0));
  if not exists (
    select 1 from public.workspace_member
     where workspace_id = p_workspace and user_id = p_actor and role = 'admin'
  ) then
    return jsonb_build_object('ok', false, 'code', 'forbidden_role');
  end if;
  if p_active is null then
    return jsonb_build_object('ok', false, 'code', 'validation_failed');
  end if;

  if not p_active then
    if p_actor = p_user then -- Q-S14-9
      return jsonb_build_object('ok', false, 'code', 'validation_failed');
    end if;
    select * into v_row from public.workspace_member where workspace_id = p_workspace and user_id = p_user;
    if not found then
      if exists (select 1 from public.workspace_member_deactivated where workspace_id = p_workspace and user_id = p_user) then
        return jsonb_build_object('ok', true, 'role', (select role::text from public.workspace_member_deactivated
                                   where workspace_id = p_workspace and user_id = p_user), 'status', 'deactivated');
      end if;
      return jsonb_build_object('ok', false, 'code', 'not_found');
    end if;
    if v_row.role = 'admin' and (
      select count(*) from public.workspace_member where workspace_id = p_workspace and role = 'admin'
    ) <= 1 then
      insert into public.audit_event (workspace_id, actor_id, action, outcome, target_type, target_id, reason, request_id, metadata)
      values (p_workspace, p_actor, 'member.denied', 'denied', 'member', p_user, 'last_admin', p_request_id,
              jsonb_build_object('operation', 'status'));
      return jsonb_build_object('ok', false, 'code', 'last_admin');
    end if;

    -- Move the rows aside: with no row in the live tables, every policy and function that trusts
    -- them answers "not a member" (plan §5.1).
    insert into public.workspace_member_deactivated
      (workspace_id, user_id, role, joined_at, last_active_at, deactivated_by)
    values (v_row.workspace_id, v_row.user_id, v_row.role, v_row.joined_at, v_row.last_active_at, p_actor);
    insert into public.channel_member_dormant (channel_id, user_id, workspace_id, added_by, joined_at, last_read_seq)
    select cm.channel_id, cm.user_id, cm.workspace_id, cm.added_by, cm.joined_at, cm.last_read_seq
      from public.channel_member cm
     where cm.workspace_id = p_workspace and cm.user_id = p_user;
    delete from public.channel_member where workspace_id = p_workspace and user_id = p_user;
    delete from public.workspace_member where workspace_id = p_workspace and user_id = p_user;
    update public.join_request set status = 'cancelled'
     where workspace_id = p_workspace and requester_id = p_user and status = 'pending';
    update public.profile set last_workspace_id = null where id = p_user and last_workspace_id = p_workspace;

    insert into public.audit_event (workspace_id, actor_id, action, outcome, target_type, target_id, request_id, metadata)
    values (p_workspace, p_actor, 'member.deactivated', 'allowed', 'member', p_user, p_request_id,
            jsonb_build_object('role', v_row.role::text));
    perform realtime.send(
      jsonb_build_object('type', 'access.changed', 'workspaceId', p_workspace, 'change', 'deactivated', 'v', 1),
      'access.changed', 'user:' || p_user::text, true
    );
    return jsonb_build_object('ok', true, 'role', v_row.role::text, 'status', 'deactivated');
  end if;

  select * into v_dead from public.workspace_member_deactivated where workspace_id = p_workspace and user_id = p_user;
  if not found then
    select role into v_row.role from public.workspace_member where workspace_id = p_workspace and user_id = p_user;
    if v_row.role is not null then
      return jsonb_build_object('ok', true, 'role', v_row.role::text, 'status', 'active');
    end if;
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  if (select count(*) from public.workspace_member where workspace_id = p_workspace) >= 500 then
    return jsonb_build_object('ok', false, 'code', 'limit_reached');
  end if;

  insert into public.workspace_member (workspace_id, user_id, role, joined_at, last_active_at)
  values (v_dead.workspace_id, v_dead.user_id, v_dead.role, v_dead.joined_at, v_dead.last_active_at);
  -- A direct message gains participants only through its own functions (dm_membership_guard); the
  -- restore is the one other way, and it is switched on for this transaction only.
  perform set_config('teamspace.dm_members', 'on', true);
  insert into public.channel_member (channel_id, user_id, workspace_id, added_by, joined_at, last_read_seq)
  select d.channel_id, d.user_id, d.workspace_id, d.added_by, d.joined_at, d.last_read_seq
    from public.channel_member_dormant d
    join public.channel c on c.id = d.channel_id and c.deleted_at is null
   where d.workspace_id = p_workspace and d.user_id = p_user
  on conflict do nothing;
  perform set_config('teamspace.dm_members', '', true);
  delete from public.channel_member_dormant where workspace_id = p_workspace and user_id = p_user;
  delete from public.workspace_member_deactivated where workspace_id = p_workspace and user_id = p_user;

  insert into public.audit_event (workspace_id, actor_id, action, outcome, target_type, target_id, request_id, metadata)
  values (p_workspace, p_actor, 'member.reactivated', 'allowed', 'member', p_user, p_request_id,
          jsonb_build_object('role', v_dead.role::text));
  perform realtime.send(
    jsonb_build_object('type', 'access.changed', 'workspaceId', p_workspace, 'change', 'reactivated', 'v', 1),
    'access.changed', 'user:' || p_user::text, true
  );
  return jsonb_build_object('ok', true, 'role', v_dead.role::text, 'status', 'active');
end;
$$;

-- The heartbeat: records activity (at most every 5 minutes) and tells a deactivated person why.
create function public.touch_member(p_actor uuid, p_workspace uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_role public.workspace_role;
begin
  select role into v_role from public.workspace_member where workspace_id = p_workspace and user_id = p_actor;
  if v_role is null then
    if exists (select 1 from public.workspace_member_deactivated where workspace_id = p_workspace and user_id = p_actor) then
      return jsonb_build_object('ok', false, 'code', 'member_deactivated');
    end if;
    return jsonb_build_object('ok', false, 'code', 'workspace_not_found');
  end if;
  update public.workspace_member set last_active_at = now()
   where workspace_id = p_workspace and user_id = p_actor
     and (last_active_at is null or last_active_at < now() - interval '5 minutes');
  return jsonb_build_object('ok', true, 'role', v_role::text);
end;
$$;

-- Everyone in the workspace for the Members screen, with the email from auth.users; admins only.
create function public.list_members(p_actor uuid, p_workspace uuid, p_q text default null)
returns table (
  user_id uuid, display_name text, email text, role public.workspace_role,
  status text, last_active_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
  with needle as (
    select '%' || replace(replace(replace(lower(btrim(coalesce(p_q, ''))), '\', '\\'), '%', '\%'), '_', '\_') || '%' as pattern
  ), everyone as (
    select wm.user_id, wm.role, 'active'::text as status, wm.last_active_at
      from public.workspace_member wm where wm.workspace_id = p_workspace
    union all
    select d.user_id, d.role, 'deactivated'::text, d.last_active_at
      from public.workspace_member_deactivated d where d.workspace_id = p_workspace
  )
  select e.user_id, p.display_name, u.email::text, e.role, e.status, e.last_active_at
    from everyone e
    join public.profile p on p.id = e.user_id
    join auth.users u on u.id = e.user_id
    cross join needle n
   where exists (
           select 1 from public.workspace_member a
            where a.workspace_id = p_workspace and a.user_id = p_actor and a.role = 'admin')
     and (n.pattern = '%%'
          or lower(p.display_name) like n.pattern
          or lower(u.email) like n.pattern)
   order by lower(p.display_name), e.user_id;
$$;

-- update_profile now takes displayName too (AC-66). Everything else is as in Slice 13.
create or replace function public.update_profile(p_actor uuid, p_patch jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.profile%rowtype;
  v_name text;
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
  v_name := v_row.display_name;
  v_title := v_row.title;
  v_zone := v_row.time_zone;

  if p_patch ? 'displayName' then
    if jsonb_typeof(p_patch -> 'displayName') <> 'string' then
      return jsonb_build_object('ok', false, 'code', 'validation_failed');
    end if;
    v_name := btrim(p_patch ->> 'displayName');
    if char_length(v_name) not between 1 and 80 or v_name ~ '[[:cntrl:]]' then
      return jsonb_build_object('ok', false, 'code', 'validation_failed');
    end if;
  end if;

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

  update public.profile set display_name = v_name, title = v_title, time_zone = v_zone where id = p_actor;
  return jsonb_build_object('ok', true, 'displayName', v_name, 'title', v_title, 'timeZone', v_zone);
end;
$$;

create function public.set_avatar(p_actor uuid, p_path text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_previous text;
  v_at timestamptz := now();
begin
  if p_actor is null or p_path is null
     or p_path !~ ('^' || p_actor::text || '/[A-Za-z0-9_-]{1,64}\.(webp|png|jpg)$') then
    return jsonb_build_object('ok', false, 'code', 'validation_failed');
  end if;
  select avatar_path into v_previous from public.profile where id = p_actor for update;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'validation_failed');
  end if;
  update public.profile set avatar_path = p_path, avatar_updated_at = v_at where id = p_actor;
  return jsonb_build_object('ok', true, 'previous', v_previous, 'avatarUpdatedAt', v_at);
end;
$$;

create function public.clear_avatar(p_actor uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_previous text;
begin
  select avatar_path into v_previous from public.profile where id = p_actor for update;
  update public.profile set avatar_path = null, avatar_updated_at = null where id = p_actor;
  return jsonb_build_object('ok', true, 'previous', v_previous);
end;
$$;

create function public.update_preferences(p_actor uuid, p_patch jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.profile%rowtype;
  v_key text;
begin
  if p_actor is null or p_patch is null or jsonb_typeof(p_patch) <> 'object' then
    return jsonb_build_object('ok', false, 'code', 'validation_failed');
  end if;
  select * into v_row from public.profile where id = p_actor for update;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'validation_failed');
  end if;
  for v_key in select jsonb_object_keys(p_patch) loop
    if v_key not in ('theme', 'density', 'notifyDms', 'notifyMentions', 'notifyReplies') then
      return jsonb_build_object('ok', false, 'code', 'validation_failed');
    end if;
  end loop;
  if p_patch ? 'theme' then
    if jsonb_typeof(p_patch -> 'theme') <> 'string' or (p_patch ->> 'theme') not in ('system', 'light', 'dark') then
      return jsonb_build_object('ok', false, 'code', 'validation_failed');
    end if;
    v_row.theme := p_patch ->> 'theme';
  end if;
  if p_patch ? 'density' then
    if jsonb_typeof(p_patch -> 'density') <> 'string' or (p_patch ->> 'density') not in ('comfortable', 'compact') then
      return jsonb_build_object('ok', false, 'code', 'validation_failed');
    end if;
    v_row.density := p_patch ->> 'density';
  end if;
  if p_patch ? 'notifyDms' then
    if jsonb_typeof(p_patch -> 'notifyDms') <> 'boolean' then
      return jsonb_build_object('ok', false, 'code', 'validation_failed');
    end if;
    v_row.notify_dms := (p_patch ->> 'notifyDms')::boolean;
  end if;
  if p_patch ? 'notifyMentions' then
    if jsonb_typeof(p_patch -> 'notifyMentions') <> 'boolean' then
      return jsonb_build_object('ok', false, 'code', 'validation_failed');
    end if;
    v_row.notify_mentions := (p_patch ->> 'notifyMentions')::boolean;
  end if;
  if p_patch ? 'notifyReplies' then
    if jsonb_typeof(p_patch -> 'notifyReplies') <> 'boolean' then
      return jsonb_build_object('ok', false, 'code', 'validation_failed');
    end if;
    v_row.notify_replies := (p_patch ->> 'notifyReplies')::boolean;
  end if;
  update public.profile
     set theme = v_row.theme, density = v_row.density, notify_dms = v_row.notify_dms,
         notify_mentions = v_row.notify_mentions, notify_replies = v_row.notify_replies
   where id = p_actor;
  return jsonb_build_object('ok', true, 'theme', v_row.theme, 'density', v_row.density,
    'notifyDms', v_row.notify_dms, 'notifyMentions', v_row.notify_mentions, 'notifyReplies', v_row.notify_replies);
end;
$$;

create function public.set_dnd_schedule(p_actor uuid, p_patch jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_enabled boolean;
  v_days smallint[];
  v_start smallint;
  v_end smallint;
  v_day jsonb;
  v_text text;
begin
  if p_actor is null or p_patch is null or jsonb_typeof(p_patch) <> 'object'
     or jsonb_typeof(p_patch -> 'enabled') is distinct from 'boolean'
     or jsonb_typeof(p_patch -> 'days') is distinct from 'array' then
    return jsonb_build_object('ok', false, 'code', 'validation_failed');
  end if;
  v_enabled := (p_patch ->> 'enabled')::boolean;
  v_days := array[]::smallint[];
  for v_day in select * from jsonb_array_elements(p_patch -> 'days') loop
    if jsonb_typeof(v_day) <> 'number' or (v_day #>> '{}') !~ '^[0-6]$' then
      return jsonb_build_object('ok', false, 'code', 'validation_failed');
    end if;
    if (v_day #>> '{}')::smallint = any (v_days) then
      return jsonb_build_object('ok', false, 'code', 'validation_failed');
    end if;
    v_days := v_days || (v_day #>> '{}')::smallint;
  end loop;
  foreach v_text in array array[p_patch ->> 'start', p_patch ->> 'end'] loop
    if v_text is null or v_text !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' then
      return jsonb_build_object('ok', false, 'code', 'validation_failed');
    end if;
  end loop;
  v_start := split_part(p_patch ->> 'start', ':', 1)::smallint * 60 + split_part(p_patch ->> 'start', ':', 2)::smallint;
  v_end := split_part(p_patch ->> 'end', ':', 1)::smallint * 60 + split_part(p_patch ->> 'end', ':', 2)::smallint;
  if v_enabled and (cardinality(v_days) = 0 or v_start = v_end) then
    return jsonb_build_object('ok', false, 'code', 'validation_failed');
  end if;
  insert into public.dnd_schedule (user_id, enabled, days, start_minute, end_minute)
  values (p_actor, v_enabled, v_days, v_start, v_end)
  on conflict (user_id) do update
    set enabled = excluded.enabled, days = excluded.days, start_minute = excluded.start_minute,
        end_minute = excluded.end_minute, updated_at = now();
  return jsonb_build_object('ok', true);
end;
$$;

-- No way back in through an old invitation: an admin has to reactivate (Q-S14-6).
create or replace function public.accept_invitation(p_user uuid, p_token_hash bytea, p_request_id text default null)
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
  if exists (select 1 from public.workspace_member_deactivated where workspace_id = v_inv.workspace_id and user_id = p_user) then
    return jsonb_build_object('ok', false, 'code', 'member_deactivated');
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

-- ── 6 · grants of the new functions: the service role only ───────────────────────────────────
revoke all on function
  public.rename_workspace(uuid, uuid, text, text),
  public.set_member_role(uuid, uuid, uuid, text, text),
  public.set_member_status(uuid, uuid, uuid, boolean, text),
  public.touch_member(uuid, uuid),
  public.list_members(uuid, uuid, text),
  public.set_avatar(uuid, text),
  public.clear_avatar(uuid),
  public.update_preferences(uuid, jsonb),
  public.set_dnd_schedule(uuid, jsonb)
  from public, anon, authenticated;
grant execute on function
  public.rename_workspace(uuid, uuid, text, text),
  public.set_member_role(uuid, uuid, uuid, text, text),
  public.set_member_status(uuid, uuid, uuid, boolean, text),
  public.touch_member(uuid, uuid),
  public.list_members(uuid, uuid, text),
  public.set_avatar(uuid, text),
  public.clear_avatar(uuid),
  public.update_preferences(uuid, jsonb),
  public.set_dnd_schedule(uuid, jsonb)
  to service_role;
