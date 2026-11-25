-- 0005 write functions, Slice 0 part: post_message only (docs/data-model.md §5; ADR-0007).
-- No mentions, threads or rate limit yet (Slices 2 and 5).

create function private.message_json(m public.message)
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
    'clientMsgId', m.client_msg_id
  );
$$;

revoke all on function private.message_json(public.message) from public, anon, authenticated;

-- Returns { ok: true, created, message } or { ok: false, code } (ADR-0004 codes).
create function public.post_message(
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
  v_seq bigint;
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
    return jsonb_build_object('ok', false, 'code', 'not_a_member'); -- AC-14 (2)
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
  if p_parent is not null then
    -- Threads arrive in Slice 5 (AC-20); until then every reply target is invalid.
    return jsonb_build_object('ok', false, 'code', 'invalid_parent');
  end if;

  update public.channel
     set last_seq = last_seq + 1
   where id = p_channel
  returning last_seq into v_seq;

  insert into public.message (channel_id, author_id, parent_id, seq, change_seq, body, client_msg_id)
  values (p_channel, p_actor, null, v_seq, v_seq, p_body, p_client_msg_id)
  on conflict (author_id, client_msg_id) do nothing
  returning * into v_msg;

  if not found then
    -- A concurrent request with the same client_msg_id won the insert.
    select * into v_msg
      from public.message
     where author_id = p_actor and client_msg_id = p_client_msg_id;
    return jsonb_build_object('ok', true, 'created', false, 'message', private.message_json(v_msg));
  end if;

  return jsonb_build_object('ok', true, 'created', true, 'message', private.message_json(v_msg));
end;
$$;

revoke all on function public.post_message(uuid, uuid, uuid, text, uuid) from public, anon, authenticated;
grant execute on function public.post_message(uuid, uuid, uuid, text, uuid) to service_role;
