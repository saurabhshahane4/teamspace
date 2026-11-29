-- saved_message, save_message, unsave_message and the saved.changed event
-- (docs/data-model.md §4.7h, §5, §6, §7.2; docs/plans/slice-13.md Q-S13-13, Q-S13-21; AC-61, AC-45,
-- AC-37). The list must drop what the owner can no longer read by RLS. Seed: data-model §9.
begin;
create extension if not exists pgtap with schema extensions;
select plan(39);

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

create temp table pub on commit drop as
select (public.create_channel((select vikram from t), (select ws from t), 'open-room', 'public', null) -> 'channel' ->> 'id')::uuid as id;
create temp table dm on commit drop as
select (public.start_dm((select priya from t), (select ws from t), array[(select vikram from t)]) -> 'channel' ->> 'id')::uuid as id;
create temp table m on commit drop as
select (select id from public.message where channel_id = (select general from t) and seq = 1) as gen,
       (public.post_message((select vikram from t), (select finance from t), null, 'finance secret', gen_random_uuid()) -> 'message' ->> 'id')::uuid as fin,
       (public.post_message((select priya from t), (select project_x from t), null, 'project secret', gen_random_uuid()) -> 'message' ->> 'id')::uuid as px,
       (public.post_message((select vikram from t), (select id from pub), null, 'open message', gen_random_uuid()) -> 'message' ->> 'id')::uuid as op,
       (public.post_message((select priya from t), (select id from dm), null, 'dm secret', gen_random_uuid()) -> 'message' ->> 'id')::uuid as dm;
create temp table rep on commit drop as
select (public.post_message((select vikram from t), (select general from t), (select gen from m), 'a reply', gen_random_uuid()) -> 'message' ->> 'id')::uuid as id;
grant select on pub, dm, m, rep to authenticated, service_role;

select is((select count(*)::int from pg_class c join pg_namespace n on n.oid = c.relnamespace
            where n.nspname = 'public' and c.relname = 'saved_message' and c.relrowsecurity), 1,
  'AC-61 c1 · saved_message has row level security on');
select table_privs_are('public', 'saved_message', 'authenticated', array['SELECT'], 'AC-61 c1 · authenticated holds SELECT only on saved_message');
select table_privs_are('public', 'saved_message', 'anon', array[]::text[], 'AC-61 c1 · anon holds nothing on saved_message');

-- Who may save
set local role service_role;
select is((public.save_message((select priya from t), (select gen from m)) ->> 'changed')::boolean, true, 'AC-61 c2 · a member saves a message');
select is((public.save_message((select priya from t), (select gen from m)) ->> 'changed')::boolean, false, 'AC-61 c2 · saving again changes nothing');
select is((public.save_message((select priya from t), (select id from rep)) ->> 'ok')::boolean, true, 'AC-61 c2 · a thread reply can be saved');
select is((public.save_message((select priya from t), (select op from m)) ->> 'ok')::boolean, true,
  'AC-61 c2 · someone who can read a public channel without joining it can save its message');
select is((public.save_message((select arjun from t), (select op from m)) ->> 'ok')::boolean, true, 'AC-61 c2 · so can an admin');
select is((public.save_message((select priya from t), (select dm from m)) ->> 'ok')::boolean, true, 'AC-61 c2 · a DM participant saves a DM message');
select is(public.save_message((select priya from t), (select fin from m)) ->> 'code', 'message_not_found',
  'AC-37 c1 · a member who can''t read private #finance can''t save from it, and learns nothing');
select is(public.save_message((select arjun from t), (select fin from m)) ->> 'code', 'message_not_found',
  'AC-37 c1 · nor an admin outside it');
select is(public.save_message((select meera from t), (select gen from m)) ->> 'code', 'message_not_found',
  'AC-37 c1 · nor a guest who wasn''t invited to #general');
select is((public.save_message((select meera from t), (select px from m)) ->> 'ok')::boolean, true,
  'AC-61 c2 · an invited guest saves in their channel');
select is(public.save_message((select arjun from t), (select dm from m)) ->> 'code', 'message_not_found',
  'AC-45 c1 · an admin outside a DM can''t save from it');
select is(public.save_message((select priya from t), gen_random_uuid()) ->> 'code', 'message_not_found', 'AC-61 c2 · an unknown message');
select public.update_channel_topic((select vikram from t), (select finance from t), 'Budgets');
select is(public.save_message((select vikram from t), (select id from public.message where channel_id = (select finance from t) and kind = 'system' limit 1)) ->> 'code', 'message_not_found',
  'AC-64 c4 · a system line can''t be saved');
reset role;

-- The list is private and follows what the owner can read
select pg_temp.act_as((select priya from t));
set local role authenticated;
select is((select count(*)::int from public.saved_message), 4, 'AC-61 c3 · Priya reads her four saved items (#general, reply, #open-room, DM)');
select throws_ok($$ insert into public.saved_message (user_id, message_id, channel_id) values ((select priya from t), (select op from m), (select id from pub)) $$,
  '42501', null, 'AC-61 c3 · a saved item can''t be written directly');
