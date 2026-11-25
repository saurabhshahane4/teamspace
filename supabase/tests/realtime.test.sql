-- Realtime topic policy and message.created trigger (docs/data-model.md §7, ADR-0003).
begin;
create extension if not exists pgtap with schema extensions;
select plan(6);

create temp table t on commit drop as
select (select id from auth.users where email = 'priya@acme.test') as priya,
       (select id from public.channel where name = 'general') as general,
       (select id from public.channel where name = 'finance') as finance;
grant select on t to authenticated;

select has_trigger('public', 'message', 'message_created_broadcast', 'message has the broadcast trigger');

create temp table r on commit drop as
select public.post_message((select priya from t), (select general from t), null, 'Realtime body', gen_random_uuid()) as res;

create temp table ev on commit drop as
select m.payload
  from realtime.messages m
 where m.topic = 'channel:' || (select general from t)
   and m.event = 'message.created'
   and m.payload ->> 'messageId' = (select res -> 'message' ->> 'id' from r);

select is((select count(*)::int from ev), 1, 'AC-16 · inserting a message sends one message.created on channel:{id}');
select ok((select not (payload ? 'body') and payload::text not like '%Realtime body%' from ev),
  'the event carries ids only, never the message body');
select is((select payload ->> 'v' from ev), '1', 'the event carries v: 1');

-- Topic policy: Priya may listen on #general, not on #finance
insert into realtime.messages (topic, extension, event, payload, private)
values ('channel:' || (select finance from t), 'broadcast', 'message.created', '{}'::jsonb, true);

select set_config('request.jwt.claims',
  json_build_object('sub', (select priya from t), 'role', 'authenticated')::text, true);

select set_config('realtime.topic', 'channel:' || (select general from t), true);
set local role authenticated;
select ok((select count(*) > 0 from realtime.messages where extension = 'broadcast'),
  'Priya may listen on channel:{#general}');
reset role;

select set_config('realtime.topic', 'channel:' || (select finance from t), true);
set local role authenticated;
select is((select count(*)::int from realtime.messages where extension = 'broadcast'), 0,
  'AC-14 · Priya may not listen on channel:{#finance}');
reset role;

select * from finish();
rollback;
