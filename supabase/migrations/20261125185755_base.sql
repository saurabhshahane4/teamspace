-- 0001 base (docs/data-model.md §3, §4.11, §6; ADR-0005). Slice 0 part.

create type public.workspace_role as enum ('member', 'admin', 'guest'); -- RULE-1
create type public.channel_visibility as enum ('public', 'private');
create type public.audit_outcome as enum ('allowed', 'denied');

-- Helpers live here; the Data API doesn't expose this schema (data-model §1.5).
create schema if not exists private;
revoke all on schema private from public, anon;
grant usage on schema private to authenticated, service_role;

-- Default grants for everything created in public from now on (data-model §6):
-- anon gets nothing, authenticated gets SELECT only (filtered by RLS),
-- functions are not executable by anon or authenticated unless granted one by one.
alter default privileges for role postgres in schema public revoke all on tables from anon, authenticated;
alter default privileges for role postgres in schema public grant select on tables to authenticated;
alter default privileges for role postgres in schema public revoke all on sequences from anon, authenticated;
alter default privileges for role postgres in schema public revoke all on functions from anon, authenticated;

-- audit_event (ADR-0005): append-only.
create table public.audit_event (
  id uuid primary key default gen_random_uuid(),
  occurred_at timestamptz not null default now(),
  workspace_id uuid not null,
  actor_id uuid,
  action text not null,
  outcome public.audit_outcome not null,
  target_type text not null,
  target_id uuid,
  channel_id uuid,
  reason text,
  request_id text,
  ip inet,
  user_agent text,
  metadata jsonb not null default '{}'
);

create index audit_event_workspace_idx on public.audit_event (workspace_id, occurred_at desc);
create index audit_event_channel_idx on public.audit_event (channel_id, occurred_at desc);

-- RLS on, no policies: nobody reads or writes it through the Data API.
alter table public.audit_event enable row level security;

revoke all on table public.audit_event from anon, authenticated;
grant select on table public.audit_event to authenticated;
revoke update, delete, truncate on table public.audit_event from service_role;

create function private.audit_event_append_only()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'audit_event is append-only: % is not allowed', tg_op
    using errcode = 'insufficient_privilege';
end;
$$;

revoke all on function private.audit_event_append_only() from public, anon, authenticated;

create trigger audit_event_append_only
  before update or delete on public.audit_event
  for each row execute function private.audit_event_append_only();

create trigger audit_event_no_truncate
  before truncate on public.audit_event
  for each statement execute function private.audit_event_append_only();
