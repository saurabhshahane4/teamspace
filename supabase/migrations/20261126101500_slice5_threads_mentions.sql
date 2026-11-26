-- Slice 5: threads and mentions (docs/plans/slice-5.md PR 2; docs/data-model.md §4.6, §4.7, §5, §6, §7;
-- ADR-0003, ADR-0007, ADR-0008). message_mention, replies in post_message, mentions derived in post and
-- edit, reply counts on delete, mark_mentions_seen, mention_candidates, sidebar_state.mention_count and
-- mention.created on user:{id}. Write functions return { ok: false, code } instead of raising (ADR-0004).

-- §4.7: one row per person mentioned in a message.
create table public.message_mention (
  message_id uuid not null references public.message (id) on delete cascade, -- AC-22
  user_id uuid not null references public.profile (id), -- AC-22
  channel_id uuid not null references public.channel (id),
  seen_at timestamptz, -- AC-23: null until the mentioned person sees it
  primary key (message_id, user_id)
);

create index message_mention_unseen_idx on public.message_mention (user_id) where seen_at is null;

alter table public.message_mention enable row level security;

revoke all on table public.message_mention from anon, authenticated;
grant select on table public.message_mention to authenticated;

-- §6: own rows, in channels the caller can still read (AC-21, AC-23).
create policy message_mention_select on public.message_mention
  for select to authenticated
  using (user_id = (select auth.uid()) and private.can_read_channel(channel_id));

-- ADR-0007 A7: the distinct user ids in a body's <@uuid> tokens.
create function private.mention_ids(p_body text)
returns uuid[]
language sql
immutable
set search_path = ''
as $$
  select coalesce(array_agg(distinct lower(m[1])::uuid), '{}'::uuid[])
    from regexp_matches(
      coalesce(p_body, ''),
      '<@([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12})>',
      'g'
    ) as m;
$$;

revoke all on function private.mention_ids(text) from public, anon, authenticated;

-- api.md §3.5: `mentions` lists the ids in the body's tokens (Q-S5-6); a deleted message has none.
create or replace function private.message_json(m public.message)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select jsonb_build_object(
    'id', m.id,
    'channelId', m.channel_id,
    'parentId', m.parent_id,
    'authorId', m.author_id,
    'body', case when m.deleted_at is null then m.body else '' end,
    'seq', m.seq,
    'changeSeq', m.change_seq,
    'createdAt', m.created_at,
    'editedAt', m.edited_at,
    'deleted', m.deleted_at is not null,
    'replyCount', m.reply_count,
    'lastReplyAt', m.last_reply_at,
    'clientMsgId', m.client_msg_id,
    'mentions', to_jsonb(case when m.deleted_at is null then private.mention_ids(m.body) else '{}'::uuid[] end)
  );
$$;

-- Brings a message's mention rows in line with its body: people who can read the channel, not the
-- author (Q-S5-3). Kept rows keep seen_at; dropped ones are removed; new ones fire mention.created.
create function private.sync_mentions(p_message uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_msg public.message%rowtype;
  v_ids uuid[];
begin
  select * into v_msg from public.message where id = p_message;
  if v_msg.deleted_at is not null then
    v_ids := '{}';
  else
    select coalesce(array_agg(u), '{}') into v_ids
      from unnest(private.mention_ids(v_msg.body)) as u
     where u <> v_msg.author_id
       and exists (select 1 from public.profile p where p.id = u)
       and private.actor_can_read_channel(u, v_msg.channel_id); -- AC-21, AC-22
  end if;

  delete from public.message_mention
   where message_id = v_msg.id and not (user_id = any (v_ids));

  insert into public.message_mention (message_id, user_id, channel_id)
  select v_msg.id, u, v_msg.channel_id from unnest(v_ids) as u
  on conflict (message_id, user_id) do nothing;
end;
$$;

revoke all on function private.sync_mentions(uuid) from public, anon, authenticated;

-- post_message gains replies (AC-20) and mentions (AC-22); the rest is unchanged from Slice 2.
-- Returns { ok: true, created, message } or { ok: false, code } (ADR-0004 codes).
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
    -- Guests and outsiders may not learn the channel exists (ADR-0004 A12).
    if v_role is null or v_role = 'guest' then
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

-- edit_message re-derives mentions (data-model §5); the rest is unchanged from Slice 2.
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
  if p_body is null or char_length(p_body) = 0 then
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

-- delete_message lowers the parent's reply count (AC-36) and removes the message's mentions (Q-S5-2).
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

-- create or replace keeps the existing grants (service_role only) on post, edit and delete.

-- AC-23: the actor's own unseen mentions on these messages become seen. Others' ids are ignored.
create function public.mark_mentions_seen(p_actor uuid, p_message_ids uuid[])
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_seen integer;
begin
  update public.message_mention
     set seen_at = now()
   where user_id = p_actor
     and message_id = any (coalesce(p_message_ids, '{}'))
     and seen_at is null;
  get diagnostics v_seen = row_count;
  return jsonb_build_object('ok', true, 'seen', v_seen);
end;
$$;

revoke all on function public.mark_mentions_seen(uuid, uuid[]) from public, anon, authenticated;
grant execute on function public.mark_mentions_seen(uuid, uuid[]) to service_role;

-- AC-22, AC-21: members of a channel whose name starts with the prefix, at most 8. security invoker,
-- so a caller who can't read the channel reads no channel_member rows and gets nothing.
create function public.mention_candidates(channel uuid, prefix text)
returns table (id uuid, display_name text, avatar_color integer)
language sql
stable
security invoker
set search_path = ''
as $$
  select p.id, p.display_name, p.avatar_color::integer
    from public.channel_member cm
    join public.profile p on p.id = cm.user_id
   where cm.channel_id = mention_candidates.channel
     and lower(p.display_name) like
         replace(replace(replace(lower(coalesce(mention_candidates.prefix, '')), '\', '\\'), '%', '\%'), '_', '\_') || '%'
   order by lower(p.display_name), p.id
   limit 8;
$$;

revoke all on function public.mention_candidates(uuid, text) from public, anon;
grant execute on function public.mention_candidates(uuid, text) to authenticated, service_role;

-- AC-23: sidebar_state's mention_count is the caller's unseen mentions on messages that aren't
-- deleted. Unread counts arrive with Slice 6 and stay 0.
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
  select c.id, c.name, c.visibility, 0,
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
     and c.deleted_at is null
   order by c.name;
$$;

-- data-model §7.2: mention.created on user:{user_id}. Ids only (ADR-0003).
create function private.mention_created_broadcast()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform realtime.send(
    jsonb_build_object('type', 'mention.created', 'messageId', new.message_id, 'channelId', new.channel_id, 'v', 1),
    'mention.created',
    'user:' || new.user_id::text,
    true
  );
  return null;
end;
$$;

revoke all on function private.mention_created_broadcast() from public, anon, authenticated;

create trigger mention_created_broadcast
  after insert on public.message_mention
  for each row execute function private.mention_created_broadcast();
