-- Slice 12 · files and images (docs/plans/slice-12.md §3.1; docs/data-model.md §4.7e, §5, §6; ADR-0020;
-- AC-55, AC-56, AC-57). The table ships with its RLS, grants and pgTAP (security rule 2). The write
-- functions return { ok: false, code } instead of raising (ADR-0004). No Realtime event is added:
-- attaching happens in the transaction that inserts the message, so `message.created` (ids only)
-- is enough (Q-S12-14). Expand only: nothing here breaks the previous release.

-- ── 1 · the private bucket ────────────────────────────────────────────────────────────────────
-- `storage.objects` keeps RLS on and gets no policy for anon or authenticated, so only the service
-- role (the /api routes) can upload, list, update, delete or sign (security rule 1, ADR-0020).
insert into storage.buckets (id, name, public, file_size_limit)
values ('attachments', 'attachments', false, 26214400)
on conflict (id) do update set public = false, file_size_limit = 26214400;

-- ── 2 · a message may be files only (Q-S12-5) ─────────────────────────────────────────────────
alter table public.message drop constraint message_body_length;
alter table public.message add constraint message_body_length
  check (char_length(body) between 0 and 4000 or deleted_at is not null);

-- ── 3 · attachment and its cleanup queue ──────────────────────────────────────────────────────
create table public.attachment (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspace (id) on delete cascade,
  channel_id uuid not null references public.channel (id) on delete cascade,
  uploader_id uuid not null references public.profile (id),
  message_id uuid references public.message (id) on delete cascade,
  position smallint,
  name text not null check (char_length(name) between 1 and 255),
  size_bytes bigint not null check (size_bytes between 1 and 26214400), -- AC-55: 25 MiB
  declared_type text check (char_length(declared_type) <= 255),
  kind text check (kind in ('image', 'file')),
  content_type text,
  status text not null default 'pending' check (status in ('pending', 'ready', 'attached')),
  storage_path text not null unique,
  created_at timestamptz not null default now(),
  constraint attachment_attached_has_message check (status <> 'attached' or message_id is not null)
);

create index attachment_message_idx on public.attachment (message_id, position) where message_id is not null;
create index attachment_unattached_idx on public.attachment (created_at) where status <> 'attached';
create index attachment_uploader_unattached_idx on public.attachment (uploader_id) where status <> 'attached';

alter table public.attachment enable row level security;
revoke all on table public.attachment from anon, authenticated;
grant select on table public.attachment to authenticated;

-- data-model §6 (AC-57): whoever can read the message reads its files; an unattached upload is
-- visible to nobody through the API, its uploader included (the composer shows a local preview).
create policy attachment_select on public.attachment
  for select to authenticated
  using (status = 'attached' and private.can_read_channel(channel_id));

-- Object paths whose row is gone and whose bytes must still be removed from Storage: Postgres
-- can't delete the bytes, so the route removes them and then clears the queue (ADR-0020).
create table public.attachment_cleanup (
  storage_path text primary key,
  queued_at timestamptz not null default now()
);
alter table public.attachment_cleanup enable row level security;
revoke all on table public.attachment_cleanup from anon, authenticated;

-- ── 4 · helpers ───────────────────────────────────────────────────────────────────────────────
-- The object exists in the bucket at the size the row declared (never trust the row alone).
create function private.attachment_object_ok(p_path text, p_size bigint)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from storage.objects o
     where o.bucket_id = 'attachments'
       and o.name = p_path
       and (o.metadata ->> 'size')::bigint = p_size
  );
$$;
revoke all on function private.attachment_object_ok(text, bigint) from public, anon, authenticated;

create function private.attachment_json(a public.attachment)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select jsonb_build_object(
    'id', a.id, 'name', a.name, 'size', a.size_bytes, 'status', a.status,
    'kind', a.kind, 'contentType', a.content_type, 'channelId', a.channel_id,
    'workspaceId', a.workspace_id, 'storagePath', a.storage_path
  );
$$;
revoke all on function private.attachment_json(public.attachment) from public, anon, authenticated;

