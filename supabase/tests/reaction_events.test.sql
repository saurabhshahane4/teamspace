-- reaction.changed (docs/data-model.md §7.2; docs/api.md §6; ADR-0003). Ids only (security rule 3).
begin;
create extension if not exists pgtap with schema extensions;
select plan(5);

create temp table t on commit drop as
select 'a0000000-0000-4000-8000-000000000002'::uuid as priya,
       'a0000000-0000-4000-8000-000000000004'::uuid as vikram,
       'c0000000-0000-4000-8000-000000000001'::uuid as general;
grant select on t to service_role;
set local role service_role;

create temp table m on commit drop as
select ((public.post_message((select priya from t), (select general from t), null, 'event me', gen_random_uuid()))
          -> 'message' ->> 'id')::uuid as id;
grant select on m to service_role;

create function pg_temp.events() returns setof jsonb language sql as $$
  select x.payload from realtime.messages x
   where x.topic = 'channel:' || (select general from t) and x.event = 'reaction.changed'
     and x.payload ->> 'messageId' = (select id from m)::text;
$$;

select public.add_reaction((select vikram from t), (select id from m), '🔥');
select is((select count(*)::int from pg_temp.events()), 1,
  'AC-46 · adding a reaction sends one reaction.changed to channel:{id}');
select is((select p - 'id' from pg_temp.events() p),
  jsonb_build_object('type', 'reaction.changed', 'messageId', (select id from m), 'v', 1),
  'AC-46 · reaction.changed carries messageId only: no emoji, no user, no text');
select public.add_reaction((select vikram from t), (select id from m), '🔥');
select is((select count(*)::int from pg_temp.events()), 1,
  'AC-46 · an idempotent repeat sends nothing');
select public.remove_reaction((select vikram from t), (select id from m), '🔥');
select is((select count(*)::int from pg_temp.events()), 2,
  'AC-46 · removing a reaction sends reaction.changed too');
select is((select count(*)::int from realtime.messages x
            where x.event = 'reaction.changed' and x.topic not like 'channel:%'), 0,
  'AC-46 · it goes to the channel topic only');

select * from finish();
rollback;
