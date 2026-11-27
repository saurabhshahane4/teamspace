-- 0006 realtime, Slice 0 part (docs/data-model.md §7; ADR-0003):
-- listen policy on channel:{uuid} and the message.created trigger. Payloads carry ids only.

-- The channel id in a `channel:{uuid}` topic, or null for any other topic.
create function private.topic_channel_id(topic text)
returns uuid
language sql
immutable
set search_path = ''
as $$
  select case
    when topic ~ '^channel:[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
    then substring(topic from 9)::uuid
  end;
$$;

revoke all on function private.topic_channel_id(text) from public, anon;
grant execute on function private.topic_channel_id(text) to authenticated, service_role;

create policy channel_topic_listen on realtime.messages
  for select to authenticated
  using (private.can_read_channel(private.topic_channel_id((select realtime.topic()))));

create function private.message_created_broadcast()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform realtime.send(
    jsonb_build_object(
      'type', 'message.created',
      'messageId', new.id,
      'parentId', new.parent_id,
      'authorId', new.author_id,
      'seq', new.seq,
      'changeSeq', new.change_seq,
      'v', 1
    ),
    'message.created',
    'channel:' || new.channel_id::text,
    true
  );
  return null;
end;
$$;

revoke all on function private.message_created_broadcast() from public, anon, authenticated;

create trigger message_created_broadcast
  after insert on public.message
  for each row execute function private.message_created_broadcast();