-- ── 5 · the write functions ───────────────────────────────────────────────────────────────────
-- AC-55: a pending upload for a channel the actor can post in. The same answers as post_message:
-- guests and outsiders (and anyone not in a direct message) learn nothing about the channel.
create function public.create_attachment(
  p_actor uuid, p_channel uuid, p_name text, p_size bigint, p_declared_type text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_channel public.channel%rowtype;
  v_role public.workspace_role;
  v_row public.attachment%rowtype;
  v_id uuid := gen_random_uuid();
begin
  select * into v_channel from public.channel where id = p_channel and deleted_at is null;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'channel_not_found');
  end if;
  if not exists (select 1 from public.channel_member where channel_id = p_channel and user_id = p_actor) then
    select role into v_role from public.workspace_member
     where workspace_id = v_channel.workspace_id and user_id = p_actor;
    if v_role is null or v_role = 'guest' or v_channel.kind <> 'channel' then
      return jsonb_build_object('ok', false, 'code', 'channel_not_found');
    end if;
    return jsonb_build_object('ok', false, 'code', 'not_a_member');
  end if;

  if p_name is null or char_length(p_name) not between 1 and 255 or p_name ~ '[\x00-\x1f/\\]'
     or p_size is null or p_size < 1 then
    return jsonb_build_object('ok', false, 'code', 'validation_failed');
  end if;
  if p_size > 26214400 then
    return jsonb_build_object('ok', false, 'code', 'file_too_large');
  end if;
  if (select count(*) from public.attachment where uploader_id = p_actor and status <> 'attached') >= 30 then
    return jsonb_build_object('ok', false, 'code', 'limit_reached');
  end if;

  insert into public.attachment (id, workspace_id, channel_id, uploader_id, name, size_bytes, declared_type, storage_path)
  values (v_id, v_channel.workspace_id, p_channel, p_actor, p_name, p_size,
          left(coalesce(p_declared_type, ''), 255),
          v_channel.workspace_id || '/' || p_channel || '/' || v_id)
  returning * into v_row;
  return jsonb_build_object('ok', true, 'attachment', private.attachment_json(v_row));
end;
$$;

-- AC-55, AC-56: the route has read the first bytes and decided the kind; this checks the object is
-- really there at the declared size and marks the upload ready.
create function public.complete_attachment(p_actor uuid, p_attachment uuid, p_kind text, p_content_type text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.attachment%rowtype;
begin
  select * into v_row from public.attachment
   where id = p_attachment and uploader_id = p_actor and status in ('pending', 'ready')
     for update;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'attachment_not_found');
  end if;
  if p_kind is null or p_kind not in ('image', 'file') or p_content_type is null then
    return jsonb_build_object('ok', false, 'code', 'validation_failed');
  end if;
  if not private.attachment_object_ok(v_row.storage_path, v_row.size_bytes) then
    return jsonb_build_object('ok', false, 'code', 'attachment_not_ready');
  end if;
  update public.attachment
     set status = 'ready', kind = p_kind, content_type = p_content_type
   where id = v_row.id
  returning * into v_row;
  return jsonb_build_object('ok', true, 'attachment', private.attachment_json(v_row));
end;
$$;

-- AC-55: the uploader drops an unattached file (a Remove button, or a refused type).
create function public.discard_attachment(p_actor uuid, p_attachment uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.attachment%rowtype;
begin
  select * into v_row from public.attachment where id = p_attachment and uploader_id = p_actor for update;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'attachment_not_found');
  end if;
  if v_row.status = 'attached' then
    return jsonb_build_object('ok', false, 'code', 'forbidden_role');
  end if;
  delete from public.attachment where id = v_row.id;
  insert into public.attachment_cleanup (storage_path) values (v_row.storage_path) on conflict do nothing;
  return jsonb_build_object('ok', true, 'storagePath', v_row.storage_path);
end;
$$;

