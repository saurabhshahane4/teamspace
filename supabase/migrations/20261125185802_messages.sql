-- 0004 messages (docs/data-model.md §4.6, §6; ADR-0007). Slice 0 part:
-- message_mention and message_revision arrive with Slices 2 and 5.

create table public.message (
  id uuid primary key default gen_random_uuid(),
  channel_id uuid not null references public.channel (id), -- AC-13
  author_id uuid not null references public.profile (id), -- AC-13, AC-15
  parent_id uuid references public.message (id), -- AC-20
  seq bigint not null, -- AC-17, AC-19
  change_seq bigint not null, -- NFR-Reconnect
  body text not null,
  client_msg_id uuid not null, -- AC-31
  reply_count int not null default 0, -- AC-20
  last_reply_at timestamptz,
  created_at timestamptz not null default now(), -- AC-13
  edited_at timestamptz, -- AC-18
  deleted_at timestamptz, -- AC-18, AC-36
  -- AC-41; relaxed once deleted, because delete blanks the body.
  constraint message_body_length check (char_length(body) between 1 and 4000 or deleted_at is not null),
  constraint message_channel_seq_key unique (channel_id, seq),
  constraint message_author_client_msg_id_key unique (author_id, client_msg_id) -- AC-31
);

create index message_channel_top_level_seq_idx on public.message (channel_id, seq desc) where parent_id is null;
create index message_parent_seq_idx on public.message (parent_id, seq);
create index message_channel_change_seq_idx on public.message (channel_id, change_seq);

alter table public.message enable row level security;

revoke all on table public.message from anon, authenticated;
grant select on table public.message to authenticated;

create policy message_select on public.message -- AC-14, AC-21, RULE-4
  for select to authenticated
  using (private.can_read_channel(channel_id));

-- Re-assert the data-model §6 grants over every table so far.
revoke all on all tables in schema public from anon;
revoke insert, update, delete, truncate, references, trigger on all tables in schema public from authenticated;
grant select on all tables in schema public to authenticated;