reset role;
select pg_temp.act_as((select vikram from t));
set local role authenticated;
select is((select count(*)::int from public.saved_message), 0, 'AC-61 c3 · Vikram, in the same channels, sees none of Priya''s');
reset role;
select pg_temp.act_as((select arjun from t));
set local role authenticated;
select is((select count(*)::int from public.saved_message), 1, 'AC-61 c3 · an admin sees only their own');
select is((select count(*)::int from public.saved_message where user_id = (select priya from t)), 0, 'AC-61 c3 · never anyone else''s');
reset role;

-- Leaving a private channel drops the saved item by RLS (the row stays, Q-S13-21)
set local role service_role;
select public.leave_channel((select meera from t), (select project_x from t));
reset role;
select is((select count(*)::int from public.saved_message where user_id = (select meera from t)), 1, 'AC-61 c4 · the row of a guest who left is still stored');
select pg_temp.act_as((select meera from t));
set local role authenticated;
select is((select count(*)::int from public.saved_message), 0, 'AC-61 c4 · but a guest who left #project-x reads none of it');
reset role;
-- ...and returns when they are added back
insert into public.channel_member (channel_id, user_id, workspace_id, added_by)
values ((select project_x from t), (select meera from t), (select ws from t), (select priya from t));
select pg_temp.act_as((select meera from t));
set local role authenticated;
select is((select count(*)::int from public.saved_message), 1, 'AC-61 c4 · it shows again once they are back in the channel');
reset role;

-- A removed member of a private channel: same thing for a member
set local role service_role;
select public.save_message((select vikram from t), (select fin from m));
reset role;
select pg_temp.act_as((select vikram from t));
set local role authenticated;
select is((select count(*)::int from public.saved_message), 1, 'AC-61 c4 · Vikram reads his saved #finance message');
reset role;
delete from public.channel_member where channel_id = (select finance from t) and user_id = (select vikram from t);
select pg_temp.act_as((select vikram from t));
set local role authenticated;
select is((select count(*)::int from public.saved_message), 0, 'AC-61 c4 · and it drops out after he is removed from #finance');
reset role;

-- Unsave
set local role service_role;
select is((public.unsave_message((select priya from t), (select id from rep)) ->> 'changed')::boolean, true, 'AC-61 c5 · unsave removes the row');
select is((public.unsave_message((select priya from t), (select id from rep)) ->> 'changed')::boolean, false, 'AC-61 c5 · and is idempotent');
select is((public.unsave_message((select vikram from t), (select fin from m)) ->> 'changed')::boolean, true,
  'AC-61 c5 · a person can unsave an item they can no longer read');
select is((public.unsave_message((select arjun from t), (select gen from m)) ->> 'changed')::boolean, false,
  'AC-61 c5 · unsave never touches someone else''s row');
reset role;

-- Deleting the message removes it for everyone
select is((select count(*)::int from public.saved_message where message_id = (select gen from m)), 1, 'AC-61 c6 · Priya''s #general item is stored');
set local role service_role;
select public.delete_message((select author_id from public.message where id = (select gen from m)), (select gen from m));
reset role;
select is((select count(*)::int from public.saved_message where message_id = (select gen from m)), 0, 'AC-61 c6 · deleting the message removes the saved rows');

-- Cap
insert into public.message (channel_id, author_id, seq, change_seq, body, client_msg_id)
select (select id from pub), (select vikram from t), 1 + n, 1 + n, 'bulk ' || n, gen_random_uuid() from generate_series(1, 501) n;
update public.channel set last_seq = 502 where id = (select id from pub);
insert into public.saved_message (user_id, message_id, channel_id)
select (select arjun from t), m.id, m.channel_id from public.message m
 where m.channel_id = (select id from pub) and m.body like 'bulk %' and m.seq <= 499;
set local role service_role;
select is((public.save_message((select arjun from t), (select id from public.message where channel_id = (select id from pub) and seq = 501)) ->> 'ok')::boolean, true, 'AC-61 c7 · the 500th item is saved');
select is(public.save_message((select arjun from t), (select id from public.message where channel_id = (select id from pub) and seq = 502)) ->> 'code', 'limit_reached',
  'AC-61 c7 · the 501st is refused (cap 500, Q-S13-13)');
select is((public.save_message((select arjun from t), (select id from public.message where channel_id = (select id from pub) and seq = 501)) ->> 'changed')::boolean, false,
  'AC-61 c7 · saving one already saved is fine at the cap');
reset role;

-- Events: the owner's own topic, ids only
delete from realtime.messages where event = 'saved.changed';
set local role service_role;
select public.save_message((select priya from t), (select px from m));
reset role;
select is((select payload - 'id' from realtime.messages where event = 'saved.changed' and topic = 'user:' || (select priya from t)),
  jsonb_build_object('type', 'saved.changed', 'messageId', (select px from m), 'v', 1),
  'AC-61 c8 · saved.changed goes to the owner''s own topic with the message id only');
select is((select count(*)::int from realtime.messages where event = 'saved.changed' and topic <> 'user:' || (select priya from t)), 0,
  'AC-61 c8 · to nobody else');

select function_privs_are('public', 'save_message', array['uuid', 'uuid'], 'authenticated', array[]::text[], 'AC-61 c3 · authenticated cannot execute save_message');
select function_privs_are('public', 'unsave_message', array['uuid', 'uuid'], 'service_role', array['EXECUTE'], 'AC-61 c3 · service_role can execute unsave_message');

select * from finish();
rollback;