-- AC-57: abandoned uploads (never posted) older than `p_older_than` lose their row; every queued
-- object path (these and any left by a message delete) is returned, up to `p_limit`, for the route
-- to remove from Storage before it calls finish_attachment_cleanup.
create function public.sweep_attachments(p_older_than interval default interval '24 hours', p_limit integer default 50)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_paths jsonb;
begin
  with doomed as (
    select id from public.attachment
     where status <> 'attached' and created_at <= now() - p_older_than
     order by created_at
     limit greatest(p_limit, 0)
       for update skip locked
  ), gone as (
    delete from public.attachment a using doomed d where a.id = d.id returning a.storage_path
  )
  insert into public.attachment_cleanup (storage_path) select storage_path from gone on conflict do nothing;

  select coalesce(jsonb_agg(storage_path), '[]'::jsonb) into v_paths
    from (select storage_path from public.attachment_cleanup order by queued_at, storage_path limit greatest(p_limit, 0)) q;
  return jsonb_build_object('paths', v_paths);
end;
$$;

create function public.finish_attachment_cleanup(p_paths text[])
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.attachment_cleanup where storage_path = any (coalesce(p_paths, array[]::text[]));
  return jsonb_build_object('ok', true);
end;
$$;

revoke all on function public.create_attachment(uuid, uuid, text, bigint, text) from public, anon, authenticated;
revoke all on function public.complete_attachment(uuid, uuid, text, text) from public, anon, authenticated;
revoke all on function public.discard_attachment(uuid, uuid) from public, anon, authenticated;
revoke all on function public.sweep_attachments(interval, integer) from public, anon, authenticated;
revoke all on function public.finish_attachment_cleanup(text[]) from public, anon, authenticated;
grant execute on function public.create_attachment(uuid, uuid, text, bigint, text) to service_role;
grant execute on function public.complete_attachment(uuid, uuid, text, text) to service_role;
grant execute on function public.discard_attachment(uuid, uuid) to service_role;
grant execute on function public.sweep_attachments(interval, integer) to service_role;
grant execute on function public.finish_attachment_cleanup(text[]) to service_role;

-- ── 6 · post_message claims attachments (AC-55, AC-31) ────────────────────────────────────────
-- A new sixth parameter with a default, so a call with five arguments (the previous release) still
-- resolves. The old five-argument function is dropped: two overloads would make that call ambiguous.
drop function public.post_message(uuid, uuid, uuid, text, uuid);

create function public.post_message(
  p_actor uuid,
  p_channel uuid,
  p_parent uuid,
  p_body text,
  p_client_msg_id uuid,
  p_attachments uuid[] default array[]::uuid[]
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
  v_att uuid[] := coalesce(p_attachments, array[]::uuid[]);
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

  -- AC-31: the same client_msg_id returns the existing message, before attachments are looked at,
  -- so a resend after a lost response never fails on "already attached" (Q-S12-8).
  select * into v_msg
    from public.message
   where author_id = p_actor and client_msg_id = p_client_msg_id;
  if found then
    return jsonb_build_object('ok', true, 'created', false, 'message', private.message_json(v_msg));
  end if;

  if p_client_msg_id is null or p_body is null then
    return jsonb_build_object('ok', false, 'code', 'validation_failed');
  end if;
  -- AC-55: at most 10 files, none twice; the text may be empty only with a file (Q-S12-5).
  if cardinality(v_att) > 10 then
    return jsonb_build_object('ok', false, 'code', 'too_many_files');
  end if;
  if (select count(distinct a) from unnest(v_att) a) <> cardinality(v_att)
     or (char_length(p_body) = 0 and cardinality(v_att) = 0) then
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

  -- AC-55, AC-57: every file is the poster's, unattached, uploaded for this channel (not found
  -- otherwise: no hint whose or where it is), and then complete and still backed by its object.
  if cardinality(v_att) > 0 then
    perform 1 from public.attachment where id = any (v_att) order by id for update;
    if exists (
      select 1 from unnest(v_att) as want(id)
       where not exists (
         select 1 from public.attachment a
          where a.id = want.id and a.uploader_id = p_actor and a.channel_id = p_channel
            and a.status in ('pending', 'ready')
       )
    ) then
      return jsonb_build_object('ok', false, 'code', 'attachment_not_found');
    end if;
    if exists (
      select 1 from public.attachment a
       where a.id = any (v_att)
         and (a.status <> 'ready' or not private.attachment_object_ok(a.storage_path, a.size_bytes))
    ) then
      return jsonb_build_object('ok', false, 'code', 'attachment_not_ready');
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

  if cardinality(v_att) > 0 then
    update public.attachment a
       set status = 'attached', message_id = v_msg.id, position = (w.n - 1)::smallint
      from unnest(v_att) with ordinality as w(id, n)
     where a.id = w.id;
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

