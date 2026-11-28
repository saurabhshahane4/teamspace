-- add_reaction and remove_reaction (docs/data-model.md §4.7a, §5; docs/plans/slice-8.md Q-S8-2..Q-S8-7).
-- Called by route handlers as service_role.
begin;
create extension if not exists pgtap with schema extensions;
select plan(22);

select has_function('public', 'add_reaction', array['uuid', 'uuid', 'text', 'text'], 'add_reaction exists');
select has_function('public', 'remove_reaction', array['uuid', 'uuid', 'text'], 'remove_reaction exists');
select has_trigger('public', 'reaction', 'reaction_changed_broadcast', 'reaction has the broadcast trigger');

create temp table t on commit drop as
select 'a0000000-0000-4000-8000-000000000001'::uuid as arjun,
       'a0000000-0000-4000-8000-000000000002'::uuid as priya,
       'a0000000-0000-4000-8000-000000000003'::uuid as meera,
       'a0000000-0000-4000-8000-000000000004'::uuid as vikram,
       'c0000000-0000-4000-8000-000000000001'::uuid as general,
       'c0000000-0000-4000-8000-000000000002'::uuid as finance,
       'c0000000-0000-4000-8000-000000000003'::uuid as project_x;
grant select on t to service_role;
set local role service_role;

-- A message of Priya's in #general and in #project-x (with Meera, a guest member), one of Vikram's in #finance
create temp table m on commit drop as
select ((public.post_message((select priya from t), (select general from t), null, 'react to me', gen_random_uuid()))
          -> 'message' ->> 'id')::uuid as general_msg,
       ((public.post_message((select priya from t), (select project_x from t), null, 'guest can react', gen_random_uuid()))
          -> 'message' ->> 'id')::uuid as px_msg,
       ((public.post_message((select vikram from t), (select finance from t), null, 'secret', gen_random_uuid()))
          -> 'message' ->> 'id')::uuid as finance_msg;
grant select on m to service_role;

select is(public.add_reaction((select vikram from t), (select general_msg from m), '👍'),
  '{"ok": true, "changed": true}'::jsonb,
  'AC-46 · a channel member adds a reaction');
select is((select count(*)::int from public.reaction where message_id = (select general_msg from m)
             and user_id = (select vikram from t) and emoji = '👍'
             and channel_id = (select general from t)), 1,
  'AC-46 · the row holds message, user, emoji and the message''s channel');
select is(public.add_reaction((select vikram from t), (select general_msg from m), '👍'),
  '{"ok": true, "changed": false}'::jsonb,
  'AC-46 · adding the same reaction again is idempotent');
select is((select count(*)::int from public.reaction where message_id = (select general_msg from m)), 1,
  'AC-46 · still one row after the repeat');
select is((public.add_reaction((select arjun from t), (select general_msg from m), '👍') ->> 'ok')::boolean, true,
  'AC-46 · another member reacting with the same emoji adds a second row');
select is((select count(*)::int from public.reaction where message_id = (select general_msg from m)), 2,
  'AC-46 · the count per emoji is the number of rows');

select is(public.add_reaction((select meera from t), (select px_msg from m), '🎉'),
  '{"ok": true, "changed": true}'::jsonb,
  'AC-46 · a guest who is a channel member can react (AC-14 (4))');

-- who can't
select is(public.add_reaction((select meera from t), (select general_msg from m), '👍'),
  '{"ok": false, "code": "message_not_found"}'::jsonb,
  'AC-46 · a guest outside the channel gets message_not_found (AC-37)');
select is(public.add_reaction((select arjun from t), (select finance_msg from m), '👍'),
  '{"ok": false, "code": "message_not_found"}'::jsonb,
  'AC-46 · an admin outside a private channel gets message_not_found');
select is(public.add_reaction(gen_random_uuid(), (select general_msg from m), '👍'),
  '{"ok": false, "code": "message_not_found"}'::jsonb,
  'AC-46 · someone outside the workspace gets message_not_found');
select is(public.add_reaction((select vikram from t), gen_random_uuid(), '👍'),
  '{"ok": false, "code": "message_not_found"}'::jsonb,
  'AC-46 · an unknown message is message_not_found');

-- a member reading a public channel they haven't joined may look but not react
create temp table pub on commit drop as
select (public.create_channel((select vikram from t), 'b0000000-0000-4000-8000-000000000001',
          's8-pub-' || substr(md5(random()::text), 1, 6), 'public') -> 'channel' ->> 'id')::uuid as ch;
grant select on pub to service_role;
create temp table pub_msg on commit drop as
select ((public.post_message((select vikram from t), (select ch from pub), null, 'public one', gen_random_uuid()))
          -> 'message' ->> 'id')::uuid as id;
grant select on pub_msg to service_role;
select is(public.add_reaction((select priya from t), (select id from pub_msg), '👍'),
  '{"ok": false, "code": "not_a_member"}'::jsonb,
  'AC-46 · a member previewing a public channel without joining gets not_a_member');

-- emoji and limits
select is(public.add_reaction((select vikram from t), (select general_msg from m), ''),
  '{"ok": false, "code": "validation_failed"}'::jsonb,
  'AC-46 · an empty emoji is validation_failed');
select is(public.add_reaction((select vikram from t), (select general_msg from m), repeat('x', 33)),
  '{"ok": false, "code": "validation_failed"}'::jsonb,
  'AC-46 · an emoji over 32 characters is validation_failed');
-- Meera's 🎉 plus 19 more is 20 distinct emoji on the #project-x message
select public.add_reaction((select vikram from t), (select px_msg from m), e)
  from unnest(array['😀','😁','😂','😃','😄','😅','😆','😇','😈','😉','😊','😋','😌','😍','😎','😏','😐','😑','😒']) as e;
select is(public.add_reaction((select vikram from t), (select px_msg from m), '😓'),
  '{"ok": false, "code": "limit_reached"}'::jsonb,
  'AC-46 · the 21st distinct emoji on a message is limit_reached');
select is(public.add_reaction((select priya from t), (select px_msg from m), '😀'),
  '{"ok": true, "changed": true}'::jsonb,
  'AC-46 · the cap counts distinct emoji, so another person can still add one already there');

-- remove
select is(public.remove_reaction((select vikram from t), (select general_msg from m), '👍'),
  '{"ok": true, "changed": true}'::jsonb,
  'AC-46 · a member removes their own reaction');
select is(public.remove_reaction((select vikram from t), (select general_msg from m), '👍'),
  '{"ok": true, "changed": false}'::jsonb,
  'AC-46 · removing a reaction you don''t have is idempotent');
select is(public.remove_reaction((select meera from t), (select general_msg from m), '👍'),
  '{"ok": false, "code": "message_not_found"}'::jsonb,
  'AC-46 · a guest outside the channel can''t remove either');

select * from finish();
rollback;
