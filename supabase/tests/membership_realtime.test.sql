-- membership.changed on user:{id} (docs/data-model.md §7; docs/api.md §6; AC-14 (5)).
begin;
create extension if not exists pgtap with schema extensions;
select plan(6);

select has_trigger('public', 'channel_member', 'membership_changed_broadcast', 'channel_member has the membership broadcast trigger');

select public.add_channel_member('a0000000-0000-4000-8000-000000000004', 'c0000000-0000-4000-8000-000000000002',
  'a0000000-0000-4000-8000-000000000002');

create temp table ev on commit drop as
select m.payload from realtime.messages m
 where m.topic = 'user:a0000000-0000-4000-8000-000000000002' and m.event = 'membership.changed'
   and m.payload ->> 'channelId' = 'c0000000-0000-4000-8000-000000000002';

select is((select count(*)::int from ev), 1, 'AC-14 c5 · adding Priya sends one membership.changed to user:{priya}');
-- realtime.send adds its own envelope fields (type, id); everything else must be ids only.
select is((select payload - 'type' - 'id' from ev),
  '{"channelId": "c0000000-0000-4000-8000-000000000002", "change": "added", "v": 1}'::jsonb,
  'AC-14 c5 · the event carries the channel id and "added" only');

select public.leave_channel('a0000000-0000-4000-8000-000000000002', 'c0000000-0000-4000-8000-000000000002');
select is((select count(*)::int from realtime.messages m
            where m.topic = 'user:a0000000-0000-4000-8000-000000000002' and m.event = 'membership.changed'
              and m.payload ->> 'channelId' = 'c0000000-0000-4000-8000-000000000002'
              and m.payload ->> 'change' = 'removed'),
  1, 'leaving sends membership.changed with "removed"');

-- Topic policy: Priya may listen on user:{priya}, not on user:{vikram}
insert into realtime.messages (topic, extension, event, payload, private) values
  ('user:a0000000-0000-4000-8000-000000000004', 'broadcast', 'membership.changed', '{}'::jsonb, true);

select set_config('request.jwt.claims',
  json_build_object('sub', 'a0000000-0000-4000-8000-000000000002', 'role', 'authenticated')::text, true);

select set_config('realtime.topic', 'user:a0000000-0000-4000-8000-000000000002', true);
set local role authenticated;
select ok((select count(*) > 0 from realtime.messages where extension = 'broadcast'),
  'AC-14 c5 · Priya may listen on user:{priya}');
reset role;

select set_config('realtime.topic', 'user:a0000000-0000-4000-8000-000000000004', true);
set local role authenticated;
select is((select count(*)::int from realtime.messages where extension = 'broadcast'), 0,
  'Priya may not listen on user:{vikram}');
reset role;

select * from finish();
rollback;
