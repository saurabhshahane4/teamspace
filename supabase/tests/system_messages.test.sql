-- System lines: message.kind, update_channel_topic's line, and everything a system line may not do
-- (docs/data-model.md §4.6, §5, §7.2; docs/plans/slice-13.md Q-S13-14 to Q-S13-17; AC-64, AC-11,
-- AC-45, AC-37). Seed: data-model §9.
begin;
create extension if not exists pgtap with schema extensions;
select plan(47);

create temp table t on commit drop as
select 'a0000000-0000-4000-8000-000000000001'::uuid as arjun,
       'a0000000-0000-4000-8000-000000000002'::uuid as priya,
       'a0000000-0000-4000-8000-000000000003'::uuid as meera,
       'a0000000-0000-4000-8000-000000000004'::uuid as vikram,
       'b0000000-0000-4000-8000-000000000001'::uuid as ws,
       'c0000000-0000-4000-8000-000000000001'::uuid as general,
       'c0000000-0000-4000-8000-000000000002'::uuid as finance,
       'c0000000-0000-4000-8000-000000000003'::uuid as project_x;
grant select on t to authenticated, service_role;

create function pg_temp.act_as(uid uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
$$;

select has_column('public', 'message', 'kind', 'AC-64 c1 · message has a kind');
select has_column('public', 'message', 'system_text', 'AC-64 c1 · and the text of a system line');
select is((select kind from public.message where channel_id = (select general from t) and seq = 1), 'user', 'AC-64 c1 · existing messages are user messages');

-- The line is posted by the topic change, in the same transaction
create temp table before on commit drop as
select (select last_seq from public.channel where id = (select general from t)) as seq;
create temp table unread_before on commit drop as select 0 as n;
grant all on unread_before to authenticated;
select pg_temp.act_as((select priya from t));
set local role authenticated;
update unread_before set n = (select unread_count from public.sidebar_state((select ws from t)) where id = (select general from t));
reset role;

set local role service_role;
select is((public.update_channel_topic((select vikram from t), (select general from t), 'Zebra roadmap') ->> 'ok')::boolean, true,
  'AC-64 c1 · a member sets the topic');
reset role;
select is((select count(*)::int from public.message where channel_id = (select general from t) and kind = 'system'), 1,
  'AC-64 c1 · a system line was posted');
create temp table line on commit drop as
select * from public.message where channel_id = (select general from t) and kind = 'system';
grant select on line to authenticated, service_role;
select is((select system_text from line), 'Zebra roadmap', 'AC-64 c1 · it carries the new topic');
select is((select body from line), '', 'AC-64 c1 · its body is empty (so search has nothing to match)');
select is((select author_id from line), (select vikram from t), 'AC-64 c1 · it is by the person who changed the topic');
select is((select parent_id from line), null, 'AC-64 c1 · and top level');
select is((select seq from line), (select seq from before) + 1, 'AC-64 c1 · it takes the next seq');
select is((select change_seq from line), (select seq from line), 'AC-64 c1 · and its change_seq');
select is((select last_seq from public.channel where id = (select general from t)), (select seq from line), 'AC-64 c1 · the channel counter moved with it');

-- No change, no line; clearing is a line; clearing nothing is not
set local role service_role;
select public.update_channel_topic((select vikram from t), (select general from t), '  Zebra roadmap ');
reset role;
select is((select count(*)::int from public.message where channel_id = (select general from t) and kind = 'system'), 1,
  'AC-64 c2 · saving the same topic (after trimming) posts nothing');
set local role service_role;
select public.update_channel_topic((select priya from t), (select general from t), '');
reset role;
select is((select array_agg(system_text order by seq) from public.message where channel_id = (select general from t) and kind = 'system'),
  array['Zebra roadmap', ''], 'AC-64 c2 · clearing the topic posts a line with empty text');
set local role service_role;
select public.update_channel_topic((select priya from t), (select general from t), '');
reset role;
select is((select count(*)::int from public.message where channel_id = (select general from t) and kind = 'system'), 2,
  'AC-64 c2 · clearing an empty topic posts nothing');

-- Who may not (and no line either)
set local role service_role;
select is(public.update_channel_topic((select meera from t), (select project_x from t), 'nope') ->> 'code', 'forbidden_role',
  'AC-64 c3 · a guest can''t set the topic');
select is(public.update_channel_topic((select priya from t), (select finance from t), 'nope') ->> 'code', 'not_a_member',
  'AC-64 c3 · a non-member can''t');
select is(public.update_channel_topic((select meera from t), (select general from t), 'nope') ->> 'code', 'channel_not_found',
  'AC-37 c1 · an uninvited guest learns nothing');
select is(public.update_channel_topic((select priya from t), (select general from t), repeat('t', 251)) ->> 'code', 'validation_failed',
  'AC-64 c3 · 251 characters are refused');
select is((public.update_channel_topic((select priya from t), (select general from t), repeat('t', 250)) ->> 'ok')::boolean, true,
  'AC-64 c3 · 250 are fine');
create temp table dmc on commit drop as
select (public.start_dm((select priya from t), (select ws from t), array[(select vikram from t)]) -> 'channel' ->> 'id')::uuid as id;
select is(public.update_channel_topic((select priya from t), (select id from dmc), 'nope') ->> 'code', 'forbidden_role',
  'AC-45 c3 · a direct message has no topic');
reset role;
select is((select count(*)::int from public.message where kind = 'system' and channel_id in ((select project_x from t), (select finance from t), (select id from dmc))), 0,
  'AC-64 c3 · none of the refusals left a line');
select is((select count(*)::int from public.message where channel_id = (select general from t) and kind = 'system'), 3,
  'AC-64 c3 · #general has exactly the three real changes');

-- What a system line may not do
set local role service_role;
select is(public.edit_message((select vikram from t), (select id from line), 'hacked') ->> 'code', 'forbidden_role',
  'AC-64 c4 · even its author can''t edit a system line');
select is(public.delete_message((select vikram from t), (select id from line)) ->> 'code', 'forbidden_role',
  'AC-64 c4 · or delete it');
select is(public.post_message((select priya from t), (select general from t), (select id from line), 'a reply', gen_random_uuid()) ->> 'code', 'invalid_parent',
  'AC-64 c4 · or reply to it');
select is(public.add_reaction((select priya from t), (select id from line), '👍') ->> 'code', 'message_not_found',
  'AC-64 c4 · or react to it');
select is((select body from public.message where id = (select id from line)), '', 'AC-64 c4 · the line is untouched');
select is((select count(*)::int from public.message where channel_id = (select general from t) and kind <> 'user' and kind <> 'system'), 0, 'AC-64 c4 · kinds are only user or system');
-- post_message can't be made to write one: it has no kind parameter and always writes `user`
select is((select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'public' and p.proname = 'post_message' and 'p_kind' = any (p.proargnames)), 0,
  'AC-64 c5 · post_message has no kind parameter');
create temp table posted on commit drop as
select (public.post_message((select vikram from t), (select general from t), null, 'I set the topic to nothing', gen_random_uuid()) -> 'message' ->> 'id')::uuid as id;
reset role;
select is((select kind from public.message where id = (select id from posted)), 'user', 'AC-64 c5 · a posted message is a user message');
select is((select system_text from public.message where id = (select id from posted)), null, 'AC-64 c5 · with no system text');

-- The shape is a database rule, not only a function's habit
select throws_ok($$ insert into public.message (channel_id, author_id, seq, change_seq, body, client_msg_id, kind, system_text)
  values ((select general from t), (select priya from t), 900, 900, 'forged', gen_random_uuid(), 'system', 'x') $$,
  '23514', null, 'AC-64 c5 · a system line with a body is refused by a check');
select throws_ok($$ insert into public.message (channel_id, author_id, seq, change_seq, body, client_msg_id, kind, system_text, parent_id)
  values ((select general from t), (select priya from t), 901, 901, '', gen_random_uuid(), 'system', 'x', (select id from line)) $$,
  '23514', null, 'AC-64 c5 · a system line that is a reply is refused');
select throws_ok($$ insert into public.message (channel_id, author_id, seq, change_seq, body, client_msg_id, kind, system_text)
  values ((select general from t), (select priya from t), 902, 902, 'hi', gen_random_uuid(), 'user', 'x') $$,
  '23514', null, 'AC-64 c5 · a user message with system text is refused');
select throws_ok($$ insert into public.message (channel_id, author_id, seq, change_seq, body, client_msg_id, kind)
  values ((select general from t), (select priya from t), 903, 903, 'hi', gen_random_uuid(), 'bot') $$,
  '23514', null, 'AC-64 c5 · an unknown kind is refused');
select pg_temp.act_as((select priya from t));
set local role authenticated;
select throws_ok($$ insert into public.message (channel_id, author_id, seq, change_seq, body, client_msg_id, kind, system_text)
  values ((select general from t), (select priya from t), 904, 904, '', gen_random_uuid(), 'system', 'x') $$,
  '42501', null, 'AC-64 c5 · and a signed-in person can''t insert at all');
reset role;

-- It counts as nothing: no unread, no mention, no search hit, no activity
select pg_temp.act_as((select priya from t));
set local role authenticated;
select is((select unread_count from public.sidebar_state((select ws from t)) where id = (select general from t)),
  (select n from unread_before) + 1,
  'AC-64 c6 · Priya''s unread count rose by the one real message posted after the lines, not by the lines');
select is((select count(*)::int from public.search_messages((select ws from t), array['zebra'], '{}', null)), 0,
  'AC-64 c6 · the topic text isn''t searchable as a message');
select is((select count(*)::int from public.activity_feed((select ws from t)) where message_id = (select id from line)), 0,
  'AC-64 c6 · a system line is no activity item');
select is((select count(*)::int from public.message where id = (select id from line)), 1, 'AC-64 c6 · but members read it as a message');
reset role;
select is((select count(*)::int from public.message_mention where message_id = (select id from line)), 0, 'AC-64 c6 · it has no mention rows');
select pg_temp.act_as((select arjun from t));
set local role authenticated;
select is((select count(*)::int from public.message where id = (select id from line)), 1, 'AC-64 c6 · an admin reading public #general reads it too');
reset role;
select pg_temp.act_as((select meera from t));
set local role authenticated;
select is((select count(*)::int from public.message where id = (select id from line)), 0, 'AC-37 c2 · an uninvited guest does not');
reset role;

-- Realtime: ids and the kind, never the topic
select is((select payload - 'id' from realtime.messages where event = 'message.created' and payload ->> 'messageId' = (select id from line)::text),
  jsonb_build_object('type', 'message.created', 'messageId', (select id from line), 'parentId', null, 'authorId', (select vikram from t),
    'seq', (select seq from line), 'changeSeq', (select change_seq from line), 'kind', 'system', 'v', 1),
  'AC-64 c7 · message.created for a line carries ids, numbers and kind: system');
select is((select count(*)::int from realtime.messages where event = 'message.created' and payload::text like '%Zebra%'), 0,
  'AC-64 c7 · never the topic text');
select is((select payload ->> 'kind' from realtime.messages where event = 'message.created' and payload ->> 'messageId' = (select id from posted)::text), 'user',
  'AC-64 c7 · and kind: user for a posted message');

select * from finish();
rollback;
