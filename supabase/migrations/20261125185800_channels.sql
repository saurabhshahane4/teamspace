-- 0003 channels (docs/data-model.md §4.4, §4.5, §6). Slice 0 part.

create table public.channel (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspace (id) on delete cascade,
  name text not null check (name ~ '^[a-z0-9_-]{1,80}$'), -- AC-35
  visibility public.channel_visibility not null, -- AC-05
  topic text check (char_length(topic) <= 250), -- AC-11
  created_by uuid references public.profile (id),
  created_at timestamptz not null default now(),
  deleted_at timestamptz, -- AC-37
  last_seq bigint not null default 0, -- ADR-0003
  constraint channel_workspace_name_key unique (workspace_id, name), -- AC-35
  constraint channel_id_workspace_key unique (id, workspace_id)
);

create table public.channel_member (
  channel_id uuid not null references public.channel (id) on delete cascade,
  user_id uuid not null references public.profile (id) on delete cascade,
  workspace_id uuid not null,
  added_by uuid references public.profile (id) on delete set null, -- AC-08; null when the user joined themselves
  joined_at timestamptz not null default now(),
  last_read_seq bigint not null default 0, -- AC-26, AC-27
  primary key (channel_id, user_id),
  -- workspace_id is copied from the channel; this keeps the copy honest.
  constraint channel_member_channel_workspace_fkey
    foreign key (channel_id, workspace_id) references public.channel (id, workspace_id) on delete cascade
);

create index channel_member_user_idx on public.channel_member (user_id);

alter table public.channel enable row level security;
alter table public.channel_member enable row level security;

revoke all on table public.channel, public.channel_member from anon, authenticated;
grant select on table public.channel, public.channel_member to authenticated;

create function private.is_channel_member(ch uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.channel_member cm
     where cm.channel_id = ch
       and cm.user_id = (select auth.uid())
  );
$$;

-- Channel not deleted, and the caller is a member, or the channel is public and
-- the caller's role in its workspace is member or admin.
create function private.can_read_channel(ch uuid)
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

-- The caller and `other` are members of at least one common channel.
create function private.shares_channel(other uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
      from public.channel_member mine
      join public.channel_member theirs on theirs.channel_id = mine.channel_id
     where mine.user_id = (select auth.uid())
       and theirs.user_id = other
  );
$$;

revoke all on function private.is_channel_member(uuid), private.can_read_channel(uuid), private.shares_channel(uuid)
  from public, anon;
grant execute on function private.is_channel_member(uuid), private.can_read_channel(uuid), private.shares_channel(uuid)
  to authenticated, service_role;

create policy channel_select on public.channel -- AC-07, AC-09, AC-12
  for select to authenticated
  using (private.can_read_channel(id));

create policy channel_member_select on public.channel_member -- AC-11
  for select to authenticated
  using (private.can_read_channel(channel_id));

-- Completes the §6 rules for profile and workspace_member (AC-09).
create policy profile_select_shares_channel on public.profile
  for select to authenticated
  using (private.shares_channel(id));

create policy workspace_member_select_shares_channel on public.workspace_member
  for select to authenticated
  using (private.shares_channel(user_id));
