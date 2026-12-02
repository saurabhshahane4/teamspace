-- Slice 17 · Sidebar sections (docs/plans/slice-17.md; PRD §4.17, AC-83 to AC-85; ADR-0024).
-- Personal sidebar data: stars, personal sections, which section a conversation sits in, and which
-- sections are collapsed. Every table is private to its owner, SELECT only for `authenticated`;
-- stars and placements also need the owner to be able to read the conversation now, so a
-- conversation they lost access to drops out of every section by RLS (AC-84). Writes go through
-- the definer functions below, service_role only (security rule 1). Each write tells the person's
-- other tabs and devices with `sidebar.changed` on `user:{id}`, which carries the workspace id only.

-- §4.7j · personal sections (AC-85). At most 20 per person per workspace, names 1 to 40 characters,
-- unique per person and workspace regardless of case.
create table public.sidebar_section (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profile (id) on delete cascade,
  workspace_id uuid not null references public.workspace (id) on delete cascade,
  name text not null,
  collapsed boolean not null default false,
  created_at timestamptz not null default now(),
  constraint sidebar_section_name_check
    check (char_length(name) between 1 and 40 and name = btrim(name) and name !~ '[[:cntrl:]]'),
  -- The target of sidebar_placement's owner-matching foreign key.
  constraint sidebar_section_owner_key unique (id, user_id)
);

create unique index sidebar_section_name_key
  on public.sidebar_section (user_id, workspace_id, lower(name));
create index sidebar_section_owner_idx
  on public.sidebar_section (user_id, workspace_id, created_at);

alter table public.sidebar_section enable row level security;
revoke all on table public.sidebar_section from anon, authenticated;
grant select on table public.sidebar_section to authenticated;

-- Own rows, while the owner is still in the workspace (a deactivated person reads nothing, AC-71).
create policy sidebar_section_select on public.sidebar_section
  for select to authenticated
  using (user_id = (select auth.uid()) and private.ws_role(workspace_id) is not null);

-- §4.7k · starred conversations (AC-84).
create table public.sidebar_star (
  user_id uuid not null references public.profile (id) on delete cascade,
  channel_id uuid not null references public.channel (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, channel_id)
);

alter table public.sidebar_star enable row level security;
revoke all on table public.sidebar_star from anon, authenticated;
grant select on table public.sidebar_star to authenticated;

create policy sidebar_star_select on public.sidebar_star
  for select to authenticated
  using (user_id = (select auth.uid()) and private.can_read_channel(channel_id));

-- §4.7l · which personal section a conversation sits in (AC-85). No row: Channels or Direct
-- messages. Deleting a section deletes its rows, so its conversations go back there.
create table public.sidebar_placement (
  user_id uuid not null references public.profile (id) on delete cascade,
  channel_id uuid not null references public.channel (id) on delete cascade,
  section_id uuid not null,
  created_at timestamptz not null default now(),
  primary key (user_id, channel_id),
  -- A placement can only point at a section of the same person.
  constraint sidebar_placement_section_fkey foreign key (section_id, user_id)
    references public.sidebar_section (id, user_id) on delete cascade
);

create index sidebar_placement_section_idx on public.sidebar_placement (section_id);

alter table public.sidebar_placement enable row level security;
revoke all on table public.sidebar_placement from anon, authenticated;
grant select on table public.sidebar_placement to authenticated;

create policy sidebar_placement_select on public.sidebar_placement
  for select to authenticated
  using (user_id = (select auth.uid()) and private.can_read_channel(channel_id));

-- §4.7m · collapsed built-in sections (AC-83). A row means collapsed. Personal sections keep their
-- state in sidebar_section.collapsed.
create table public.sidebar_collapsed (
  user_id uuid not null references public.profile (id) on delete cascade,
  workspace_id uuid not null references public.workspace (id) on delete cascade,
  section text not null check (section in ('starred', 'channels', 'dms')),
  created_at timestamptz not null default now(),
  primary key (user_id, workspace_id, section)
);

