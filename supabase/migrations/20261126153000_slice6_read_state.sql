-- Slice 6 · read state, unread counts, typing and presence topics (docs/plans/slice-6.md PR 2;
-- docs/data-model.md §5, §7; ADR-0003, ADR-0008). No new table: channel_member.last_read_seq
-- already exists with its RLS. Events carry ids and numbers only (security rule 3).

-- AC-27: last_read_seq only moves forward, and never past the channel's counter (Q-S6-3).
create function public.mark_read(p_actor uuid, p_channel uuid, p_seq bigint)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_last_seq bigint;
  v_read bigint;
begin
  if p_seq is null or p_seq < 0 then
    return jsonb_build_object('ok', false, 'code', 'validation_failed');
  end if;

  select c.last_seq into v_last_seq from public.channel c where c.id = p_channel and c.deleted_at is null;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'channel_not_found');
  end if;

  update public.channel_member
     set last_read_seq = greatest(last_read_seq, least(p_seq, v_last_seq))
   where channel_id = p_channel and user_id = p_actor
  returning last_read_seq into v_read;
  if not found then
    if private.channel_view(p_actor, p_channel) is null then
      return jsonb_build_object('ok', false, 'code', 'channel_not_found');
    end if;
    return jsonb_build_object('ok', false, 'code', 'not_a_member');
  end if;

  return jsonb_build_object('ok', true, 'lastReadSeq', v_read);
end;
$$;

revoke all on function public.mark_read(uuid, uuid, bigint) from public, anon, authenticated;
grant execute on function public.mark_read(uuid, uuid, bigint) to service_role;

-- data-model §7.2: read_state.updated on user:{user_id} when last_read_seq changes, so every tab
-- and device clears the count (ADR-0008).
create function private.read_state_updated_broadcast()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform realtime.send(
    jsonb_build_object('type', 'read_state.updated', 'channelId', new.channel_id, 'lastReadSeq', new.last_read_seq, 'v', 1),
    'read_state.updated',
    'user:' || new.user_id::text,
    true
  );
  return null;
end;
$$;

revoke all on function private.read_state_updated_broadcast() from public, anon, authenticated;

create trigger read_state_updated_broadcast
  after update of last_read_seq on public.channel_member
  for each row
  when (new.last_read_seq is distinct from old.last_read_seq)
  execute function private.read_state_updated_broadcast();

-- AC-26 (ADR-0008): unread = top-level messages after last_read_seq, not the caller's own and not
-- deleted. Served by message_channel_top_level_seq_idx. security invoker, so RLS applies.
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
     and c.deleted_at is null
   order by c.name;
$$;

-- Realtime (data-model §7.1). The workspace id in a `workspace:{uuid}` topic, or null.
create function private.topic_workspace_id(topic text)
returns uuid
language sql
immutable
set search_path = ''
as $$
  select case
    when topic ~ '^workspace:[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
    then substring(topic from 11)::uuid
  end;
$$;

revoke all on function private.topic_workspace_id(text) from public, anon;
grant execute on function private.topic_workspace_id(text) to authenticated, service_role;

-- AC-25 (ADR-0003): channel members may send `typing` broadcasts on channel:{uuid}, nothing else.
create policy channel_topic_typing_send on realtime.messages
  for insert to authenticated
  with check (
    realtime.messages.extension = 'broadcast'
    and realtime.messages.event = 'typing'
    and private.is_channel_member(private.topic_channel_id((select realtime.topic())))
  );

-- AC-24 (ADR-0008): workspace members, guests included, listen on and track presence on workspace:{uuid}.
create policy workspace_topic_listen on realtime.messages
  for select to authenticated
  using (private.ws_role(private.topic_workspace_id((select realtime.topic()))) is not null);

create policy workspace_topic_presence_track on realtime.messages
  for insert to authenticated
  with check (
    realtime.messages.extension = 'presence'
    and private.ws_role(private.topic_workspace_id((select realtime.topic()))) is not null
  );
