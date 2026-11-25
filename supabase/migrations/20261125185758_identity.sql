-- 0002 identity (docs/data-model.md §4.1–4.3, §6). Slice 0 part.

create table public.workspace (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 80),
  created_by uuid,
  created_at timestamptz not null default now()
);

create table public.profile (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text not null check (char_length(display_name) between 1 and 80), -- AC-17
  avatar_color smallint not null check (avatar_color between 1 and 6),
  last_workspace_id uuid references public.workspace (id) on delete set null, -- AC-03
  created_at timestamptz not null default now()
);

alter table public.workspace
  add constraint workspace_created_by_fkey foreign key (created_by) references public.profile (id); -- AC-39

create table public.workspace_member (
  workspace_id uuid not null references public.workspace (id) on delete cascade,
  user_id uuid not null references public.profile (id) on delete cascade,
  role public.workspace_role not null, -- RULE-1
  joined_at timestamptz not null default now(),
  primary key (workspace_id, user_id)
);

create index workspace_member_user_idx on public.workspace_member (user_id);

alter table public.workspace enable row level security;
alter table public.profile enable row level security;
alter table public.workspace_member enable row level security;

revoke all on table public.workspace, public.profile, public.workspace_member from anon, authenticated;
grant select on table public.workspace, public.profile, public.workspace_member to authenticated;

-- The caller's role in workspace ws, or null.
create function private.ws_role(ws uuid)
returns public.workspace_role
language sql
stable
security definer
set search_path = ''
as $$
  select wm.role
    from public.workspace_member wm
   where wm.workspace_id = ws
     and wm.user_id = (select auth.uid());
$$;

-- True when the caller is a non-guest member of a workspace that `other` belongs to.
create function private.shares_workspace(other uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
      from public.workspace_member mine
      join public.workspace_member theirs on theirs.workspace_id = mine.workspace_id
     where mine.user_id = (select auth.uid())
       and mine.role <> 'guest'
       and theirs.user_id = other
  );
$$;

revoke all on function private.ws_role(uuid), private.shares_workspace(uuid) from public, anon;
grant execute on function private.ws_role(uuid), private.shares_workspace(uuid) to authenticated, service_role;

create policy workspace_select on public.workspace
  for select to authenticated
  using (private.ws_role(id) is not null);

-- AC-09: guests only see people in their channels (the shares_channel part is added in `channels`).
create policy profile_select on public.profile
  for select to authenticated
  using (id = (select auth.uid()) or private.shares_workspace(id));

create policy workspace_member_select on public.workspace_member
  for select to authenticated
  using (
    user_id = (select auth.uid())
    or private.ws_role(workspace_id) in ('member', 'admin')
  );
