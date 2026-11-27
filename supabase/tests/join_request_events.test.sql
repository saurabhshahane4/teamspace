-- join_request.created and join_request.decided (docs/data-model.md §7.2; docs/api.md §6; ADR-0003, ADR-0010).
-- Payloads carry ids only (security rule 3).
begin;
create extension if not exists pgtap with schema extensions;
select plan(10);

select has_trigger('public', 'join_request', 'join_request_created_broadcast', 'join_request has the created broadcast trigger');
select has_trigger('public', 'join_request', 'join_request_decided_broadcast', 'join_request has the decided broadcast trigger');

-- Vikram's private channel; Priya asks to join
create temp table t on commit drop as
select (public.create_channel('a0000000-0000-4000-8000-000000000004', 'b0000000-0000-4000-8000-000000000001',
          's7-ev-' || substr(md5(random()::text), 1, 6), 'private') -> 'channel' ->> 'id')::uuid as ch;
alter table t add column req uuid;
update t set req = (public.request_join('a0000000-0000-4000-8000-000000000002', ch) -> 'joinRequest' ->> 'id')::uuid;

create function pg_temp.events(p_topic text, p_event text) returns setof jsonb language sql as $$
  select m.payload from realtime.messages m where m.topic = p_topic and m.event = p_event
     and (m.payload ->> 'requestId' = (select req from t)::text or m.payload ->> 'channelId' = (select ch from t)::text);
$$;

select is((select count(*)::int from pg_temp.events('channel:' || (select ch from t), 'join_request.created')), 1,
  'AC-33 · a new request sends one join_request.created to channel:{id}');
select is((select p - 'type' - 'id' from pg_temp.events('channel:' || (select ch from t), 'join_request.created') p),
  jsonb_build_object('requestId', (select req from t), 'v', 1),
  'AC-33 · join_request.created carries requestId only');

select public.decide_join_request('a0000000-0000-4000-8000-000000000004', (select req from t), true);

select is((select count(*)::int from pg_temp.events('user:a0000000-0000-4000-8000-000000000002', 'join_request.decided')), 1,
  'AC-33 · a decision sends one join_request.decided to user:{requester}');
select is((select p - 'type' - 'id' from pg_temp.events('user:a0000000-0000-4000-8000-000000000002', 'join_request.decided') p),
  jsonb_build_object('requestId', (select req from t), 'channelId', (select ch from t), 'status', 'approved', 'v', 1),
  'AC-33 · join_request.decided carries requestId, channelId and status only');
select is((select count(*)::int from realtime.messages m
            where m.topic = 'user:a0000000-0000-4000-8000-000000000002' and m.event = 'membership.changed'
              and m.payload ->> 'channelId' = (select ch from t)::text and m.payload ->> 'change' = 'added'),
  1, 'AC-14 c5 · approval sends membership.changed added to the requester');
select is((select count(*)::int from realtime.messages m
            where m.topic like 'channel:%' and m.event = 'join_request.decided'), 0,
  'AC-33 · decisions are never sent on a channel topic');

-- Listening: join_request.created reaches channel members only (channel:{id} listen policy)
select set_config('request.jwt.claims',
  json_build_object('sub', 'a0000000-0000-4000-8000-000000000001', 'role', 'authenticated')::text, true);
select set_config('realtime.topic', 'channel:' || (select ch from t), true);
set local role authenticated;
select is((select count(*)::int from realtime.messages where event = 'join_request.created'), 0,
  'AC-33 · a workspace admin outside the channel can''t listen to its join requests');
reset role;

select set_config('request.jwt.claims',
  json_build_object('sub', 'a0000000-0000-4000-8000-000000000004', 'role', 'authenticated')::text, true);
set local role authenticated;
select ok((select count(*) > 0 from realtime.messages where event = 'join_request.created'),
  'AC-33 · Vikram, a channel member, may listen to its join requests');
reset role;

select * from finish();
rollback;
