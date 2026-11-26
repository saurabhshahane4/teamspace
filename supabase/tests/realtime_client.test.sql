-- Client-sent Realtime: typing on channel:{id} and presence on workspace:{id}
-- (docs/data-model.md §7.1; ADR-0003, ADR-0008; AC-24, AC-25). Payloads aren't stored or checked.
begin;
create extension if not exists pgtap with schema extensions;
select plan(10);

insert into auth.users (id, aud, role, email) values
  ('d0000000-0000-4000-8000-000000000061', 'authenticated', 'authenticated', 'outsider-s6@example.test');
insert into public.profile (id, display_name, avatar_color) values ('d0000000-0000-4000-8000-000000000061', 'Otto', 3);

create function pg_temp.act(uid uuid, topic text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true),
         set_config('realtime.topic', topic, true);
$$;

-- Typing: Priya is a member of #general (c…01); not of #finance (c…02). Meera can't read #general.
select pg_temp.act('a0000000-0000-4000-8000-000000000002', 'channel:c0000000-0000-4000-8000-000000000001');
set local role authenticated;
select lives_ok($$ insert into realtime.messages (topic, extension, event, payload, private)
  values ('channel:c0000000-0000-4000-8000-000000000001', 'broadcast', 'typing', '{}', true) $$,
  'AC-25 · a member may send typing on channel:{id}');
select throws_ok($$ insert into realtime.messages (topic, extension, event, payload, private)
  values ('channel:c0000000-0000-4000-8000-000000000001', 'broadcast', 'message.created', '{}', true) $$,
  '42501', null, 'AC-25 · a member may not send other broadcast events on channel:{id}');
reset role;

select pg_temp.act('a0000000-0000-4000-8000-000000000002', 'channel:c0000000-0000-4000-8000-000000000002');
set local role authenticated;
select throws_ok($$ insert into realtime.messages (topic, extension, event, payload, private)
  values ('channel:c0000000-0000-4000-8000-000000000002', 'broadcast', 'typing', '{}', true) $$,
  '42501', null, 'AC-25 · Priya may not send typing on #finance (not a member)');
reset role;

select pg_temp.act('a0000000-0000-4000-8000-000000000003', 'channel:c0000000-0000-4000-8000-000000000001');
set local role authenticated;
select throws_ok($$ insert into realtime.messages (topic, extension, event, payload, private)
  values ('channel:c0000000-0000-4000-8000-000000000001', 'broadcast', 'typing', '{}', true) $$,
  '42501', null, 'AC-25 · Meera (guest) may not send typing on #general');
reset role;

-- Presence on workspace:{id}: members and guests of the workspace, nobody else.
insert into realtime.messages (topic, extension, event, payload, private)
values ('workspace:b0000000-0000-4000-8000-000000000001', 'presence', 'presence', '{}', true);

select pg_temp.act('a0000000-0000-4000-8000-000000000002', 'workspace:b0000000-0000-4000-8000-000000000001');
set local role authenticated;
select ok((select count(*) > 0 from realtime.messages where extension = 'presence'),
  'AC-24 · a workspace member may listen on workspace:{id}');
select lives_ok($$ insert into realtime.messages (topic, extension, event, payload, private)
  values ('workspace:b0000000-0000-4000-8000-000000000001', 'presence', 'presence', '{}', true) $$,
  'AC-24 · a workspace member may track presence on workspace:{id}');
reset role;

select pg_temp.act('a0000000-0000-4000-8000-000000000003', 'workspace:b0000000-0000-4000-8000-000000000001');
set local role authenticated;
select ok((select count(*) > 0 from realtime.messages where extension = 'presence'),
  'AC-24 · a guest may listen on workspace:{id}');
select lives_ok($$ insert into realtime.messages (topic, extension, event, payload, private)
  values ('workspace:b0000000-0000-4000-8000-000000000001', 'presence', 'presence', '{}', true) $$,
  'AC-24 · a guest may track presence on workspace:{id}');
reset role;

select pg_temp.act('d0000000-0000-4000-8000-000000000061', 'workspace:b0000000-0000-4000-8000-000000000001');
set local role authenticated;
select is((select count(*)::int from realtime.messages where extension = 'presence'), 0,
  'AC-24 · someone outside the workspace may not listen on workspace:{id}');
select throws_ok($$ insert into realtime.messages (topic, extension, event, payload, private)
  values ('workspace:b0000000-0000-4000-8000-000000000001', 'presence', 'presence', '{}', true) $$,
  '42501', null, 'AC-24 · someone outside the workspace may not track presence on workspace:{id}');
reset role;

select * from finish();
rollback;
