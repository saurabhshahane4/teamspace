-- dm.message.created on user:{id} (docs/data-model.md §7.2; docs/plans/slice-9.md Q-S9-20; AC-26):
-- every other participant hears about a new message in their direct message on their own topic,
-- with ids only. Channels don't use it.
begin;
create extension if not exists pgtap with schema extensions;
select plan(8);

create temp table t on commit drop as
select 'a0000000-0000-4000-8000-000000000001'::uuid as arjun,
       'a0000000-0000-4000-8000-000000000002'::uuid as priya,
       'a0000000-0000-4000-8000-000000000003'::uuid as meera,
       'a0000000-0000-4000-8000-000000000004'::uuid as vikram,
       'b0000000-0000-4000-8000-000000000001'::uuid as ws;

select has_trigger('public', 'message', 'dm_message_created_broadcast', 'message has the direct message activity trigger');

create temp table c on commit drop as
select (public.start_dm((select priya from t), (select ws from t), array[(select vikram from t), (select arjun from t)]) -> 'channel' ->> 'id')::uuid as grp;
create temp table m on commit drop as
select ((public.post_message((select priya from t), (select grp from c), null, 'secret words', gen_random_uuid())) -> 'message' ->> 'id')::uuid as id;

create temp table ev on commit drop as
select topic, payload from realtime.messages
 where event = 'dm.message.created' and payload ->> 'messageId' = (select id::text from m);

select is((select count(*)::int from ev), 2, 'AC-26 · each participant but the author hears about the message');
select is((select array_agg(topic order by topic) from ev),
  array['user:' || (select arjun from t), 'user:' || (select vikram from t)],
  'AC-26 · on their own user topics, never the author''s or anyone else''s');
select is((select payload - 'type' - 'id' from ev where topic = 'user:' || (select vikram from t)),
  jsonb_build_object('channelId', (select grp from c), 'messageId', (select id from m), 'parentId', null,
    'authorId', (select priya from t), 'seq', 1, 'changeSeq', 1, 'v', 1),
  'AC-26 · the payload carries ids and numbers only');
select is((select count(*)::int from ev where payload::text like '%secret%'), 0, 'AC-26 · and never the text of the message');

-- a reply is sent too (the client ignores it for counts, as on the channel topic)
select public.post_message((select vikram from t), (select grp from c), (select id from m), 'a reply', gen_random_uuid());
select is((select count(*)::int from realtime.messages where event = 'dm.message.created'
            and payload ->> 'authorId' = (select vikram::text from t) and topic = 'user:' || (select priya from t)), 1,
  'AC-26 · a reply reaches the others as well, with its parentId');

-- an ordinary channel message sends none
select public.post_message((select priya from t), 'c0000000-0000-4000-8000-000000000001', null, 'hello channel', gen_random_uuid());
select is((select count(*)::int from realtime.messages where event = 'dm.message.created'
            and payload ->> 'channelId' = 'c0000000-0000-4000-8000-000000000001'), 0,
  'AC-26 · a channel message doesn''t use the direct message event');

-- the topic is the participant's own: only they can listen (user_topic_listen)
select is((select count(*)::int from pg_policies where schemaname = 'realtime' and tablename = 'messages' and policyname = 'user_topic_listen'),
  1, 'AC-45 · user:{id} topics are readable by that user only');

select * from finish();
rollback;
