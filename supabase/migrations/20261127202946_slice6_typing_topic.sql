-- Slice 6 · typing on its own Realtime topic, typing:{channel uuid} (ADR-0015; data-model §7.1;
-- AC-25; Q-S6-9).
--
-- Realtime decides a client's send permission once, when it joins a topic, by inserting a probe
-- row with only `topic` and `extension` (realtime.authorize()). The probe has no `event`, so
-- `channel_topic_typing_send` (migration slice6_read_state), which required `event = 'typing'`,
-- never passed and every typing broadcast was refused. Dropping the event check on channel:{id}
-- would let any member broadcast a fake message.created there, so typing moves to a topic of its
-- own and channel:{id} becomes listen-only for clients (server triggers only).
--
-- Compatibility: no released client sends typing (the UI ships with this change), so dropping
-- the old policy breaks nothing.

-- The channel id in a `typing:{uuid}` topic, or null for any other topic.
create function private.topic_typing_channel_id(topic text)
returns uuid
language sql
immutable
set search_path = ''
as $$
  select case
    when topic ~ '^typing:[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
    then substring(topic from 8)::uuid
  end;
$$;

revoke all on function private.topic_typing_channel_id(text) from public, anon;
grant execute on function private.topic_typing_channel_id(text) to authenticated, service_role;

-- channel:{uuid} is listen-only for clients from now on.
drop policy channel_topic_typing_send on realtime.messages;

-- AC-25: anyone who can read the channel may listen for typing on typing:{uuid}.
create policy typing_topic_listen on realtime.messages
  for select to authenticated
  using (private.can_read_channel(private.topic_typing_channel_id((select realtime.topic()))));

-- AC-25: channel members may broadcast on typing:{uuid}. No event condition: the join-time probe
-- has none. Payloads are `{ userId }` and aren't checked against the sender (ADR-0015).
create policy typing_topic_send on realtime.messages
  for insert to authenticated
  with check (
    realtime.messages.extension = 'broadcast'
    and private.is_channel_member(private.topic_typing_channel_id((select realtime.topic())))
  );
