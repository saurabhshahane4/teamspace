-- message_pin, pin_message, unpin_message, the pin.changed event and the clean-up on delete
-- (docs/data-model.md §4.7g, §5, §6, §7.2; docs/plans/slice-13.md Q-S13-9 to Q-S13-12; AC-60, AC-45,
-- AC-37). Seed: data-model §9.
begin;
create extension if not exists pgtap with schema extensions;
select plan(52);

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

-- Messages: one in each seed channel, a public channel Priya hasn't joined, a DM, and a reply
create temp table pub on commit drop as
select (public.create_channel((select vikram from t), (select ws from t), 'open-room', 'public', null) -> 'channel' ->> 'id')::uuid as id;
create temp table dm on commit drop as
select (public.start_dm((select priya from t), (select ws from t), array[(select vikram from t)]) -> 'channel' ->> 'id')::uuid as id;
grant select on pub, dm to authenticated, service_role;
create temp table m on commit drop as
select (select id from public.message where channel_id = (select general from t) and seq = 1) as gen,
       (select id from public.message where channel_id = (select general from t) and seq = 2) as gen2,
       (public.post_message((select vikram from t), (select finance from t), null, 'finance secret', gen_random_uuid()) -> 'message' ->> 'id')::uuid as fin,
       (public.post_message((select priya from t), (select project_x from t), null, 'project secret', gen_random_uuid()) -> 'message' ->> 'id')::uuid as px,
       (public.post_message((select vikram from t), (select id from pub), null, 'open message', gen_random_uuid()) -> 'message' ->> 'id')::uuid as op,
       (public.post_message((select priya from t), (select id from dm), null, 'dm secret', gen_random_uuid()) -> 'message' ->> 'id')::uuid as dm,
       (public.post_message((select priya from t), (select general from t), (select id from public.message where channel_id = (select general from t) and seq = 1), 'a reply', gen_random_uuid()) -> 'message' ->> 'id')::uuid as rep;
grant select on m to authenticated, service_role;

select is((select count(*)::int from pg_class c join pg_namespace n on n.oid = c.relnamespace
            where n.nspname = 'public' and c.relname = 'message_pin' and c.relrowsecurity), 1,
  'AC-60 c1 · message_pin has row level security on');
select table_privs_are('public', 'message_pin', 'authenticated', array['SELECT'], 'AC-60 c1 · authenticated holds SELECT only on message_pin');
select table_privs_are('public', 'message_pin', 'anon', array[]::text[], 'AC-60 c1 · anon holds nothing on message_pin');

-- Who may pin
set local role service_role;
select is((public.pin_message((select priya from t), (select gen from m)) ->> 'changed')::boolean, true,
  'AC-60 c1 · a channel member pins a message');
select is((public.pin_message((select priya from t), (select gen from m)) ->> 'changed')::boolean, false,
  'AC-60 c1 · pinning again changes nothing (idempotent)');
select is((public.pin_message((select vikram from t), (select gen2 from m)) ->> 'ok')::boolean, true,
  'AC-60 c1 · any member pins any message, not only their own');
select is((public.pin_message((select arjun from t), (select gen from m)) ->> 'changed')::boolean, false,
  'AC-60 c1 · an admin who is a member can pin (already pinned here)');
select is(public.pin_message((select priya from t), (select fin from m)) ->> 'code', 'message_not_found',
  'AC-37 c1 · a member of #general can''t pin in private #finance, and learns nothing about it');
select is(public.pin_message((select arjun from t), (select fin from m)) ->> 'code', 'message_not_found',
  'AC-37 c1 · an admin outside private #finance can''t either');
select is(public.pin_message((select meera from t), (select gen from m)) ->> 'code', 'message_not_found',
  'AC-37 c1 · a guest not invited to #general gets message_not_found');
select is((public.pin_message((select meera from t), (select px from m)) ->> 'ok')::boolean, true,
  'AC-60 c1 · an invited guest can pin in the channel they are in (#project-x)');
