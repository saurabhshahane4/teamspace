-- Slice 11 events (docs/data-model.md §7.2; docs/api.md §6; ADR-0003, ADR-0019): activity.created,
-- activity.read and mute.changed on user:{id}, dnd.changed on workspace:{id}. Ids and flags only
-- (security rule 3): never message text.
begin;
create extension if not exists pgtap with schema extensions;
select plan(13);

create temp table t on commit drop as
select 'a0000000-0000-4000-8000-000000000001'::uuid as arjun,
       'a0000000-0000-4000-8000-000000000002'::uuid as priya,
       'a0000000-0000-4000-8000-000000000003'::uuid as meera,
       'a0000000-0000-4000-8000-000000000004'::uuid as vikram,
       'b0000000-0000-4000-8000-000000000001'::uuid as ws,
       'c0000000-0000-4000-8000-000000000001'::uuid as general;

select has_trigger('public', 'message', 'activity_created_broadcast', 'AC-51 c7 · message has the reply activity trigger');
select has_trigger('public', 'activity_read', 'activity_read_broadcast', 'AC-51 c7 · activity_read has its trigger');
select has_trigger('public', 'channel_mute', 'channel_mute_broadcast', 'AC-53 c6 · channel_mute has its trigger');
select has_trigger('public', 'do_not_disturb', 'dnd_broadcast', 'AC-54 c5 · do_not_disturb has its trigger');

create temp table m on commit drop as
select (public.post_message((select priya from t), (select general from t), null, 'a thread with secret', gen_random_uuid()) -> 'message' ->> 'id')::uuid as top;
create temp table r on commit drop as
select (public.post_message((select vikram from t), (select general from t), (select top from m), 'first secret reply', gen_random_uuid()) -> 'message' ->> 'id')::uuid as one;
create temp table r2 on commit drop as
select (public.post_message((select arjun from t), (select general from t), (select top from m), 'second secret reply', gen_random_uuid()) -> 'message' ->> 'id')::uuid as two;

-- Vikram's reply tells Priya (the thread's author); Arjun's tells Priya and Vikram, not Arjun.
select is((select array_agg(topic order by topic) from realtime.messages where event = 'activity.created' and payload ->> 'messageId' = (select one from r)::text),
  array['user:' || (select priya from t)], 'AC-51 c7 · the first reply tells the thread''s author only');
select is((select array_agg(topic order by topic) from realtime.messages where event = 'activity.created' and payload ->> 'messageId' = (select two from r2)::text),
  (select array_agg(x order by x) from unnest(array['user:' || (select priya from t), 'user:' || (select vikram from t)]) x),
  'AC-51 c7 · the second tells the author and the earlier replier, not the replier');
select is((select payload - 'id' from realtime.messages where event = 'activity.created' and payload ->> 'messageId' = (select one from r)::text),
  jsonb_build_object('type', 'activity.created', 'messageId', (select one from r), 'channelId', (select general from t), 'v', 1),
  'AC-51 c7 · the payload is ids only');
select is((select count(*)::int from realtime.messages where event = 'activity.created' and payload::text like '%secret%'), 0,
  'AC-51 c7 · and never carries message text');
select is((select count(*)::int from realtime.messages where event = 'activity.created' and payload ->> 'messageId' = (select top from m)::text), 0,
  'AC-51 c7 · a top-level message sends no activity.created (mentions and conversations have their own events)');

-- activity.read, mute.changed
select public.mark_activity_read((select priya from t), array[(select one from r)]);
select is((select payload - 'id' from realtime.messages where event = 'activity.read' and topic = 'user:' || (select priya from t)),
  jsonb_build_object('type', 'activity.read', 'messageId', (select one from r), 'v', 1),
  'AC-51 c7 · opening an item sends activity.read to the person''s own topic');
select public.set_channel_mute((select priya from t), (select general from t), true);
select is((select payload - 'id' from realtime.messages where event = 'mute.changed' and topic = 'user:' || (select priya from t)),
  jsonb_build_object('type', 'mute.changed', 'channelId', (select general from t), 'muted', true, 'v', 1),
  'AC-53 c6 · muting sends mute.changed with the channel id and the flag');

-- dnd.changed goes to the person's workspaces' topics
select public.set_dnd((select priya from t), now() + interval '1 hour');
select is((select payload - 'id' from realtime.messages where event = 'dnd.changed' and topic = 'workspace:' || (select ws from t)),
  jsonb_build_object('type', 'dnd.changed', 'userId', (select priya from t), 'v', 1),
  'AC-54 c5 · DND sends dnd.changed to the workspace topic with the user id only (no end time)');
select public.clear_dnd((select priya from t));
select is((select count(*)::int from realtime.messages where event = 'dnd.changed'), 2, 'AC-54 c5 · turning it off sends it again');

select * from finish();
rollback;
