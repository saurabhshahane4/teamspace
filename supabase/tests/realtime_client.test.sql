-- Client-sent Realtime: typing on typing:{id} and presence on workspace:{id}
-- (docs/data-model.md §7.1; ADR-0003, ADR-0008, ADR-0015; AC-24, AC-25). Payloads aren't stored
-- or checked.
--
-- Realtime decides a client's permissions once, when it joins a topic, with realtime.authorize():
-- probe rows that have only `topic` and `extension` (no `event`), inserted (send) and read back
-- (listen) under the user's JWT. The sends below use that shape, and the join_check tests run
-- realtime.authorize() itself (installed by the Realtime service that `supabase start` runs,
-- locally and in CI). Before ADR-0015 the send policy on channel:{id} needed `event = 'typing'`,
-- which that probe never has, so every typing broadcast was refused (#41).
begin;
create extension if not exists pgtap with schema extensions;
select plan(25);

insert into auth.users (id, aud, role, email) values
  ('d0000000-0000-4000-8000-000000000061', 'authenticated', 'authenticated', 'outsider-s6@example.test');
insert into public.profile (id, display_name, avatar_color) values ('d0000000-0000-4000-8000-000000000061', 'Otto', 3);

-- A public channel only Arjun belongs to: Priya (member role) can read it but isn't in it.
insert into public.channel (id, workspace_id, name, visibility, created_by) values
  ('c0000000-0000-4000-8000-000000000061', 'b0000000-0000-4000-8000-000000000001', 'typing-s6', 'public',
   'a0000000-0000-4000-8000-000000000001');
insert into public.channel_member (channel_id, user_id, workspace_id, added_by) values
  ('c0000000-0000-4000-8000-000000000061', 'a0000000-0000-4000-8000-000000000001',
   'b0000000-0000-4000-8000-000000000001', null);

create function pg_temp.act(uid uuid, topic text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true),
         set_config('realtime.topic', topic, true);
$$;

-- Realtime's join-time check for a broadcast topic, as "(read_allowed,write_allowed)".
create function pg_temp.join_check(uid uuid, topic text) returns text language sql as $$
  select (a.read_allowed, a.write_allowed)::text
    from realtime.authorize(
      'authenticated', topic,
      json_build_object('sub', uid, 'role', 'authenticated')::text, uid::text, '{}',
      array['broadcast'], array['broadcast']) a;
$$;

-- What a listener would see: one stored broadcast on each typing topic below.
insert into realtime.messages (topic, extension, event, payload, private) values
  ('typing:c0000000-0000-4000-8000-000000000001', 'broadcast', 'typing', '{}', true),
  ('typing:c0000000-0000-4000-8000-000000000002', 'broadcast', 'typing', '{}', true),
  ('typing:c0000000-0000-4000-8000-000000000061', 'broadcast', 'typing', '{}', true);

-- Typing. Seed: Priya (…02) is in #general (c…01) and #project-x (c…03), not #finance (c…02).
-- Meera (…03, guest) is only in #project-x. Otto isn't in the workspace.
select is(pg_temp.join_check('a0000000-0000-4000-8000-000000000002', 'typing:c0000000-0000-4000-8000-000000000001'),
  '({t},{t})', 'AC-25 · joining typing:{id}, a member may listen and send (Realtime join-time check)');
select is(pg_temp.join_check('a0000000-0000-4000-8000-000000000002', 'channel:c0000000-0000-4000-8000-000000000001'),
  '({t},{f})', 'AC-25 · joining channel:{id}, a member may listen but not send (Realtime join-time check)');
select is(pg_temp.join_check('a0000000-0000-4000-8000-000000000003', 'typing:c0000000-0000-4000-8000-000000000001'),
  '({f},{f})', 'AC-25 · joining typing:{id} of #general, Meera (guest, not in it) may neither listen nor send');

select pg_temp.act('a0000000-0000-4000-8000-000000000002', 'typing:c0000000-0000-4000-8000-000000000001');
set local role authenticated;
select lives_ok($$ insert into realtime.messages (topic, extension)
  values ('typing:c0000000-0000-4000-8000-000000000001', 'broadcast') $$,
  'AC-25 · a member may send on typing:{id} (probe shape: topic and extension, no event)');
select lives_ok($$ insert into realtime.messages (topic, extension, event, payload, private)
  values ('typing:c0000000-0000-4000-8000-000000000001', 'broadcast', 'typing', '{}', true) $$,
  'AC-25 · a member may send a typing event on typing:{id}');
select ok((select count(*) > 0 from realtime.messages where topic = 'typing:c0000000-0000-4000-8000-000000000001'),
  'AC-25 · a member may listen on typing:{id}');
select throws_ok($$ insert into realtime.messages (topic, extension)
  values ('typing:c0000000-0000-4000-8000-000000000001', 'presence') $$,
  '42501', null, 'AC-25 · typing:{id} takes broadcasts only, not presence');
reset role;

select pg_temp.act('a0000000-0000-4000-8000-000000000002', 'channel:c0000000-0000-4000-8000-000000000001');
set local role authenticated;
select throws_ok($$ insert into realtime.messages (topic, extension)
  values ('channel:c0000000-0000-4000-8000-000000000001', 'broadcast') $$,
  '42501', null, 'AC-25 · a member may not send on channel:{id} (probe shape)');
select throws_ok($$ insert into realtime.messages (topic, extension, event, payload, private)
  values ('channel:c0000000-0000-4000-8000-000000000001', 'broadcast', 'typing', '{}', true) $$,
  '42501', null, 'AC-25 · a member may not send typing on channel:{id}');
select throws_ok($$ insert into realtime.messages (topic, extension, event, payload, private)
  values ('channel:c0000000-0000-4000-8000-000000000001', 'broadcast', 'message.created', '{}', true) $$,
  '42501', null, 'AC-25 · a member may not send message.created on channel:{id}');
reset role;

select pg_temp.act('a0000000-0000-4000-8000-000000000002', 'typing:c0000000-0000-4000-8000-000000000002');
set local role authenticated;
select throws_ok($$ insert into realtime.messages (topic, extension)
  values ('typing:c0000000-0000-4000-8000-000000000002', 'broadcast') $$,
  '42501', null, 'AC-25 · Priya may not send on typing:{id} of #finance (not a member)');
select is((select count(*)::int from realtime.messages where topic = 'typing:c0000000-0000-4000-8000-000000000002'), 0,
  'AC-25 · Priya may not listen on typing:{id} of #finance (private, not a member)');
reset role;

select pg_temp.act('a0000000-0000-4000-8000-000000000002', 'typing:c0000000-0000-4000-8000-000000000061');
set local role authenticated;
select ok((select count(*) > 0 from realtime.messages where topic = 'typing:c0000000-0000-4000-8000-000000000061'),
  'AC-25 · a workspace member who can read a public channel may listen on its typing:{id}');
select throws_ok($$ insert into realtime.messages (topic, extension)
  values ('typing:c0000000-0000-4000-8000-000000000061', 'broadcast') $$,
  '42501', null, 'AC-25 · but may not send there without being a channel member');
reset role;

select pg_temp.act('a0000000-0000-4000-8000-000000000003', 'typing:c0000000-0000-4000-8000-000000000001');
set local role authenticated;
select throws_ok($$ insert into realtime.messages (topic, extension)
  values ('typing:c0000000-0000-4000-8000-000000000001', 'broadcast') $$,
  '42501', null, 'AC-25 · Meera (guest) may not send on typing:{id} of #general');
select is((select count(*)::int from realtime.messages where topic = 'typing:c0000000-0000-4000-8000-000000000001'), 0,
  'AC-25 · Meera (guest) may not listen on typing:{id} of #general');
reset role;

select pg_temp.act('a0000000-0000-4000-8000-000000000003', 'typing:c0000000-0000-4000-8000-000000000003');
set local role authenticated;
select lives_ok($$ insert into realtime.messages (topic, extension)
  values ('typing:c0000000-0000-4000-8000-000000000003', 'broadcast') $$,
  'AC-25 · Meera (guest) may send on typing:{id} of #project-x, her channel');
reset role;

select pg_temp.act('d0000000-0000-4000-8000-000000000061', 'typing:c0000000-0000-4000-8000-000000000001');
set local role authenticated;
select throws_ok($$ insert into realtime.messages (topic, extension)
  values ('typing:c0000000-0000-4000-8000-000000000001', 'broadcast') $$,
  '42501', null, 'AC-25 · someone outside the workspace may not send on typing:{id}');
select is((select count(*)::int from realtime.messages where topic = 'typing:c0000000-0000-4000-8000-000000000001'), 0,
  'AC-25 · someone outside the workspace may not listen on typing:{id}');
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