select is(public.pin_message((select priya from t), (select op from m)) ->> 'code', 'not_a_member',
  'AC-60 c2 · someone who can read a public channel but isn''t in it gets not_a_member');
select is((public.pin_message((select priya from t), (select dm from m)) ->> 'ok')::boolean, true,
  'AC-60 c1 · a DM participant pins in the conversation');
select is(public.pin_message((select arjun from t), (select dm from m)) ->> 'code', 'message_not_found',
  'AC-45 c1 · an admin who isn''t a participant can''t pin in a DM, or learn it exists');
select is(public.pin_message((select meera from t), (select dm from m)) ->> 'code', 'message_not_found',
  'AC-45 c1 · neither can a guest');
select is(public.pin_message((select priya from t), (select rep from m)) ->> 'code', 'validation_failed',
  'AC-60 c3 · a thread reply can''t be pinned (Q-S13-10)');
select is(public.pin_message((select priya from t), gen_random_uuid()) ->> 'code', 'message_not_found',
  'AC-60 c3 · an unknown message');

-- A system line can't be pinned; a deleted message can't be pinned
select public.update_channel_topic((select vikram from t), (select finance from t), 'Budgets');
create temp table sys on commit drop as
select id from public.message where channel_id = (select finance from t) and kind = 'system' limit 1;
select is(public.pin_message((select vikram from t), (select id from sys)) ->> 'code', 'message_not_found',
  'AC-64 c4 · a system line can''t be pinned');