revoke all on function public.post_message(uuid, uuid, uuid, text, uuid, uuid[]) from public, anon, authenticated;
grant execute on function public.post_message(uuid, uuid, uuid, text, uuid, uuid[]) to service_role;

-- ── 7 · edit_message keeps a files-only message valid ─────────────────────────────────────────
create or replace function public.edit_message(p_actor uuid, p_message uuid, p_body text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_msg public.message%rowtype;
  v_seq bigint;
begin
  select * into v_msg from public.message where id = p_message for update;
  -- A caller who can't read the channel may not learn the message exists (AC-37).
  if not found or not private.actor_can_read_channel(p_actor, v_msg.channel_id) then
    return jsonb_build_object('ok', false, 'code', 'message_not_found');
  end if;
  if v_msg.author_id <> p_actor then
    return jsonb_build_object('ok', false, 'code', 'forbidden_role');
  end if;
  if v_msg.deleted_at is not null then
    return jsonb_build_object('ok', false, 'code', 'message_not_found');
  end if;
  -- AC-55: the text may be cleared only while the message still has files.
  if p_body is null
     or (char_length(p_body) = 0
         and not exists (select 1 from public.attachment where message_id = v_msg.id)) then
    return jsonb_build_object('ok', false, 'code', 'validation_failed');
  end if;
  if char_length(p_body) > 4000 then
    return jsonb_build_object('ok', false, 'code', 'message_too_long'); -- AC-41
  end if;

  -- Every mutation in a channel takes the next last_seq as its change_seq (ADR-0003).
  update public.channel
     set last_seq = last_seq + 1
   where id = v_msg.channel_id
  returning last_seq into v_seq;

  insert into public.message_revision (message_id, body, editor_id)
  values (v_msg.id, v_msg.body, p_actor);

  update public.message
     set body = p_body,
         edited_at = now(),
         change_seq = v_seq
   where id = v_msg.id
  returning * into v_msg;

  perform private.sync_mentions(v_msg.id); -- AC-22

  return jsonb_build_object('ok', true, 'message', private.message_json(v_msg));
end;
$$;

-- ── 8 · delete_message removes the files (AC-57) ──────────────────────────────────────────────
-- The rows go in the same transaction; their objects are queued for the route to remove.
create or replace function public.delete_message(p_actor uuid, p_message uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_msg public.message%rowtype;
  v_seq bigint;
begin
  select * into v_msg from public.message where id = p_message for update;
  if not found or not private.actor_can_read_channel(p_actor, v_msg.channel_id) then
    return jsonb_build_object('ok', false, 'code', 'message_not_found');
  end if;
  if v_msg.author_id <> p_actor then
    return jsonb_build_object('ok', false, 'code', 'forbidden_role');
  end if;
  if v_msg.deleted_at is not null then
    return jsonb_build_object('ok', false, 'code', 'message_not_found');
  end if;

  update public.channel
     set last_seq = last_seq + 1
   where id = v_msg.channel_id
  returning last_seq into v_seq;

  insert into public.message_revision (message_id, body, editor_id)
  values (v_msg.id, v_msg.body, p_actor);

  update public.message
     set body = '',
         deleted_at = now(),
         change_seq = v_seq
   where id = v_msg.id;

  delete from public.message_mention where message_id = v_msg.id;

  with gone as (
    delete from public.attachment where message_id = v_msg.id returning storage_path
  )
  insert into public.attachment_cleanup (storage_path) select storage_path from gone on conflict do nothing;

  -- AC-36: a reply's parent counts only replies that aren't deleted, and takes the next change_seq.
  if v_msg.parent_id is not null then
    update public.channel
       set last_seq = last_seq + 1
     where id = v_msg.channel_id
    returning last_seq into v_seq;

    update public.message
       set reply_count = greatest(reply_count - 1, 0),
           change_seq = v_seq
     where id = v_msg.parent_id;
  end if;

  return jsonb_build_object('ok', true);
end;
$$;
-- create or replace keeps the existing grants (service_role only) on edit_message and delete_message.
