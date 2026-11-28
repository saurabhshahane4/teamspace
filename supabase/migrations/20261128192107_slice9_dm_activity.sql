-- Slice 9 · direct message activity on the participants' own topics (docs/plans/slice-9.md Q-S9-20;
-- docs/data-model.md §7.2; AC-26, AC-45).
-- The sidebar raises a channel's unread count from `message.created` on that channel's topic, one
-- Realtime subscription per listed channel. A person can have many more direct messages than
-- channels, and Realtime caps the topics one connection may join (the "too many channels" error
-- showed up in the Slice 9 e2e runs), so conversations are not subscribed one by one: each new
-- message in one is also sent to every other participant's own `user:{id}` topic, which the page
-- already joins. Ids only (security rule 3); the client re-reads counts under RLS as for channels.

create function private.dm_message_created_broadcast()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_member uuid;
begin
  if not exists (select 1 from public.channel c where c.id = new.channel_id and c.kind <> 'channel') then
    return null;
  end if;
  for v_member in
    select cm.user_id from public.channel_member cm
     where cm.channel_id = new.channel_id and cm.user_id <> new.author_id
  loop
    perform realtime.send(
      jsonb_build_object(
        'type', 'dm.message.created',
        'channelId', new.channel_id,
        'messageId', new.id,
        'parentId', new.parent_id,
        'authorId', new.author_id,
        'seq', new.seq,
        'changeSeq', new.change_seq,
        'v', 1
      ),
      'dm.message.created',
      'user:' || v_member::text,
      true
    );
  end loop;
  return null;
end;
$$;

revoke all on function private.dm_message_created_broadcast() from public, anon, authenticated;

create trigger dm_message_created_broadcast
  after insert on public.message
  for each row execute function private.dm_message_created_broadcast();