select public.delete_message((select priya from t), (select gen2 from m)); -- not the author (Vikram wrote it? no: seed seq 2 is Priya's)
select is(public.pin_message((select vikram from t), (select gen2 from m)) ->> 'code', 'message_not_found',
  'AC-60 c3 · a deleted message can''t be pinned');
reset role;
select is((select count(*)::int from public.message_pin where message_id = (select gen2 from m)), 0,
  'AC-60 c4 · deleting a message removes its pin (gen2 was pinned by Vikram before)');

-- Who reads pins
select pg_temp.act_as((select priya from t));
set local role authenticated;
select is((select count(*)::int from public.message_pin where channel_id = (select general from t)), 1, 'AC-60 c5 · a member reads #general''s pins');
select is((select count(*)::int from public.message_pin where channel_id = (select finance from t)), 0, 'AC-60 c5 · and not private #finance''s');
select is((select count(*)::int from public.message_pin where channel_id = (select id from dm)), 1, 'AC-60 c5 · a participant reads the DM''s pins');
select throws_ok($$ insert into public.message_pin (message_id, channel_id, pinned_by) values ((select op from m), (select id from pub), (select priya from t)) $$,
  '42501', null, 'AC-60 c5 · pins can''t be written directly');
reset role;
select pg_temp.act_as((select arjun from t));
set local role authenticated;
select is((select count(*)::int from public.message_pin where channel_id = (select general from t)), 1, 'AC-60 c5 · an admin reads #general''s pins');
select is((select count(*)::int from public.message_pin where channel_id = (select id from dm)), 0, 'AC-45 c2 · an admin outside the DM reads none of its pins');
reset role;
select pg_temp.act_as((select meera from t));
set local role authenticated;
select is((select count(*)::int from public.message_pin where channel_id = (select general from t)), 0, 'AC-37 c2 · an uninvited guest reads no pins of #general');
select is((select count(*)::int from public.message_pin where channel_id = (select project_x from t)), 1, 'AC-60 c5 · an invited guest reads the pins of #project-x');
reset role;
-- a member who leaves a private channel stops seeing its pins
set local role service_role;
select public.leave_channel((select meera from t), (select project_x from t));
reset role;
select pg_temp.act_as((select meera from t));
set local role authenticated;
select is((select count(*)::int from public.message_pin where channel_id = (select project_x from t)), 0,
  'AC-60 c5 · a guest who left #project-x reads none of its pins');
reset role;

-- Unpin
set local role service_role;
select is((public.unpin_message((select vikram from t), (select gen from m)) ->> 'changed')::boolean, true,
  'AC-60 c6 · any member can unpin, not only who pinned');
select is((public.unpin_message((select vikram from t), (select gen from m)) ->> 'changed')::boolean, false,
  'AC-60 c6 · unpinning twice changes nothing');
select is(public.unpin_message((select priya from t), (select fin from m)) ->> 'code', 'message_not_found',
  'AC-37 c1 · a non-member of private #finance can''t unpin there');
select is(public.unpin_message((select priya from t), (select op from m)) ->> 'code', 'not_a_member',
  'AC-60 c6 · nor in a public channel they haven''t joined');

-- Cap: 100 per conversation
create temp table cap_channel on commit drop as
select (public.create_channel((select vikram from t), (select ws from t), 'pin-cap', 'public', null) -> 'channel' ->> 'id')::uuid as id;
reset role;
insert into public.message (channel_id, author_id, seq, change_seq, body, client_msg_id)
select (select id from cap_channel), (select vikram from t), n, n, 'm' || n, gen_random_uuid() from generate_series(1, 101) n;
update public.channel set last_seq = 101 where id = (select id from cap_channel);
insert into public.message_pin (message_id, channel_id, pinned_by)
select m.id, m.channel_id, (select vikram from t) from public.message m where m.channel_id = (select id from cap_channel) and m.seq <= 100;
set local role service_role;
select is(public.pin_message((select vikram from t), (select id from public.message where channel_id = (select id from cap_channel) and seq = 101)) ->> 'code', 'limit_reached',
  'AC-60 c7 · the 101st pin in a conversation is refused (cap 100, Q-S13-11)');
select is((public.pin_message((select vikram from t), (select id from public.message where channel_id = (select id from cap_channel) and seq = 1)) ->> 'changed')::boolean, false,
  'AC-60 c7 · pinning one already pinned is still fine at the cap');
select public.unpin_message((select vikram from t), (select id from public.message where channel_id = (select id from cap_channel) and seq = 1));
select is((public.pin_message((select vikram from t), (select id from public.message where channel_id = (select id from cap_channel) and seq = 101)) ->> 'ok')::boolean, true,
  'AC-60 c7 · after an unpin there is room again');
reset role;

-- Events: ids only
delete from realtime.messages where event = 'pin.changed';
set local role service_role;
select public.pin_message((select priya from t), (select gen2 from m)); -- deleted: no event
select public.pin_message((select priya from t), (select dm from m)); -- already pinned: no event
select public.unpin_message((select priya from t), (select dm from m));
reset role;
select is((select count(*)::int from realtime.messages where event = 'pin.changed'), 1, 'AC-60 c8 · only a real change sends pin.changed');
select is((select payload - 'id' from realtime.messages where event = 'pin.changed' and topic = 'channel:' || (select id from dm)),
  jsonb_build_object('type', 'pin.changed', 'messageId', (select dm from m), 'v', 1),
  'AC-60 c8 · the payload is the message id and nothing else');
select is((select count(*)::int from realtime.messages where event = 'pin.changed' and payload::text like '%secret%'), 0,
  'AC-60 c8 · never message text');

select function_privs_are('public', 'pin_message', array['uuid', 'uuid'], 'authenticated', array[]::text[], 'AC-60 c5 · authenticated cannot execute pin_message');
select function_privs_are('public', 'unpin_message', array['uuid', 'uuid'], 'anon', array[]::text[], 'AC-60 c5 · anon cannot execute unpin_message');
select function_privs_are('public', 'pin_message', array['uuid', 'uuid'], 'service_role', array['EXECUTE'], 'AC-60 c5 · service_role can execute pin_message');
select has_index('public', 'message_pin', 'message_pin_channel_idx', 'AC-60 c5 · the per-conversation read has an index');

select * from finish();
rollback;