alter table public.sidebar_collapsed enable row level security;
revoke all on table public.sidebar_collapsed from anon, authenticated;
grant select on table public.sidebar_collapsed to authenticated;

create policy sidebar_collapsed_select on public.sidebar_collapsed
  for select to authenticated
  using (user_id = (select auth.uid()) and private.ws_role(workspace_id) is not null);

-- `sidebar.changed` on the person's own topic: their other tabs and devices re-read the four
-- tables under RLS. The payload is the workspace id only (security rule 3).
create function private.sidebar_changed(p_user uuid, p_workspace uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform realtime.send(
    jsonb_build_object('type', 'sidebar.changed', 'workspaceId', p_workspace, 'v', 1),
    'sidebar.changed',
    'user:' || p_user::text,
    true
  );
end;
$$;

revoke all on function private.sidebar_changed(uuid, uuid) from public, anon, authenticated;

-- A section name after trimming, or null when it breaks the rule (1 to 40, no control characters).
create function private.sidebar_section_name(p_name text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when p_name is null then null
    when char_length(btrim(p_name)) not between 1 and 40 then null
    when btrim(p_name) ~ '[[:cntrl:]]' then null
    else btrim(p_name)
  end;
$$;

revoke all on function private.sidebar_section_name(text) from public, anon, authenticated;

-- The checks shared by star and move: the actor can read the conversation (else channel_not_found,
-- so an outsider learns nothing, AC-37, AC-45) and is in it (not_a_member: a public channel they
-- can read without joining). Returns null when allowed, or the error code.
create function private.sidebar_conversation_denied(p_actor uuid, p_channel uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when p_channel is null or not private.actor_can_read_channel(p_actor, p_channel)
      then 'channel_not_found'
    when not exists (
      select 1 from public.channel_member cm where cm.channel_id = p_channel and cm.user_id = p_actor
    ) then 'not_a_member'
  end;
$$;

revoke all on function private.sidebar_conversation_denied(uuid, uuid) from public, anon, authenticated;

-- AC-84: stars or unstars a channel or conversation for the actor. Idempotent (`changed`).
create function public.set_sidebar_star(p_actor uuid, p_channel uuid, p_starred boolean)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_denied text;
  v_rows integer;
begin
  v_denied := private.sidebar_conversation_denied(p_actor, p_channel);
  if v_denied is not null then
    return jsonb_build_object('ok', false, 'code', v_denied);
  end if;
  if p_starred then
    insert into public.sidebar_star (user_id, channel_id) values (p_actor, p_channel)
    on conflict do nothing;
  else
    delete from public.sidebar_star where user_id = p_actor and channel_id = p_channel;
  end if;
  get diagnostics v_rows = row_count;
  if v_rows > 0 then
    perform private.sidebar_changed(
      p_actor, (select c.workspace_id from public.channel c where c.id = p_channel));
  end if;
  return jsonb_build_object('ok', true, 'changed', v_rows > 0);
end;
$$;

-- AC-85: a new personal section. The actor must be in the workspace (workspace_not_found); the
-- name is trimmed, 1 to 40 characters with no control characters (validation_failed), and not
-- one of their names in any case (section_name_taken); at most 20 (limit_reached). A lock per
-- person and workspace keeps two quick creates from passing the cap together.
create function public.create_sidebar_section(p_actor uuid, p_workspace uuid, p_name text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_name text;
  v_section public.sidebar_section;
begin
  if p_workspace is null or not exists (
    select 1 from public.workspace_member wm where wm.workspace_id = p_workspace and wm.user_id = p_actor
  ) then
    return jsonb_build_object('ok', false, 'code', 'workspace_not_found');
  end if;
  v_name := private.sidebar_section_name(p_name);
  if v_name is null then
    return jsonb_build_object('ok', false, 'code', 'validation_failed');
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_actor::text || ':' || p_workspace::text, 17));
  if exists (
    select 1 from public.sidebar_section s
     where s.user_id = p_actor and s.workspace_id = p_workspace and lower(s.name) = lower(v_name)
  ) then
    return jsonb_build_object('ok', false, 'code', 'section_name_taken');
  end if;
  if (select count(*) from public.sidebar_section s
       where s.user_id = p_actor and s.workspace_id = p_workspace) >= 20 then
    return jsonb_build_object('ok', false, 'code', 'limit_reached');
  end if;
  insert into public.sidebar_section (user_id, workspace_id, name)
  values (p_actor, p_workspace, v_name)
  returning * into v_section;
  perform private.sidebar_changed(p_actor, p_workspace);
  return jsonb_build_object('ok', true, 'section', jsonb_build_object(
    'id', v_section.id, 'name', v_section.name, 'collapsed', v_section.collapsed));
end;
$$;

-- The actor's own section in a workspace they are still in, or null. Anyone else's section, and
-- an unknown id, look the same (section_not_found).
create function private.own_sidebar_section(p_actor uuid, p_section uuid)
returns public.sidebar_section
language sql
stable
security definer
set search_path = ''
as $$
  select s.*
    from public.sidebar_section s
   where s.id = p_section
     and s.user_id = p_actor
     and exists (
       select 1 from public.workspace_member wm
        where wm.workspace_id = s.workspace_id and wm.user_id = p_actor
     );
$$;

revoke all on function private.own_sidebar_section(uuid, uuid) from public, anon, authenticated;

-- AC-85: renames one of the actor's sections; the same rules as creating it. Renaming to its own
-- name (in any case) is allowed.
create function public.rename_sidebar_section(p_actor uuid, p_section uuid, p_name text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_name text;
  v_section public.sidebar_section;
begin
  v_section := private.own_sidebar_section(p_actor, p_section);
  if v_section.id is null then
    return jsonb_build_object('ok', false, 'code', 'section_not_found');
  end if;
  v_name := private.sidebar_section_name(p_name);
  if v_name is null then
    return jsonb_build_object('ok', false, 'code', 'validation_failed');
  end if;
  perform pg_advisory_xact_lock(
    hashtextextended(p_actor::text || ':' || v_section.workspace_id::text, 17));
  if exists (
    select 1 from public.sidebar_section s
     where s.user_id = p_actor and s.workspace_id = v_section.workspace_id
       and s.id <> v_section.id and lower(s.name) = lower(v_name)
  ) then
    return jsonb_build_object('ok', false, 'code', 'section_name_taken');
  end if;
  update public.sidebar_section set name = v_name where id = v_section.id
  returning * into v_section;
  perform private.sidebar_changed(p_actor, v_section.workspace_id);
  return jsonb_build_object('ok', true, 'section', jsonb_build_object(
    'id', v_section.id, 'name', v_section.name, 'collapsed', v_section.collapsed));
end;
$$;

-- AC-85: deletes one of the actor's sections. Its placements go with it (foreign key cascade), so
-- its conversations show in Channels or Direct messages again.
create function public.delete_sidebar_section(p_actor uuid, p_section uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_section public.sidebar_section;
begin
  v_section := private.own_sidebar_section(p_actor, p_section);
  if v_section.id is null then
    return jsonb_build_object('ok', false, 'code', 'section_not_found');
  end if;
  delete from public.sidebar_section where id = v_section.id;
  perform private.sidebar_changed(p_actor, v_section.workspace_id);
  return jsonb_build_object('ok', true);
end;
$$;

-- AC-85 "Move to…": puts a conversation in one of the actor's sections, or back in Channels or
-- Direct messages (null). The section must be the actor's, in the conversation's workspace.
-- Idempotent (`changed`).
create function public.move_to_sidebar_section(p_actor uuid, p_channel uuid, p_section uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_denied text;
  v_workspace uuid;
  v_section public.sidebar_section;
  v_rows integer;
begin
  v_denied := private.sidebar_conversation_denied(p_actor, p_channel);
  if v_denied is not null then
    return jsonb_build_object('ok', false, 'code', v_denied);
  end if;
  select c.workspace_id into v_workspace from public.channel c where c.id = p_channel;
  if p_section is null then
    delete from public.sidebar_placement where user_id = p_actor and channel_id = p_channel;
  else
    v_section := private.own_sidebar_section(p_actor, p_section);
    if v_section.id is null or v_section.workspace_id <> v_workspace then
      return jsonb_build_object('ok', false, 'code', 'section_not_found');
    end if;
    insert into public.sidebar_placement (user_id, channel_id, section_id)
    values (p_actor, p_channel, p_section)
    on conflict (user_id, channel_id) do update
      set section_id = excluded.section_id, created_at = now()
      where public.sidebar_placement.section_id is distinct from excluded.section_id;
  end if;
  get diagnostics v_rows = row_count;
  if v_rows > 0 then
    perform private.sidebar_changed(p_actor, v_workspace);
  end if;
  return jsonb_build_object('ok', true, 'changed', v_rows > 0);
end;
$$;

-- AC-83: collapses or expands a section for the actor: `starred`, `channels`, `dms`, or the id of
-- one of their sections in that workspace (else section_not_found). Idempotent (`changed`).
create function public.set_sidebar_collapsed(
  p_actor uuid, p_workspace uuid, p_section text, p_collapsed boolean)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_section public.sidebar_section;
  v_rows integer;
begin
  if p_workspace is null or not exists (
    select 1 from public.workspace_member wm where wm.workspace_id = p_workspace and wm.user_id = p_actor
  ) then
    return jsonb_build_object('ok', false, 'code', 'workspace_not_found');
  end if;
  if p_collapsed is null then
    return jsonb_build_object('ok', false, 'code', 'validation_failed');
  end if;
  if p_section in ('starred', 'channels', 'dms') then
    if p_collapsed then
      insert into public.sidebar_collapsed (user_id, workspace_id, section)
      values (p_actor, p_workspace, p_section)
      on conflict do nothing;
    else
      delete from public.sidebar_collapsed
       where user_id = p_actor and workspace_id = p_workspace and section = p_section;
    end if;
  elsif p_section ~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' then
    v_section := private.own_sidebar_section(p_actor, p_section::uuid);
    if v_section.id is null or v_section.workspace_id <> p_workspace then
      return jsonb_build_object('ok', false, 'code', 'section_not_found');
    end if;
    update public.sidebar_section set collapsed = p_collapsed
     where id = v_section.id and collapsed <> p_collapsed;
  else
    return jsonb_build_object('ok', false, 'code', 'section_not_found');
  end if;
  get diagnostics v_rows = row_count;
  if v_rows > 0 then
    perform private.sidebar_changed(p_actor, p_workspace);
  end if;
  return jsonb_build_object('ok', true, 'changed', v_rows > 0);
end;
$$;

revoke all on function public.set_sidebar_star(uuid, uuid, boolean) from public, anon, authenticated;
revoke all on function public.create_sidebar_section(uuid, uuid, text) from public, anon, authenticated;
revoke all on function public.rename_sidebar_section(uuid, uuid, text) from public, anon, authenticated;
revoke all on function public.delete_sidebar_section(uuid, uuid) from public, anon, authenticated;
revoke all on function public.move_to_sidebar_section(uuid, uuid, uuid) from public, anon, authenticated;
revoke all on function public.set_sidebar_collapsed(uuid, uuid, text, boolean) from public, anon, authenticated;
grant execute on function public.set_sidebar_star(uuid, uuid, boolean) to service_role;
grant execute on function public.create_sidebar_section(uuid, uuid, text) to service_role;
grant execute on function public.rename_sidebar_section(uuid, uuid, text) to service_role;
grant execute on function public.delete_sidebar_section(uuid, uuid) to service_role;
grant execute on function public.move_to_sidebar_section(uuid, uuid, uuid) to service_role;
grant execute on function public.set_sidebar_collapsed(uuid, uuid, text, boolean) to service_role;
